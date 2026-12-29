import { spawn } from "node:child_process";
import type { ChildProcess, SpawnOptions } from "node:child_process";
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
import { z } from "zod";

import type { DesktopLogger } from "./logger";
import {
  APP_ORIGIN,
  hasControlCharacters,
  redactSensitiveText,
  sanitizeChildEnv,
} from "./security";

export type DesktopMode = "development" | "production";
export type DaemonAttachmentMode = "attached-external" | "managed-sidecar";

export type DaemonSpawnFn = (
  command: string,
  args: readonly string[],
  options: SpawnOptions
) => ChildProcess;

export interface DaemonManagerOptions {
  mode: DesktopMode;
  env?: NodeJS.ProcessEnv;
  resourcesPath?: string;
  userDataPath?: string;
  devRuntimeFilePath?: string;
  maltordBinaryPath?: string;
  allowedOrigins?: readonly string[];
  startupTimeoutMs?: number;
  probeTimeoutMs?: number;
  shutdownTimeoutMs?: number;
  maxRestartsInWindow?: number;
  restartWindowMs?: number;
  now?: () => number;
  fetchImpl?: typeof fetch;
  spawnImpl?: DaemonSpawnFn;
  logger?: DesktopLogger;
}

export interface DaemonManager {
  readonly mode: DesktopMode;
  readonly attachmentMode: DaemonAttachmentMode | null;
  readonly currentBaseUrl: string | null;
  start: () => Promise<LocalDaemonCredentials>;
  getCredentials: () => Promise<LocalDaemonCredentials>;
  stop: () => Promise<void>;
}

interface ParsedRuntimeMetadata {
  baseUrl: string;
  token: string;
  daemonInstanceId: string;
}

interface MaltordReadyFrame {
  baseUrl: string;
  daemonInstanceId: string;
  runtimeFile: string;
}

type SidecarStartOutcome =
  | { kind: "ready"; frame: MaltordReadyFrame }
  | { kind: "protocol-error"; reason: string }
  | { kind: "spawn-error"; error: Error }
  | { kind: "exit"; code: number | null; signal: string | null }
  | { kind: "timeout" };

const DesktopDevConfigSchema = z
  .object({
    daemonBin: z.string().min(1).optional(),
    host: z.string().min(1).optional(),
    port: z.number().int().min(0).max(65_535).optional(),
    dataDir: z.string().min(1).optional(),
    allowedOrigins: z.array(z.string().min(1)).optional(),
    forceFileSecrets: z.boolean().optional(),
    runtimeFile: z.string().min(1).optional(),
  })
  .strict();

export type DesktopDevConfig = z.infer<typeof DesktopDevConfigSchema>;

const DEFAULT_DEV_PORT = "14310";
const DEFAULT_PROD_PORT = "4310";
const DEFAULT_STARTUP_TIMEOUT_MS = 15_000;
const DEFAULT_PROBE_TIMEOUT_MS = 2000;
const DEFAULT_SHUTDOWN_TIMEOUT_MS = 12_000;
const DEFAULT_MAX_RESTARTS_IN_WINDOW = 3;
const DEFAULT_RESTART_WINDOW_MS = 60_000;
const FORCE_KILL_GRACE_MS = 2000;
const STDERR_FLUSH_TIMEOUT_MS = 300;
const MAX_RUNTIME_JSON_BYTES = 65_536;
const MAX_TOKEN_LENGTH = 4096;
const MAX_STDERR_TAIL_BYTES = 4096;
const MAX_STDOUT_LINE_BYTES = 65_536;
const LOCK_CONTENTION_PATTERN = /already running|AlreadyRunning/iu;
const REQUIRED_NO_PROXY_ENTRIES = [
  "127.0.0.1",
  "localhost",
  "::1",
  ".ts.net",
] as const;

