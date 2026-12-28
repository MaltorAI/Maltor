import { spawn } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { parseArgs } from "node:util";

import { assertRegularNonEmptyFile, sidecarBinaryName } from "./stage-prod.mjs";

const DEFAULT_TIMEOUT_MS = 25_000;
const DEFAULT_SHUTDOWN_TIMEOUT_MS = 10_000;
const DEFAULT_SETTLE_MS = 300;
const DEFAULT_POLL_INTERVAL_MS = 100;
const WINDOWS_WM_CLOSE_GRACE_MS = 5000;
const FORCE_KILL_WAIT_MS = 2500;
const PROBE_TIMEOUT_MS = 2000;
const STDERR_FLUSH_WAIT_MS = 250;
const MAX_RUNTIME_JSON_BYTES = 65_536;
const MAX_OUTPUT_TAIL_BYTES = 4096;
const WINDOWS_TRANSIENT_RM_CODES = new Set(["EBUSY", "EPERM", "ENOTEMPTY"]);

const STRIPPED_ENV_KEYS = new Set([
  "electron_run_as_node",
  "maltor_dev_web_url",
  "maltor_dev_runtime_file",
  "maltor_auth_token",
  "maltor_host",
  "maltor_port",
  "maltor_allowed_origins",
  "maltor_daemon_bin",
  "maltor_renderer_dir",
  "home",
  "userprofile",
  "xdg_config_home",
  "appdata",
  "localappdata",
  "maltor_data_dir",
  "maltor_force_file_secrets",
  "maltor_headless_tray",
]);

const BEARER_PATTERN = /\bBearer\s+(?!token\b)[^\s"',}]+/giu;
const HEX_SECRET_PATTERN =
  /(?<![0-9a-fA-F-])[0-9a-fA-F]{32,}(?![0-9a-fA-F-])/gu;

/** @typedef {"darwin" | "win32" | "linux"} DesktopPlatform */
/** @typedef {(command: string, args: readonly string[], options: import("node:child_process").SpawnOptions) => import("node:child_process").ChildProcess} SmokeSpawnFn */
/** @typedef {(args: readonly string[]) => Promise<void>} TaskkillFn */
/**
 * @typedef {{
 *   platform: DesktopPlatform;
 *   unpackedDir: string;
 *   executablePath: string;
 *   resourcesDir: string;
 *   sidecarPath: string;
 *   rendererIndexPath: string;
 * }} VerifiedPackagedLayout
 */
/**
 * @typedef {{
 *   baseUrl: string;
 *   token: string;
 *   daemonInstanceId: string;
 *   pid: number;
 * }} RuntimeInfo
 */
/**
 * @typedef {{
 *   unpackedDir: string;
 *   platform?: string | undefined;
 *   timeoutMs?: number | undefined;
 *   shutdownTimeoutMs?: number | undefined;
 *   settleMs?: number | undefined;
 *   pollIntervalMs?: number | undefined;
 *   env?: NodeJS.ProcessEnv | undefined;
 *   spawnImpl?: SmokeSpawnFn | undefined;
 *   fetchImpl?: typeof fetch | undefined;
 *   taskkillImpl?: TaskkillFn | undefined;
 *   rmDirImpl?: ((dirPath: string) => Promise<void>) | undefined;
 * }} RunPackagedSmokeOptions
 */
/**
 * @typedef {{
 *   platform: DesktopPlatform;
 *   executablePath: string;
 *   baseUrl: string;
 *   daemonInstanceId: string;
 *   electronPid: number;
 *   daemonPid: number;
 * }} RunPackagedSmokeResult
 */
/**
 * @typedef {{
 *   stdoutTail: string;
 *   stderrTail: string;
 *   spawnError: Error | null;
 *   exited: boolean;
 *   exitCode: number | null;
 *   exitSignal: NodeJS.Signals | null;
 *   daemonPid: number | null;
 * }} ChildMonitorState
 */

/** @param {string} rawPlatform @returns {DesktopPlatform} */
const normalizePlatform = (rawPlatform) => {
  if (
    rawPlatform === "darwin" ||
    rawPlatform === "win32" ||
    rawPlatform === "linux"
  ) {
    return rawPlatform;
  }
  throw new Error(
    `Unsupported desktop platform "${rawPlatform}". Expected one of: darwin, win32, linux.`
  );
};

/** @param {string} text @returns {string} */
const redactDiagnostics = (text) =>
  text
    .replaceAll(BEARER_PATTERN, "Bearer [REDACTED]")
    .replaceAll(HEX_SECRET_PATTERN, "[REDACTED]");

/** @param {unknown} chunk @returns {string} */
const chunkToUtf8 = (chunk) => {
  if (typeof chunk === "string") {
    return chunk;
  }
  if (Buffer.isBuffer(chunk)) {
    return chunk.toString("utf-8");
  }
  return "";
};

/** @param {string} current @param {string} chunk @returns {string} */
const appendBoundedTail = (current, chunk) => {
  const combined = `${current}${chunk}`;
  if (combined.length <= MAX_OUTPUT_TAIL_BYTES) {
    return combined;
  }
  return combined.slice(combined.length - MAX_OUTPUT_TAIL_BYTES);
};

/** @param {unknown} value @returns {value is Record<string, unknown>} */
const isRecord = (value) => typeof value === "object" && value !== null;

/** @param {unknown} error @returns {string | null} */
const getErrnoCode = (error) => {
  if (isRecord(error) && typeof error.code === "string") {
    return error.code;
  }
  return null;
};

/** @param {number} pid @returns {boolean} */
const isPidAlive = (pid) => {
  if (!Number.isInteger(pid) || pid <= 0) {
    return false;
  }
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return getErrnoCode(error) !== "ESRCH";
  }
};

