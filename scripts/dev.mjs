import { spawn, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import { once } from "node:events";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { parseEnv } from "node:util";

const ROOT = path.resolve(import.meta.dirname, "..");
const [DEF_HOST, DEF_DPORT, DEF_WPORT] = ["127.0.0.1", 14_310, 5173];
const [MAX_OFF, READY_MS, GRACE_MS] = [2000, 120_000, 4000];
const IS_WIN = process.platform === "win32";
const [PNPM, CARGO] = IS_WIN ? ["pnpm.cmd", "cargo.exe"] : ["pnpm", "cargo"];
const BAD_PORTS = new Set([6000, 6566, 6665, 6666, 6667, 6668, 6669, 6697]);
const LOOPBACK = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);

/** @typedef {{ name: string; child: import("node:child_process").ChildProcess; exited: boolean }} Child */

/**
 * Reads a non-empty trimmed env value.
 * @param {NodeJS.ProcessEnv} env Environment map.
 * @param {string} key Variable name.
 * @returns {string | undefined} Trimmed value or undefined.
 */
const envOf = (env, key) => {
  const val = env[key]?.trim();
  return val !== undefined && val.length > 0 ? val : undefined;
};

/**
 * Loads `.env` and `.env.local` without overwriting pre-existing env keys.
 * @param {NodeJS.ProcessEnv} base Base environment.
 * @returns {NodeJS.ProcessEnv} Merged environment.
 */
const loadEnv = (base) => {
  const out = { ...base };
  const keep = new Set(Object.keys(base).filter((k) => base[k] !== undefined));
  for (const name of [".env", ".env.local"]) {
    const file = path.join(ROOT, name);
    if (!fs.existsSync(file)) {
      continue;
    }
    for (const [k, v] of Object.entries(
      parseEnv(fs.readFileSync(file, "utf-8"))
    )) {
      if (!keep.has(k) && v !== undefined) {
        out[k] = v;
      }
    }
  }
  return out;
};

/**
 * Parses a bounded integer env var.
 * @param {string} raw Raw string.
 * @param {string} name Env var name.
 * @param {number} min Minimum value.
 * @param {number} max Maximum value.
 * @returns {number} Validated integer.
 */
const intIn = (raw, name, min, max) => {
  const num = Number(raw);
  if (!/^\d+$/u.test(raw) || !Number.isInteger(num) || num < min || num > max) {
    throw new Error(`Invalid ${name} "${raw}" (expected ${min}..${max}).`);
  }
  return num;
};

/**
 * Picks a deterministic offset in 1..2000 skipping WHATWG bad ports.
 * @param {string} hex SHA-256 hex digest of canonical repo root.
 * @returns {number} Safe port offset.
 */
const pickOffset = (hex) => {
  const start = (Number.parseInt(hex.slice(0, 8), 16) % MAX_OFF) + 1;
  for (let i = 0; i < MAX_OFF; i += 1) {
    const candidate = ((start - 1 + i) % MAX_OFF) + 1;
    if (
      !BAD_PORTS.has(DEF_DPORT + candidate) &&
      !BAD_PORTS.has(DEF_WPORT + candidate)
    ) {
      return candidate;
    }
  }
  return start;
};

/**
 * Detects whether this checkout is a secondary git worktree.
 * @returns {boolean} True if `.git` is a file.
 */
const isWorktree = () => {
  try {
    return fs.lstatSync(path.join(ROOT, ".git")).isFile();
  } catch {
    return false;
  }
};

/**
 * Resolves dev ports, data directory, origins, and worktree isolation.
 * @param {"web" | "desktop"} mode Launch mode.
 * @param {NodeJS.ProcessEnv} env Merged environment.
 */
