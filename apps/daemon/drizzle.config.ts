import os from "node:os";
import path from "node:path";

import { defineConfig } from "drizzle-kit";

const expandHome = (value: string): string =>
  value.replace(/^~(?=[\\/]|$)/u, os.homedir());

const rawDataDir = process.env.MALTOR_DATA_DIR?.trim();
const dataDir =
  rawDataDir !== undefined && rawDataDir.length > 0
    ? expandHome(rawDataDir)
    : path.join(os.homedir(), ".maltor-dev");
const rawDbPath = process.env.MALTOR_DB_PATH?.trim();
const dbPath =
  rawDbPath !== undefined && rawDbPath.length > 0
    ? expandHome(rawDbPath)
    : path.join(dataDir, "maltor.sqlite");

export default defineConfig({
  dialect: "sqlite",
  schema: "./src/infrastructure/sqlite/schema.ts",
  out: "./drizzle",
  dbCredentials: {
    url: path.resolve(dbPath),
  },
});
