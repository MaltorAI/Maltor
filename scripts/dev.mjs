import { spawn, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import { once } from "node:events";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { parseEnv } from "node:util";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");
const DEFAULT_DAEMON_HOST = "127.0.0.1";
const DEFAULT_DAEMON_PORT = 14_310;
const DEFAULT_WEB_PORT = 5173;
const MAX_WORKTREE_OFFSET = 2000;
const READINESS_TIMEOUT_MS = 60_000;
const READINESS_POLL_MS = 150;
const SHUTDOWN_GRACE_MS = 4000;
const FORCE_KILL_WAIT_MS = 1500;
const PNPM_CMD = process.platform === "win32" ? "pnpm.cmd" : "pnpm";

// WHATWG Fetch standard bad ports (subset covering dynamic/dev ranges plus standard restricted ports).
const FETCH_BAD_PORTS = new Set([
  1, 7, 9, 11, 13, 15, 17, 19, 20, 21, 22, 23, 25, 37, 42, 43, 53, 69, 77, 79,
  87, 95, 101, 102, 103, 104, 109, 110, 111, 113, 115, 117, 119, 123, 135, 137,
  139, 143, 161, 179, 389, 427, 465, 512, 513, 514, 515, 526, 530, 531, 532,
  540, 548, 554, 556, 563, 587, 601, 636, 989, 990, 993, 995, 1719, 1720, 1723,
  2049, 3659, 4045, 4190, 5060, 5061, 6000, 6566, 6665, 6666, 6667, 6668, 6669,
  6697, 10_080,
]);

/** @type {Record<number, string>} */
const PINO_LEVEL_LABELS = {
  10: "TRACE",
  20: "DEBUG",
  30: "INFO",
  40: "WARN",
  50: "ERROR",
  60: "FATAL",
};

const OMITTED_LOG_KEYS = new Set([
  "level",
  "time",
  "pid",
  "hostname",
  "service",
  "daemonInstanceId",
  "msg",
]);

const SENSITIVE_KEY_PATTERN = /token|auth|secret|password|cookie/iu;

/**
 * @param {string} rawPath Path that may begin with `~`.
 * @returns {string} Expanded path.
 */
const expandHomePath = (rawPath) =>
  rawPath.replace(/^~(?=[\\/]|$)/u, os.homedir());

/**
 * @param {NodeJS.ProcessEnv} env Environment map.
 * @param {string} key Variable name.
 * @returns {string | undefined} Non-empty trimmed value or undefined.
 */
const readEnvValue = (env, key) => {
  const raw = env[key]?.trim();
  return raw !== undefined && raw.length > 0 ? raw : undefined;
};

/**
 * Loads `<repoRoot>/.env` then `<repoRoot>/.env.local` without overwriting keys
 * already set in `baseEnv`.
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
    const filePath = path.join(REPO_ROOT, filename);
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
 * @param {string} raw Raw string value.
 * @param {string} envName Env variable name for diagnostics.
 * @param {number} min Minimum allowed integer.
 * @param {number} max Maximum allowed integer.
 * @returns {number} Validated integer.
 */
const parseIntInRange = (raw, envName, min, max) => {
  if (!/^\d+$/u.test(raw)) {
    throw new Error(
      `Invalid ${envName} value "${raw}". Expected an integer between ${String(min)} and ${String(max)}.`
    );
  }
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(
      `Invalid ${envName} value "${raw}". Expected an integer between ${String(min)} and ${String(max)}.`
    );
  }
  return value;
};

/**
 * Detects whether the current checkout is a secondary Git worktree (`.git` is a file).
 *
 * @param {string} repoRoot Repository root directory.
 * @returns {boolean} True when `.git` is a file.
 */
const isSecondaryWorktree = (repoRoot) => {
  const gitPath = path.join(repoRoot, ".git");
  try {
    return fs.lstatSync(gitPath).isFile();
  } catch {
    return false;
  }
};

/**
 * Derives a deterministic port offset in `1..MAX_WORKTREE_OFFSET` skipping
 * WHATWG Fetch bad ports for both daemon and web ports.
 *
 * @param {string} hashHex Hex digest derived from canonical worktree path.
 * @returns {number} Safe port offset.
 */