/** @param {number} pid @param {number} timeoutMs @param {number} pollIntervalMs @returns {Promise<boolean>} */
const waitForPidDead = async (pid, timeoutMs, pollIntervalMs) => {
  const deadline = Date.now() + timeoutMs;
  /** @returns {Promise<boolean>} Whether the PID exited before the deadline. */
  const poll = async () => {
    if (!isPidAlive(pid)) {
      return true;
    }
    const remaining = deadline - Date.now();
    if (remaining <= 0) {
      return !isPidAlive(pid);
    }
    await delay(Math.min(pollIntervalMs, remaining));
    return await poll();
  };
  return await poll();
};

/** @param {import("node:child_process").ChildProcess} child @param {number} timeoutMs @returns {Promise<boolean>} */
const waitForChildExit = async (child, timeoutMs) => {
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

/** @param {import("node:child_process").ChildProcess} child @returns {Promise<void>} */
const waitForStderrFlush = async (child) => {
  const { stderr } = child;
  if (stderr === null || stderr.readableEnded || stderr.destroyed) {
    return;
  }
  const controller = new AbortController();
  try {
    await Promise.race([
      once(stderr, "end", { signal: controller.signal }).catch(() => null),
      once(stderr, "close", { signal: controller.signal }).catch(() => null),
      delay(STDERR_FLUSH_WAIT_MS, null, { signal: controller.signal }).catch(
        () => null
      ),
    ]);
  } finally {
    controller.abort();
  }
};

/** @param {string} dirPath @param {number} [attempts] @returns {Promise<void>} */
const removeDirWithRetry = async (dirPath, attempts = 20) => {
  /** @param {number} attempt @returns {Promise<void>} */
  const attemptRemove = async (attempt) => {
    try {
      await fs.promises.rm(dirPath, { recursive: true, force: true });
    } catch (error) {
      if (attempt >= attempts) {
        throw error;
      }
      await delay(Math.min(400, 100 * attempt));
      await attemptRemove(attempt + 1);
    }
  };
  await attemptRemove(1);
};

/** @param {string} rawBaseUrl @returns {string | null} */
const normalizeLoopbackBaseUrl = (rawBaseUrl) => {
  const trimmed = rawBaseUrl.trim();
  if (trimmed.length === 0) {
    return null;
  }
  /** @type {URL} */
  let parsed;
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
  const port = Number(parsed.port);
  if (!Number.isInteger(port) || port <= 0 || port > 65_535) {
    return null;
  }
  const hostname = parsed.hostname.toLowerCase();
  if (hostname === "127.0.0.1" || hostname === "localhost") {
    return `http://127.0.0.1:${port}`;
  }
  if (hostname === "::1" || hostname === "[::1]") {
    return `http://[::1]:${port}`;
  }
  return null;
};

/** @param {string} runtimePath @returns {RuntimeInfo | null} */
const readRuntimeInfo = (runtimePath) => {
  const stat = fs.lstatSync(runtimePath, { throwIfNoEntry: false });
  if (
    stat === undefined ||
    stat.isSymbolicLink() ||
    !stat.isFile() ||
    stat.size <= 0 ||
    stat.size > MAX_RUNTIME_JSON_BYTES
  ) {
    return null;
  }
  /** @type {unknown} */
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(runtimePath, "utf-8"));
  } catch {
    return null;
  }
  if (!isRecord(parsed)) {
    return null;
  }
  const baseUrl =
    typeof parsed.baseUrl === "string"
      ? normalizeLoopbackBaseUrl(parsed.baseUrl)
      : null;
  if (
    baseUrl === null ||
    typeof parsed.token !== "string" ||
    parsed.token.trim().length === 0 ||
    typeof parsed.daemonInstanceId !== "string" ||
    parsed.daemonInstanceId.trim().length === 0 ||
    typeof parsed.pid !== "number" ||
    !Number.isInteger(parsed.pid) ||
    parsed.pid <= 0
  ) {
    return null;
  }
  return {
    baseUrl,
    token: parsed.token,
    daemonInstanceId: parsed.daemonInstanceId,
    pid: parsed.pid,
  };
};