const resolveCfg = (mode, env) => {
  const eHost = envOf(env, "MALTOR_HOST");
  const eD = envOf(env, "MALTOR_PORT");
  const eW = envOf(env, "MALTOR_WEB_PORT");
  const eDir = envOf(env, "MALTOR_DATA_DIR");
  const eOff = envOf(env, "MALTOR_PORT_OFFSET");
  const hex = crypto
    .createHash("sha256")
    .update(fs.realpathSync(ROOT))
    .digest("hex");
  const hash8 = hex.slice(0, 8);
  const isolated =
    isWorktree() &&
    eD === undefined &&
    eW === undefined &&
    eDir === undefined &&
    eOff === undefined;
  let offset = isolated ? pickOffset(hex) : 0;
  if (eOff !== undefined) {
    offset = intIn(eOff, "MALTOR_PORT_OFFSET", 0, 40_000);
  }
  const dPort =
    eD === undefined ? DEF_DPORT + offset : intIn(eD, "MALTOR_PORT", 1, 65_535);
  const wPort =
    eW === undefined
      ? DEF_WPORT + offset
      : intIn(eW, "MALTOR_WEB_PORT", 1, 65_535);
  if (dPort > 65_535 || wPort > 65_535) {
    throw new Error(`Port out of range (daemon=${dPort}, web=${wPort}).`);
  }
  const origins = new Set([
    `http://127.0.0.1:${wPort}`,
    `http://localhost:${wPort}`,
  ]);
  for (const item of (envOf(env, "MALTOR_ALLOWED_ORIGINS") ?? "").split(",")) {
    const trimmed = item.trim();
    if (trimmed.length > 0) {
      origins.add(trimmed);
    }
  }
  let dataDir = path.join(os.homedir(), ".maltor-dev");
  if (eDir !== undefined) {
    dataDir = path.resolve(eDir.replace(/^~(?=[\\/]|$)/u, os.homedir()));
  } else if (isolated) {
    dataDir = path.join(dataDir, "worktrees", hash8);
  }
  return {
    mode,
    host: eHost ?? DEF_HOST,
    dPort,
    wPort,
    dataDir,
    origins: [...origins].join(","),
    wt: isolated ? hash8 : undefined,
    offset,
  };
};

/**
 * Persists a random 0600 token per worktree so restarts keep browser auth valid.
 * @param {string} dir Daemon data directory.
 */
const devToken = (dir) => {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = path.join(dir, ".dev-token");
  const stat = fs.lstatSync(file, { throwIfNoEntry: false });
  if (stat?.isSymbolicLink() === true) {
    throw new Error(`Refusing symlinked dev token: ${file}`);
  }
  if (stat !== undefined && !stat.isFile()) {
    throw new Error(`Dev token path is not a regular file: ${file}`);
  }
  let token =
    stat?.isFile() === true ? fs.readFileSync(file, "utf-8").trim() : "";
  if (!/^[0-9a-f]{64}$/iu.test(token)) {
    token = crypto.randomBytes(32).toString("hex");
    fs.writeFileSync(file, `${token}\n`, { mode: 0o600 });
  }
  if (!IS_WIN) {
    fs.chmodSync(file, 0o600);
  }
  return { token, file };
};

/**
 * Probes whether a TCP port can be bound on host.
 * @param {string} host Bind host.
 * @param {number} port Port number.
 * @param {string} hint Env override hint.
 */
const assertPort = async (host, port, hint) => {
  const srv = net.createServer().unref();
  try {
    const up = once(srv, "listening");
    srv.listen(port, host);
    await up;
  } catch (error) {
    throw new Error(
      `Port ${port} on ${host} unavailable. Set ${hint} or MALTOR_PORT_OFFSET.`,
      { cause: error }
    );
  } finally {
    if (srv.listening) {
      srv.close();
      await once(srv, "close");
    }
  }
};

/**
 * Pipes child output lines prefixed with `[tag]`.
 * @param {NodeJS.ReadableStream | null} stream Child stream.
 * @param {string} tag Prefix tag.
 * @param {NodeJS.WriteStream} out Output stream.
 */
