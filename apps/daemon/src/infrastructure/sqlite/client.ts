import fs from "node:fs";
import path from "node:path";
import { backup, DatabaseSync } from "node:sqlite";

import type {
  ApprovalDecision,
  ApprovalId,
  ApprovalRequest,
  DomainErrorEnvelope,
  IdempotencyKey,
  Project,
  ProjectId,
  RunId,
  Thread,
  ThreadEvent,
  ThreadId,
  ThreadStatus,
  Turn,
  TurnId,
  TurnStatus,
} from "@maltor/contract";
import {
  ApprovalIdSchema,
  ApprovalRequestSchema,
  EventIdSchema,
  IdempotencyKeySchema,
  ProjectIdSchema,
  ProjectSchema,
  RunIdSchema,
  ThreadEventSchema,
  ThreadIdSchema,
  ThreadSchema,
  TurnIdSchema,
  TurnSchema,
} from "@maltor/contract";
import { and, asc, desc, eq, gt, inArray, max, sql } from "drizzle-orm";
import type { NodeSQLiteDatabase } from "drizzle-orm/node-sqlite";
import { drizzle } from "drizzle-orm/node-sqlite";
import { z } from "zod";

import { mapSqliteError } from "./errors";
import type {
  ApprovalRow,
  EventRow,
  ProjectRow,
  SystemMetaRow,
  ThreadRow,
  TurnRow,
} from "./schema";
import {
  approvals,
  events,
  projects,
  systemMeta,
  threads,
  turns,
} from "./schema";

const StringArraySchema = z.array(z.string());

export class SqliteDomainError extends Error {
  readonly envelope: DomainErrorEnvelope;

  constructor(envelope: DomainErrorEnvelope, cause?: unknown) {
    super(envelope.message, { cause });
    this.name = "SqliteDomainError";
    this.envelope = envelope;
  }
}

export interface SqliteClient {
  db: DatabaseSync;
  drizzleDb: NodeSQLiteDatabase;
  dbPath: string;
  close: () => void;
}

export interface SystemMetaRepository {
  get: (key: string) => SystemMetaRow | undefined;
  set: (key: string, value: string, updatedAt?: string) => void;
  getAll: () => SystemMetaRow[];
}

export interface SqliteProjectRepository {
  list: () => Project[];
  getById: (id: ProjectId) => Project | undefined;
  create: (project: Project) => Project;
  update: (
    id: ProjectId,
    patch: { name?: string; directories?: readonly string[]; updatedAt: string }
  ) => Project | undefined;
  delete: (id: ProjectId) => boolean;
}

export interface SqliteThreadRepository {
  list: (projectId?: ProjectId) => Thread[];
  getById: (id: ThreadId) => Thread | undefined;
  create: (thread: Thread) => Thread;
  updateStatus: (
    id: ThreadId,
    status: ThreadStatus,
    updatedAt: string
  ) => Thread | undefined;
  markOrphanedActiveThreadsInterrupted: (updatedAt: string) => number;
}

export interface IdempotentTurnPair {
  userTurn: Turn;
  assistantTurn: Turn;
  runId: RunId;
  idempotencyKey: IdempotencyKey;
}

export interface SqliteTurnRepository {
  createPair: (input: {
    userTurn: Turn;
    assistantTurn: Turn;
    runId: RunId;
    idempotencyKey: IdempotencyKey;
  }) => void;
  findPairByIdempotencyKey: (
    threadId: ThreadId,
    idempotencyKey: IdempotencyKey
  ) => IdempotentTurnPair | undefined;
  listByThreadId: (threadId: ThreadId) => Turn[];
  updateAssistantTurn: (
    turnId: TurnId,
    patch: {
      content?: string;
      status?: TurnStatus;
      completedAt?: string | null;
    }
  ) => Turn | undefined;
  markOrphanedInFlightTurnsInterrupted: (completedAt: string) => number;
}

export type AppendThreadEventInput = Omit<ThreadEvent, "seq">;

export interface SqliteEventRepository {
  append: (input: AppendThreadEventInput) => ThreadEvent;
  listAfterSeq: (
    threadId: ThreadId,
    afterSeq?: number,
    limit?: number
  ) => ThreadEvent[];
  getLatestSeq: (threadId: ThreadId) => number;
}

