import fs from "node:fs";
import path from "node:path";
import { backup, DatabaseSync } from "node:sqlite";

import type { DomainErrorEnvelope } from "@maltor/contract";
import { eq } from "drizzle-orm";
import type { NodeSQLiteDatabase } from "drizzle-orm/node-sqlite";
import { drizzle } from "drizzle-orm/node-sqlite";

import { mapSqliteError } from "./errors";
import type { SystemMetaRow } from "./schema";
import { systemMeta } from "./schema";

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
  get: (key: string): SystemMetaRow | undefined => {
    try {
      const rows = drizzleDb
        .select()
        .from(systemMeta)
        .where(eq(systemMeta.key, key))
        .all();
      return rows[0];
    } catch (error) {
      throw new SqliteDomainError(mapSqliteError(error), error);
    }
  },
  set: (
    key: string,
    value: string,
    updatedAt = new Date().toISOString()
  ): void => {
    try {
      drizzleDb
        .insert(systemMeta)
        .values({ key, value, updatedAt })
        .onConflictDoUpdate({
          target: systemMeta.key,
          set: { value, updatedAt },
        })
        .run();
    } catch (error) {
      throw new SqliteDomainError(mapSqliteError(error), error);
    }
  },
  getAll: (): SystemMetaRow[] => {
    try {
      return drizzleDb.select().from(systemMeta).all();
    } catch (error) {
      throw new SqliteDomainError(mapSqliteError(error), error);
    }
  },
});