const nonEmpty = (value: string | undefined): string | undefined => {
  if (value === undefined) {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

// Force numeric loopback so macOS does not bind `localhost` solely to [::1] while probes use 127.0.0.1,
// and to avoid Fake-IP proxy hijacking.
export const resolvePreferredSidecarHost = (
  env: NodeJS.ProcessEnv,
  devConfig?: DesktopDevConfig | null
): string => {
  const rawHost = (nonEmpty(env.MALTOR_HOST) ?? devConfig?.host)
    ?.trim()
    .toLowerCase();
  if (rawHost === "::1" || rawHost === "[::1]") {
    return "::1";
  }
  return "127.0.0.1";
};

export const resolvePreferredSidecarPort = (
  mode: DesktopMode,
  env: NodeJS.ProcessEnv,
  devConfig?: DesktopDevConfig | null
): string => {
  const rawPort = env.MALTOR_PORT?.trim();
  // Reject leading-zero octal-looking strings while accepting canonical integers 0..65535.
  if (rawPort !== undefined && /^(?:0|[1-9]\d*)$/u.test(rawPort)) {
    const parsed = Number(rawPort);
    if (Number.isInteger(parsed) && parsed >= 0 && parsed <= 65_535) {
      return String(parsed);
    }
  }
  if (devConfig?.port !== undefined) {
    return String(devConfig.port);
  }
  return mode === "production" ? DEFAULT_PROD_PORT : DEFAULT_DEV_PORT;
};

const normalizeLoopbackBaseUrl = (rawBaseUrl: string): string | null => {
  const trimmed = rawBaseUrl.trim();
  if (trimmed.length === 0) {
    return null;
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (
    parsed.protocol !== "http:" ||
    parsed.username.length > 0 ||
    parsed.password.length > 0 ||
    (parsed.pathname !== "/" && parsed.pathname !== "") ||
    parsed.search.length > 0 ||
    parsed.hash.length > 0
  ) {
    return null;
  }
  const portNumber = Number(parsed.port);
  if (!Number.isInteger(portNumber) || portNumber <= 0 || portNumber > 65_535) {
    return null;
  }
  const hostname = parsed.hostname.toLowerCase();
  if (hostname === "127.0.0.1" || hostname === "localhost") {
    return `http://127.0.0.1:${portNumber}`;
  }
  if (hostname === "::1" || hostname === "[::1]") {
    return `http://[::1]:${portNumber}`;
  }
  return null;
};

const extractRuntimeBaseUrl = (
  parsed: Record<string, unknown>
): string | null => {
  if (typeof parsed.baseUrl === "string") {
    return normalizeLoopbackBaseUrl(parsed.baseUrl);
  }
  if (
    typeof parsed.host === "string" &&
    typeof parsed.port === "number" &&
    Number.isInteger(parsed.port)
  ) {
    const formattedHost = parsed.host.includes(":")
      ? `[${parsed.host}]`
      : parsed.host;
    return normalizeLoopbackBaseUrl(`http://${formattedHost}:${parsed.port}`);
  }
  return null;
};

const parseRuntimeMetadataObject = (
  parsed: unknown
): ParsedRuntimeMetadata | null => {
  if (!isRecord(parsed)) {
    return null;
  }
  const baseUrl = extractRuntimeBaseUrl(parsed);
  if (baseUrl === null) {
    return null;
  }
  if (
    typeof parsed.token !== "string" ||
    parsed.token.trim().length === 0 ||
    parsed.token.length > MAX_TOKEN_LENGTH ||
    hasControlCharacters(parsed.token)
  ) {
    return null;
  }
  const instanceParsed = DaemonInstanceIdSchema.safeParse(
    parsed.daemonInstanceId
  );
  if (!instanceParsed.success) {
    return null;
  }
  return {
    baseUrl,
    token: parsed.token,
    daemonInstanceId: instanceParsed.data,
  };
};

const readFileHandleBounded = async (
  fh: fs.promises.FileHandle,
  maxBytes: number
): Promise<Buffer | null> => {
  const buffer = Buffer.alloc(maxBytes + 1);
  const readChunk = async (totalRead: number): Promise<number> => {
    if (totalRead >= buffer.byteLength) {
      return totalRead;
    }
    const { bytesRead } = await fh.read(
      buffer,
      totalRead,
      buffer.byteLength - totalRead,
      totalRead
    );
    if (bytesRead === 0) {
      return totalRead;
    }
    return await readChunk(totalRead + bytesRead);
  };
  const totalRead = await readChunk(0);
  if (totalRead === 0 || totalRead > maxBytes) {
    return null;
  }
  return buffer.subarray(0, totalRead);
};

const readBoundedJsonFile = async (
  filePath: string,
  maxBytes: number
): Promise<unknown> => {
  let lstats: fs.Stats;
  try {
    lstats = await fs.promises.lstat(filePath);
  } catch {
    return null;
  }
  if (lstats.isSymbolicLink() || !lstats.isFile()) {
    return null;
  }

  const noFollowFlag =
    typeof fs.constants.O_NOFOLLOW === "number" ? fs.constants.O_NOFOLLOW : 0;
  // Bitwise OR combines POSIX open(2) flags (O_RDONLY | O_NOFOLLOW) to prevent TOCTOU symlink following.
  // oxlint-disable-next-line no-bitwise
  const openFlags = fs.constants.O_RDONLY | noFollowFlag;

  let fh: fs.promises.FileHandle;
  try {
    fh = await fs.promises.open(filePath, openFlags);
  } catch {
    return null;
  }

  try {
    const stats = await fh.stat();
    if (!stats.isFile() || stats.size <= 0 || stats.size > maxBytes) {
      return null;
    }

    const slice = await readFileHandleBounded(fh, maxBytes);
    if (slice === null) {
      return null;
    }

    return JSON.parse(slice.toString("utf-8")) as unknown;
  } catch {
    return null;
  } finally {
    await fh.close().catch(() => null);
  }
};

const readBoundedRuntimeFile = async (
  filePath: string
): Promise<ParsedRuntimeMetadata | null> => {
  const parsed = await readBoundedJsonFile(filePath, MAX_RUNTIME_JSON_BYTES);
  return parsed === null ? null : parseRuntimeMetadataObject(parsed);
};

const readDevConfigFile = async (
  mode: DesktopMode,
  env: NodeJS.ProcessEnv,
  logger?: DesktopLogger
): Promise<DesktopDevConfig | null> => {
  if (mode !== "development") {
    return null;
  }
  const configFile = nonEmpty(env.MALTOR_DEV_CONFIG_FILE);
  if (configFile === undefined) {
    return null;
  }
  const raw = await readBoundedJsonFile(configFile, MAX_RUNTIME_JSON_BYTES);
  if (raw === null) {
    logger?.warn("Ignored unreadable or invalid MALTOR_DEV_CONFIG_FILE", {
      configFile,
    });
    return null;
  }
  const parsed = DesktopDevConfigSchema.safeParse(raw);
  if (!parsed.success) {
    logger?.warn("Rejected malformed MALTOR_DEV_CONFIG_FILE payload", {
      configFile,
    });
    return null;
  }
  return parsed.data;
};

const isExpectedRuntimeFilePath = async (
  actualPath: string,
  expectedPath: string
): Promise<boolean> => {
  try {
    const [actualParent, expectedParent] = await Promise.all([
      fs.promises.realpath(path.dirname(actualPath)),
      fs.promises.realpath(path.dirname(expectedPath)),
    ]);
    const actualCanonical = path.join(actualParent, path.basename(actualPath));
    const expectedCanonical = path.join(
      expectedParent,
      path.basename(expectedPath)
    );
    if (process.platform === "win32") {
      return actualCanonical.toLowerCase() === expectedCanonical.toLowerCase();
    }
    return actualCanonical === expectedCanonical;
  } catch {
    return false;
  }
};

const noop = (): void => {
  // Intentional no-op disposer when no parent AbortSignal was provided.
};

const createLinkedAbortController = (
  parentSignal?: AbortSignal
): { controller: AbortController; dispose: () => void } => {
  const controller = new AbortController();
  if (parentSignal === undefined) {
    return { controller, dispose: noop };
  }
  if (parentSignal.aborted) {
    controller.abort();
    return { controller, dispose: noop };
  }
  const onParentAbort = (): void => {
    controller.abort();
  };
  parentSignal.addEventListener("abort", onParentAbort, { once: true });
  return {
    controller,
    dispose: () => {
      parentSignal.removeEventListener("abort", onParentAbort);
    },
  };
};

const probeSystemInfo = async (options: {
  baseUrl: string;
  token: string;
  expectedInstanceId: string;
  probeTimeoutMs: number;
  fetchImpl: typeof fetch;
  signal?: AbortSignal;
}): Promise<boolean> => {
  const { controller, dispose } = createLinkedAbortController(options.signal);
  const timer = setTimeout(() => {
    controller.abort();
  }, options.probeTimeoutMs);
  timer.unref?.();

  try {
    const response = await options.fetchImpl(
      `${options.baseUrl}/api/v1/system/info`,
      {
        method: "GET",
        headers: {
          Authorization: `Bearer ${options.token}`,
          Accept: "application/json",
        },
        signal: controller.signal,
      }
    );
    if (response.status !== 200) {
      return false;
    }
    const body: unknown = await response.json();
    if (!isRecord(body)) {
      return false;
    }
    return body.daemonInstanceId === options.expectedInstanceId;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
    dispose();
  }
};

const probeRuntimeFile = async (
  filePath: string,
  probeTimeoutMs: number,
  fetchImpl: typeof fetch,
  signal?: AbortSignal
): Promise<LocalDaemonCredentials | null> => {
  const metadata = await readBoundedRuntimeFile(filePath);
  if (metadata === null) {
    return null;
  }

  const verified = await probeSystemInfo({
    baseUrl: metadata.baseUrl,
    token: metadata.token,
    expectedInstanceId: metadata.daemonInstanceId,
    probeTimeoutMs,
    fetchImpl,
    ...(signal === undefined ? {} : { signal }),
  });
  if (!verified) {
    return null;
  }

  const parsed = LocalDaemonCredentialsSchema.safeParse({
    baseUrl: metadata.baseUrl,
    token: metadata.token,
    daemonInstanceId: metadata.daemonInstanceId,
  });
  return parsed.success ? parsed.data : null;
};

const resolveDefaultDataDir = (
  env: NodeJS.ProcessEnv,
  userDataPath?: string,
  devConfig?: DesktopDevConfig | null
): string => {
  const envDataDir = nonEmpty(env.MALTOR_DATA_DIR);
  if (envDataDir !== undefined) {
    return envDataDir;
  }
  const devDataDir = nonEmpty(devConfig?.dataDir);
  if (devDataDir !== undefined) {
    return devDataDir;
  }
  const explicitUserData = nonEmpty(userDataPath);
  if (explicitUserData !== undefined) {
    return explicitUserData;
  }
  if (process.platform === "win32") {
    const localAppData = nonEmpty(env.LOCALAPPDATA);
    if (localAppData !== undefined) {
      return path.join(localAppData, "maltor");
    }
  }
  const home = nonEmpty(env.HOME) ?? os.homedir();
  return path.join(home, ".maltor");
};

const resolveBinaryPath = (
  options: DaemonManagerOptions,
  env: NodeJS.ProcessEnv,
  devConfig?: DesktopDevConfig | null
): string => {
  const explicit = nonEmpty(options.maltordBinaryPath);
  if (explicit !== undefined) {
    return explicit;
  }
  const fromEnv = nonEmpty(env.MALTOR_DAEMON_BIN);
  if (fromEnv !== undefined) {
    return fromEnv;
  }
  const fromDevConfig = nonEmpty(devConfig?.daemonBin);
  if (fromDevConfig !== undefined) {
    return fromDevConfig;
  }
  const resourcesRoot =
    nonEmpty(options.resourcesPath) ?? nonEmpty(process.resourcesPath) ?? "";
  const binaryName = process.platform === "win32" ? "maltord.exe" : "maltord";
  return path.join(resourcesRoot, "bin", binaryName);
};

const mergeNoProxy = (raw: string | undefined): string => {
  const existing = (raw ?? "")
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
  const lowerExisting = new Set(existing.map((entry) => entry.toLowerCase()));
  const merged = [...existing];
  for (const required of REQUIRED_NO_PROXY_ENTRIES) {
    if (!lowerExisting.has(required)) {
      merged.push(required);
      lowerExisting.add(required);
    }
  }
  return merged.join(",");
};

const buildSidecarEnv = (
  env: NodeJS.ProcessEnv,
  devConfig?: DesktopDevConfig | null
): NodeJS.ProcessEnv => {
  const sanitized = sanitizeChildEnv(env);
  const mergedNoProxy = mergeNoProxy(sanitized.NO_PROXY ?? sanitized.no_proxy);
  const sidecarEnv: NodeJS.ProcessEnv = {
    ...sanitized,
    NO_PROXY: mergedNoProxy,
    no_proxy: mergedNoProxy,
  };
  if (
    devConfig?.forceFileSecrets === true &&
    nonEmpty(sidecarEnv.MALTOR_FORCE_FILE_SECRETS) === undefined
  ) {
    sidecarEnv.MALTOR_FORCE_FILE_SECRETS = "1";
  }
  return sidecarEnv;
};

const appendBoundedTail = (current: string, chunk: string): string => {
  const combined = `${current}${chunk}`;
  if (combined.length <= MAX_STDERR_TAIL_BYTES) {
    return combined;
  }
  return combined.slice(combined.length - MAX_STDERR_TAIL_BYTES);
};

const parseReadyStdoutLine = (
  line: string
):
  | { kind: "ignore" }
  | { kind: "ready"; frame: MaltordReadyFrame }
  | { kind: "protocol-error"; reason: string } => {
  const trimmed = line.trim();
  if (trimmed.length === 0) {
    return { kind: "ignore" };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return { kind: "ignore" };
  }
  if (!isRecord(parsed) || parsed.type !== "maltord:ready") {
    return { kind: "ignore" };
  }
  if ("token" in parsed && parsed.token !== undefined) {
    return {
      kind: "protocol-error",
      reason: "maltord:ready stdout frame must not contain a token field",
    };
  }
  if (
    typeof parsed.baseUrl !== "string" ||
    typeof parsed.runtimeFile !== "string" ||
    parsed.runtimeFile.trim().length === 0
  ) {
    return {
      kind: "protocol-error",
      reason:
        "maltord:ready stdout frame is missing required baseUrl or runtimeFile",
    };
  }
  const normalizedBaseUrl = normalizeLoopbackBaseUrl(parsed.baseUrl);
  if (normalizedBaseUrl === null) {
    return {
      kind: "protocol-error",
      reason: "maltord:ready stdout frame advertised a non-loopback baseUrl",
    };
  }
  const parsedInstanceId = DaemonInstanceIdSchema.safeParse(
    parsed.daemonInstanceId
  );
  if (!parsedInstanceId.success) {
    return {
      kind: "protocol-error",
      reason: "maltord:ready stdout frame has an invalid daemonInstanceId",
    };
  }

  return {
    kind: "ready",
    frame: {
      baseUrl: normalizedBaseUrl,
      daemonInstanceId: parsedInstanceId.data,
      runtimeFile: parsed.runtimeFile.trim(),
    },
  };
};

const chunkToUtf8 = (chunk: unknown): string => {
  if (typeof chunk === "string") {
    return chunk;
  }
  if (Buffer.isBuffer(chunk)) {
    return chunk.toString("utf-8");
  }
  return "";
};

const waitForChildExitSignal = async (
  child: ChildProcess,
  signal: AbortSignal
): Promise<SidecarStartOutcome> => {
  if (child.exitCode !== null || child.signalCode !== null) {
    return {
      kind: "exit",
      code: child.exitCode,
      signal: child.signalCode,
    };
  }
  try {
    const result = await once(child, "exit", { signal });
    const code = typeof result[0] === "number" ? result[0] : null;
    const exitSignal = typeof result[1] === "string" ? result[1] : null;
    return { kind: "exit", code, signal: exitSignal };
  } catch {
    return { kind: "timeout" };
  }
};

const waitForSpawnErrorSignal = async (
  child: ChildProcess,
  signal: AbortSignal
): Promise<SidecarStartOutcome> => {
  try {
    const result = await once(child, "error", { signal });
    const err =
      result[0] instanceof Error ? result[0] : new Error("Child spawn error");
    return { kind: "spawn-error", error: err };
  } catch {
    return { kind: "timeout" };
  }
};

const waitForReadyStdoutSignal = async (
  child: ChildProcess,
  signal: AbortSignal
): Promise<SidecarStartOutcome> => {
  if (child.stdout === null) {
    return { kind: "timeout" };
  }
  let stdoutBuffer = "";
  try {
    for await (const [chunk] of on(child.stdout, "data", { signal })) {
      stdoutBuffer += chunkToUtf8(chunk);
      if (stdoutBuffer.length > MAX_STDOUT_LINE_BYTES) {
        return {
          kind: "protocol-error",
          reason: "maltord stdout readiness line exceeded 64 KB safety limit",
        };
      }
      let newlineIndex = stdoutBuffer.indexOf("\n");
      while (newlineIndex !== -1) {
        const line = stdoutBuffer.slice(0, newlineIndex);
        stdoutBuffer = stdoutBuffer.slice(newlineIndex + 1);
        const parsedLine = parseReadyStdoutLine(line);
        if (parsedLine.kind === "ready") {
          return { kind: "ready", frame: parsedLine.frame };
        }
        if (parsedLine.kind === "protocol-error") {
          return { kind: "protocol-error", reason: parsedLine.reason };
        }
        newlineIndex = stdoutBuffer.indexOf("\n");
      }
    }
  } catch {
    // Aborted by sibling race branch.
  }
  return { kind: "timeout" };
};

const waitForTimeoutOutcome = async (
  timeoutMs: number,
  signal: AbortSignal
): Promise<SidecarStartOutcome> => {
  try {
    await delay(timeoutMs, undefined, { signal });
  } catch {
    // Aborted cleanly.
  }
  return { kind: "timeout" };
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
    const outcome = await Promise.race([
      waitForChildExitSignal(child, controller.signal),
      waitForTimeoutOutcome(timeoutMs, controller.signal),
    ]);
    return outcome.kind === "exit";
  } finally {
    controller.abort();
  }
};

const awaitSidecarStartup = async (
  child: ChildProcess,
  startupTimeoutMs: number,
  parentSignal?: AbortSignal
): Promise<SidecarStartOutcome> => {
  const { controller, dispose } = createLinkedAbortController(parentSignal);
  try {
    return await Promise.race([
      waitForReadyStdoutSignal(child, controller.signal),
      waitForSpawnErrorSignal(child, controller.signal),
      waitForChildExitSignal(child, controller.signal),
      waitForTimeoutOutcome(startupTimeoutMs, controller.signal),
    ]);
  } finally {
    controller.abort();
    dispose();
  }
};

const waitForStderrFlush = async (
  child: ChildProcess,
  timeoutMs: number = STDERR_FLUSH_TIMEOUT_MS
): Promise<void> => {
  const { stderr } = child;
  if (stderr === null || stderr.readableEnded || stderr.destroyed) {
    return;
  }
  const controller = new AbortController();
  const { signal } = controller;
  try {
    await Promise.race([
      once(stderr, "end", { signal }).catch(() => null),
      once(stderr, "close", { signal }).catch(() => null),
      delay(timeoutMs, null, { signal }).catch(() => null),
    ]);
  } finally {
    controller.abort();
  }
};

const buildStartupFailureError = (
  outcome: Exclude<SidecarStartOutcome, { kind: "ready" }>,
  binaryPath: string,
  startupTimeoutMs: number,
  stderrTail: string
): Error => {
  const stderrSuffix =
    stderrTail.trim().length > 0 ? ` stderr: ${stderrTail.trim()}` : "";
  if (outcome.kind === "spawn-error") {
    return new Error(
      redactSensitiveText(
        `Failed to spawn maltord binary at ${binaryPath}: ${outcome.error.message}${stderrSuffix}`
      )
    );
  }
  if (outcome.kind === "protocol-error") {
    return new Error(
      redactSensitiveText(
        `Rejected maltord startup output: ${outcome.reason}${stderrSuffix}`
      )
    );
  }
  if (outcome.kind === "exit") {
    return new Error(
      redactSensitiveText(
        `maltord exited early (code=${String(outcome.code)}, signal=${String(outcome.signal)}) before signaling readiness.${stderrSuffix}`
      )
    );
  }
  return new Error(
    redactSensitiveText(
      `Timed out after ${startupTimeoutMs}ms waiting for maltord:ready stdout frame.${stderrSuffix}`
    )
  );
};

const reprobeAfterLockContention = async (options: {
  dataDirRuntimeFile: string;
  initialProbeFile: string;
  probeTimeoutMs: number;
  fetchImpl: typeof fetch;
  signal?: AbortSignal;
}): Promise<LocalDaemonCredentials | null> => {
  const primary = await probeRuntimeFile(
    options.dataDirRuntimeFile,
    options.probeTimeoutMs,
    options.fetchImpl,
    options.signal
  );
  if (primary !== null) {
    return primary;
  }
  if (options.initialProbeFile !== options.dataDirRuntimeFile) {
    return await probeRuntimeFile(
      options.initialProbeFile,
      options.probeTimeoutMs,
      options.fetchImpl,
      options.signal
    );
  }
  return null;
};

const terminateManagedChild = async (
  child: ChildProcess,
  shutdownTimeoutMs: number,
  logger?: DesktopLogger
): Promise<void> => {
  if (child.exitCode !== null || child.signalCode !== null) {
    return;
  }
  try {
    child.stdin?.end();
  } catch {
    // Ignore already-closed stdin pipes.
  }
  const exitedGracefully = await waitForChildExit(child, shutdownTimeoutMs);
  if (
    exitedGracefully ||
    child.exitCode !== null ||
    child.signalCode !== null
  ) {
    return;
  }

  logger?.warn(
    "Managed maltord sidecar did not exit within shutdown grace period; sending kill signal"
  );
  try {
    child.kill();
  } catch {
    // Process may have exited concurrently.
  }
  const exitedAfterKill = await waitForChildExit(child, FORCE_KILL_GRACE_MS);
  if (exitedAfterKill || child.exitCode !== null || child.signalCode !== null) {
    return;
  }

  try {
    if (process.platform === "win32" && child.pid !== undefined) {
      const killer = spawn(
        "taskkill",
        ["/PID", String(child.pid), "/T", "/F"],
        {
          stdio: "ignore",
          windowsHide: true,
        }
      );
      killer.on("error", () => {
        // Ignore taskkill spawn failures if process already exited.
      });
      await waitForChildExit(killer, FORCE_KILL_GRACE_MS);
    } else {
      child.kill("SIGKILL");
    }
  } catch {
    // Process may have exited concurrently.
  }
  await waitForChildExit(child, FORCE_KILL_GRACE_MS);
};

export const createDaemonManager = (
  options: DaemonManagerOptions
): DaemonManager => {
  const env = options.env ?? process.env;
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const spawnImpl = options.spawnImpl ?? spawn;
  const startupTimeoutMs =
    options.startupTimeoutMs ?? DEFAULT_STARTUP_TIMEOUT_MS;
  const probeTimeoutMs = options.probeTimeoutMs ?? DEFAULT_PROBE_TIMEOUT_MS;
  const shutdownTimeoutMs =
    options.shutdownTimeoutMs ?? DEFAULT_SHUTDOWN_TIMEOUT_MS;
  const maxRestartsInWindow =
    options.maxRestartsInWindow ?? DEFAULT_MAX_RESTARTS_IN_WINDOW;
  const restartWindowMs = options.restartWindowMs ?? DEFAULT_RESTART_WINDOW_MS;
  const now = options.now ?? Date.now;
  const allowedOrigins = options.allowedOrigins ?? [APP_ORIGIN];

  let activeChild: ChildProcess | null = null;
  let childExited = true;
  let hasStartedManagedSidecar = false;
  let stoppedByUser = false;
  let restartTimestamps: number[] = [];
  let currentAttachmentMode: DaemonAttachmentMode | null = null;
  let cachedCredentials: LocalDaemonCredentials | null = null;
  let inFlightStart: Promise<LocalDaemonCredentials> | null = null;
  let inFlightStop: Promise<void> | null = null;
  let stopEpoch = 0;
  let startAbortController: AbortController | null = null;

  const logChildError = (source: string, error: unknown): void => {
    const message =
      error instanceof Error
        ? redactSensitiveText(error.message)
        : redactSensitiveText(String(error));
    options.logger?.warn(`Managed maltord ${source} error`, { message });
  };

  const stopManagedChild = async (
    childToStop?: ChildProcess | null
  ): Promise<void> => {
    const child = childToStop ?? activeChild;
    if (child === null) {
      return;
    }
    await terminateManagedChild(child, shutdownTimeoutMs, options.logger);
    if (child === activeChild) {
      activeChild = null;
      childExited = true;
    }
  };

  const performStop = async (): Promise<void> => {
    const pendingStart = inFlightStart;
    if (pendingStart !== null) {
      try {
        await pendingStart;
      } catch {
        // Expected when stop() interrupts an in-flight start().
      }
    }
    if (currentAttachmentMode === "attached-external") {
      // Never terminate or mutate an externally managed maltord instance.
      cachedCredentials = null;
      currentAttachmentMode = null;
      return;
    }
    await stopManagedChild();
    cachedCredentials = null;
    currentAttachmentMode = null;
  };

  const stop = async (): Promise<void> => {
    stoppedByUser = true;
    hasStartedManagedSidecar = false;
    stopEpoch += 1;
    startAbortController?.abort();
    if (inFlightStop !== null) {
      await inFlightStop;
      return;
    }
    const promise = performStop().finally(() => {
      inFlightStop = null;
    });
    inFlightStop = promise;
    await promise;
  };

  const verifyManagedSidecar = async (
    child: ChildProcess,
    frame: MaltordReadyFrame,
    expectedRuntimeFile: string,
    signal?: AbortSignal
  ): Promise<LocalDaemonCredentials> => {
    try {
      const pathMatches = await isExpectedRuntimeFilePath(
        frame.runtimeFile,
        expectedRuntimeFile
      );
      if (!pathMatches) {
        throw new Error(
          `Managed maltord runtime file path ${frame.runtimeFile} did not match expected data-dir runtime.json`
        );
      }

      const runtimeMetadata = await readBoundedRuntimeFile(frame.runtimeFile);
      if (
        runtimeMetadata === null ||
        runtimeMetadata.daemonInstanceId !== frame.daemonInstanceId ||
        runtimeMetadata.baseUrl !== frame.baseUrl
      ) {
        throw new Error(
          `Managed maltord runtime file at ${frame.runtimeFile} failed parity verification against maltord:ready frame`
        );
      }

      const verified = await probeSystemInfo({
        baseUrl: runtimeMetadata.baseUrl,
        token: runtimeMetadata.token,
        expectedInstanceId: frame.daemonInstanceId,
        probeTimeoutMs,
        fetchImpl,
        ...(signal === undefined ? {} : { signal }),
      });
      if (!verified) {
        throw new Error(
          `Managed maltord failed /api/v1/system/info Bearer probe at ${runtimeMetadata.baseUrl}`
        );
      }

      return LocalDaemonCredentialsSchema.parse({
        baseUrl: runtimeMetadata.baseUrl,
        token: runtimeMetadata.token,
        daemonInstanceId: runtimeMetadata.daemonInstanceId,
      });
    } catch (error) {
      await stopManagedChild(child);
      throw error;
    }
  };

  const buildSidecarArgs = (
    dataDir: string,
    devConfig: DesktopDevConfig | null
  ): string[] => {
    const mergedOrigins = [
      ...new Set([...allowedOrigins, ...(devConfig?.allowedOrigins ?? [])]),
    ];
    return [
      "start",
      "--env",
      options.mode,
      "--host",
      resolvePreferredSidecarHost(env, devConfig),
      "--port",
      resolvePreferredSidecarPort(options.mode, env, devConfig),
      "--data-dir",
      dataDir,
      "--fallback-ephemeral-port",
      "--parent-stdin-eof",
      "--ready-stdout",
      ...mergedOrigins.flatMap((origin) => ["--allowed-origin", origin]),
    ];
  };

  const attachChildErrorHandlers = (child: ChildProcess): void => {
    // Attach persistent error handlers immediately so async pipe/process errors never crash Electron.
    child.on("error", (error) => {
      logChildError("process", error);
    });
    child.stdin?.on("error", (error) => {
      logChildError("stdin", error);
    });
    child.stdout?.on("error", (error) => {
      logChildError("stdout", error);
    });
    child.stderr?.on("error", (error) => {
      logChildError("stderr", error);
    });
  };

  const hasActiveCachedCredentials = (): boolean =>
    cachedCredentials !== null &&
    (currentAttachmentMode === "attached-external" ||
      (currentAttachmentMode === "managed-sidecar" &&
        activeChild !== null &&
        !childExited));

  const startInternal = async (): Promise<LocalDaemonCredentials> => {
    if (hasActiveCachedCredentials() && cachedCredentials !== null) {
      return cachedCredentials;
    }

    const myEpoch = stopEpoch;
    const abortController = new AbortController();
    startAbortController = abortController;

    const abortIfStopped = async (
      childToStop?: ChildProcess | null
    ): Promise<void> => {
      if (stopEpoch !== myEpoch) {
        if (childToStop !== undefined && childToStop !== null) {
          await stopManagedChild(childToStop);
        }
        throw new Error(
          "Local maltord start aborted because stop() was called"
        );
      }
    };

    const handleNonReadyOutcome = async (params: {
      child: ChildProcess;
      outcome: Exclude<SidecarStartOutcome, { kind: "ready" }>;
      getStderrTail: () => string;
      binaryPath: string;
      dataDirRuntimeFile: string;
      initialProbeFile: string;
    }): Promise<LocalDaemonCredentials> => {
      if (params.outcome.kind === "exit") {
        await waitForStderrFlush(params.child);
        await abortIfStopped(params.child);
      }

      await stopManagedChild(params.child);
      await abortIfStopped();

      const stderrTail = params.getStderrTail();
      if (
        params.outcome.kind === "exit" &&
        LOCK_CONTENTION_PATTERN.test(stderrTail)
      ) {
        const attached = await reprobeAfterLockContention({
          dataDirRuntimeFile: params.dataDirRuntimeFile,
          initialProbeFile: params.initialProbeFile,
          probeTimeoutMs,
          fetchImpl,
          signal: abortController.signal,
        });
        await abortIfStopped();
        if (attached !== null) {
          cachedCredentials = attached;
          currentAttachmentMode = "attached-external";
          options.logger?.info(
            "Attached to external maltord after lock contention re-probe",
            {
              baseUrl: attached.baseUrl,
              daemonInstanceId: attached.daemonInstanceId,
            }
          );
          return attached;
        }
      }

      throw buildStartupFailureError(
        params.outcome,
        params.binaryPath,
        startupTimeoutMs,
        stderrTail
      );
    };

    try {
      const devConfig = await readDevConfigFile(
        options.mode,
        env,
        options.logger
      );
      await abortIfStopped();
      const dataDir = resolveDefaultDataDir(
        env,
        options.userDataPath,
        devConfig
      );
      const dataDirRuntimeFile = path.join(dataDir, "runtime.json");
      // Gate MALTOR_DEV_RUNTIME_FILE strictly to development so production never attaches to dev runtimes.
      const initialProbeFile =
        options.mode === "development"
          ? (nonEmpty(options.devRuntimeFilePath) ??
            nonEmpty(env.MALTOR_DEV_RUNTIME_FILE) ??
            nonEmpty(devConfig?.runtimeFile) ??
            dataDirRuntimeFile)
          : dataDirRuntimeFile;

      const existingCredentials = await probeRuntimeFile(
        initialProbeFile,
        probeTimeoutMs,
        fetchImpl,
        abortController.signal
      );
      await abortIfStopped();
      if (existingCredentials !== null) {
        cachedCredentials = existingCredentials;
        currentAttachmentMode = "attached-external";
        options.logger?.info("Attached to verified external maltord instance", {
          baseUrl: existingCredentials.baseUrl,
          daemonInstanceId: existingCredentials.daemonInstanceId,
        });
        return existingCredentials;
      }

      const binaryPath = resolveBinaryPath(options, env, devConfig);
      const child = spawnImpl(
        binaryPath,
        buildSidecarArgs(dataDir, devConfig),
        {
          stdio: ["pipe", "pipe", "pipe"],
          windowsHide: true,
          env: buildSidecarEnv(env, devConfig),
        }
      );
      attachChildErrorHandlers(child);

      activeChild = child;
      childExited = false;
      stoppedByUser = false;

      let stderrTail = "";
      child.stderr?.on("data", (chunk: Buffer | string) => {
        const text =
          typeof chunk === "string" ? chunk : chunk.toString("utf-8");
        stderrTail = appendBoundedTail(stderrTail, redactSensitiveText(text));
      });
      child.once("exit", (code, signal) => {
        if (child !== activeChild) {
          return;
        }
        activeChild = null;
        childExited = true;
        cachedCredentials = null;
        currentAttachmentMode = null;
        if (!stoppedByUser) {
          options.logger?.warn("Managed maltord sidecar exited unexpectedly", {
            code,
            signal,
          });
        }
      });

      if (stopEpoch !== myEpoch) {
        await abortIfStopped(child);
      }

      const outcome = await awaitSidecarStartup(
        child,
        startupTimeoutMs,
        abortController.signal
      );
      await abortIfStopped(child);

      if (outcome.kind !== "ready") {
        return await handleNonReadyOutcome({
          child,
          outcome,
          getStderrTail: () => stderrTail,
          binaryPath,
          dataDirRuntimeFile,
          initialProbeFile,
        });
      }

      const credentials = await verifyManagedSidecar(
        child,
        outcome.frame,
        dataDirRuntimeFile,
        abortController.signal
      );
      await abortIfStopped(child);

      cachedCredentials = credentials;
      currentAttachmentMode = "managed-sidecar";
      hasStartedManagedSidecar = true;
      options.logger?.info("Started managed maltord sidecar", {
        baseUrl: credentials.baseUrl,
        daemonInstanceId: credentials.daemonInstanceId,
      });
      return credentials;
    } finally {
      if (startAbortController === abortController) {
        startAbortController = null;
      }
    }
  };

  const start = async (): Promise<LocalDaemonCredentials> => {
    stoppedByUser = false;
    if (inFlightStart !== null) {
      return await inFlightStart;
    }
    const promise = startInternal().finally(() => {
      inFlightStart = null;
    });
    inFlightStart = promise;
    return await promise;
  };

  const getCredentials = async (): Promise<LocalDaemonCredentials> => {
    if (
      cachedCredentials !== null &&
      (currentAttachmentMode !== "managed-sidecar" || !childExited)
    ) {
      return await Promise.resolve(cachedCredentials);
    }

    if (hasStartedManagedSidecar && !stoppedByUser) {
      if (inFlightStart !== null) {
        return await inFlightStart;
      }
      const currentTime = now();
      restartTimestamps = restartTimestamps.filter(
        (ts) => currentTime - ts < restartWindowMs
      );
      if (restartTimestamps.length >= maxRestartsInWindow) {
        throw new Error(
          `Managed maltord sidecar crashed repeatedly; restart budget exceeded (${maxRestartsInWindow} within ${restartWindowMs}ms)`
        );
      }
      restartTimestamps.push(currentTime);
      options.logger?.info(
        "Restarting crashed managed maltord sidecar on demand",
        {
          attemptInWindow: restartTimestamps.length,
          maxRestartsInWindow,
        }
      );
      return await start();
    }

    throw new Error("Local maltord daemon has not started");
  };

  return {
    mode: options.mode,
    get attachmentMode() {
      return currentAttachmentMode;
    },
    get currentBaseUrl() {
      return cachedCredentials?.baseUrl ?? null;
    },
    start,
    getCredentials,
    stop,
  };
};