const pipe = (stream, tag, out) => {
  if (!stream) {
    return;
  }
  let buf = "";
  stream.setEncoding("utf-8");
  stream.on("data", (chunk) => {
    const lines = `${buf}${String(chunk)}`.split(/\r?\n/u);
    buf = lines.pop() ?? "";
    for (const line of lines) {
      if (line.length > 0) {
        out.write(`[${tag}] ${line}\n`);
      }
    }
  });
  stream.on("end", () => {
    if (buf.length > 0) {
      out.write(`[${tag}] ${buf}\n`);
    }
  });
};

/**
 * Returns true when url responds HTTP 200.
 * @param {string} url Target URL.
 */
const httpOk = async (url) => {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(1000) });
    return res.status === 200;
  } catch {
    return false;
  }
};

/**
 * Signals a managed child process tree.
 * @param {Child} entry Managed child.
 * @param {NodeJS.Signals} sig POSIX signal.
 * @param {boolean} force Use `/F` on Windows.
 */
const killTree = (entry, sig, force) => {
  const { pid } = entry.child;
  if (pid === undefined || entry.exited) {
    return;
  }
  if (IS_WIN) {
    spawnSync(
      "taskkill",
      ["/PID", String(pid), "/T", ...(force ? ["/F"] : [])],
      { stdio: "ignore" }
    );
    return;
  }
  try {
    process.kill(-pid, sig);
  } catch {
    entry.child.kill(sig);
  }
};

/**
 * Waits for a child to exit or times out.
 * @param {Child} entry Managed child.
 * @param {number} ms Timeout ms.
 */
const waitExit = async (entry, ms) => {
  if (
    entry.exited ||
    entry.child.exitCode !== null ||
    entry.child.signalCode !== null
  ) {
    return true;
  }
  const ac = new AbortController();
  try {
    return await Promise.race([
      once(entry.child, "exit", { signal: ac.signal })
        .then(() => true)
        .catch(() => false),
      delay(ms, undefined, { signal: ac.signal })
        .then(() => false)
        .catch(() => false),
    ]);
  } finally {
    ac.abort();
  }
};

/**
 * Polls all readiness URLs until HTTP 200, dependency exit, or timeout.
 * @param {string[]} urls URLs to check.
 * @param {Child[]} deps Required child processes.
 * @param {() => boolean} stopped Abort check.
 * @returns {Promise<"ready" | "exit" | "timeout">} Poll outcome.
 */
const waitReady = async (urls, deps, stopped) => {
  const deadline = Date.now() + READY_MS;
  const ok = new Set();
  /**
   * Executes one readiness poll iteration.
   * @returns {Promise<"ready" | "exit" | "timeout">} Poll outcome.
   */
  const tick = async () => {
    if (stopped() || deps.some((d) => d.exited)) {
      return "exit";
    }
    await Promise.all(
      urls
        .filter((u) => !ok.has(u))
        .map(async (u) => {
          if (await httpOk(u)) {
            ok.add(u);
          }
        })
    );
    if (ok.size === urls.length) {
      return "ready";
    }
    const left = deadline - Date.now();
    if (left <= 0) {
      return "timeout";
    }
    await delay(Math.min(150, left));
    return await tick();
  };
  return await tick();
};

/**
 * Wraps bare IPv6 hosts in brackets for URL formatting.
 * @param {string} host Bind host.
 */
const formatUrlHost = (host) =>
  host.includes(":") && !host.startsWith("[") ? `[${host}]` : host;

/**
 * Builds shared workspace packages so `dist/` exports exist before startup.
 * @param {NodeJS.ProcessEnv} env Merged environment.
 */
const buildPackages = (env) => {
  process.stdout.write("[packages] Building shared packages...\n");
  const built = spawnSync(PNPM, ["--filter", "./packages/*", "build"], {
    cwd: ROOT,
    env,
    shell: IS_WIN,
    stdio: "inherit",
  });
  if (built.error !== undefined || built.status !== 0) {
    throw (
      built.error ??
      new Error(`Package build failed (exit ${built.status ?? 1}).`)
    );
  }
};

