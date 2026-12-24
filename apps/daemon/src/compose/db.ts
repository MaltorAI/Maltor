import fs from "node:fs";

import type { Logger } from "pino";

import type {
  SqliteApprovalRepository,
  SqliteClient,
  SqliteEventRepository,
  SqliteProjectRepository,
  SqliteThreadRepository,
  SqliteTurnRepository,
  SystemMetaRepository,
} from "#infrastructure/sqlite/client";
import {
  createApprovalRepository,
  createEventRepository,
  createProjectRepository,
  createSystemMetaRepository,
  createThreadRepository,
  createTurnRepository,
  openSqliteDatabase,
} from "#infrastructure/sqlite/client";
import type { RunMigrationsResult } from "#infrastructure/sqlite/migrate";
import { runMigrationsWithBackup } from "#infrastructure/sqlite/migrate";
import type { ResolvedDaemonConfig } from "#runtime/env";

export interface ComposedDb {
  sqlite: SqliteClient;
  systemMeta: SystemMetaRepository;
  projects: SqliteProjectRepository;
  threads: SqliteThreadRepository;
  turns: SqliteTurnRepository;
  events: SqliteEventRepository;
  approvals: SqliteApprovalRepository;
  migrationResult: RunMigrationsResult;
  close: () => void;
}

export const composeDb = async (
  config: ResolvedDaemonConfig,
  logger: Logger
): Promise<ComposedDb> => {
  const dbExistedBeforeOpen =
    config.dbPath !== ":memory:" && fs.existsSync(config.dbPath);

  const sqlite = openSqliteDatabase(config.dbPath);
  try {
    const migrationResult = await runMigrationsWithBackup({
      db: sqlite.db,
      drizzleDb: sqlite.drizzleDb,
      dbPath: config.dbPath,
      backupsDir: config.backupsDir,
      dbExistedBeforeOpen,
    });

    if (migrationResult.applied) {
      logger.info(
        {
          migrationsFolder: migrationResult.migrationsFolder,
          backupPath: migrationResult.backupPath,
        },
        "applied sqlite migrations"
      );
    }

    const systemMeta = createSystemMetaRepository(sqlite.drizzleDb);
    const projects = createProjectRepository(sqlite.drizzleDb);
    const threads = createThreadRepository(sqlite.drizzleDb);
    const turns = createTurnRepository(sqlite.drizzleDb);
    const events = createEventRepository(sqlite.drizzleDb);
    const approvals = createApprovalRepository(sqlite.drizzleDb);

    return {
      sqlite,
      systemMeta,
      projects,
      threads,
      turns,
      events,
      approvals,
      migrationResult,
      close: sqlite.close,
    };
  } catch (error) {
    sqlite.close();
    throw error;
  }
};
