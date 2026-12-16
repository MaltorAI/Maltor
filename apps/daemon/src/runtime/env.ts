import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import type { DaemonInstanceId } from "@maltor/contract";
import { DaemonInstanceIdSchema } from "@maltor/contract";

import { generateSessionToken } from "#infrastructure/auth/token";

export type DaemonEnvMode = "development" | "production" | "test";

export type DaemonLogLevel =
  | "fatal"
  | "error"
  | "warn"
  | "info"
  | "debug"
  | "trace"
  | "silent";

export type WebServeOption = string | true | undefined;

export interface DaemonConfigInput {
  mode?: DaemonEnvMode;
  host?: string;
  port?: number;
  dataDir?: string;
  dbPath?: string;
  logLevel?: DaemonLogLevel;
  sessionToken?: string;
  version?: string;
  web?: WebServeOption;
  extraAllowedHosts?: readonly string[];
  extraAllowedOrigins?: readonly string[];
  wsAuthTimeoutMs?: number;
  wsRingCapacity?: number;
  wsPtyCoalesceMs?: number;
  hostStatusIntervalMs?: number;
  logToFile?: boolean;
}

export interface ResolvedDaemonConfig {
  mode: DaemonEnvMode;
  host: string;
  port: number;
  dataDir: string;
  dbPath: string;
  logLevel: DaemonLogLevel;
  backupsDir: string;
  daemonInstanceId: DaemonInstanceId;
  sessionToken: string;
  version: string;
  web: WebServeOption;
  extraAllowedHosts: readonly string[];
  extraAllowedOrigins: readonly string[];
  wsAuthTimeoutMs: number;
  wsRingCapacity: number;
  wsPtyCoalesceMs: number;
  hostStatusIntervalMs: number;
  logToFile: boolean;
}

export interface RuntimeMetadata {
  baseUrl: string;
  host: string;
  port: number;
  token: string;
  daemonInstanceId: DaemonInstanceId;
  pid: number;
  startedAt: string;
}

const DEFAULT_DEV_PORT = 14_310;
const DEFAULT_PROD_PORT = 4310;
const DEFAULT_DEV_ALLOWED_ORIGINS = [
  "http://localhost:5173",
  "http://127.0.0.1:5173",
] as const;
const DEFAULT_WS_AUTH_TIMEOUT_MS = 5000;
const DEFAULT_WS_RING_CAPACITY = 512;
const DEFAULT_WS_PTY_COALESCE_MS = 32;
const DEFAULT_HOST_STATUS_INTERVAL_MS = 5000;

const parseEnvOriginList = (raw: string | undefined): string[] => {
  if (raw === undefined || raw.trim().length === 0) {
    return [];
  }
  return raw
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
};

const resolveExtraAllowedOrigins = (
  mode: DaemonEnvMode,
  explicit?: readonly string[],
  env: NodeJS.ProcessEnv = process.env
): readonly string[] => {
  const merged = new Set<string>();
  if (mode === "development") {
    for (const origin of DEFAULT_DEV_ALLOWED_ORIGINS) {
      merged.add(origin);
    }
  }
  if (mode !== "test") {
    for (const origin of parseEnvOriginList(env.MALTOR_ALLOWED_ORIGINS)) {
      merged.add(origin);
    }
  }
  if (explicit !== undefined) {
    for (const origin of explicit) {
      const trimmed = origin.trim();
      if (trimmed.length > 0) {
        merged.add(trimmed);
      }
    }
  }
  return [...merged];
};

export const resolveProdAppDataDir = (
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env
): string => {
  if (platform === "darwin") {
    return path.join(os.homedir(), "Library", "Application Support", "Maltor");
  }
  if (platform === "win32") {
    const localAppData =
      env.LOCALAPPDATA ?? path.join(os.homedir(), "AppData", "Local");
    return path.join(localAppData, "Maltor");
  }
  const xdgDataHome =
    env.XDG_DATA_HOME ?? path.join(os.homedir(), ".local", "share");
  return path.join(xdgDataHome, "maltor");
};