/**
 * Formats and writes the ready banner without printing any secret tokens.
 * @param {{ mode: "web" | "desktop"; dataDir: string; wt: string | undefined; offset: number }} cfg Config.
 * @param {string} webUrl Vite URL.
 * @param {string} daemonUrl Daemon URL.
 * @param {string} tokenFile Persisted token file path (or empty string).
 */
const printBanner = (cfg, webUrl, daemonUrl, tokenFile) => {
  const label = cfg.mode === "desktop" ? "Embedded:" : "Daemon API:";
  const lines = [
    "",
    "Maltor dev ready",
    `  Web UI:     ${webUrl}`,
    `  ${label} ${daemonUrl}`,
    `  Data dir:   ${cfg.dataDir}`,
  ];
  if (tokenFile.length > 0) {
    lines.push(`  Token file: ${tokenFile}`);
  }
  if (cfg.wt !== undefined) {
    lines.push(`  Worktree:   isolated #${cfg.wt} (offset +${cfg.offset})`);
  }
  lines.push("", "");
  process.stdout.write(lines.join("\n"));
};

/**
 * Builds the `cargo tauri` or `pnpm dlx` invocation for desktop dev.
 * @param {string} webUrl Active Vite dev URL.
 */
const desktopCommand = (webUrl) => {
  const hasTauri =
    spawnSync(CARGO, ["tauri", "--version"], { stdio: "ignore" }).status === 0;
  const configArg = JSON.stringify({ build: { devUrl: webUrl } });
  const cmd = hasTauri ? CARGO : PNPM;
  const args = hasTauri
    ? ["tauri", "dev", "--config", configArg]
    : ["dlx", "@tauri-apps/cli@2", "dev", "--config", configArg];
  return { cmd, args };
};

