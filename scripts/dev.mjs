import { spawn, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import { once } from "node:events";
import fs from "node:fs";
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

/** @typedef {{ mode: "web" | "desktop"; host: string; dPort: number; wPort: number; dataDir: string; origins: string; wt: string | undefined; offset: number }} DevCfg */
/** @typedef {{ child: import("node:child_process").ChildProcess; exited: boolean }} Child */

/** @param {NodeJS.ProcessEnv} env @param {string} key @returns {string | undefined} */
const envOf = (env, key) => {
  const val = env[key]?.trim() ?? "";
  return val === "" ? undefined : val;
};

/** @param {string | undefined} raw @returns {string[]} */
const splitOrigins = (raw) =>
  (raw ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

/** @param {string} p @returns {boolean} */
const isFile = (p) =>
  fs.statSync(p, { throwIfNoEntry: false })?.isFile() === true;

/** @param {NodeJS.ProcessEnv} base @returns {NodeJS.ProcessEnv} */
const loadEnv = (base) => {
  const out = { ...base };
  for (const name of [".env.local", ".env"]) {
    const file = path.join(ROOT, name);
    if (!fs.existsSync(file)) {
      continue;
    }
    for (const [k, v] of Object.entries(
      parseEnv(fs.readFileSync(file, "utf-8"))
    )) {
      if (v !== undefined && out[k] === undefined) {
        out[k] = v;
      }
    }
  }
  return out;
};

/** @param {string} raw @param {string} name @param {number} min @param {number} max @returns {number} */
const intIn = (raw, name, min, max) => {
  const num = Number(raw);
  if (!/^\d+$/u.test(raw) || !Number.isInteger(num) || num < min || num > max) {
    throw new Error(`Invalid ${name} "${raw}" (expected ${min}..${max}).`);
  }
  return num;
};

/** @param {string} hex @returns {number} */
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

const isWorktree = () => {
  try {
    return fs.lstatSync(path.join(ROOT, ".git")).isFile();
  } catch {
    return false;
  }
};

/** @param {string | undefined} eDir @param {boolean} isolated @param {string} hash8 @returns {string} */
const resolveDataDir = (eDir, isolated, hash8) =>
  eDir === undefined
    ? path.join(
        os.homedir(),
        ".maltor-dev",
        ...(isolated ? ["worktrees", hash8] : [])
      )
    : path.resolve(eDir.replace(/^~(?=[\\/]|$)/u, os.homedir()));

// Normalize desktop sidecar host to numeric loopback so banner and port probe match what Electron binds.
/** @param {string} rawHost @returns {string} */
const normalizeDesktopSidecarHost = (rawHost) => {
  const h = rawHost.trim().toLowerCase();
  return h === "::1" || h === "[::1]" ? "::1" : DEF_HOST;
};

/** @param {"web" | "desktop"} mode @param {NodeJS.ProcessEnv} env @param {{ root?: string; isWorktree?: boolean }} [options] @returns {DevCfg} */
export const resolveCfg = (mode, env, options = {}) => {
  const root = options.root ?? ROOT;
  const worktree = options.isWorktree ?? isWorktree();
  const [eHost, eD, eW, eDir, eOff] = [
    envOf(env, "MALTOR_HOST"),
    envOf(env, "MALTOR_PORT"),
    envOf(env, "MALTOR_WEB_PORT"),
    envOf(env, "MALTOR_DATA_DIR"),
    envOf(env, "MALTOR_PORT_OFFSET"),
  ];
  const hex = crypto
    .createHash("sha256")
    .update(fs.realpathSync(root))
    .digest("hex");
  const hash8 = hex.slice(0, 8);
  const isolated =
    worktree &&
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
    ...splitOrigins(envOf(env, "MALTOR_ALLOWED_ORIGINS")),
  ]);
  const rawHost = eHost ?? DEF_HOST;
  return {
    mode,
    host: mode === "desktop" ? normalizeDesktopSidecarHost(rawHost) : rawHost,
    dPort,
    wPort,
    dataDir: resolveDataDir(eDir, isolated, hash8),
    origins: [...origins].join(","),
    wt: isolated ? hash8 : undefined,
    offset,
  };
};

// Persist a random 0600 token per worktree so restarts keep browser auth valid.
/** @typedef {{ daemonBin: string; host: string; port: number; dataDir: string; allowedOrigins: string[]; forceFileSecrets: boolean }} DesktopDevConfig */

/** @param {string} dir @returns {{ token: string; file: string }} */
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

/** @param {NodeJS.ReadableStream | null} stream @param {string} tag @param {NodeJS.WriteStream} out */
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

/** @param {Child} entry @param {NodeJS.Signals} sig @param {boolean} force */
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

/** @param {Child} entry @param {number} ms @returns {Promise<boolean>} */
const waitExit = async (entry, ms) => {
  if (
    entry.exited ||
    entry.child.exitCode !== null ||
    entry.child.signalCode !== null
  ) {
    return true;
  }
  try {
    await once(entry.child, "exit", { signal: AbortSignal.timeout(ms) });
    return true;
  } catch {
    return false;
  }
};