const detectMode = (explicit?: DaemonEnvMode): DaemonEnvMode => {
  if (explicit !== undefined) {
    return explicit;
  }
  const raw = process.env.MALTOR_ENV ?? process.env.NODE_ENV;
  if (raw === "production" || raw === "test" || raw === "development") {
    return raw;
  }
  return "development";
};

const isDaemonLogLevel = (value: string): value is DaemonLogLevel =>
  value === "fatal" ||
  value === "error" ||
  value === "warn" ||
  value === "info" ||
  value === "debug" ||
  value === "trace" ||
  value === "silent";

const readNonEmptyEnv = (
  env: NodeJS.ProcessEnv,
  key: string
): string | undefined => {
  const raw = env[key]?.trim();
  return raw !== undefined && raw.length > 0 ? raw : undefined;
};

const expandHomePath = (rawPath: string): string => {
  if (rawPath === "~") {
    return os.homedir();
  }
  if (rawPath.startsWith("~/") || rawPath.startsWith("~\\")) {
    return path.join(os.homedir(), rawPath.slice(2));
  }
  return rawPath;
};

const parseEnvPort = (raw: string | undefined): number | undefined => {
  if (raw === undefined) {
    return undefined;
  }
  if (!/^\d+$/u.test(raw)) {
    throw new Error(
      `Invalid MALTOR_PORT value "${raw}". Expected an integer between 0 and 65535.`
    );
  }
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < 0 || parsed > 65_535) {
    throw new Error(
      `Invalid MALTOR_PORT value "${raw}". Expected an integer between 0 and 65535.`
    );
  }
  return parsed;
};

const parseEnvLogLevel = (
  raw: string | undefined
): DaemonLogLevel | undefined => {
  if (raw === undefined) {
    return undefined;
  }
  const normalized = raw.toLowerCase();
  if (!isDaemonLogLevel(normalized)) {
    throw new Error(
      `Invalid MALTOR_LOG_LEVEL value "${raw}". Expected one of: fatal, error, warn, info, debug, trace, silent.`
    );
  }
  return normalized;
};

const resolveDefaultPort = (mode: DaemonEnvMode): number => {
  if (mode === "test") {
    return 0;
  }
  if (mode === "production") {
    return DEFAULT_PROD_PORT;
  }
  return DEFAULT_DEV_PORT;
};

const resolveDataDir = (
  mode: DaemonEnvMode,
  inputDataDir: string | undefined,
  envDataDir: string | undefined
): string => {
  if (inputDataDir !== undefined && inputDataDir.trim().length > 0) {
    return path.resolve(expandHomePath(inputDataDir.trim()));
  }
  if (envDataDir !== undefined) {
    return path.resolve(expandHomePath(envDataDir));
  }
  if (mode === "test") {
    return fs.mkdtempSync(path.join(os.tmpdir(), "maltor-test-"));
  }
  if (mode === "production") {
    return resolveProdAppDataDir();
  }
  return path.join(os.homedir(), ".maltor-dev");
};

const resolveDbPath = (
  dataDir: string,
  inputDbPath: string | undefined,
  envDbPath: string | undefined
): string => {
  if (inputDbPath !== undefined && inputDbPath.trim().length > 0) {
    return path.resolve(expandHomePath(inputDbPath.trim()));
  }
  if (envDbPath !== undefined) {
    return path.resolve(expandHomePath(envDbPath));
  }
  return path.join(dataDir, "maltor.sqlite");
};

interface AmbientEnvOverrides {
  host: string | undefined;
  port: number | undefined;
  dataDir: string | undefined;
  dbPath: string | undefined;
  logLevel: DaemonLogLevel | undefined;
}

const readAmbientEnvOverrides = (
  mode: DaemonEnvMode,
  env: NodeJS.ProcessEnv = process.env
): AmbientEnvOverrides => {
  if (mode === "test") {
    return {
      host: undefined,
      port: undefined,
      dataDir: undefined,
      dbPath: undefined,
      logLevel: undefined,
    };
  }
  return {
    host: readNonEmptyEnv(env, "MALTOR_HOST"),
    port: parseEnvPort(readNonEmptyEnv(env, "MALTOR_PORT")),
    dataDir: readNonEmptyEnv(env, "MALTOR_DATA_DIR"),
    dbPath: readNonEmptyEnv(env, "MALTOR_DB_PATH"),
    logLevel: parseEnvLogLevel(readNonEmptyEnv(env, "MALTOR_LOG_LEVEL")),
  };
};