export interface SqliteApprovalRepository {
  create: (approval: ApprovalRequest) => ApprovalRequest;
  getById: (id: ApprovalId) => ApprovalRequest | undefined;
  listPending: (threadId?: ThreadId) => ApprovalRequest[];
  resolve: (input: {
    id: ApprovalId;
    decision: ApprovalDecision;
    resolvedAt: string;
    reason?: string;
  }) => ApprovalRequest | undefined;
  countPending: () => number;
  denyOrphanedPendingApprovals: (resolvedAt: string, reason: string) => number;
}

const runQuery = <T>(fn: () => T): T => {
  try {
    return fn();
  } catch (error) {
    if (error instanceof SqliteDomainError) {
      throw error;
    }
    throw new SqliteDomainError(mapSqliteError(error), error);
  }
};

const parseJsonSafe = (raw: string): unknown => JSON.parse(raw) as unknown;

const toProject = (row: ProjectRow): Project =>
  ProjectSchema.parse({
    id: ProjectIdSchema.parse(row.id),
    name: row.name,
    directories: StringArraySchema.parse(parseJsonSafe(row.directoriesJson)),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  });

const toThread = (row: ThreadRow): Thread =>
  ThreadSchema.parse({
    id: ThreadIdSchema.parse(row.id),
    projectId:
      row.projectId === null ? null : ProjectIdSchema.parse(row.projectId),
    title: row.title,
    agentDriver: row.agentDriver,
    model: row.model,
    status: row.status,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  });

const toTurn = (row: TurnRow): Turn =>
  TurnSchema.parse({
    id: TurnIdSchema.parse(row.id),
    threadId: ThreadIdSchema.parse(row.threadId),
    role: row.role,
    content: row.content,
    status: row.status,
    createdAt: row.createdAt,
    completedAt: row.completedAt,
  });

const toThreadEvent = (row: EventRow): ThreadEvent =>
  ThreadEventSchema.parse({
    id: EventIdSchema.parse(row.id),
    seq: row.seq,
    threadId: ThreadIdSchema.parse(row.threadId),
    turnId: TurnIdSchema.parse(row.turnId),
    runId: row.runId === null ? null : RunIdSchema.parse(row.runId),
    type: row.type,
    payload: parseJsonSafe(row.payloadJson),
    occurredAt: row.occurredAt,
  });

const toApproval = (row: ApprovalRow): ApprovalRequest =>
  ApprovalRequestSchema.parse({
    id: ApprovalIdSchema.parse(row.id),
    threadId: ThreadIdSchema.parse(row.threadId),
    turnId: TurnIdSchema.parse(row.turnId),
    toolName: row.toolName,
    summary: row.summary,
    risk: row.risk,
    payload: parseJsonSafe(row.payloadJson),
    status: row.status,
    ...(row.decisionReason === null
      ? {}
      : { decisionReason: row.decisionReason }),
    createdAt: row.createdAt,
    resolvedAt: row.resolvedAt,
  });

export const openSqliteDatabase = (dbPath: string): SqliteClient => {
  if (dbPath !== ":memory:") {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true, mode: 0o700 });
  }

  const db = new DatabaseSync(dbPath, { timeout: 5000 });
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA synchronous = NORMAL;");
  db.exec("PRAGMA busy_timeout = 5000;");
  db.exec("PRAGMA foreign_keys = ON;");

  const drizzleDb = drizzle({ client: db });

  let closed = false;
  const close = () => {
    if (closed) {
      return;
    }
    closed = true;
    db.close();
  };

  return {
    db,
    drizzleDb,
    dbPath,
    close,
  };
};

export const backupDatabase = async (
  db: DatabaseSync,
  destPath: string
): Promise<number> => {
  fs.mkdirSync(path.dirname(destPath), { recursive: true, mode: 0o700 });
  return await backup(db, destPath);
};

