import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseEnv } from "node:util";

const daemonRoot = path.resolve(import.meta.dirname, "..");
const repoRoot = path.resolve(daemonRoot, "..", "..");
const daemonBinDir = path.join(daemonRoot, "node_modules", ".bin");

/**
 * @param {string} rawPath Filesystem path that may start with `~`.
 * @returns {string} Expanded path.
 */
const expandHomePath = (rawPath) =>
  rawPath.replace(/^~(?=[\\/]|$)/u, os.homedir());

/**
 * Loads `.env` then `.env.local` from the repository root without overwriting
 * keys already set in `baseEnv`.
 *
 * @param {NodeJS.ProcessEnv} baseEnv Base process environment.
 * @returns {NodeJS.ProcessEnv} Merged environment.
 */
const loadRepoEnv = (baseEnv) => {
  /** @type {NodeJS.ProcessEnv} */
  const merged = { ...baseEnv };
  const preExistingKeys = new Set(
    Object.keys(baseEnv).filter((key) => baseEnv[key] !== undefined)
  );

  for (const filename of [".env", ".env.local"]) {
    const filePath = path.join(repoRoot, filename);
    if (!fs.existsSync(filePath)) {
      continue;
    }
    const parsed = parseEnv(fs.readFileSync(filePath, "utf-8"));
    for (const [key, value] of Object.entries(parsed)) {
      if (!preExistingKeys.has(key) && value !== undefined) {
        merged[key] = value;
      }
    }
  }

  return merged;
};

/**
 * @param {NodeJS.ProcessEnv} baseEnv Base process environment.
 * @param {string} binDir Local bin directory to prepend to PATH.
 * @returns {NodeJS.ProcessEnv} Updated process environment.
 */
const withPrependedBinPath = (baseEnv, binDir) => {
  const pathKey =
    Object.keys(baseEnv).find((key) => key.toLowerCase() === "path") ?? "PATH";
  const existingPath = baseEnv[pathKey];
  return {
    ...baseEnv,
    [pathKey]:
      existingPath !== undefined && existingPath.length > 0
        ? `${binDir}${path.delimiter}${existingPath}`
        : binDir,
  };
};

/**
 * Resolves the SQLite database file path using the same precedence as
 * `apps/daemon/drizzle.config.ts`.
 *
 * @param {NodeJS.ProcessEnv} env Process environment.
 * @returns {string} Absolute SQLite database path.
 */
const resolveStudioDbPath = (env) => {
  const rawDbPath = env.MALTOR_DB_PATH?.trim();
  if (rawDbPath !== undefined && rawDbPath.length > 0) {
    return path.resolve(expandHomePath(rawDbPath));
  }

  const rawDataDir = env.MALTOR_DATA_DIR?.trim();
  const dataDir =
    rawDataDir !== undefined && rawDataDir.length > 0
      ? path.resolve(expandHomePath(rawDataDir))
      : path.join(os.homedir(), ".maltor-dev");

  return path.join(dataDir, "maltor.sqlite");
};

/**
 * Verifies the target SQLite file exists before launching Drizzle Studio.
 *
 * @param {string} dbPath Target SQLite database file path.
 */
export const assertStudioDatabaseExists = (dbPath) => {
  if (!fs.existsSync(dbPath)) {
    throw new Error(
      `Database not found at ${dbPath}. Start maltord once ("pnpm dev" or "pnpm dev:daemon") to initialize and migrate it, or set MALTOR_DB_PATH.`
    );
  }
  const stats = fs.statSync(dbPath);
  if (!stats.isFile()) {
    throw new Error(
      `Expected a SQLite file at ${dbPath}, but found a non-file entry. Set MALTOR_DB_PATH to a valid database file.`
    );
  }
};

/**
 * @param {string} rawStdout Raw stdout captured from drizzle-kit.
 * @returns {unknown} Parsed JSON payload.
 */
const parseExplainJson = (rawStdout) => {
  const trimmed = rawStdout.trim();
  if (trimmed.length === 0) {
    throw new Error(
      "drizzle-kit generate --explain --output json produced empty output; could not parse JSON."
    );
  }

  try {
    return JSON.parse(trimmed);
  } catch {
    // drizzle-kit may emit leading config log lines before the JSON payload.
  }

  const lines = trimmed.split(/\r?\n/u);
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const candidate = lines[i]?.trim();
    if (
      candidate !== undefined &&
      candidate.startsWith("{") &&
      candidate.endsWith("}")
    ) {
      try {
        return JSON.parse(candidate);
      } catch {
        // Continue scanning earlier lines.
      }
    }
  }

  throw new Error(
    "Could not parse JSON output from drizzle-kit generate --explain --output json."
  );
};

