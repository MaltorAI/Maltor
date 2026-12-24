import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import {
  ApprovalIdSchema,
  EventIdSchema,
  IdempotencyKeySchema,
  ProjectIdSchema,
  RunIdSchema,
  ThreadIdSchema,
  TurnIdSchema,
} from "@maltor/contract";
import { DrizzleQueryError } from "drizzle-orm";
import { afterEach, describe, expect, it } from "vitest";

import {
  createApprovalRepository,
  createEventRepository,
  createProjectRepository,
  createSystemMetaRepository,
  createThreadRepository,
  createTurnRepository,
  openSqliteDatabase,
  SqliteDomainError,
} from "#infrastructure/sqlite/client";
import { mapSqliteError } from "#infrastructure/sqlite/errors";
import {
  hasPendingMigrations,
  resolveMigrationsFolder,
  runMigrationsWithBackup,
} from "#infrastructure/sqlite/migrate";
import { systemMeta } from "#infrastructure/sqlite/schema";

import {
  assertNoSchemaDrift,
  assertStudioDatabaseExists,
} from "../../scripts/db.mjs";

const tempDirs: string[] = [];

const makeTempDir = (): string => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "maltor-sqlite-test-"));
  tempDirs.push(dir);
  return dir;
};

describe("sqlite infrastructure", () => {
  afterEach(() => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir !== undefined) {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
  });

  it("applies required WAL, foreign_keys, busy_timeout, and synchronous PRAGMAs", () => {
    const dir = makeTempDir();
    const dbPath = path.join(dir, "pragmas.sqlite");

    const client = openSqliteDatabase(dbPath);
    try {
      const journalMode = client.db.prepare("PRAGMA journal_mode;").get();
      const foreignKeys = client.db.prepare("PRAGMA foreign_keys;").get();
      const busyTimeout = client.db.prepare("PRAGMA busy_timeout;").get();
      const synchronous = client.db.prepare("PRAGMA synchronous;").get();

      expect(String(journalMode?.journal_mode).toLowerCase()).toBe("wal");
      expect(foreignKeys?.foreign_keys).toBe(1);
      expect(busyTimeout?.timeout).toBe(5000);
      expect(synchronous?.synchronous).toBe(1);
    } finally {
      client.close();
    }
  });

  it("runs real rc.6 migrations and persists system_meta rows", async () => {
    const dir = makeTempDir();
    const dbPath = path.join(dir, "maltor.sqlite");
    const backupsDir = path.join(dir, "backups");

    const client = openSqliteDatabase(dbPath);
    try {
      const migrationsFolder = resolveMigrationsFolder();
      expect(hasPendingMigrations(client.db, migrationsFolder)).toBeTruthy();

      const result = await runMigrationsWithBackup({
        db: client.db,
        drizzleDb: client.drizzleDb,
        dbPath,
        backupsDir,
        dbExistedBeforeOpen: false,
      });

      expect(result.applied).toBeTruthy();
      expect(hasPendingMigrations(client.db, migrationsFolder)).toBeFalsy();

      const repo = createSystemMetaRepository(client.drizzleDb);
      repo.set("schema_probe", "ok", "2026-12-15T00:00:00.000Z");
      repo.set("schema_probe", "updated", "2026-12-15T00:01:00.000Z");

      expect(repo.get("schema_probe")).toStrictEqual({
        key: "schema_probe",
        value: "updated",
        updatedAt: "2026-12-15T00:01:00.000Z",
      });
      expect(repo.getAll()).toHaveLength(1);
    } finally {
      client.close();
    }
  });

  it("creates a readable pre-migration backup when migrating an existing DB", async () => {
    const dir = makeTempDir();
    const dbPath = path.join(dir, "existing.sqlite");
    const backupsDir = path.join(dir, "backups");

    const seedDb = new DatabaseSync(dbPath);
    seedDb.exec(
      "CREATE TABLE legacy_marker (id INTEGER PRIMARY KEY, note TEXT NOT NULL);"
    );
    seedDb.exec("INSERT INTO legacy_marker (id, note) VALUES (1, 'before');");
    seedDb.close();

    const client = openSqliteDatabase(dbPath);
    try {
      const result = await runMigrationsWithBackup({
        db: client.db,
        drizzleDb: client.drizzleDb,
        dbPath,
        backupsDir,
        dbExistedBeforeOpen: true,
      });

      expect(result.applied).toBeTruthy();
      expect(result.backupPath).toBeDefined();

      const backupPath = result.backupPath ?? "";
      expect(fs.existsSync(backupPath)).toBeTruthy();

      const backupDb = new DatabaseSync(backupPath, { readOnly: true });
      try {
        const row = backupDb
          .prepare("SELECT note FROM legacy_marker WHERE id = 1")
          .get();
        expect(row?.note).toBe("before");
      } finally {
        backupDb.close();
      }
    } finally {
      client.close();
    }
  });

  it("unwraps DrizzleQueryError.cause into CONFLICT and DAEMON_UNAVAILABLE envelopes", async () => {
    const dir = makeTempDir();
    const dbPath = path.join(dir, "errors.sqlite");
    const backupsDir = path.join(dir, "backups");

    const client = openSqliteDatabase(dbPath);
    try {
      await runMigrationsWithBackup({
        db: client.db,
        drizzleDb: client.drizzleDb,
        dbPath,
        backupsDir,
        dbExistedBeforeOpen: false,
      });

      client.drizzleDb
        .insert(systemMeta)
        .values({
          key: "dup_key",
          value: "v1",
          updatedAt: "2026-12-15T00:00:00.000Z",
        })
        .run();

      let caught: unknown;
      try {
        client.drizzleDb
          .insert(systemMeta)
          .values({
            key: "dup_key",
            value: "v2",
            updatedAt: "2026-12-15T00:00:01.000Z",
          })
          .run();
      } catch (error) {
        caught = error;
      }

      expect(caught).toBeInstanceOf(DrizzleQueryError);
      const conflictEnvelope = mapSqliteError(caught);
      expect(conflictEnvelope.code).toBe("CONFLICT");
      expect(conflictEnvelope.retryable).toBeFalsy();

      const busyCause = Object.assign(new Error("database is locked"), {
        code: "ERR_SQLITE_ERROR",
        errstr: "SQLITE_BUSY",
      });
      const busyWrapped = new DrizzleQueryError("SELECT 1", [], busyCause);
      const busyEnvelope = mapSqliteError(busyWrapped);
      expect(busyEnvelope.code).toBe("DAEMON_UNAVAILABLE");
      expect(busyEnvelope.retryable).toBeTruthy();
    } finally {
      client.close();
    }
  });

  it("detects and applies out-of-order migrations by name set with pre-migration backup", async () => {
    const dir = makeTempDir();
    const dbPath = path.join(dir, "out-of-order.sqlite");
    const backupsDir = path.join(dir, "backups");
    const migrationsDir = path.join(dir, "migrations");

    const migrationBDir = path.join(migrationsDir, "20261216100000_b");
    fs.mkdirSync(migrationBDir, { recursive: true });
    fs.writeFileSync(
      path.join(migrationBDir, "migration.sql"),
      "CREATE TABLE `table_b` (`id` integer PRIMARY KEY);\n",
      "utf-8"
    );

    const firstOpen = openSqliteDatabase(dbPath);
    try {
      const firstResult = await runMigrationsWithBackup({
        db: firstOpen.db,
        drizzleDb: firstOpen.drizzleDb,
        dbPath,
        backupsDir,
        migrationsFolder: migrationsDir,
        dbExistedBeforeOpen: false,
      });

      expect(firstResult.applied).toBeTruthy();
      expect(hasPendingMigrations(firstOpen.db, migrationsDir)).toBeFalsy();
    } finally {
      firstOpen.close();
    }

    // Add an older-timestamp migration A (simulating a parallel branch merge).
    const migrationADir = path.join(migrationsDir, "20261216090000_a");
    fs.mkdirSync(migrationADir, { recursive: true });
    fs.writeFileSync(
      path.join(migrationADir, "migration.sql"),
      "CREATE TABLE `table_a` (`id` integer PRIMARY KEY);\n",
      "utf-8"
    );

    const secondOpen = openSqliteDatabase(dbPath);
    try {
      expect(hasPendingMigrations(secondOpen.db, migrationsDir)).toBeTruthy();

      const secondResult = await runMigrationsWithBackup({
        db: secondOpen.db,
        drizzleDb: secondOpen.drizzleDb,
        dbPath,
        backupsDir,
        migrationsFolder: migrationsDir,
        dbExistedBeforeOpen: true,
      });

      const backupExists =
        secondResult.backupPath !== undefined &&
        fs.existsSync(secondResult.backupPath);
      expect({
        applied: secondResult.applied,
        backupExists,
        pendingAfter: hasPendingMigrations(secondOpen.db, migrationsDir),
      }).toStrictEqual({
        applied: true,
        backupExists: true,
        pendingAfter: false,
      });

      const tables = secondOpen.db
        .prepare(
          "SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('table_a', 'table_b') ORDER BY name"
        )
        .all();
      expect(tables.map((row) => String(row.name))).toStrictEqual([
        "table_a",
        "table_b",
      ]);
    } finally {
      secondOpen.close();
    }
  });

  it.each([
    {
      label: "clean no_changes JSON output",
      stdout: '{"status":"no_changes","dialect":"sqlite"}\n',
    },
    {
      label: "no_changes JSON output preceded by log lines",
      stdout:
        'No config path provided, using default \'drizzle.config.ts\'\nReading config file \'/tmp/drizzle.config.ts\'\n{"status":"no_changes","dialect":"sqlite"}\n',
    },
  ])("assertNoSchemaDrift accepts $label", ({ stdout }) => {
    expect(() => {
      assertNoSchemaDrift(stdout);
    }).not.toThrow();
  });

  it.each([
    {
      label: "schema drift with planned SQL",
      stdout:
        '{"status":"changes","dialect":"sqlite","sql":["CREATE TABLE `x` (`id` integer);"]}',
      expectedError: /schema drift.*pnpm db:generate/iu,
    },
    {
      label: "unknown drizzle-kit status",
      stdout: '{"status":"unexpected","dialect":"sqlite"}',
      expectedError: /unexpected/iu,
    },
    {
      label: "empty output",
      stdout: "   \n",
      expectedError: /parse|json|empty/iu,
    },
    {
      label: "malformed non-JSON output",
      stdout: "drizzle-kit failed unexpectedly",
      expectedError: /parse|json/iu,
    },
  ])("assertNoSchemaDrift rejects $label", ({ stdout, expectedError }) => {
    expect(() => {
      assertNoSchemaDrift(stdout);
    }).toThrow(expectedError);
  });

  it("assertStudioDatabaseExists passes for existing file and throws actionable hint when missing", () => {
    const dir = makeTempDir();
    const missingDbPath = path.join(dir, "missing.sqlite");
    expect(() => {
      assertStudioDatabaseExists(missingDbPath);
    }).toThrow(/Database not found.*pnpm dev.*MALTOR_DB_PATH/iu);

    const existingDbPath = path.join(dir, "existing.sqlite");
    fs.writeFileSync(existingDbPath, "", "utf-8");
    expect(() => {
      assertStudioDatabaseExists(existingDbPath);
    }).not.toThrow();
  });

  it("persists projects, threads, turns, monotonic events, approvals, and enforces FK & idempotency invariants", async () => {
    const dir = makeTempDir();
    const dbPath = path.join(dir, "domain.sqlite");
    const backupsDir = path.join(dir, "backups");
    const client = openSqliteDatabase(dbPath);
    try {
      await runMigrationsWithBackup({
        db: client.db,
        drizzleDb: client.drizzleDb,
        dbPath,
        backupsDir,
        dbExistedBeforeOpen: false,
      });

      const projectsRepo = createProjectRepository(client.drizzleDb);
      const threadsRepo = createThreadRepository(client.drizzleDb);
      const turnsRepo = createTurnRepository(client.drizzleDb);
      const eventsRepo = createEventRepository(client.drizzleDb);
      const approvalsRepo = createApprovalRepository(client.drizzleDb);

      const now = "2026-12-23T12:00:00.000Z";
      const projectId = ProjectIdSchema.parse("proj-1");
      const threadId = ThreadIdSchema.parse("thd-1");
      const userTurnId = TurnIdSchema.parse("turn-u1");
      const assistantTurnId = TurnIdSchema.parse("turn-a1");
      const runId = RunIdSchema.parse("run-1");
      const idemKey = IdempotencyKeySchema.parse("idem-1");

      projectsRepo.create({
        id: projectId,
        name: "Maltor",
        directories: ["/repo/maltor"],
        createdAt: now,
        updatedAt: now,
      });
      threadsRepo.create({
        id: threadId,
        projectId,
        title: "Agent turn",
        agentDriver: "acp-v1",
        model: null,
        status: "idle",
        createdAt: now,
        updatedAt: now,
      });
      turnsRepo.createPair({
        userTurn: {
          id: userTurnId,
          threadId,
          role: "user",
          content: "hello",
          status: "completed",
          createdAt: now,
          completedAt: now,
        },
        assistantTurn: {
          id: assistantTurnId,
          threadId,
          role: "assistant",
          content: "",
          status: "pending",
          createdAt: now,
          completedAt: null,
        },
        runId,
        idempotencyKey: idemKey,
      });

      expect(() => {
        turnsRepo.createPair({
          userTurn: {
            id: TurnIdSchema.parse("turn-u2"),
            threadId,
            role: "user",
            content: "duplicate",
            status: "completed",
            createdAt: now,
            completedAt: now,
          },
          assistantTurn: {
            id: TurnIdSchema.parse("turn-a2"),
            threadId,
            role: "assistant",
            content: "",
            status: "pending",
            createdAt: now,
            completedAt: null,
          },
          runId: RunIdSchema.parse("run-2"),
          idempotencyKey: idemKey,
        });
      }).toThrow(SqliteDomainError);

      const ev1 = eventsRepo.append({
        id: EventIdSchema.parse("evt-1"),
        threadId,
        turnId: assistantTurnId,
        runId,
        type: "turn.started",
        payload: { role: "assistant" },
        occurredAt: now,
      });
      const ev2 = eventsRepo.append({
        id: EventIdSchema.parse("evt-2"),
        threadId,
        turnId: assistantTurnId,
        runId,
        type: "text.delta",
        payload: { delta: "hi" },
        occurredAt: now,
      });

      const approvalId = ApprovalIdSchema.parse("appr-1");
      approvalsRepo.create({
        id: approvalId,
        threadId,
        turnId: assistantTurnId,
        toolName: "shell",
        summary: "Run check",
        risk: "medium",
        payload: { toolCallId: "tc-1" },
        status: "pending",
        createdAt: now,
        resolvedAt: null,
      });

      const resolved = approvalsRepo.resolve({
        id: approvalId,
        decision: "approved_once",
        resolvedAt: "2026-12-23T12:00:05.000Z",
        reason: "ok",
      });

      projectsRepo.delete(projectId);
      const orphanedThread = threadsRepo.getById(threadId);

      expect({
        seqs: [ev1.seq, ev2.seq],
        afterFirst: eventsRepo.listAfterSeq(threadId, ev1.seq).map((e) => e.id),
        latestSeq: eventsRepo.getLatestSeq(threadId),
        resolvedStatus: resolved?.status,
        pendingAfterResolve: approvalsRepo.countPending(),
        projectIdAfterDelete: orphanedThread?.projectId,
      }).toStrictEqual({
        seqs: [1, 2],
        afterFirst: [EventIdSchema.parse("evt-2")],
        latestSeq: 2,
        resolvedStatus: "approved_once",
        pendingAfterResolve: 0,
        projectIdAfterDelete: null,
      });
    } finally {
      client.close();
    }
  });
});