export const createSystemMetaRepository = (
  drizzleDb: NodeSQLiteDatabase
): SystemMetaRepository => ({
  get: (key: string): SystemMetaRow | undefined =>
    runQuery(
      () =>
        drizzleDb
          .select()
          .from(systemMeta)
          .where(eq(systemMeta.key, key))
          .all()[0]
    ),
  set: (
    key: string,
    value: string,
    updatedAt = new Date().toISOString()
  ): void => {
    runQuery(() => {
      drizzleDb
        .insert(systemMeta)
        .values({ key, value, updatedAt })
        .onConflictDoUpdate({
          target: systemMeta.key,
          set: { value, updatedAt },
        })
        .run();
    });
  },
  getAll: (): SystemMetaRow[] =>
    runQuery(() => drizzleDb.select().from(systemMeta).all()),
});

export const createProjectRepository = (
  drizzleDb: NodeSQLiteDatabase
): SqliteProjectRepository => ({
  list: (): Project[] =>
    runQuery(() =>
      drizzleDb
        .select()
        .from(projects)
        .orderBy(desc(projects.updatedAt), asc(projects.id))
        .all()
        .map(toProject)
    ),
  getById: (id: ProjectId): Project | undefined =>
    runQuery(() => {
      const row = drizzleDb
        .select()
        .from(projects)
        .where(eq(projects.id, id))
        .get();
      return row === undefined ? undefined : toProject(row);
    }),
  create: (project: Project): Project =>
    runQuery(() => {
      drizzleDb
        .insert(projects)
        .values({
          id: project.id,
          name: project.name,
          directoriesJson: JSON.stringify(project.directories),
          createdAt: project.createdAt,
          updatedAt: project.updatedAt,
        })
        .run();
      return project;
    }),
  update: (id, patch): Project | undefined =>
    runQuery(() => {
      const existing = drizzleDb
        .select()
        .from(projects)
        .where(eq(projects.id, id))
        .get();
      if (existing !== undefined) {
        const nextName = patch.name ?? existing.name;
        const nextDirectoriesJson =
          patch.directories === undefined
            ? existing.directoriesJson
            : JSON.stringify(patch.directories);
        drizzleDb
          .update(projects)
          .set({
            name: nextName,
            directoriesJson: nextDirectoriesJson,
            updatedAt: patch.updatedAt,
          })
          .where(eq(projects.id, id))
          .run();
        return toProject({
          ...existing,
          name: nextName,
          directoriesJson: nextDirectoriesJson,
          updatedAt: patch.updatedAt,
        });
      }
      return existing;
    }),
  delete: (id: ProjectId): boolean =>
    runQuery(() => {
      const result = drizzleDb
        .delete(projects)
        .where(eq(projects.id, id))
        .run();
      return Number(result.changes) > 0;
    }),
});

export const createThreadRepository = (
  drizzleDb: NodeSQLiteDatabase
): SqliteThreadRepository => ({
  list: (projectId?: ProjectId): Thread[] =>
    runQuery(() => {
      const rows =
        projectId === undefined
          ? drizzleDb
              .select()
              .from(threads)
              .orderBy(desc(threads.updatedAt), asc(threads.id))
              .all()
          : drizzleDb
              .select()
              .from(threads)
              .where(eq(threads.projectId, projectId))
              .orderBy(desc(threads.updatedAt), asc(threads.id))
              .all();
      return rows.map(toThread);
    }),
  getById: (id: ThreadId): Thread | undefined =>
    runQuery(() => {
      const row = drizzleDb
        .select()
        .from(threads)
        .where(eq(threads.id, id))
        .get();
      return row === undefined ? undefined : toThread(row);
    }),
  create: (thread: Thread): Thread =>
    runQuery(() => {
      drizzleDb
        .insert(threads)
        .values({
          id: thread.id,
          projectId: thread.projectId,
          title: thread.title,
          agentDriver: thread.agentDriver,
          model: thread.model,
          status: thread.status,
          createdAt: thread.createdAt,
          updatedAt: thread.updatedAt,
        })
        .run();
      return thread;
    }),
  updateStatus: (id, status, updatedAt): Thread | undefined =>
    runQuery(() => {
      const result = drizzleDb
        .update(threads)
        .set({ status, updatedAt })
        .where(eq(threads.id, id))
        .run();
      const row =
        Number(result.changes) === 0
          ? undefined
          : drizzleDb.select().from(threads).where(eq(threads.id, id)).get();
      return row === undefined ? undefined : toThread(row);
    }),
  markOrphanedActiveThreadsInterrupted: (updatedAt: string): number =>
    runQuery(() => {
      const result = drizzleDb
        .update(threads)
        .set({ status: "interrupted", updatedAt })
        .where(inArray(threads.status, ["running", "waiting_approval"]))
        .run();
      return Number(result.changes);
    }),
});

