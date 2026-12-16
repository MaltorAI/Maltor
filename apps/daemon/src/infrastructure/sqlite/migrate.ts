import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";

import { readMigrationFiles } from "drizzle-orm/migrator";
import type { NodeSQLiteDatabase } from "drizzle-orm/node-sqlite";
import { migrate } from "drizzle-orm/node-sqlite/migrator";

import { backupDatabase } from "./client";

const MODULE_DIR = import.meta.dirname;

const MIGRATION_CANDIDATE_PATHS = [
  path.resolve(MODULE_DIR, "drizzle"),
  path.resolve(MODULE_DIR, "../drizzle"),
  path.resolve(MODULE_DIR, "../../drizzle"),
  path.resolve(MODULE_DIR, "../../../drizzle"),
  path.resolve(MODULE_DIR, "../../../../drizzle"),
];

export const resolveMigrationsFolder = (explicitFolder?: string): string => {
  if (explicitFolder !== undefined && explicitFolder.length > 0) {
    return explicitFolder;
  }
  for (const candidate of MIGRATION_CANDIDATE_PATHS) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isDirectory()) {
      return candidate;
    }
  }
  throw new Error(
    `Unable to locate Drizzle migrations folder relative to ${MODULE_DIR}`
  );
};

const getAppliedMigrationNames = (db: DatabaseSync): Set<string> | null => {
  const columns = db
    .prepare("PRAGMA table_info(__drizzle_migrations)")
    .all() as { name?: string }[];

  if (columns.length === 0 || !columns.some((col) => col.name === "name")) {
    return null;
  }

  const rows = db.prepare("SELECT name FROM __drizzle_migrations").all() as {
    name?: unknown;
  }[];

  const appliedNames = new Set<string>();
  for (const row of rows) {
    if (typeof row.name === "string" && row.name.length > 0) {
      appliedNames.add(row.name);
    }
  }
  return appliedNames;
};

export const hasPendingMigrations = (
  db: DatabaseSync,
  migrationsFolder: string
): boolean => {
  const migrations = readMigrationFiles({ migrationsFolder });
  if (migrations.length === 0) {
    return false;
  }

  const appliedNames = getAppliedMigrationNames(db);
  if (appliedNames === null) {
    return true;
  }

  return migrations.some(
    (migration) => !migration.name || !appliedNames.has(migration.name)
  );
};

export interface RunMigrationsOptions {
  db: DatabaseSync;
  drizzleDb: NodeSQLiteDatabase;
  dbPath: string;
  backupsDir: string;
  migrationsFolder?: string;
  dbExistedBeforeOpen: boolean;
}

export interface RunMigrationsResult {
  migrationsFolder: string;
  applied: boolean;
  backupPath?: string;
}

export const runMigrationsWithBackup = async (
  options: RunMigrationsOptions
): Promise<RunMigrationsResult> => {
  const migrationsFolder = resolveMigrationsFolder(options.migrationsFolder);
  const pending = hasPendingMigrations(options.db, migrationsFolder);

  if (!pending) {
    return {
      migrationsFolder,
      applied: false,
    };
  }

  let backupPath: string | undefined;
  if (
    options.dbExistedBeforeOpen &&
    options.dbPath !== ":memory:" &&
    fs.existsSync(options.dbPath)
  ) {
    const stamp = new Date().toISOString().replaceAll(/[:.]/gu, "-");
    const unique = crypto.randomUUID().slice(0, 8);
    backupPath = path.join(
      options.backupsDir,
      `maltor-pre-migrate-${stamp}-${unique}.sqlite`
    );
    await backupDatabase(options.db, backupPath);
  }

  migrate(options.drizzleDb, { migrationsFolder });

  return backupPath === undefined
    ? {
        migrationsFolder,
        applied: true,
      }
    : {
        migrationsFolder,
        applied: true,
        backupPath,
      };
};
