import crypto from "node:crypto";
import { on, once } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import {
  DaemonInstanceIdSchema,
  LocalDaemonCredentialsSchema,
} from "@maltor/contract";
import type { LocalDaemonCredentials } from "@maltor/contract/desktop-bridge";

import { APP_ORIGIN, redactSensitiveText } from "./security";

export type DesktopMode = "development" | "production";

export interface UtilityProcessForkOptions {
  env?: NodeJS.ProcessEnv;
  serviceName?: string;
  stdio?: "inherit" | "pipe" | "ignore";
}

export interface UtilityProcessLike {
  readonly pid?: number | undefined;
  readonly stderr: NodeJS.ReadableStream | null;
  readonly stdout: NodeJS.ReadableStream | null;
  postMessage: (message: unknown) => void;
  kill: () => boolean;
  onMessage: (listener: (message: unknown) => void) => () => void;
  onExit: (listener: (code: number) => void) => () => void;
}

export type ForkUtilityProcessFn = (
  modulePath: string,
  args: string[],
  options: UtilityProcessForkOptions
) => UtilityProcessLike;

export interface DaemonManagerLogger {
  info: (message: string, ...args: unknown[]) => void;
  warn: (message: string, ...args: unknown[]) => void;
  error: (message: string, ...args: unknown[]) => void;
}

export interface DaemonManagerOptions {
  mode: DesktopMode;
  env?: NodeJS.ProcessEnv;
  resourcesPath?: string;
  userDataPath?: string;
  devRuntimeFilePath?: string;
  allowedOrigins?: readonly string[];
  startupTimeoutMs?: number;
  readyzTimeoutMs?: number;
  readyzPollIntervalMs?: number;
  shutdownTimeoutMs?: number;
  forkProcess?: ForkUtilityProcessFn;
  fetchImpl?: typeof fetch;
  logger?: DaemonManagerLogger;
}

export interface DaemonManager {
  readonly mode: DesktopMode;
  start: () => Promise<LocalDaemonCredentials>;
  getCredentials: () => Promise<LocalDaemonCredentials>;
  stop: () => Promise<void>;
}

interface MaltordReadyPayload {
  baseUrl: string;
  host: string;
  port: number;
  daemonInstanceId?: string;
}

const DEFAULT_PROD_PORT = "4310";
const DEFAULT_STARTUP_TIMEOUT_MS = 15_000;
const DEFAULT_READYZ_TIMEOUT_MS = 5000;
const DEFAULT_READYZ_POLL_INTERVAL_MS = 50;
const DEFAULT_SHUTDOWN_TIMEOUT_MS = 5000;
const MAX_STDERR_TAIL_BYTES = 4096;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const parseReadyMessage = (value: unknown): MaltordReadyPayload | null => {
  if (!isRecord(value) || value.type !== "maltord:ready") {
    return null;
  }
  if (
    typeof value.baseUrl !== "string" ||
    typeof value.host !== "string" ||
    typeof value.port !== "number"
  ) {
    return null;
  }
  if (
    value.daemonInstanceId !== undefined &&
    typeof value.daemonInstanceId !== "string"
  ) {
    return null;
  }
  return {
    baseUrl: value.baseUrl,
    host: value.host,
    port: value.port,
    ...(value.daemonInstanceId === undefined
      ? {}
      : { daemonInstanceId: value.daemonInstanceId }),
  };
};

export const resolveDesktopMode = (options?: {
  isPackaged?: boolean;
  env?: NodeJS.ProcessEnv;
}): DesktopMode => {
  const env = options?.env ?? process.env;
  const override = env.MALTOR_DESKTOP_MODE?.trim().toLowerCase();
  if (override === "production") {
    return "production";
  }
  if (override === "development") {
    return "development";
  }
  return options?.isPackaged === true ? "production" : "development";
};