export const createTurnRepository = (
  drizzleDb: NodeSQLiteDatabase
): SqliteTurnRepository => ({
  createPair: ({ userTurn, assistantTurn, runId, idempotencyKey }): void => {
    runQuery(() => {
      drizzleDb.transaction((tx) => {
        tx.insert(turns)
          .values({
            id: userTurn.id,
            threadId: userTurn.threadId,
            role: userTurn.role,
            content: userTurn.content,
            status: userTurn.status,
            runId,
            idempotencyKey,
            createdAt: userTurn.createdAt,
            completedAt: userTurn.completedAt,
          })
          .run();

        tx.insert(turns)
          .values({
            id: assistantTurn.id,
            threadId: assistantTurn.threadId,
            role: assistantTurn.role,
            content: assistantTurn.content,
            status: assistantTurn.status,
            runId,
            idempotencyKey: null,
            createdAt: assistantTurn.createdAt,
            completedAt: assistantTurn.completedAt,
          })
          .run();
      });
    });
  },
  findPairByIdempotencyKey: (
    threadId: ThreadId,
    idempotencyKey: IdempotencyKey
  ): IdempotentTurnPair | undefined =>
    runQuery(() => {
      const userRow = drizzleDb
        .select()
        .from(turns)
        .where(
          and(
            eq(turns.threadId, threadId),
            eq(turns.idempotencyKey, idempotencyKey)
          )
        )
        .get();
      const assistantRow =
        userRow === undefined || userRow.runId === null
          ? undefined
          : drizzleDb
              .select()
              .from(turns)
              .where(
                and(eq(turns.runId, userRow.runId), eq(turns.role, "assistant"))
              )
              .get();

      return userRow === undefined ||
        userRow.runId === null ||
        assistantRow === undefined
        ? undefined
        : {
            userTurn: toTurn(userRow),
            assistantTurn: toTurn(assistantRow),
            runId: RunIdSchema.parse(userRow.runId),
            idempotencyKey: IdempotencyKeySchema.parse(idempotencyKey),
          };
    }),
  listByThreadId: (threadId: ThreadId): Turn[] =>
    runQuery(() =>
      drizzleDb
        .select()
        .from(turns)
        .where(eq(turns.threadId, threadId))
        .orderBy(asc(turns.createdAt), asc(turns.id))
        .all()
        .map(toTurn)
    ),
  updateAssistantTurn: (turnId, patch): Turn | undefined =>
    runQuery(() => {
      const existing = drizzleDb
        .select()
        .from(turns)
        .where(eq(turns.id, turnId))
        .get();
      if (existing !== undefined) {
        const nextContent = patch.content ?? existing.content;
        const nextStatus = patch.status ?? existing.status;
        const nextCompletedAt =
          patch.completedAt === undefined
            ? existing.completedAt
            : patch.completedAt;
        drizzleDb
          .update(turns)
          .set({
            content: nextContent,
            status: nextStatus,
            completedAt: nextCompletedAt,
          })
          .where(eq(turns.id, turnId))
          .run();
        return toTurn({
          ...existing,
          content: nextContent,
          status: nextStatus,
          completedAt: nextCompletedAt,
        });
      }
      return existing;
    }),
  markOrphanedInFlightTurnsInterrupted: (completedAt: string): number =>
    runQuery(() => {
      const result = drizzleDb
        .update(turns)
        .set({ status: "interrupted", completedAt })
        .where(
          inArray(turns.status, ["pending", "streaming", "waiting_approval"])
        )
        .run();
      return Number(result.changes);
    }),
});