/** @param {string[]} urls @param {Child[]} deps @param {() => boolean} stopped @returns {Promise<"ready" | "exit" | "timeout">} */
const waitReady = async (urls, deps, stopped) => {
  const deadline = Date.now() + READY_MS;
  /** @type {Set<string>} */
  const ok = new Set();
  /** @returns {Promise<"ready" | "exit" | "timeout">} Poll outcome. */
  const tick = async () => {
    if (stopped() || deps.some((d) => d.exited)) {
      return "exit";
    }
    await Promise.all(
      urls
        .filter((u) => !ok.has(u))
        .map(async (u) => {
          try {
            const res = await fetch(u, { signal: AbortSignal.timeout(1000) });
            if (res.status === 200) {
              ok.add(u);
            }
          } catch {
            // Retry until deadline or dependency exit.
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

/** @param {string} host @returns {string} */
const formatUrlHost = (host) =>
  host.includes(":") && !host.startsWith("[") ? `[${host}]` : host;

/** @param {string} label @param {string} cmd @param {string[]} args @param {NodeJS.ProcessEnv} env @param {boolean} shell */
const runSync = (label, cmd, args, env, shell) => {
  const built = spawnSync(cmd, args, {
    cwd: ROOT,
    env,
    shell,
    stdio: "inherit",
  });
  if (built.error !== undefined || built.status !== 0) {
    throw (
      built.error ?? new Error(`${label} failed (exit ${built.status ?? 1}).`)
    );
  }
};

/** @param {NodeJS.ProcessEnv} env @param {{ root?: string; platform?: NodeJS.Platform }} [options] @returns {string} */
export const resolveMaltordBinaryPath = (env, options = {}) => {
  const explicit = envOf(env, "MALTOR_DAEMON_BIN");
  if (explicit !== undefined) {
    return path.resolve(explicit);
  }
  const binaryName =
    (options.platform ?? process.platform) === "win32"
      ? "maltord.exe"
      : "maltord";
  return path.join(options.root ?? ROOT, "target", "debug", binaryName);
};

/** @param {NodeJS.ProcessEnv} env @returns {string} */
const ensureMaltordBinary = (env) => {
  const explicit = envOf(env, "MALTOR_DAEMON_BIN");
  const binPath = resolveMaltordBinaryPath(env);
  if (explicit !== undefined) {
    if (!isFile(binPath)) {
      throw new Error(
        `MALTOR_DAEMON_BIN does not point to an existing binary file: ${binPath}`
      );
    }
    return binPath;
  }
  process.stdout.write("[daemon] Building local Rust maltord binary...\n");
  runSync(
    "maltord build",
    CARGO,
    ["build", "-p", "maltord", "--bin", "maltord"],
    env,
    false
  );
  if (!isFile(binPath)) {
    throw new Error(`Expected built maltord binary not found at: ${binPath}`);
  }
  return binPath;
};

/** @param {Pick<DevCfg, "host" | "dPort" | "dataDir" | "origins">} cfg @param {string} webUrl @param {string} maltordBin @returns {DesktopDevConfig} */
export const buildDesktopDevConfig = (cfg, webUrl, maltordBin) => ({
  daemonBin: maltordBin,
  host: cfg.host,
  port: cfg.dPort,
  dataDir: cfg.dataDir,
  allowedOrigins: [...new Set([...splitOrigins(cfg.origins), webUrl])],
  forceFileSecrets: true,
});

/** @param {DesktopDevConfig} config @returns {string} */
export const writeDesktopDevConfigFile = (config) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "maltor-dev-cfg-"));
  const filePath = path.join(dir, "desktop-dev-config.json");
  fs.writeFileSync(filePath, `${JSON.stringify(config, null, 2)}\n`, {
    mode: 0o600,
  });
  return filePath;
};

// Strip ELECTRON_RUN_AS_NODE so Electron hosts (e.g. VS Code / T3 Code) never launch the child as plain Node.
/** @param {NodeJS.ProcessEnv} env @param {string} configFile @param {string} webUrl @returns {NodeJS.ProcessEnv} */
export const buildDesktopDevEnv = (env, configFile, webUrl) => {
  /** @type {NodeJS.ProcessEnv} */
  const deskEnv = {
    ...env,
    MALTOR_DESKTOP_MODE: "development",
    MALTOR_DEV_WEB_URL: webUrl,
    MALTOR_DEV_CONFIG_FILE: configFile,
  };
  delete deskEnv.ELECTRON_RUN_AS_NODE;
  delete deskEnv.MALTOR_DAEMON_BIN;
  delete deskEnv.MALTOR_HOST;
  delete deskEnv.MALTOR_PORT;
  delete deskEnv.MALTOR_DATA_DIR;
  delete deskEnv.MALTOR_ALLOWED_ORIGINS;
  delete deskEnv.MALTOR_FORCE_FILE_SECRETS;
  delete deskEnv.MALTOR_DEV_RUNTIME_FILE;
  return deskEnv;
};

/** @param {Pick<DevCfg, "mode" | "dataDir" | "wt" | "offset">} cfg @param {string} webUrl @param {string} daemonUrl @param {string} [tokenFile] @returns {string} */
export const formatReadyBanner = (cfg, webUrl, daemonUrl, tokenFile = "") =>
  [
    "",
    "Maltor dev ready",
    `  Web UI:     ${webUrl}`,
    `  ${cfg.mode === "desktop" ? "Sidecar:   " : "Daemon API:"} ${daemonUrl}`,
    `  Data dir:   ${cfg.dataDir}`,
    ...(tokenFile.length > 0 ? [`  Token file: ${tokenFile}`] : []),
    ...(cfg.wt === undefined
      ? []
      : [`  Worktree:   isolated #${cfg.wt} (offset +${cfg.offset})`]),
    "",
    "",
  ].join("\n");

const main = async () => {
  const mode = process.argv[2] ?? "web";
  if (mode !== "web" && mode !== "desktop") {
    throw new Error(
      `Unknown mode "${mode}". Usage: node scripts/dev.mjs [web|desktop]`
    );
  }
  const env = loadEnv(process.env);
  const cfg = resolveCfg(mode, env);

  process.stdout.write("[packages] Building shared packages...\n");
  runSync(
    "Package build",
    PNPM,
    ["--filter", "./packages/*", "build"],
    env,
    IS_WIN
  );
  const maltordBin = mode === "desktop" ? ensureMaltordBinary(env) : "";

  /** @type {Child[]} */
  const children = [];
  const life = new EventTarget();
  let [stopping, exitCode] = [false, 0];
  /** @type {Promise<void> | null} */
  let stopJob = null;
  /** @type {string | null} */
  let devConfigFile = null;

  /** @type {NodeJS.Signals[]} */
  const sigs = IS_WIN
    ? ["SIGINT", "SIGTERM", "SIGBREAK"]
    : ["SIGINT", "SIGTERM"];
  // Keep signal listeners active until stopAll finishes so a repeated Ctrl+C cannot kill Node mid-reap.
  /** @type {Array<[NodeJS.Signals, () => void]>} */
  const signalHandlers = sigs.map((s) => {
    const handler = () => {
      void stopAll(s, 0);
    };
    process.on(s, handler);
    return [s, handler];
  });

  /** @param {string} why @param {number} code @returns {Promise<void>} */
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
      if (devConfigFile !== null) {
        fs.rmSync(path.dirname(devConfigFile), {
          recursive: true,
          force: true,
        });
        devConfigFile = null;
      }
      for (const [s, handler] of signalHandlers) {
        process.off(s, handler);
      }
      life.dispatchEvent(new Event("done"));
    });
    await stopJob;
  };

  /** @param {string} name @param {string} cmd @param {string[]} args @param {NodeJS.ProcessEnv} cEnv @param {boolean} [cleanExit] @returns {Child} */
  const run = (name, cmd, args, cEnv, cleanExit = false) => {
    const child = spawn(cmd, args, {
      cwd: ROOT,
      env: cEnv,
      shell: cmd === PNPM && IS_WIN,
      detached: !IS_WIN,
      stdio: ["ignore", "pipe", "pipe"],
    });
    const entry = { child, exited: false };
    children.push(entry);
    pipe(child.stdout, name, process.stdout);
    pipe(child.stderr, name, process.stderr);
    child.on("error", (error) => {
      entry.exited = true;
      if (stopping) {
        return;
      }
      process.stderr.write(`[dev] ${name} failed to start: ${error.message}\n`);
      void stopAll(`${name} error`, 1);
    });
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
    const dArgs = [
      "run",
      "-p",
      "maltord",
      "--",
      "start",
      "--env",
      "development",
      "--host",
      cfg.host,
      "--port",
      String(cfg.dPort),
      "--data-dir",
      cfg.dataDir,
    ];
    deps.push(run("daemon", CARGO, dArgs, dEnv));
    urls.push(`${dUrl}/readyz`);
  }

  const state = await waitReady(urls, deps, () => stopping);
  if (state === "ready") {
    process.stdout.write(formatReadyBanner(cfg, webUrl, dUrl, tokenFile));
    if (mode === "desktop") {
      devConfigFile = writeDesktopDevConfigFile(
        buildDesktopDevConfig(cfg, webUrl, maltordBin)
      );
      const deskEnv = buildDesktopDevEnv(env, devConfigFile, webUrl);
      run(
        "desktop",
        PNPM,
        ["--filter", "@maltor/desktop", "dev"],
        deskEnv,
        true
      );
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
  // Promise.resolve avoids TS narrowing stopJob (assigned in stopAll closure) to null.
  await Promise.resolve(stopJob);
  process.exitCode = exitCode;
};

if (import.meta.main) {
  try {
    await main();
  } catch (error) {
    process.stderr.write(
      `[dev] ${error instanceof Error ? error.message : String(error)}\n`
    );
    process.exitCode = 1;
  }
}