export const resolveDevRuntimeFilePath = (
  explicitPath?: string,
  env: NodeJS.ProcessEnv = process.env
): string => {
  if (explicitPath !== undefined && explicitPath.trim().length > 0) {
    return explicitPath;
  }
  const fromEnv = env.MALTOR_DEV_RUNTIME_FILE?.trim();
  if (fromEnv !== undefined && fromEnv.length > 0) {
    return fromEnv;
  }
  return path.join(os.homedir(), ".maltor-dev", "runtime.json");
};

const parseDevRuntimeContent = (
  rawText: string,
  runtimePath: string
): LocalDaemonCredentials => {
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawText);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(
      `Invalid JSON in dev daemon runtime file at ${runtimePath}: ${detail}`,
      { cause: error }
    );
  }
  return LocalDaemonCredentialsSchema.parse(parsedJson);
};

export const readDevRuntimeCredentials = (
  explicitPath?: string,
  env: NodeJS.ProcessEnv = process.env
): LocalDaemonCredentials => {
  const runtimePath = resolveDevRuntimeFilePath(explicitPath, env);
  let rawText: string;
  try {
    rawText = fs.readFileSync(runtimePath, "utf-8");
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(
      `Failed to read dev daemon runtime file at ${runtimePath}: ${detail}`,
      { cause: error }
    );
  }
  return parseDevRuntimeContent(rawText, runtimePath);
};

const readDevRuntimeCredentialsAsync = async (
  explicitPath?: string,
  env: NodeJS.ProcessEnv = process.env
): Promise<LocalDaemonCredentials> => {
  const runtimePath = resolveDevRuntimeFilePath(explicitPath, env);
  let rawText: string;
  try {
    rawText = await fs.promises.readFile(runtimePath, "utf-8");
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(
      `Failed to read dev daemon runtime file at ${runtimePath}: ${detail}`,
      { cause: error }
    );
  }
  return parseDevRuntimeContent(rawText, runtimePath);
};

type StartupOutcome =
  | { kind: "ready"; payload: MaltordReadyPayload }
  | { kind: "exit"; code: number }
  | { kind: "timeout" };

const waitForReadyMessage = async (
  child: UtilityProcessLike,
  signal: AbortSignal
): Promise<StartupOutcome> => {
  const bridge = new EventTarget();
  const queue: unknown[] = [];
  const offMessage = child.onMessage((message) => {
    queue.push(message);
    bridge.dispatchEvent(new Event("message"));
  });
  try {
    for await (const _event of on(bridge, "message", { signal })) {
      while (queue.length > 0) {
        const payload = parseReadyMessage(queue.shift());
        if (payload !== null) {
          return { kind: "ready", payload };
        }
      }
    }
  } catch {
    // Aborted by sibling race branch.
  } finally {
    offMessage();
  }
  return { kind: "timeout" };
};

const waitForChildExit = async (
  child: UtilityProcessLike,
  signal: AbortSignal
): Promise<StartupOutcome> => {
  const bridge = new EventTarget();
  let exitCode = -1;
  const offExit = child.onExit((code) => {
    exitCode = code;
    bridge.dispatchEvent(new Event("exit"));
  });
  try {
    await once(bridge, "exit", { signal });
    return { kind: "exit", code: exitCode };
  } catch {
    return { kind: "timeout" };
  } finally {
    offExit();
  }
};

const waitForTimeoutOutcome = async (
  ms: number,
  signal: AbortSignal
): Promise<StartupOutcome> => {
  try {
    await delay(ms, undefined, { signal });
  } catch {
    // Aborted cleanly.
  }
  return { kind: "timeout" };
};

const waitForExitWithTimeout = async (
  child: UtilityProcessLike,
  timeoutMs: number
): Promise<boolean> => {
  const controller = new AbortController();
  try {
    const outcome = await Promise.race([
      waitForChildExit(child, controller.signal),
      waitForTimeoutOutcome(timeoutMs, controller.signal),
    ]);
    return outcome.kind === "exit";
  } finally {
    controller.abort();
  }
};

