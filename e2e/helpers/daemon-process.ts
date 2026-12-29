import type { ChildProcess } from "node:child_process";
import { execFileSync, spawn } from "node:child_process";
import crypto from "node:crypto";
import { once } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import { assertRustBinariesFreshForSkip } from "../../scripts/rust-binary-freshness.mjs";

export const REPO_ROOT = path.resolve(import.meta.dirname, "..", "..");
export const MALTORD_BIN_PATH = path.join(
  REPO_ROOT,
  "target",
  "debug",
  process.platform === "win32" ? "maltord.exe" : "maltord"
);
export const WEB_DIST_DIR = path.join(REPO_ROOT, "apps", "web", "dist");
export const DESKTOP_MAIN_PATH = path.join(
  REPO_ROOT,
  "apps",
  "desktop",
  "out",
  "main",
  "index.mjs"
);

const DEFAULT_STARTUP_TIMEOUT_MS = 20_000;
const DEFAULT_STOP_TIMEOUT_MS = 5000;
const DEFAULT_KILL_TIMEOUT_MS = 3000;
const POLL_INTERVAL_MS = 50;
const MAX_OUTPUT_TAIL_BYTES = 8192;

export interface SpawnDaemonOptions {
  port?: number;
  dataDir?: string;
  token?: string;
  webDir?: string;
  allowedOrigins?: readonly string[];
  mode?: "development" | "production" | "test";
  startupTimeoutMs?: number;
}

export interface DaemonProcessHandle {
  readonly pid: number;
  readonly host: string;
  readonly port: number;
  readonly baseUrl: string;
  readonly token: string;
  readonly daemonInstanceId: string;
  readonly dataDir: string;
  stop: (options?: { cleanupDataDir?: boolean }) => Promise<void>;
  kill: (options?: { cleanupDataDir?: boolean }) => Promise<void>;
  cleanupDataDir: () => Promise<void>;
}

export interface DaemonLockMetadata {
  readonly pid: number;
  readonly daemonInstanceId: string;
}

export interface RuntimeMetadata {
  readonly baseUrl: string;
  readonly host: string;
  readonly port: number;
  readonly token: string;
  readonly daemonInstanceId: string;
  readonly pid: number;
}

const getErrnoCode = (error: unknown): string | undefined => {
  if (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    typeof error.code === "string"
  ) {
    return error.code;
  }
  return undefined;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const appendBoundedTail = (current: string, chunk: string): string => {
  const combined = `${current}${chunk}`;
  if (combined.length <= MAX_OUTPUT_TAIL_BYTES) {
    return combined;
  }
  return combined.slice(combined.length - MAX_OUTPUT_TAIL_BYTES);
};

export const isPidAlive = (pid: number): boolean => {
  if (!Number.isInteger(pid) || pid <= 0) {
    return false;
  }
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // Treat ONLY ESRCH as definitively dead; EPERM means process still exists.
    return getErrnoCode(error) !== "ESRCH";
  }
};

export const waitForPidDead = async (
  pid: number,
  timeoutMs = 10_000
): Promise<boolean> => {
  const deadline = Date.now() + timeoutMs;

  const poll = async (): Promise<boolean> => {
    if (!isPidAlive(pid)) {
      return true;
    }
    const remaining = deadline - Date.now();
    if (remaining <= 0) {
      return !isPidAlive(pid);
    }
    await delay(Math.min(POLL_INTERVAL_MS, remaining));
    return await poll();
  };

  return await poll();
};

export const removeDirWithRetry = async (
  dirPath: string,
  attempts = 10
): Promise<void> => {
  const attemptRemove = async (remaining: number): Promise<void> => {
    try {
      await fs.promises.rm(dirPath, { recursive: true, force: true });
    } catch (error) {
      if (remaining <= 1) {
        throw error;
      }
      await delay(100);
      await attemptRemove(remaining - 1);
    }
  };

  await attemptRemove(attempts);
};

export const readDaemonLock = (lockPath: string): DaemonLockMetadata => {
  const raw = fs.readFileSync(lockPath, "utf-8");
  const parsed: unknown = JSON.parse(raw);
  if (
    !isRecord(parsed) ||
    typeof parsed.pid !== "number" ||
    typeof parsed.daemonInstanceId !== "string"
  ) {
    throw new Error(`Invalid maltord.lock payload at ${lockPath}`);
  }
  return {
    pid: parsed.pid,
    daemonInstanceId: parsed.daemonInstanceId,
  };
};

export const readRuntimeMetadata = (runtimePath: string): RuntimeMetadata => {
  const raw = fs.readFileSync(runtimePath, "utf-8");
  const parsed: unknown = JSON.parse(raw);
  if (
    !isRecord(parsed) ||
    typeof parsed.baseUrl !== "string" ||
    typeof parsed.host !== "string" ||
    typeof parsed.port !== "number" ||
    typeof parsed.token !== "string" ||
    typeof parsed.daemonInstanceId !== "string" ||
    typeof parsed.pid !== "number"
  ) {
    throw new Error(`Invalid runtime.json payload at ${runtimePath}`);
  }
  return {
    baseUrl: parsed.baseUrl,
    host: parsed.host,
    port: parsed.port,
    token: parsed.token,
    daemonInstanceId: parsed.daemonInstanceId,
    pid: parsed.pid,
  };
};