const deriveWorktreePortOffset = (hashHex) => {
  const seed = Number.parseInt(hashHex.slice(0, 8), 16);
  const start = (seed % MAX_WORKTREE_OFFSET) + 1;
  for (let step = 0; step < MAX_WORKTREE_OFFSET; step += 1) {
    const candidate = ((start - 1 + step) % MAX_WORKTREE_OFFSET) + 1;
    const daemonCandidate = DEFAULT_DAEMON_PORT + candidate;
    const webCandidate = DEFAULT_WEB_PORT + candidate;
    if (
      !FETCH_BAD_PORTS.has(daemonCandidate) &&
      !FETCH_BAD_PORTS.has(webCandidate)
    ) {
      return candidate;
    }
  }
  return start;
};

/**
 * @typedef {object} DevConfig
 * @property {"web" | "desktop"} mode Selected dev launch mode.
 * @property {string} daemonHost Daemon bind host.
 * @property {number} daemonPort Daemon HTTP/WS port.
 * @property {number} webPort Web Vite dev server port.
 * @property {string} dataDir Daemon data directory.
 * @property {string | undefined} desktopUserData Optional desktop userData override.
 * @property {boolean} isWorktreeIsolated Whether automatic worktree isolation is active.
 * @property {string | undefined} worktreeHash Deterministic 8-char worktree hash.
 * @property {number} portOffset Effective port offset.
 * @property {string} allowedOrigins Comma-separated Origin allowlist for daemon.
 */

/**
 * Merges default web dev origins with any user-configured `MALTOR_ALLOWED_ORIGINS`.
 *
 * @param {number} webPort Active Vite port.
 * @param {NodeJS.ProcessEnv} env Merged environment.
 * @returns {string} Comma-separated origin list.
 */
const mergeAllowedOrigins = (webPort, env) => {
  const origins = new Set([
    `http://127.0.0.1:${String(webPort)}`,
    `http://localhost:${String(webPort)}`,
  ]);
  const existingOrigins = readEnvValue(env, "MALTOR_ALLOWED_ORIGINS");
  if (existingOrigins !== undefined) {
    for (const item of existingOrigins.split(",")) {
      const trimmed = item.trim();
      if (trimmed.length > 0) {
        origins.add(trimmed);
      }
    }
  }
  return [...origins].join(",");
};

/**
 * Resolves daemon data dir and optional desktop userData dir.
 *
 * @param {NodeJS.ProcessEnv} env Merged environment.
 * @param {boolean} isWorktreeIsolated Whether worktree auto-isolation applies.
 * @param {string} hash8 Short worktree hash.
 * @returns {{ dataDir: string; desktopUserData: string | undefined }} Resolved paths.
 */
const resolveDevDirectories = (env, isWorktreeIsolated, hash8) => {
  const explicitDataDir = readEnvValue(env, "MALTOR_DATA_DIR");
  const explicitDesktopUserData = readEnvValue(env, "MALTOR_DESKTOP_USER_DATA");

  let dataDir;
  if (explicitDataDir !== undefined) {
    dataDir = path.resolve(expandHomePath(explicitDataDir));
  } else if (isWorktreeIsolated) {
    dataDir = path.join(os.homedir(), ".maltor-dev", "worktrees", hash8);
  } else {
    dataDir = path.join(os.homedir(), ".maltor-dev");
  }

  let desktopUserData;
  if (explicitDesktopUserData !== undefined) {
    desktopUserData = path.resolve(expandHomePath(explicitDesktopUserData));
  } else if (isWorktreeIsolated) {
    desktopUserData = path.join(dataDir, "desktop-user-data");
  }

  return { dataDir, desktopUserData };
};

/**
 * @param {"web" | "desktop"} mode Dev mode.
 * @param {NodeJS.ProcessEnv} env Merged environment.
 * @returns {DevConfig} Resolved dev configuration.
 */