const pollReadyz = async (options: {
  baseUrl: string;
  fetchImpl: typeof fetch;
  timeoutMs: number;
  pollIntervalMs: number;
  hasChildExited: () => boolean;
}): Promise<void> => {
  const readyzUrl = new URL("/readyz", options.baseUrl).toString();
  const deadline = Date.now() + options.timeoutMs;

  const attempt = async (lastReason: string): Promise<void> => {
    if (options.hasChildExited()) {
      throw new Error(
        `maltord exited before ${readyzUrl} reported healthy (last status: ${lastReason})`
      );
    }

    let nextReason = lastReason;
    try {
      const response = await options.fetchImpl(readyzUrl, { method: "GET" });
      if (response.status === 200) {
        return;
      }
      nextReason = `HTTP ${response.status}`;
    } catch (error) {
      nextReason = error instanceof Error ? error.message : String(error);
    }

    const remaining = deadline - Date.now();
    if (remaining <= 0) {
      throw new Error(
        `Timed out waiting for ${readyzUrl} to return HTTP 200 (last status: ${nextReason})`
      );
    }

    await delay(Math.min(options.pollIntervalMs, remaining));
    await attempt(nextReason);
  };

  await attempt("no response received");
};

const appendBoundedTail = (current: string, chunk: string): string => {
  const combined = `${current}${chunk}`;
  if (combined.length <= MAX_STDERR_TAIL_BYTES) {
    return combined;
  }
  return combined.slice(combined.length - MAX_STDERR_TAIL_BYTES);
};

const sendUtilityMessage = (
  child: UtilityProcessLike,
  message: unknown
): void => {
  const send = child.postMessage.bind(child);
  send(message);
};