export const createEventRepository = (
  drizzleDb: NodeSQLiteDatabase
): SqliteEventRepository => ({
  append: (input: AppendThreadEventInput): ThreadEvent =>
    runQuery(() => {
      const inserted = drizzleDb
        .insert(events)
        .values({
          id: input.id,
          threadId: input.threadId,
          turnId: input.turnId,
          runId: input.runId,
          type: input.type,
          payloadJson: JSON.stringify(input.payload),
          occurredAt: input.occurredAt,
        })
        .returning({ seq: events.seq })
        .get();

      if (inserted === undefined) {
        throw new Error("SQLite INSERT into events did not return a seq");
      }

      return ThreadEventSchema.parse({
        ...input,
        id: EventIdSchema.parse(input.id),
        seq: inserted.seq,
      });
    }),
  listAfterSeq: (
    threadId: ThreadId,
    afterSeq = 0,
    limit?: number
  ): ThreadEvent[] =>
    runQuery(() => {
      const baseQuery = drizzleDb
        .select()
        .from(events)
        .where(and(eq(events.threadId, threadId), gt(events.seq, afterSeq)))
        .orderBy(asc(events.seq));
      const rows =
        limit === undefined ? baseQuery.all() : baseQuery.limit(limit).all();
      return rows.map(toThreadEvent);
    }),
  getLatestSeq: (threadId: ThreadId): number =>
    runQuery(() => {
      const row = drizzleDb
        .select({ latestSeq: max(events.seq) })
        .from(events)
        .where(eq(events.threadId, threadId))
        .get();
      return row?.latestSeq ?? 0;
    }),
});

export const createApprovalRepository = (
  drizzleDb: NodeSQLiteDatabase
): SqliteApprovalRepository => ({
  create: (approval: ApprovalRequest): ApprovalRequest =>
    runQuery(() => {
      drizzleDb
        .insert(approvals)
        .values({
          id: approval.id,
          threadId: approval.threadId,
          turnId: approval.turnId,
          toolName: approval.toolName,
          summary: approval.summary,
          risk: approval.risk,
          payloadJson: JSON.stringify(approval.payload ?? null),
          status: approval.status,
          decisionReason: approval.decisionReason ?? null,
          createdAt: approval.createdAt,
          resolvedAt: approval.resolvedAt,
        })
        .run();
      return approval;
    }),
  getById: (id: ApprovalId): ApprovalRequest | undefined =>
    runQuery(() => {
      const row = drizzleDb
        .select()
        .from(approvals)
        .where(eq(approvals.id, id))
        .get();
      return row === undefined ? undefined : toApproval(row);
    }),
  listPending: (threadId?: ThreadId): ApprovalRequest[] =>
    runQuery(() => {
      const condition =
        threadId === undefined
          ? eq(approvals.status, "pending")
          : and(
              eq(approvals.status, "pending"),
              eq(approvals.threadId, threadId)
            );
      return drizzleDb
        .select()
        .from(approvals)
        .where(condition)
        .orderBy(asc(approvals.createdAt), asc(approvals.id))
        .all()
        .map(toApproval);
    }),
  resolve: ({
    id,
    decision,
    resolvedAt,
    reason,
  }): ApprovalRequest | undefined =>
    runQuery(() => {
      const result = drizzleDb
        .update(approvals)
        .set({
          status: decision,
          decisionReason: reason ?? null,
          resolvedAt,
        })
        .where(and(eq(approvals.id, id), eq(approvals.status, "pending")))
        .run();
      const row =
        Number(result.changes) === 0
          ? undefined
          : drizzleDb
              .select()
              .from(approvals)
              .where(eq(approvals.id, id))
              .get();
      return row === undefined ? undefined : toApproval(row);
    }),
  countPending: (): number =>
    runQuery(() => {
      // Raw `sql` aggregates bypass Drizzle column decoders and return `bigint` on `node:sqlite`.
      const row = drizzleDb
        .select({ count: sql<number | bigint>`count(*)` })
        .from(approvals)
        .where(eq(approvals.status, "pending"))
        .get();
      return Number(row?.count ?? 0);
    }),
  denyOrphanedPendingApprovals: (resolvedAt: string, reason: string): number =>
    runQuery(() => {
      const result = drizzleDb
        .update(approvals)
        .set({ status: "denied", decisionReason: reason, resolvedAt })
        .where(eq(approvals.status, "pending"))
        .run();
      return Number(result.changes);
    }),
});