/** @param {RuntimeInfo} runtime @param {number} timeoutMs @param {typeof fetch} fetchImpl @returns {Promise<{ ok: true } | { ok: false; reason: string }>} */
const probeSystemInfo = async (runtime, timeoutMs, fetchImpl) => {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort();
  }, timeoutMs);
  timer.unref();
  try {
    const response = await fetchImpl(`${runtime.baseUrl}/api/v1/system/info`, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${runtime.token}`,
        Accept: "application/json",
      },
      signal: controller.signal,
    });
    if (response.status !== 200) {
      return { ok: false, reason: `HTTP ${response.status}` };
    }
    /** @type {unknown} */
    const body = await response.json();
    if (!isRecord(body) || body.daemonInstanceId !== runtime.daemonInstanceId) {
      return {
        ok: false,
        reason: "daemonInstanceId mismatch in /api/v1/system/info response",
      };
    }
    return { ok: true };
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    return { ok: false, reason: detail };
  } finally {
    clearTimeout(timer);
  }
};

/** @param {readonly string[]} args @returns {Promise<void>} */
const defaultTaskkill = async (args) => {
  try {
    const killer = spawn("taskkill", args, {
      stdio: "ignore",
      windowsHide: true,
    });
    const controller = new AbortController();
    try {
      await Promise.race([
        once(killer, "exit", { signal: controller.signal }).catch(() => null),
        once(killer, "error", { signal: controller.signal }).catch(() => null),
        delay(FORCE_KILL_WAIT_MS, null, { signal: controller.signal }).catch(
          () => null
        ),
      ]);
    } finally {
      controller.abort();
    }
  } catch {
    // Ignore spawn/exit errors when process exits concurrently.
  }
};

/** @param {readonly string[]} filePaths @param {number} timeoutMs @param {number} pollIntervalMs @returns {Promise<string[]>} */
const waitForFilesRemoved = async (filePaths, timeoutMs, pollIntervalMs) => {
  const deadline = Date.now() + timeoutMs;
  /** @returns {Promise<string[]>} Remaining file paths that still exist after timeout. */
  const poll = async () => {
    const remainingFiles = filePaths.filter((filePath) =>
      fs.existsSync(filePath)
    );
    if (remainingFiles.length === 0) {
      return [];
    }
    const remainingMs = deadline - Date.now();
    if (remainingMs <= 0) {
      return filePaths.filter((filePath) => fs.existsSync(filePath));
    }
    await delay(Math.min(pollIntervalMs, remainingMs));
    return await poll();
  };
  return await poll();
};

/** @param {NodeJS.ProcessEnv} baseEnv @param {{ dataDir: string; homeDir: string; xdgConfigHome: string; appDataDir: string; localAppDataDir: string }} dirs @returns {NodeJS.ProcessEnv} */
const buildIsolatedEnv = (baseEnv, dirs) => {
  /** @type {NodeJS.ProcessEnv} */
  const childEnv = {};
  for (const [key, value] of Object.entries(baseEnv)) {
    if (value === undefined) {
      continue;
    }
    if (STRIPPED_ENV_KEYS.has(key.toLowerCase())) {
      continue;
    }
    childEnv[key] = value;
  }
  childEnv.HOME = dirs.homeDir;
  childEnv.USERPROFILE = dirs.homeDir;
  childEnv.XDG_CONFIG_HOME = dirs.xdgConfigHome;
  childEnv.APPDATA = dirs.appDataDir;
  childEnv.LOCALAPPDATA = dirs.localAppDataDir;
  childEnv.MALTOR_DATA_DIR = dirs.dataDir;
  childEnv.MALTOR_PORT = "0";
  childEnv.MALTOR_FORCE_FILE_SECRETS = "1";
  childEnv.MALTOR_HEADLESS_TRAY = "1";
  return childEnv;
};

/** @param {ChildMonitorState} state @returns {string} */
const formatOutputContext = (state) => {
  const parts = [];
  if (state.stderrTail.trim().length > 0) {
    parts.push(`stderr: ${state.stderrTail.trim()}`);
  }
  if (state.stdoutTail.trim().length > 0) {
    parts.push(`stdout: ${state.stdoutTail.trim()}`);
  }
  return parts.length > 0 ? ` (${parts.join(" | ")})` : "";
};

/** @param {import("node:child_process").ChildProcess} child @returns {ChildMonitorState} */
const attachChildMonitor = (child) => {
  /** @type {ChildMonitorState} */
  const state = {
    stdoutTail: "",
    stderrTail: "",
    spawnError: null,
    exited: false,
    exitCode: null,
    exitSignal: null,
    daemonPid: null,
  };
  child.stdout?.on("data", (chunk) => {
    state.stdoutTail = appendBoundedTail(
      state.stdoutTail,
      redactDiagnostics(chunkToUtf8(chunk))
    );
  });
  child.stderr?.on("data", (chunk) => {
    state.stderrTail = appendBoundedTail(
      state.stderrTail,
      redactDiagnostics(chunkToUtf8(chunk))
    );
  });
  child.once("error", (error) => {
    state.spawnError = error;
  });
  child.once("exit", (code, signal) => {
    state.exited = true;
    state.exitCode = code;
    state.exitSignal = signal;
  });
  return state;
};

/** @param {{ child: import("node:child_process").ChildProcess; state: ChildMonitorState; executablePath: string; runtimePath: string; timeoutMs: number; pollIntervalMs: number; fetchImpl: typeof fetch }} params @returns {Promise<RuntimeInfo>} */
const waitForPackagedReadiness = async (params) => {
  const deadline = Date.now() + params.timeoutMs;
  /** @param {string} lastReason @returns {Promise<RuntimeInfo>} */
  const poll = async (lastReason) => {
    if (params.state.spawnError !== null) {
      throw new Error(
        `Failed to spawn packaged executable ${params.executablePath}: ${params.state.spawnError.message}${formatOutputContext(params.state)}`,
        { cause: params.state.spawnError }
      );
    }
    if (params.state.exited) {
      await waitForStderrFlush(params.child);
      throw new Error(
        `Packaged executable exited early (code=${String(params.state.exitCode)}, signal=${String(params.state.exitSignal)}) before sidecar readiness${formatOutputContext(params.state)}`
      );
    }

    let nextReason = lastReason;
    const runtime = readRuntimeInfo(params.runtimePath);
    if (runtime === null) {
      nextReason = "waiting for valid runtime.json";
    } else {
      params.state.daemonPid = runtime.pid;
      const remainingForProbe = Math.max(100, deadline - Date.now());
      const probe = await probeSystemInfo(
        runtime,
        Math.min(PROBE_TIMEOUT_MS, remainingForProbe),
        params.fetchImpl
      );
      if (probe.ok) {
        return runtime;
      }
      nextReason = probe.reason;
    }

    const remaining = deadline - Date.now();
    if (remaining <= 0) {
      throw new Error(
        `Timed out after ${params.timeoutMs}ms waiting for packaged Electron + maltord readiness (${nextReason})${formatOutputContext(params.state)}`
      );
    }
    await delay(Math.min(params.pollIntervalMs, remaining));
    return await poll(nextReason);
  };
  return await poll("waiting for valid runtime.json");
};

/** @param {{ child: import("node:child_process").ChildProcess; state: ChildMonitorState; platform: DesktopPlatform; electronPid: number; daemonPid: number; lockPath: string; runtimePath: string; shutdownTimeoutMs: number; pollIntervalMs: number; taskkillImpl: TaskkillFn }} params @returns {Promise<void>} */
const shutdownPackagedAndVerifyCleanup = async (params) => {
  if (params.platform === "win32") {
    // Send WM_CLOSE first, then force-terminate ONLY the Electron PID (without /T)
    // so maltord.exe receives --parent-stdin-eof and performs graceful lock/runtime cleanup.
    await params.taskkillImpl(["/PID", String(params.electronPid)]);
    const exitedAfterClose = await waitForChildExit(
      params.child,
      Math.min(WINDOWS_WM_CLOSE_GRACE_MS, params.shutdownTimeoutMs)
    );
    if (!exitedAfterClose) {
      await params.taskkillImpl(["/PID", String(params.electronPid), "/F"]);
    }
  } else {
    try {
      params.child.kill("SIGTERM");
    } catch {
      // Process may have exited concurrently.
    }
  }

  const electronExited = await waitForChildExit(
    params.child,
    params.shutdownTimeoutMs
  );
  if (!electronExited) {
    throw new Error(
      `Packaged Electron process (pid=${params.electronPid}) did not exit within ${params.shutdownTimeoutMs}ms during shutdown${formatOutputContext(params.state)}`
    );
  }

  const daemonExited = await waitForPidDead(
    params.daemonPid,
    params.shutdownTimeoutMs,
    params.pollIntervalMs
  );
  if (!daemonExited) {
    throw new Error(
      `Bundled maltord sidecar (pid=${params.daemonPid}) did not exit within ${params.shutdownTimeoutMs}ms after Electron shutdown${formatOutputContext(params.state)}`
    );
  }

  const lingeringFiles = await waitForFilesRemoved(
    [params.lockPath, params.runtimePath],
    Math.min(5000, params.shutdownTimeoutMs),
    params.pollIntervalMs
  );
  if (lingeringFiles.length > 0) {
    throw new Error(
      `Packaged shutdown left behind runtime files: ${lingeringFiles.map((filePath) => path.basename(filePath)).join(", ")}${formatOutputContext(params.state)}`
    );
  }
};

/** @param {{ child: import("node:child_process").ChildProcess; state: ChildMonitorState; settleMs: number }} params @returns {Promise<void>} */
const verifyPostReadinessStability = async (params) => {
  if (params.settleMs <= 0) {
    return;
  }
  const exitedDuringSettle = await waitForChildExit(
    params.child,
    params.settleMs
  );
  if (exitedDuringSettle || params.state.exited) {
    await waitForStderrFlush(params.child);
    throw new Error(
      `Packaged executable crashed shortly after sidecar readiness (code=${String(params.state.exitCode)}, signal=${String(params.state.exitSignal)})${formatOutputContext(params.state)}`
    );
  }
};

/** @param {{ child: import("node:child_process").ChildProcess; state: ChildMonitorState; platform: DesktopPlatform; pollIntervalMs: number; taskkillImpl: TaskkillFn; rmDirImpl: (dirPath: string) => Promise<void>; dataDir: string; tempRoot: string; smokeFailed: boolean }} params @returns {Promise<void>} */
const forceCleanupAfterSmoke = async (params) => {
  if (params.child.exitCode === null && params.child.signalCode === null) {
    if (params.platform === "win32" && params.child.pid !== undefined) {
      await params.taskkillImpl(["/PID", String(params.child.pid), "/T", "/F"]);
    }
    try {
      params.child.kill(params.platform === "win32" ? undefined : "SIGKILL");
    } catch {
      // Process may have already exited.
    }
    await waitForChildExit(params.child, FORCE_KILL_WAIT_MS);
  }

  if (params.state.daemonPid !== null && isPidAlive(params.state.daemonPid)) {
    if (params.platform === "win32") {
      await params.taskkillImpl(["/PID", String(params.state.daemonPid), "/F"]);
    } else {
      try {
        process.kill(params.state.daemonPid, "SIGKILL");
      } catch {
        // Ignore ESRCH.
      }
    }
    await waitForPidDead(
      params.state.daemonPid,
      FORCE_KILL_WAIT_MS,
      params.pollIntervalMs
    );
  }

  // Clean dataDir strictly first (maltord is already dead), then remove tempRoot.
  // On Windows after taskkill /PID /F (without /T), Chromium helper processes (GPU/Crashpad)
  // can briefly retain handles inside user-data; warn instead of failing an already-passed smoke.
  try {
    await params.rmDirImpl(params.dataDir);
    await params.rmDirImpl(params.tempRoot);
  } catch (error) {
    const code = getErrnoCode(error);
    if (
      params.smokeFailed ||
      (params.platform === "win32" &&
        code !== null &&
        WINDOWS_TRANSIENT_RM_CODES.has(code))
    ) {
      const detail = error instanceof Error ? error.message : String(error);
      process.stderr.write(
        `Warning: could not remove temporary smoke directory ${params.tempRoot} (${detail})\n`
      );
      return;
    }
    throw error;
  }
};

/** @param {string} unpackedDir @param {string} [platform] @returns {string} */
export const resolvePackagedExecutable = (
  unpackedDir,
  platform = process.platform
) => {
  const normalizedPlatform = normalizePlatform(platform);
  const resolvedDir = path.resolve(unpackedDir);
  /** @type {string} */
  let executablePath;
  if (normalizedPlatform === "darwin") {
    executablePath = path.join(
      resolvedDir,
      "Maltor.app",
      "Contents",
      "MacOS",
      "Maltor"
    );
  } else if (normalizedPlatform === "win32") {
    executablePath = path.join(resolvedDir, "Maltor.exe");
  } else {
    executablePath = path.join(resolvedDir, "maltor");
  }
  assertRegularNonEmptyFile(executablePath, "Packaged Electron executable");
  return executablePath;
};

/** @param {string} unpackedDir @param {string} [platform] @returns {VerifiedPackagedLayout} */
export const verifyPackagedLayout = (
  unpackedDir,
  platform = process.platform
) => {
  const normalizedPlatform = normalizePlatform(platform);
  const resolvedDir = path.resolve(unpackedDir);
  const executablePath = resolvePackagedExecutable(
    resolvedDir,
    normalizedPlatform
  );
  const resourcesDir =
    normalizedPlatform === "darwin"
      ? path.join(resolvedDir, "Maltor.app", "Contents", "Resources")
      : path.join(resolvedDir, "resources");
  const sidecarName = sidecarBinaryName(normalizedPlatform);
  const sidecarPath = path.join(resourcesDir, "bin", sidecarName);
  const rendererIndexPath = path.join(resourcesDir, "renderer", "index.html");

  assertRegularNonEmptyFile(
    sidecarPath,
    `Packaged sidecar binary (${sidecarName})`
  );
  assertRegularNonEmptyFile(rendererIndexPath, "Packaged renderer index.html");

  return {
    platform: normalizedPlatform,
    unpackedDir: resolvedDir,
    executablePath,
    resourcesDir,
    sidecarPath,
    rendererIndexPath,
  };
};

/** @param {DesktopPlatform} platform @param {string} userDataDir @returns {string[]} */
const buildPackagedLaunchArgs = (platform, userDataDir) => [
  ...(platform === "linux" ? ["--no-sandbox"] : []),
  // Packaged builds enable EnableCookieEncryption; with HOME isolated to a temp dir,
  // macOS os_crypt would otherwise block ThreadPool shutdown on a Keychain login UI prompt.
  ...(platform === "darwin" ? ["--use-mock-keychain"] : []),
  `--user-data-dir=${userDataDir}`,
];

/** @param {RunPackagedSmokeOptions} options @returns {Promise<RunPackagedSmokeResult>} */
export const runPackagedSmoke = async (options) => {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const shutdownTimeoutMs =
    options.shutdownTimeoutMs ?? DEFAULT_SHUTDOWN_TIMEOUT_MS;
  const settleMs = options.settleMs ?? DEFAULT_SETTLE_MS;
  const pollIntervalMs = options.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS;
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    throw new Error(`Invalid timeoutMs: ${String(timeoutMs)}`);
  }
  if (!Number.isFinite(settleMs) || settleMs < 0) {
    throw new Error(`Invalid settleMs: ${String(settleMs)}`);
  }

  const layout = verifyPackagedLayout(
    options.unpackedDir,
    options.platform ?? process.platform
  );
  const spawnImpl = options.spawnImpl ?? spawn;
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const taskkillImpl = options.taskkillImpl ?? defaultTaskkill;
  const rmDirImpl = options.rmDirImpl ?? removeDirWithRetry;

  const tempRoot = fs.mkdtempSync(
    path.join(os.tmpdir(), "maltor-packaged-smoke-")
  );
  const dataDir = path.join(tempRoot, "data");
  const homeDir = path.join(tempRoot, "home");
  const xdgConfigHome = path.join(tempRoot, "xdg-config");
  const appDataDir = path.join(tempRoot, "appdata");
  const localAppDataDir = path.join(tempRoot, "local-appdata");
  const userDataDir = path.join(tempRoot, "user-data");
  for (const dir of [
    dataDir,
    homeDir,
    xdgConfigHome,
    appDataDir,
    localAppDataDir,
    userDataDir,
  ]) {
    fs.mkdirSync(dir, { recursive: true });
  }

  const runtimePath = path.join(dataDir, "runtime.json");
  const lockPath = path.join(dataDir, "maltord.lock");
  const launchArgs = buildPackagedLaunchArgs(layout.platform, userDataDir);
  const childEnv = buildIsolatedEnv(options.env ?? process.env, {
    dataDir,
    homeDir,
    xdgConfigHome,
    appDataDir,
    localAppDataDir,
  });

  const child = spawnImpl(layout.executablePath, launchArgs, {
    stdio: ["ignore", "pipe", "pipe"],
    env: childEnv,
    windowsHide: true,
  });
  const state = attachChildMonitor(child);

  let smokeFailed = false;
  try {
    if (child.pid === undefined) {
      if (state.spawnError !== null) {
        throw new Error(
          `Failed to launch packaged executable ${layout.executablePath}: ${state.spawnError.message}`,
          { cause: state.spawnError }
        );
      }
      throw new Error(
        `Failed to launch packaged executable ${layout.executablePath} (missing PID)`
      );
    }
    const electronPid = child.pid;

    const verifiedRuntime = await waitForPackagedReadiness({
      child,
      state,
      executablePath: layout.executablePath,
      runtimePath,
      timeoutMs,
      pollIntervalMs,
      fetchImpl,
    });
    state.daemonPid = verifiedRuntime.pid;

    await verifyPostReadinessStability({
      child,
      state,
      settleMs,
    });

    await shutdownPackagedAndVerifyCleanup({
      child,
      state,
      platform: layout.platform,
      electronPid,
      daemonPid: verifiedRuntime.pid,
      lockPath,
      runtimePath,
      shutdownTimeoutMs,
      pollIntervalMs,
      taskkillImpl,
    });

    return {
      platform: layout.platform,
      executablePath: layout.executablePath,
      baseUrl: verifiedRuntime.baseUrl,
      daemonInstanceId: verifiedRuntime.daemonInstanceId,
      electronPid,
      daemonPid: verifiedRuntime.pid,
    };
  } catch (error) {
    smokeFailed = true;
    throw error;
  } finally {
    await forceCleanupAfterSmoke({
      child,
      state,
      platform: layout.platform,
      pollIntervalMs,
      taskkillImpl,
      rmDirImpl,
      dataDir,
      tempRoot,
      smokeFailed,
    });
  }
};

if (import.meta.main) {
  try {
    const { values } = parseArgs({
      args: process.argv.slice(2),
      strict: true,
      options: {
        "unpacked-dir": { type: "string" },
        "timeout-ms": { type: "string" },
        platform: { type: "string" },
      },
    });
    const unpackedDir =
      typeof values["unpacked-dir"] === "string"
        ? values["unpacked-dir"].trim()
        : "";
    if (unpackedDir.length === 0) {
      throw new Error("Missing required option: --unpacked-dir <dir>");
    }
    /** @type {number | undefined} */
    let timeoutMs;
    if (typeof values["timeout-ms"] === "string") {
      const parsedTimeout = Number(values["timeout-ms"]);
      if (!Number.isInteger(parsedTimeout) || parsedTimeout <= 0) {
        throw new Error(
          `--timeout-ms must be a positive integer, got: ${values["timeout-ms"]}`
        );
      }
      timeoutMs = parsedTimeout;
    }
    const platform =
      typeof values.platform === "string" ? values.platform : undefined;

    const result = await runPackagedSmoke({
      unpackedDir,
      timeoutMs,
      platform,
    });
    process.stdout.write(
      `Packaged smoke passed (${result.platform}): executable=${result.executablePath} baseUrl=${result.baseUrl} daemonInstanceId=${result.daemonInstanceId}\n`
    );
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    process.stderr.write(`${msg}\n`);
    process.exitCode = 1;
  }
}