export const createDaemonManager = (
  options: DaemonManagerOptions
): DaemonManager => {
  const env = options.env ?? process.env;
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const startupTimeoutMs =
    options.startupTimeoutMs ?? DEFAULT_STARTUP_TIMEOUT_MS;
  const readyzTimeoutMs = options.readyzTimeoutMs ?? DEFAULT_READYZ_TIMEOUT_MS;
  const readyzPollIntervalMs =
    options.readyzPollIntervalMs ?? DEFAULT_READYZ_POLL_INTERVAL_MS;
  const shutdownTimeoutMs =
    options.shutdownTimeoutMs ?? DEFAULT_SHUTDOWN_TIMEOUT_MS;
  const allowedOrigins = options.allowedOrigins ?? [APP_ORIGIN];

  let activeChild: UtilityProcessLike | null = null;
  let childExited = true;
  let cachedCredentials: LocalDaemonCredentials | null = null;
  let activeStopPromise: Promise<void> | null = null;

  const stopChildProcess = async (): Promise<void> => {
    const child = activeChild;
    if (child === null) {
      return;
    }

    if (childExited) {
      activeChild = null;
      cachedCredentials = null;
      return;
    }

    try {
      sendUtilityMessage(child, { type: "maltord:shutdown" });
    } catch (error) {
      options.logger?.warn("Failed to post maltord:shutdown message", error);
    }

    const exitedGracefully = await waitForExitWithTimeout(
      child,
      shutdownTimeoutMs
    );
    if (!exitedGracefully && !childExited) {
      options.logger?.warn(
        "maltord did not exit within graceful shutdown timeout; forcing kill()"
      );
      try {
        child.kill();
      } catch (error) {
        options.logger?.error("Failed to kill maltord utility process", error);
      }
      await waitForExitWithTimeout(child, 1000);
    }

    activeChild = null;
    cachedCredentials = null;
  };

  const stop = async (): Promise<void> => {
    if (options.mode === "development") {
      cachedCredentials = null;
      return;
    }
    if (activeStopPromise !== null) {
      await activeStopPromise;
      return;
    }
    const promise = stopChildProcess().finally(() => {
      activeStopPromise = null;
    });
    activeStopPromise = promise;
    await promise;
  };

  const startProductionDaemon = async (): Promise<LocalDaemonCredentials> => {
    if (cachedCredentials !== null && activeChild !== null && !childExited) {
      return cachedCredentials;
    }

    if (options.forkProcess === undefined) {
      throw new Error(
        "Production daemon startup requires a utilityProcess fork adapter"
      );
    }

    const daemonEntry =
      env.MALTOR_DAEMON_ENTRY ??
      path.join(
        options.resourcesPath ?? process.resourcesPath,
        "daemon",
        "dist",
        "cli.mjs"
      );

    const dataDir =
      env.MALTOR_DATA_DIR ??
      options.userDataPath ??
      path.join(os.homedir(), ".maltor");
    const port = env.MALTOR_DAEMON_PORT ?? DEFAULT_PROD_PORT;
    const token = crypto.randomBytes(32).toString("hex");
    const serializedAllowedOrigins = allowedOrigins.join(",");

    const child = options.forkProcess(
      daemonEntry,
      [
        "--env",
        "production",
        "--host",
        "127.0.0.1",
        "--port",
        port,
        "--data-dir",
        dataDir,
      ],
      {
        env: {
          ...env,
          MALTOR_SESSION_TOKEN: token,
          MALTOR_ALLOWED_ORIGINS: serializedAllowedOrigins,
        },
        serviceName: "maltord",
        stdio: "pipe",
      }
    );

    activeChild = child;
    childExited = false;

    let stderrTail = "";
    child.stderr?.on("data", (chunk: Buffer | string) => {
      const text = typeof chunk === "string" ? chunk : chunk.toString("utf-8");
      stderrTail = appendBoundedTail(stderrTail, redactSensitiveText(text));
    });

    const offExitTracker = child.onExit(() => {
      childExited = true;
      offExitTracker();
    });

    const controller = new AbortController();
    let outcome: StartupOutcome;
    try {
      outcome = await Promise.race([
        waitForReadyMessage(child, controller.signal),
        waitForChildExit(child, controller.signal),
        waitForTimeoutOutcome(startupTimeoutMs, controller.signal),
      ]);
    } finally {
      controller.abort();
    }

    if (outcome.kind !== "ready") {
      await stop();
      const stderrSuffix =
        stderrTail.trim().length > 0 ? ` stderr: ${stderrTail.trim()}` : "";
      if (outcome.kind === "exit") {
        throw new Error(
          `maltord exited early with code ${outcome.code} before signaling readiness.${stderrSuffix}`
        );
      }
      throw new Error(
        `Timed out after ${startupTimeoutMs}ms waiting for maltord:ready message.${stderrSuffix}`
      );
    }

    try {
      await pollReadyz({
        baseUrl: outcome.payload.baseUrl,
        fetchImpl,
        timeoutMs: readyzTimeoutMs,
        pollIntervalMs: readyzPollIntervalMs,
        hasChildExited: () => childExited,
      });
    } catch (error) {
      await stop();
      throw error;
    }

    const parsedInstanceId =
      outcome.payload.daemonInstanceId === undefined
        ? undefined
        : DaemonInstanceIdSchema.parse(outcome.payload.daemonInstanceId);

    const credentials = LocalDaemonCredentialsSchema.parse({
      baseUrl: outcome.payload.baseUrl,
      token,
      ...(parsedInstanceId === undefined
        ? {}
        : { daemonInstanceId: parsedInstanceId }),
    });

    cachedCredentials = credentials;
    return credentials;
  };

  const start = async (): Promise<LocalDaemonCredentials> => {
    if (options.mode === "development") {
      const credentials = await readDevRuntimeCredentialsAsync(
        options.devRuntimeFilePath,
        env
      );
      cachedCredentials = credentials;
      return credentials;
    }
    return await startProductionDaemon();
  };

  const getCredentials = async (): Promise<LocalDaemonCredentials> => {
    if (options.mode === "development") {
      const credentials = await readDevRuntimeCredentialsAsync(
        options.devRuntimeFilePath,
        env
      );
      cachedCredentials = credentials;
      return credentials;
    }
    if (cachedCredentials === null) {
      throw new Error("Local production daemon has not started");
    }
    return await Promise.resolve(cachedCredentials);
  };

  return {
    mode: options.mode,
    start,
    getCredentials,
    stop,
  };
};