const resolveDevConfig = (mode, env) => {
  const explicitDaemonHost = readEnvValue(env, "MALTOR_HOST");
  const explicitDaemonPort = readEnvValue(env, "MALTOR_PORT");
  const explicitWebPort = readEnvValue(env, "MALTOR_WEB_PORT");
  const explicitDataDir = readEnvValue(env, "MALTOR_DATA_DIR");
  const explicitOffset = readEnvValue(env, "MALTOR_PORT_OFFSET");

  const worktree = isSecondaryWorktree(REPO_ROOT);
  const realRoot = fs.realpathSync(REPO_ROOT);
  const fullHash = crypto.createHash("sha256").update(realRoot).digest("hex");
  const hash8 = fullHash.slice(0, 8);

  const hasExplicitIsolationOverride =
    explicitDaemonPort !== undefined ||
    explicitWebPort !== undefined ||
    explicitDataDir !== undefined ||
    explicitOffset !== undefined;
  const isWorktreeIsolated = worktree && !hasExplicitIsolationOverride;

  let portOffset = 0;
  if (explicitOffset !== undefined) {
    portOffset = parseIntInRange(
      explicitOffset,
      "MALTOR_PORT_OFFSET",
      0,
      40_000
    );
  } else if (isWorktreeIsolated) {
    portOffset = deriveWorktreePortOffset(fullHash);
  }

  const daemonPort =
    explicitDaemonPort === undefined
      ? DEFAULT_DAEMON_PORT + portOffset
      : parseIntInRange(explicitDaemonPort, "MALTOR_PORT", 1, 65_535);
  const webPort =
    explicitWebPort === undefined
      ? DEFAULT_WEB_PORT + portOffset
      : parseIntInRange(explicitWebPort, "MALTOR_WEB_PORT", 1, 65_535);

  if (daemonPort > 65_535 || webPort > 65_535) {
    throw new Error(
      `Derived port out of range (daemon=${String(daemonPort)}, web=${String(webPort)}). Adjust MALTOR_PORT_OFFSET.`
    );
  }

  const { dataDir, desktopUserData } = resolveDevDirectories(
    env,
    isWorktreeIsolated,
    hash8
  );

  return {
    mode,
    daemonHost: explicitDaemonHost ?? DEFAULT_DAEMON_HOST,
    daemonPort,
    webPort,
    dataDir,
    desktopUserData,
    isWorktreeIsolated,
    worktreeHash: isWorktreeIsolated ? hash8 : undefined,
    portOffset,
    allowedOrigins: mergeAllowedOrigins(webPort, env),
  };
};

/**
 * Probes whether a loopback TCP port is available to bind.
 *
 * @param {string} host Bind host.
 * @param {number} port Port number.
 * @param {string} label Human-readable service label.
 * @param {string} envHint Env var name to override this port.
 */
const assertPortAvailable = async (host, port, label, envHint) => {
  const server = net.createServer();
  server.unref();
  try {
    const listening = once(server, "listening");
    server.listen(port, host);
    await listening;
  } catch (error) {
    const code =
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      typeof error.code === "string"
        ? error.code
        : "UNKNOWN";
    throw new Error(
      `Port ${String(port)} on ${host} (${label}) is unavailable (${code}). Set ${envHint} or MALTOR_PORT_OFFSET in your shell or .env.local to use a different port.`,
      { cause: error }
    );
  } finally {
    if (server.listening) {
      server.close();
      await once(server, "close");
    }
  }
};

/**
 * Checks whether a PID is still alive.
 *
 * @param {number} pid Process ID.
 * @returns {boolean} True if process exists.
 */
const isPidAlive = (pid) => {
  if (!Number.isInteger(pid) || pid <= 0) {
    return false;
  }
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    const code =
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      typeof error.code === "string"
        ? error.code
        : undefined;
    return code !== "ESRCH";
  }
};

/**
 * Formats a single daemon stdout line, pretty-printing Pino JSON safely without
 * leaking tokens or sensitive fields.
 *
 * @param {string} line Raw line from daemon stdout.
 * @returns {string} Formatted output text.
 */