const main = async () => {
  const mode = process.argv[2] ?? "web";
  if (mode !== "web" && mode !== "desktop") {
    throw new Error(
      `Unknown mode "${mode}". Usage: node scripts/dev.mjs [web|desktop]`
    );
  }
  const env = loadEnv(process.env);
  const cfg = resolveCfg(mode, env);
  await assertPort(cfg.host, cfg.dPort, "MALTOR_PORT");
  await assertPort("127.0.0.1", cfg.wPort, "MALTOR_WEB_PORT");

  buildPackages(env);

  /** @type {Child[]} */
  const children = [];
  const life = new EventTarget();
  let [stopping, exitCode] = [false, 0];
  /** @type {Promise<void> | null} */
  let stopJob = null;

  /**
   * Stops all managed process trees gracefully with forced fallback.
   * @param {string} why Shutdown reason.
   * @param {number} code Exit code.
   */
  const stopAll = async (why, code) => {
    if (stopJob !== null) {
      await stopJob;
      return;
    }
    stopping = true;
    exitCode = code;
    stopJob = (async () => {
      process.stdout.write(`\n[dev] Stopping (${why})...\n`);
      for (const e of children) {
        killTree(e, "SIGTERM", false);
      }
      const done = await Promise.all(
        children.map(async (e) => await waitExit(e, GRACE_MS))
      );
      for (const [i, e] of children.entries()) {
        if (done[i] !== true) {
          killTree(e, "SIGKILL", true);
        }
      }
      await Promise.all(children.map(async (e) => await waitExit(e, 1500)));
    })().finally(() => {
      life.dispatchEvent(new Event("done"));
    });
    await stopJob;
  };

  /**
   * Spawns a managed child process tree.
   * @param {string} name Log prefix.
   * @param {string} cmd Executable.
   * @param {string[]} args Arguments.
   * @param {NodeJS.ProcessEnv} cEnv Child environment.
   * @param {string} [cwd] Working directory.
   * @param {boolean} [cleanExit] Whether exit 0 shuts down cleanly.
   */
  const run = (name, cmd, args, cEnv, cwd = ROOT, cleanExit = false) => {
    const child = spawn(cmd, args, {
      cwd,
      env: cEnv,
      shell: cmd === PNPM && IS_WIN,
      detached: !IS_WIN,
      stdio: ["ignore", "pipe", "pipe"],
    });
    const entry = { name, child, exited: false };
    children.push(entry);
    pipe(child.stdout, name, process.stdout);
    pipe(child.stderr, name, process.stderr);
    child.once("exit", (code, sig) => {
      entry.exited = true;
      if (stopping) {
        return;
      }
      if (cleanExit && code === 0) {
        void stopAll(`${name} closed`, 0);
        return;
      }
      process.stderr.write(
        `[dev] ${name} exited (${sig ?? `code ${code ?? 1}`}).\n`
      );
      void stopAll(`${name} exited`, code === 0 ? 1 : (code ?? 1));
    });
    return entry;
  };

  /** @type {NodeJS.Signals[]} */
  const sigs = IS_WIN
    ? ["SIGINT", "SIGTERM", "SIGBREAK"]
    : ["SIGINT", "SIGTERM"];
  for (const s of sigs) {
    process.once(s, () => {
      void stopAll(s, 0);
    });
  }

  const webUrl = `http://127.0.0.1:${cfg.wPort}`;
  const dUrl = `http://${formatUrlHost(cfg.host)}:${cfg.dPort}`;
  const deps = [
    run("packages", PNPM, ["--filter", "./packages/*", "dev"], env),
    run("web", PNPM, ["--filter", "@maltor/web", "dev"], {
      ...env,
      MALTOR_WEB_PORT: String(cfg.wPort),
    }),
  ];
  const urls = [webUrl];
  let tokenFile = "";
  if (mode === "web") {
    const envTok = envOf(env, "MALTOR_AUTH_TOKEN");
    const needTok =
      envTok === undefined && LOOPBACK.has(cfg.host.toLowerCase());
    const tok = needTok ? devToken(cfg.dataDir) : undefined;
    tokenFile = tok?.file ?? "";
    const dEnv = {
      ...env,
      MALTOR_ALLOWED_ORIGINS: cfg.origins,
      MALTOR_FORCE_FILE_SECRETS: "1",
      ...(tok ? { MALTOR_AUTH_TOKEN: tok.token } : {}),
    };
    const dArgs =
      `run -p maltord -- start --env development --host ${cfg.host} --port ${cfg.dPort} --data-dir`.split(
        " "
      );
    deps.push(run("daemon", CARGO, [...dArgs, cfg.dataDir], dEnv));
    urls.push(`${dUrl}/readyz`);
  }

  const state = await waitReady(urls, deps, () => stopping);
  if (state === "ready") {
    printBanner(cfg, webUrl, dUrl, tokenFile);
    if (mode === "desktop") {
      const { cmd, args } = desktopCommand(webUrl);
      const deskEnv = {
        ...env,
        MALTOR_HOST: cfg.host,
        MALTOR_PORT: String(cfg.dPort),
        MALTOR_DATA_DIR: cfg.dataDir,
        MALTOR_ALLOWED_ORIGINS: cfg.origins,
        MALTOR_FORCE_FILE_SECRETS: "1",
      };
      run("desktop", cmd, args, deskEnv, path.join(ROOT, "apps/desktop"), true);
    }
    if (!stopping) {
      await once(life, "done");
    }
  } else {
    if (state === "timeout") {
      process.stderr.write("[dev] Timed out waiting for dev servers.\n");
    }
    await stopAll(state === "timeout" ? "startup timeout" : "child exited", 1);
  }
  const flush = async () => {
    if (stopJob !== null) {
      await stopJob;
    }
  };
  await flush();
  process.exitCode = exitCode;
};

try {
  await main();
} catch (error) {
  process.stderr.write(
    `[dev] ${error instanceof Error ? error.message : String(error)}\n`
  );
  process.exitCode = 1;
}