const parseRuntimeFile = (
  filePath: string,
  expectedPid: number
): RuntimeMetadata | null => {
  try {
    const parsed = readRuntimeMetadata(filePath);
    if (parsed.pid !== expectedPid || parsed.port <= 0) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
};

let didEnsureMaltordBuild = false;

export const ensureMaltordBinary = (): void => {
  if (didEnsureMaltordBuild && fs.existsSync(MALTORD_BIN_PATH)) {
    return;
  }
  if (process.env.MALTOR_SKIP_CARGO_BUILD === "1") {
    assertRustBinariesFreshForSkip({
      repoRoot: REPO_ROOT,
      binaries: [MALTORD_BIN_PATH],
    });
    didEnsureMaltordBuild = true;
    return;
  }
  try {
    execFileSync(
      "cargo",
      ["build", "--quiet", "-p", "maltord", "--bin", "maltord"],
      {
        cwd: REPO_ROOT,
        stdio: "pipe",
      }
    );
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(
      `Failed to build Rust maltord binary at ${MALTORD_BIN_PATH}: ${detail}`,
      { cause: error }
    );
  }
  if (!fs.existsSync(MALTORD_BIN_PATH)) {
    throw new Error(
      `Rust maltord binary not found at ${MALTORD_BIN_PATH} after cargo build.`
    );
  }
  didEnsureMaltordBuild = true;
};

const waitForChildExit = async (
  child: ChildProcess,
  timeoutMs: number
): Promise<boolean> => {
  if (child.exitCode !== null || child.signalCode !== null) {
    return true;
  }
  const controller = new AbortController();
  try {
    const exited = once(child, "exit", { signal: controller.signal })
      .then(() => true)
      .catch(() => false);
    const timedOut = delay(timeoutMs, undefined, { signal: controller.signal })
      .then(() => false)
      .catch(() => false);
    return await Promise.race([exited, timedOut]);
  } finally {
    controller.abort();
  }
};

const pollReadyz = async (options: {
  baseUrl: string;
  deadline: number;
  hasExited: () => boolean;
}): Promise<void> => {
  const readyzUrl = new URL("/readyz", options.baseUrl).toString();

  const attempt = async (lastReason: string): Promise<void> => {
    if (options.hasExited()) {
      throw new Error(
        `maltord exited before ${readyzUrl} became healthy (last status: ${lastReason})`
      );
    }

    let nextReason = lastReason;
    try {
      const response = await fetch(readyzUrl, { method: "GET" });
      if (response.status === 200) {
        return;
      }
      nextReason = `HTTP ${response.status}`;
    } catch (error) {
      nextReason = error instanceof Error ? error.message : String(error);
    }

    const remaining = options.deadline - Date.now();
    if (remaining <= 0) {
      throw new Error(
        `Timed out waiting for ${readyzUrl} (last status: ${nextReason})`
      );
    }

    await delay(Math.min(POLL_INTERVAL_MS, remaining));
    await attempt(nextReason);
  };

  await attempt("no response received");
};

const terminateChildProcess = async (
  child: ChildProcess,
  pid: number,
  forceOnly: boolean
): Promise<void> => {
  if (child.exitCode === null && child.signalCode === null) {
    if (!forceOnly && process.platform !== "win32") {
      try {
        child.kill("SIGTERM");
      } catch {
        // Process may already have exited.
      }
      const exitedGracefully = await waitForChildExit(
        child,
        DEFAULT_STOP_TIMEOUT_MS
      );
      if (exitedGracefully) {
        await waitForPidDead(pid, DEFAULT_KILL_TIMEOUT_MS);
        return;
      }
    }

    try {
      child.kill(process.platform === "win32" ? undefined : "SIGKILL");
    } catch {
      // Process may already have exited.
    }
    await waitForChildExit(child, DEFAULT_KILL_TIMEOUT_MS);
  }

  const dead = await waitForPidDead(pid, DEFAULT_KILL_TIMEOUT_MS);
  if (!dead) {
    try {
      process.kill(pid, "SIGKILL");
    } catch {
      // Ignore ESRCH.
    }
    await waitForPidDead(pid, DEFAULT_KILL_TIMEOUT_MS);
  }
};

export const spawnDaemon = async (
  options: SpawnDaemonOptions = {}
): Promise<DaemonProcessHandle> => {
  ensureMaltordBinary();

  const mode = options.mode ?? "development";
  const requestedPort = options.port ?? 0;
  const token = options.token ?? crypto.randomBytes(24).toString("hex");
  const startupTimeoutMs =
    options.startupTimeoutMs ?? DEFAULT_STARTUP_TIMEOUT_MS;

  const ownsDataDir = options.dataDir === undefined;
  const dataDir =
    options.dataDir ??
    fs.mkdtempSync(path.join(os.tmpdir(), "maltor-e2e-daemon-"));
  fs.mkdirSync(dataDir, { recursive: true });

  const args: string[] = [
    "start",
    "--env",
    mode,
    "--host",
    "127.0.0.1",
    "--port",
    String(requestedPort),
    "--data-dir",
    dataDir,
  ];
  if (options.webDir !== undefined) {
    args.push("--web", options.webDir);
  }
  if (options.allowedOrigins !== undefined) {
    for (const origin of options.allowedOrigins) {
      args.push("--allowed-origin", origin);
    }
  }

  const env: NodeJS.ProcessEnv = {
    ...process.env,
    MALTOR_AUTH_TOKEN: token,
    MALTOR_FORCE_FILE_SECRETS: "1",
  };
  delete env.MALTOR_HOST;
  delete env.MALTOR_PORT;
  delete env.MALTOR_DATA_DIR;
  if (
    options.allowedOrigins !== undefined &&
    options.allowedOrigins.length > 0
  ) {
    env.MALTOR_ALLOWED_ORIGINS = options.allowedOrigins.join(",");
  } else {
    delete env.MALTOR_ALLOWED_ORIGINS;
  }

  const child = spawn(MALTORD_BIN_PATH, args, {
    cwd: REPO_ROOT,
    env,
    stdio: ["ignore", "pipe", "pipe"],
  });

  if (child.pid === undefined) {
    if (ownsDataDir) {
      await removeDirWithRetry(dataDir);
    }
    throw new Error("Failed to spawn maltord child process (missing PID)");
  }
  const childPid = child.pid;

  let stdoutTail = "";
  let stderrTail = "";
  let exited = false;
  let exitSummary = "";

  child.stdout.on("data", (chunk: Buffer | string) => {
    const text = typeof chunk === "string" ? chunk : chunk.toString("utf-8");
    stdoutTail = appendBoundedTail(stdoutTail, text);
  });

  child.stderr.on("data", (chunk: Buffer | string) => {
    const text = typeof chunk === "string" ? chunk : chunk.toString("utf-8");
    stderrTail = appendBoundedTail(stderrTail, text);
  });

  child.once("exit", (code, signal) => {
    exited = true;
    exitSummary = `code=${String(code)} signal=${String(signal)}`;
  });

  const runtimeFilePath = path.join(dataDir, "runtime.json");
  const deadline = Date.now() + startupTimeoutMs;

  const waitForMetadata = async (): Promise<{
    host: string;
    port: number;
    baseUrl: string;
    daemonInstanceId: string;
  }> => {
    if (exited) {
      throw new Error(
        `maltord exited early (${exitSummary}). stderr: ${stderrTail.trim()} stdout: ${stdoutTail.trim()}`
      );
    }

    const fromRuntime = parseRuntimeFile(runtimeFilePath, childPid);
    if (fromRuntime !== null) {
      return {
        host: fromRuntime.host,
        port: fromRuntime.port,
        baseUrl: fromRuntime.baseUrl,
        daemonInstanceId: fromRuntime.daemonInstanceId,
      };
    }

    const remaining = deadline - Date.now();
    if (remaining <= 0) {
      throw new Error(
        `Timed out after ${startupTimeoutMs}ms waiting for maltord runtime.json. stderr: ${stderrTail.trim()} stdout: ${stdoutTail.trim()}`
      );
    }

    await delay(Math.min(POLL_INTERVAL_MS, remaining));
    return await waitForMetadata();
  };

  let resolved: {
    host: string;
    port: number;
    baseUrl: string;
    daemonInstanceId: string;
  };
  try {
    resolved = await waitForMetadata();
    await pollReadyz({
      baseUrl: resolved.baseUrl,
      deadline,
      hasExited: () => exited,
    });
  } catch (error) {
    await terminateChildProcess(child, childPid, true);
    if (ownsDataDir) {
      await removeDirWithRetry(dataDir);
    }
    throw error;
  }

  let dataDirCleaned = false;
  const cleanupDataDir = async (): Promise<void> => {
    if (dataDirCleaned) {
      return;
    }
    dataDirCleaned = true;
    await removeDirWithRetry(dataDir);
  };

  return {
    pid: childPid,
    host: resolved.host,
    port: resolved.port,
    baseUrl: resolved.baseUrl,
    token,
    daemonInstanceId: resolved.daemonInstanceId,
    dataDir,
    stop: async (stopOptions) => {
      await terminateChildProcess(child, childPid, false);
      if (stopOptions?.cleanupDataDir ?? ownsDataDir) {
        await cleanupDataDir();
      }
    },
    kill: async (killOptions) => {
      await terminateChildProcess(child, childPid, true);
      if (killOptions?.cleanupDataDir === true) {
        await cleanupDataDir();
      }
    },
    cleanupDataDir,
  };
};