const formatDaemonLine = (line) => {
  const trimmed = line.trim();
  if (!trimmed.startsWith("{")) {
    return line;
  }

  /** @type {unknown} */
  let parsed;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return line;
  }

  if (typeof parsed !== "object" || parsed === null) {
    return line;
  }

  const rawLevel = "level" in parsed ? parsed.level : undefined;
  const rawTime = "time" in parsed ? parsed.time : undefined;
  const rawMsg = "msg" in parsed ? parsed.msg : undefined;
  const levelNum = typeof rawLevel === "number" ? rawLevel : 30;
  const levelLabel = PINO_LEVEL_LABELS[levelNum] ?? String(levelNum);
  const timestamp =
    typeof rawTime === "number"
      ? new Date(rawTime).toISOString().slice(11, 23)
      : new Date().toISOString().slice(11, 23);
  const message =
    typeof rawMsg === "string" && rawMsg.length > 0 ? rawMsg : "event";

  /** @type {string[]} */
  const details = [];
  for (const [key, value] of Object.entries(parsed)) {
    if (OMITTED_LOG_KEYS.has(key) || SENSITIVE_KEY_PATTERN.test(key)) {
      continue;
    }
    if (
      typeof value === "string" ||
      typeof value === "number" ||
      typeof value === "boolean"
    ) {
      details.push(`${key}=${String(value)}`);
    }
  }

  const suffix = details.length > 0 ? ` (${details.join(" ")})` : "";
  return `${timestamp} ${levelLabel} ${message}${suffix}`;
};

/**
 * Streams line-buffered prefixed output from a child stream.
 *
 * @param {NodeJS.ReadableStream | null} stream Child readable stream.
 * @param {string} tag Prefix label (e.g., "daemon").
 * @param {NodeJS.WriteStream} target Destination stdout/stderr.
 * @param {(line: string) => string} [formatter] Optional per-line formatter.
 */
const pipePrefixed = (stream, tag, target, formatter) => {
  if (stream === null) {
    return;
  }
  let remainder = "";
  stream.setEncoding("utf-8");
  stream.on("data", (chunk) => {
    const text = typeof chunk === "string" ? chunk : String(chunk);
    const lines = `${remainder}${text}`.split(/\r?\n/u);
    remainder = lines.pop() ?? "";
    for (const line of lines) {
      if (line.length === 0) {
        continue;
      }
      const formatted = formatter === undefined ? line : formatter(line);
      target.write(`[${tag}] ${formatted}\n`);
    }
  });
  stream.on("end", () => {
    if (remainder.length > 0) {
      const formatted =
        formatter === undefined ? remainder : formatter(remainder);
      target.write(`[${tag}] ${formatted}\n`);
      remainder = "";
    }
  });
};

/**
 * Runs the initial `@maltor/contract` build so `dist/` exists before consumers start.
 *
 * @param {NodeJS.ProcessEnv} env Environment map.
 */
const buildContractInitial = (env) => {
  process.stdout.write("[contract] Building @maltor/contract...\n");
  const result = spawnSync(
    PNPM_CMD,
    ["--filter", "@maltor/contract", "build"],
    {
      cwd: REPO_ROOT,
      env,
      shell: process.platform === "win32",
      stdio: "inherit",
    }
  );
  if (result.error !== undefined) {
    throw result.error;
  }
  if (result.status !== 0) {
    throw new Error(
      `Initial @maltor/contract build failed with exit code ${String(result.status ?? 1)}.`
    );
  }
};

/**
 * Reads `<dataDir>/runtime.json` safely without touching its bearer token.
 *
 * @param {string} runtimeFilePath Path to `runtime.json`.
 * @param {number} expectedPort Expected daemon port.
 * @returns {{ pid: number; baseUrl: string } | null} Live runtime info or null.
 */
const readLiveDaemonRuntime = (runtimeFilePath, expectedPort) => {
  if (!fs.existsSync(runtimeFilePath)) {
    return null;
  }
  try {
    const raw = fs.readFileSync(runtimeFilePath, "utf-8");
    /** @type {unknown} */
    const parsed = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) {
      return null;
    }
    const rawPort = "port" in parsed ? parsed.port : undefined;
    const rawPid = "pid" in parsed ? parsed.pid : undefined;
    const rawBaseUrl = "baseUrl" in parsed ? parsed.baseUrl : undefined;
    if (
      typeof rawPort !== "number" ||
      typeof rawPid !== "number" ||
      typeof rawBaseUrl !== "string"
    ) {
      return null;
    }
    if (rawPort !== expectedPort || !isPidAlive(rawPid)) {
      return null;
    }
    return { pid: rawPid, baseUrl: rawBaseUrl };
  } catch {
    return null;
  }
};