/**
 * Verifies that `drizzle-kit generate --explain --output json` reports no schema drift.
 *
 * @param {string} rawStdout Raw stdout emitted by drizzle-kit.
 */
export const assertNoSchemaDrift = (rawStdout) => {
  const parsed = parseExplainJson(rawStdout);
  if (
    typeof parsed !== "object" ||
    parsed === null ||
    !("status" in parsed) ||
    typeof parsed.status !== "string"
  ) {
    throw new Error(
      "Invalid JSON payload from drizzle-kit generate --explain --output json: missing string status."
    );
  }

  if (parsed.status === "no_changes") {
    return;
  }

  const sqlCount =
    "sql" in parsed && Array.isArray(parsed.sql)
      ? parsed.sql.length
      : undefined;
  const sqlDetail =
    sqlCount === undefined
      ? ""
      : `, ${String(sqlCount)} planned SQL statement(s)`;

  throw new Error(
    `Schema drift detected between apps/daemon/src/infrastructure/sqlite/schema.ts and apps/daemon/drizzle (status: ${parsed.status}${sqlDetail}). Run "pnpm db:generate" to create a migration.`
  );
};

/**
 * @param {NodeJS.ProcessEnv} env Process environment.
 * @returns {number} Child exit code.
 */
const runDrizzleCheck = (env) => {
  const result = spawnSync("drizzle-kit", ["check"], {
    cwd: daemonRoot,
    env,
    shell: process.platform === "win32",
    stdio: "inherit",
  });
  if (result.error !== undefined) {
    throw result.error;
  }
  return result.status ?? 1;
};

/**
 * @param {NodeJS.ProcessEnv} env Process environment.
 * @returns {{ status: number; stdout: string }} Exit status and captured stdout.
 */
const runDrizzleExplain = (env) => {
  const result = spawnSync(
    "drizzle-kit",
    ["generate", "--explain", "--output", "json"],
    {
      cwd: daemonRoot,
      env,
      encoding: "utf-8",
      shell: process.platform === "win32",
      stdio: ["ignore", "pipe", "pipe"],
    }
  );
  if (result.error !== undefined) {
    throw result.error;
  }
  if (result.status !== 0) {
    if (result.stdout.length > 0) {
      process.stderr.write(result.stdout);
    }
    if (result.stderr.length > 0) {
      process.stderr.write(result.stderr);
    }
    return { status: result.status ?? 1, stdout: "" };
  }
  return { status: 0, stdout: result.stdout };
};

/**
 * @param {NodeJS.ProcessEnv} env Process environment.
 */
const runCheckCommand = (env) => {
  const checkStatus = runDrizzleCheck(env);
  if (checkStatus !== 0) {
    process.exitCode = checkStatus;
    return;
  }

  const explainResult = runDrizzleExplain(env);
  if (explainResult.status !== 0) {
    process.exitCode = explainResult.status;
    return;
  }

  assertNoSchemaDrift(explainResult.stdout);
  process.stdout.write("drizzle: migrations verified and schema in sync\n");
};

/**
 * @param {NodeJS.ProcessEnv} env Process environment.
 */
const runStudioCommand = (env) => {
  const dbPath = resolveStudioDbPath(env);
  assertStudioDatabaseExists(dbPath);

  const result = spawnSync("drizzle-kit", ["studio", "--host", "127.0.0.1"], {
    cwd: daemonRoot,
    env,
    shell: process.platform === "win32",
    stdio: "inherit",
  });
  if (result.error !== undefined) {
    throw result.error;
  }
  process.exitCode = result.status ?? 1;
};

const main = () => {
  const [subcommand] = process.argv.slice(2);
  const env = withPrependedBinPath(loadRepoEnv(process.env), daemonBinDir);

  if (subcommand === "check") {
    runCheckCommand(env);
    return;
  }
  if (subcommand === "studio") {
    runStudioCommand(env);
    return;
  }

  throw new Error(
    `Unknown db subcommand "${subcommand ?? ""}". Expected "check" or "studio".`
  );
};

const isDirectExecution =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === import.meta.filename;

if (isDirectExecution) {
  try {
    main();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`${message}\n`);
    process.exitCode = 1;
  }
}