export const resolveDaemonConfig = (
  input: DaemonConfigInput = {}
): ResolvedDaemonConfig => {
  const mode = detectMode(input.mode);
  const ambient = readAmbientEnvOverrides(mode);

  const host = input.host ?? ambient.host ?? "127.0.0.1";
  const port = input.port ?? ambient.port ?? resolveDefaultPort(mode);
  const dataDir = resolveDataDir(mode, input.dataDir, ambient.dataDir);
  const dbPath = resolveDbPath(dataDir, input.dbPath, ambient.dbPath);
  const defaultLogLevel: DaemonLogLevel = mode === "test" ? "silent" : "info";
  const logLevel = input.logLevel ?? ambient.logLevel ?? defaultLogLevel;

  const daemonInstanceId = DaemonInstanceIdSchema.parse(crypto.randomUUID());
  const sessionToken =
    input.sessionToken ??
    (mode === "test"
      ? undefined
      : readNonEmptyEnv(process.env, "MALTOR_SESSION_TOKEN")) ??
    generateSessionToken();

  return {
    mode,
    host,
    port,
    dataDir,
    dbPath,
    logLevel,
    backupsDir: path.join(dataDir, "backups"),
    daemonInstanceId,
    sessionToken,
    version: input.version ?? "0.0.0",
    web: input.web,
    extraAllowedHosts: input.extraAllowedHosts ?? [],
    extraAllowedOrigins: resolveExtraAllowedOrigins(
      mode,
      input.extraAllowedOrigins
    ),
    wsAuthTimeoutMs: input.wsAuthTimeoutMs ?? DEFAULT_WS_AUTH_TIMEOUT_MS,
    wsRingCapacity: input.wsRingCapacity ?? DEFAULT_WS_RING_CAPACITY,
    wsPtyCoalesceMs: input.wsPtyCoalesceMs ?? DEFAULT_WS_PTY_COALESCE_MS,
    hostStatusIntervalMs:
      input.hostStatusIntervalMs ?? DEFAULT_HOST_STATUS_INTERVAL_MS,
    logToFile: input.logToFile ?? mode !== "test",
  };
};

export const getRuntimeMetadataPath = (dataDir: string): string =>
  path.join(dataDir, "runtime.json");

export const writeRuntimeMetadata = (
  dataDir: string,
  metadata: RuntimeMetadata
): string => {
  fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const targetPath = getRuntimeMetadataPath(dataDir);
  const tempPath = path.join(
    dataDir,
    `.runtime.${process.pid}.${crypto.randomUUID().slice(0, 8)}.tmp`
  );
  const serialized = `${JSON.stringify(metadata, null, 2)}\n`;

  const fd = fs.openSync(tempPath, "wx", 0o600);
  try {
    fs.writeSync(fd, serialized, 0, "utf-8");
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }

  try {
    fs.chmodSync(tempPath, 0o600);
  } catch {
    // chmod may be a no-op on Windows.
  }

  try {
    fs.renameSync(tempPath, targetPath);
  } catch (error) {
    try {
      fs.unlinkSync(tempPath);
    } catch {
      // Ignore cleanup failure when rename failed.
    }
    throw error;
  }
  return targetPath;
};

export const removeOwnedRuntimeMetadata = (
  dataDir: string,
  daemonInstanceId: DaemonInstanceId
): boolean => {
  const targetPath = getRuntimeMetadataPath(dataDir);
  try {
    const raw = fs.readFileSync(targetPath, "utf-8");
    const parsed: unknown = JSON.parse(raw);
    if (
      typeof parsed !== "object" ||
      parsed === null ||
      !("daemonInstanceId" in parsed) ||
      parsed.daemonInstanceId !== daemonInstanceId
    ) {
      return false;
    }
    fs.unlinkSync(targetPath);
    return true;
  } catch {
    return false;
  }
};