/**
 * Probes whether the Web dev server is serving HTTP 200.
 *
 * @param {string} webUrl Web server base URL.
 * @returns {Promise<boolean>} True if HTTP 200 returned.
 */
const isWebReady = async (webUrl) => {
  try {
    const response = await fetch(webUrl, {
      method: "GET",
      signal: AbortSignal.timeout(1000),
    });
    return response.status === 200;
  } catch {
    return false;
  }
};

/**
 * @typedef {object} ManagedChild
 * @property {string} name Display prefix for the child process.
 * @property {import("node:child_process").ChildProcess} child Spawned Node child process handle.
 * @property {boolean} exited Whether the child process has exited.
 */

/**
 * Waits until a managed child exits or the timeout elapses.
 *
 * @param {ManagedChild} entry Managed child descriptor.
 * @param {number} timeoutMs Timeout in milliseconds.
 * @returns {Promise<boolean>} True if exited within timeout.
 */
const waitForChildExit = async (entry, timeoutMs) => {
  if (
    entry.exited ||
    entry.child.exitCode !== null ||
    entry.child.signalCode !== null
  ) {
    return true;
  }
  const controller = new AbortController();
  try {
    const exited = once(entry.child, "exit", { signal: controller.signal })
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

/**
 * Sends a signal to a child process tree.
 *
 * @param {ManagedChild} entry Managed child.
 * @param {NodeJS.Signals} signal POSIX signal.
 * @param {boolean} force On Windows, pass `/F` to `taskkill`.
 */
const signalProcessTree = (entry, signal, force) => {
  const { pid } = entry.child;
  if (pid === undefined || entry.exited) {
    return;
  }
  if (process.platform === "win32") {
    const args = force
      ? ["/PID", String(pid), "/T", "/F"]
      : ["/PID", String(pid), "/T"];
    spawnSync("taskkill", args, { stdio: "ignore" });
    return;
  }
  try {
    process.kill(-pid, signal);
  } catch {
    try {
      entry.child.kill(signal);
    } catch {
      // Process already exited.
    }
  }
};

/**
 * Waits until an external PID (such as the nested `maltord` process) exits.
 *
 * @param {number} pid Process ID.
 * @param {number} timeoutMs Maximum wait time.
 * @returns {Promise<boolean>} True if process exited.
 */
const waitForPidDead = async (pid, timeoutMs) => {
  const deadline = Date.now() + timeoutMs;

  const poll = async () => {
    if (!isPidAlive(pid)) {
      return true;
    }
    const remaining = deadline - Date.now();
    if (remaining <= 0) {
      return !isPidAlive(pid);
    }
    await delay(Math.min(50, remaining));
    return await poll();
  };

  return await poll();
};

/**
 * Parses CLI mode (`web` or `desktop`).
 *
 * @param {readonly string[]} argv CLI arguments after script path.
 * @returns {"web" | "desktop"} Selected mode.
 */
const parseMode = (argv) => {
  const [first] = argv;
  if (first === undefined || first === "web") {
    return "web";
  }
  if (first === "desktop") {
    return "desktop";
  }
  throw new Error(
    `Unknown dev mode "${first}". Usage: node scripts/dev.mjs [web|desktop]`
  );
};

const main = async () => {
  const mode = parseMode(process.argv.slice(2));
  const mergedEnv = loadRepoEnv(process.env);
  const config = resolveDevConfig(mode, mergedEnv);

  await assertPortAvailable(
    config.daemonHost,
    config.daemonPort,
    "maltord daemon",
    "MALTOR_PORT"
  );
  await assertPortAvailable(
    "127.0.0.1",
    config.webPort,
    "Vite web dev server",
    "MALTOR_WEB_PORT"
  );

  buildContractInitial(mergedEnv);

  /** @type {ManagedChild[]} */
  const children = [];
  const lifecycle = new EventTarget();
  let shuttingDown = false;
  let trackedDaemonPid = 0;
  let finalExitCode = 0;

  /** @type {Promise<void> | null} */
  let shutdownPromise = null;

  /**
   * Stops all spawned child process trees cleanly.
   *
   * @param {string} reason Shutdown reason.
   * @param {number} exitCode Desired exit code.
   */
  const shutdownAll = async (reason, exitCode) => {
    if (shutdownPromise !== null) {
      await shutdownPromise;
      return;
    }
    shuttingDown = true;
    finalExitCode = exitCode;

    shutdownPromise = (async () => {
      process.stdout.write(`\n[dev] Stopping dev processes (${reason})...\n`);

      for (const entry of children) {
        signalProcessTree(entry, "SIGTERM", false);
      }

      const settled = await Promise.all(
        children.map(
          async (entry) => await waitForChildExit(entry, SHUTDOWN_GRACE_MS)
        )
      );

      if (trackedDaemonPid > 0 && isPidAlive(trackedDaemonPid)) {
        await waitForPidDead(trackedDaemonPid, SHUTDOWN_GRACE_MS);
      }

      for (let i = 0; i < children.length; i += 1) {
        const entry = children[i];
        if (entry !== undefined && settled[i] !== true && !entry.exited) {
          signalProcessTree(entry, "SIGKILL", true);
        }
      }

      await Promise.all(
        children.map(
          async (entry) => await waitForChildExit(entry, FORCE_KILL_WAIT_MS)
        )
      );

      if (trackedDaemonPid > 0 && isPidAlive(trackedDaemonPid)) {
        try {
          process.kill(trackedDaemonPid, "SIGKILL");
        } catch {
          // Process already exited.
        }
        await waitForPidDead(trackedDaemonPid, FORCE_KILL_WAIT_MS);
      }
    })().finally(() => {
      lifecycle.dispatchEvent(new Event("shutdown-complete"));
    });

    await shutdownPromise;
  };

  /**
   * Spawns a workspace pnpm script as a managed child process tree.
   *
   * @param {string} name Display prefix.
   * @param {string[]} args Arguments for `pnpm`.
   * @param {NodeJS.ProcessEnv} env Child environment.
   * @param {{ formatJsonLogs?: boolean; allowCleanExit?: boolean }} [options] Spawn options.
   * @returns {ManagedChild} Managed child descriptor.
   */
  const spawnManaged = (name, args, env, options = {}) => {
    const child = spawn(PNPM_CMD, args, {
      cwd: REPO_ROOT,
      env,
      shell: process.platform === "win32",
      detached: process.platform !== "win32",
      stdio: ["ignore", "pipe", "pipe"],
    });

    /** @type {ManagedChild} */
    const entry = { name, child, exited: false };
    children.push(entry);

    pipePrefixed(
      child.stdout,
      name,
      process.stdout,
      options.formatJsonLogs === true ? formatDaemonLine : undefined
    );
    pipePrefixed(child.stderr, name, process.stderr);

    child.once("exit", (code, signal) => {
      entry.exited = true;
      if (shuttingDown) {
        return;
      }
      if (options.allowCleanExit === true && code === 0) {
        void shutdownAll(`${name} closed`, 0);
        return;
      }
      const detail =
        signal === null ? `code ${String(code ?? 1)}` : `signal ${signal}`;
      process.stderr.write(`[dev] ${name} exited unexpectedly (${detail}).\n`);
      void shutdownAll(`${name} exited`, code === 0 ? 1 : (code ?? 1));
    });

    return entry;
  };

  /**
   * @param {NodeJS.Signals} signal OS termination signal.
   */
  const handleSignal = (signal) => {
    void shutdownAll(signal, 0);
  };

  const waitForActiveShutdown = async () => {
    if (shutdownPromise !== null) {
      await shutdownPromise;
    }
  };

  process.once("SIGINT", () => {
    handleSignal("SIGINT");
  });
  process.once("SIGTERM", () => {
    handleSignal("SIGTERM");
  });
  if (process.platform === "win32") {
    process.once("SIGBREAK", () => {
      handleSignal("SIGBREAK");
    });
  }

  const contractEntry = spawnManaged(
    "contract",
    ["--filter", "@maltor/contract", "dev"],
    mergedEnv
  );

  const daemonEnv = {
    ...mergedEnv,
    MALTOR_HOST: config.daemonHost,
    MALTOR_PORT: String(config.daemonPort),
    MALTOR_DATA_DIR: config.dataDir,
    MALTOR_ALLOWED_ORIGINS: config.allowedOrigins,
  };
  const daemonEntry = spawnManaged(
    "daemon",
    ["--filter", "@maltor/daemon", "dev"],
    daemonEnv,
    { formatJsonLogs: true }
  );

  const webEnv = {
    ...mergedEnv,
    MALTOR_WEB_PORT: String(config.webPort),
  };
  const webEntry = spawnManaged(
    "web",
    ["--filter", "@maltor/web", "dev"],
    webEnv
  );

  const webUrl = `http://127.0.0.1:${String(config.webPort)}`;
  const daemonUrl = `http://${config.daemonHost}:${String(config.daemonPort)}`;
  const runtimeFilePath = path.join(config.dataDir, "runtime.json");
  const daemonLogPath = path.join(config.dataDir, "logs", "daemon.log");

  const deadline = Date.now() + READINESS_TIMEOUT_MS;
  let webReady = false;
  /** @type {{ pid: number; baseUrl: string } | null} */
  let daemonRuntime = null;

  /**
   * @returns {Promise<"ready" | "aborted">} Readiness outcome.
   */
  const waitForReady = async () => {
    if (shuttingDown) {
      return "aborted";
    }
    if (contractEntry.exited || daemonEntry.exited || webEntry.exited) {
      await shutdownAll("child exited before ready", 1);
      return "aborted";
    }

    if (!webReady) {
      webReady = await isWebReady(webUrl);
    }
    if (daemonRuntime === null) {
      daemonRuntime = readLiveDaemonRuntime(runtimeFilePath, config.daemonPort);
      if (daemonRuntime !== null) {
        trackedDaemonPid = daemonRuntime.pid;
      }
    }

    if (webReady && daemonRuntime !== null) {
      return "ready";
    }

    const remaining = deadline - Date.now();
    if (remaining <= 0) {
      const missing = [
        ...(webReady ? [] : [`Web UI (${webUrl})`]),
        ...(daemonRuntime === null
          ? [`Daemon runtime (${runtimeFilePath})`]
          : []),
      ].join(" and ");
      process.stderr.write(
        `[dev] Timed out waiting for ${missing} to become ready.\n`
      );
      await shutdownAll("startup timeout", 1);
      return "aborted";
    }

    await delay(Math.min(READINESS_POLL_MS, remaining));
    return await waitForReady();
  };

  const readiness = await waitForReady();
  if (readiness !== "ready" || shuttingDown) {
    await waitForActiveShutdown();
    process.exitCode = finalExitCode;
    return;
  }

  const bannerLines = [
    "",
    "Maltor dev ready",
    `  Web UI:       ${webUrl}`,
    `  Daemon API:   ${daemonUrl}`,
    `  Runtime file: ${runtimeFilePath}`,
    `  Daemon logs:  ${daemonLogPath}`,
  ];
  if (config.isWorktreeIsolated && config.worktreeHash !== undefined) {
    bannerLines.push(
      `  Worktree:     isolated #${config.worktreeHash} (offset +${String(config.portOffset)})`
    );
  }
  bannerLines.push("");
  process.stdout.write(`${bannerLines.join("\n")}\n`);

  if (mode === "desktop") {
    /** @type {NodeJS.ProcessEnv} */
    const desktopEnv = {
      ...mergedEnv,
      MALTOR_DEV_WEB_URL: webUrl,
      MALTOR_DEV_RUNTIME_FILE: runtimeFilePath,
    };
    if (config.desktopUserData !== undefined) {
      desktopEnv.MALTOR_DESKTOP_USER_DATA = config.desktopUserData;
    }
    spawnManaged(
      "desktop",
      ["--filter", "@maltor/desktop", "dev"],
      desktopEnv,
      { allowCleanExit: true }
    );
  }

  if (!shuttingDown) {
    await once(lifecycle, "shutdown-complete");
  }
  await waitForActiveShutdown();
  process.exitCode = finalExitCode;
};

try {
  await main();
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`[dev] ${message}\n`);
  process.exitCode = 1;
}
