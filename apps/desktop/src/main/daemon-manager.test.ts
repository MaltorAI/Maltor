import { execFileSync, spawn } from "node:child_process";
import type { ChildProcess, SpawnOptions } from "node:child_process";
import { on, once } from "node:events";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import { setTimeout as delay } from "node:timers/promises";

import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import {
  createDaemonManager,
  resolvePreferredSidecarHost,
  resolvePreferredSidecarPort,
} from "./daemon-manager";
import type { DaemonManager, DaemonSpawnFn } from "./daemon-manager";
import type { DesktopLogger } from "./logger";

const REPO_ROOT = path.resolve(import.meta.dirname, "../../../..");
const MALTORD_BIN = path.join(
  REPO_ROOT,
  "target",
  "debug",
  process.platform === "win32" ? "maltord.exe" : "maltord"
);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const parseReadyFrame = (
  raw: string
): { baseUrl: string; daemonInstanceId: string; runtimeFile: string } => {
  const parsed: unknown = JSON.parse(raw);
  if (
    !isRecord(parsed) ||
    typeof parsed.baseUrl !== "string" ||
    typeof parsed.daemonInstanceId !== "string" ||
    typeof parsed.runtimeFile !== "string"
  ) {
    throw new Error(`Invalid ready frame: ${raw}`);
  }
  return {
    baseUrl: parsed.baseUrl,
    daemonInstanceId: parsed.daemonInstanceId,
    runtimeFile: parsed.runtimeFile,
  };
};

const parseRuntimeToken = (raw: string): string => {
  const parsed: unknown = JSON.parse(raw);
  if (!isRecord(parsed) || typeof parsed.token !== "string") {
    throw new Error("Invalid runtime.json token");
  }
  return parsed.token;
};

const parseSystemInfoInstanceId = (parsed: unknown): string => {
  if (!isRecord(parsed) || typeof parsed.daemonInstanceId !== "string") {
    throw new Error("Invalid /api/v1/system/info payload");
  }
  return parsed.daemonInstanceId;
};

const getArgValue = (args: readonly string[], flag: string): string => {
  const idx = args.indexOf(flag);
  if (idx === -1 || idx + 1 >= args.length) {
    throw new Error(`Missing flag ${flag} in args: ${args.join(" ")}`);
  }
  return args[idx + 1] ?? "";
};

interface ExternalMaltordHandle {
  child: ChildProcess;
  baseUrl: string;
  token: string;
  daemonInstanceId: string;
  runtimeFile: string;
  stop: () => Promise<void>;
}

const chunkToUtf8 = (chunk: unknown): string => {
  if (typeof chunk === "string") {
    return chunk;
  }
  if (Buffer.isBuffer(chunk)) {
    return chunk.toString("utf-8");
  }
  return "";
};

const readFirstStdoutLine = async (
  child: ChildProcess,
  signal: AbortSignal
): Promise<string | null> => {
  if (child.stdout === null) {
    return null;
  }
  let buffer = "";
  try {
    for await (const [chunk] of on(child.stdout, "data", { signal })) {
      buffer += chunkToUtf8(chunk);
      const newline = buffer.indexOf("\n");
      if (newline !== -1) {
        return buffer.slice(0, newline).trim();
      }
    }
  } catch {
    // Aborted by sibling race branch.
  }
  return null;
};

const waitUntilChildExits = async (
  child: ChildProcess,
  timeoutMs: number
): Promise<void> => {
  if (child.exitCode !== null || child.signalCode !== null) {
    return;
  }
  const controller = new AbortController();
  try {
    await Promise.race([
      once(child, "exit", { signal: controller.signal }).catch(() => null),
      delay(timeoutMs, null, { signal: controller.signal }).catch(() => null),
    ]);
  } finally {
    controller.abort();
  }
};

const spawnExternalMaltord = async (
  dataDir: string
): Promise<ExternalMaltordHandle> => {
  const child = spawn(
    MALTORD_BIN,
    [
      "start",
      "--env",
      "test",
      "--host",
      "127.0.0.1",
      "--port",
      "0",
      "--data-dir",
      dataDir,
      "--parent-stdin-eof",
      "--ready-stdout",
    ],
    {
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    }
  );

  let stderr = "";
  child.stderr?.on("data", (chunk: Buffer) => {
    stderr += chunk.toString("utf-8");
  });

  const controller = new AbortController();
  let readyLine: string | null = null;
  try {
    readyLine = await Promise.race([
      readFirstStdoutLine(child, controller.signal),
      once(child, "exit", { signal: controller.signal })
        .then(() => null)
        .catch(() => null),
      delay(10_000, null, { signal: controller.signal }).catch(() => null),
    ]);
  } finally {
    controller.abort();
  }

  if (readyLine === null) {
    throw new Error(`External maltord failed to emit ready line: ${stderr}`);
  }

  const frame = parseReadyFrame(readyLine);
  const token = parseRuntimeToken(fs.readFileSync(frame.runtimeFile, "utf-8"));

  const stop = async (): Promise<void> => {
    if (child.exitCode !== null || child.signalCode !== null) {
      return;
    }
    child.stdin?.end();
    await waitUntilChildExits(child, 5000);
    if (child.exitCode === null && child.signalCode === null) {
      child.kill("SIGKILL");
      await waitUntilChildExits(child, 2000);
    }
  };

  return {
    child,
    baseUrl: frame.baseUrl,
    token,
    daemonInstanceId: frame.daemonInstanceId,
    runtimeFile: frame.runtimeFile,
    stop,
  };
};

const tryOccupyLoopbackPort = async (
  port: number
): Promise<net.Server | null> => {
  const server = net.createServer();
  const controller = new AbortController();
  server.listen(port, "127.0.0.1");
  try {
    const bound = await Promise.race([
      once(server, "listening", { signal: controller.signal })
        .then(() => true)
        .catch(() => false),
      once(server, "error", { signal: controller.signal })
        .then(() => false)
        .catch(() => false),
    ]);
    return bound ? server : null;
  } finally {
    controller.abort();
  }
};

const closeNetServer = async (server: net.Server): Promise<void> => {
  const closed = once(server, "close").catch(() => null);
  server.close();
  await closed;
};

const requestInputToUrl = (input: Parameters<typeof fetch>[0]): string => {
  if (typeof input === "string") {
    return input;
  }
  if (input instanceof URL) {
    return input.toString();
  }
  return input.url;
};

const createNodeScriptSpawn =
  (script: string, onSpawn?: (child: ChildProcess) => void): DaemonSpawnFn =>
  (
    _command: string,
    _args: readonly string[],
    spawnOptions: SpawnOptions
  ): ChildProcess => {
    const child = spawn(process.execPath, ["-e", script], {
      ...spawnOptions,
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    });
    onSpawn?.(child);
    return child;
  };

const createFakeExitBeforeStderrFlushSpawn =
  (stderrText: string): DaemonSpawnFn =>
  (): ChildProcess => {
    const child = spawn(process.execPath, ["-e", "process.exit(1)"], {
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    });
    const delayedStderr = new PassThrough();
    Object.defineProperty(child, "stderr", { value: delayedStderr });
    child.once("exit", () => {
      setTimeout(() => {
        delayedStderr.end(stderrText);
      }, 25);
    });
    return child;
  };

const createSpyLogger = (): {
  logger: DesktopLogger;
  warnings: { message: string; meta?: Record<string, unknown> }[];
} => {
  const warnings: { message: string; meta?: Record<string, unknown> }[] = [];
  return {
    warnings,
    logger: {
      info: vi.fn<DesktopLogger["info"]>(),
      warn: vi.fn<DesktopLogger["warn"]>((message, meta) => {
        warnings.push(meta === undefined ? { message } : { message, meta });
      }),
      error: vi.fn<DesktopLogger["error"]>(),
    },
  };
};

describe("daemon-manager (real maltord sidecar integration)", () => {
  const tempDirs: string[] = [];
  const managers: DaemonManager[] = [];
  const externals: ExternalMaltordHandle[] = [];
  const blockers: net.Server[] = [];

  const createTempDir = (prefix: string): string => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
    tempDirs.push(dir);
    return dir;
  };

  beforeAll(() => {
    if (!fs.existsSync(MALTORD_BIN)) {
      if (process.env.MALTOR_SKIP_CARGO_BUILD === "1") {
        throw new Error(
          `MALTOR_SKIP_CARGO_BUILD=1 is set, but maltord binary was not found at ${MALTORD_BIN}. Build it first with: cargo build -p maltord`
        );
      }
      execFileSync("cargo", ["build", "-p", "maltord"], {
        cwd: REPO_ROOT,
        stdio: "inherit",
      });
    }
  }, 120_000);

  afterEach(async () => {
    await Promise.all(
      managers.splice(0).map(async (manager) => {
        await manager.stop();
      })
    );
    await Promise.all(
      externals.splice(0).map(async (ext) => {
        await ext.stop();
      })
    );
    await Promise.all(
      blockers.splice(0).map(async (server) => {
        await closeNetServer(server);
      })
    );
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("attaches non-destructively to a verified external maltord and never kills it on stop()", async () => {
    const dataDir = createTempDir("maltor-dm-ext-");
    const external = await spawnExternalMaltord(dataDir);
    externals.push(external);

    const manager = createDaemonManager({
      mode: "development",
      env: { PATH: process.env.PATH ?? "" },
      userDataPath: dataDir,
      devRuntimeFilePath: external.runtimeFile,
      maltordBinaryPath: MALTORD_BIN,
    });
    managers.push(manager);

    const creds = await manager.start();
    expect({
      attachmentMode: manager.attachmentMode,
      baseUrl: creds.baseUrl,
      token: creds.token,
      daemonInstanceId: creds.daemonInstanceId,
    }).toStrictEqual({
      attachmentMode: "attached-external",
      baseUrl: external.baseUrl,
      token: external.token,
      daemonInstanceId: external.daemonInstanceId,
    });
    await expect(manager.getCredentials()).resolves.toStrictEqual(creds);

    await manager.stop();

    const infoRes = await fetch(`${external.baseUrl}/api/v1/system/info`, {
      headers: { Authorization: `Bearer ${external.token}` },
    });
    expect({
      exitCode: external.child.exitCode,
      runtimeExists: fs.existsSync(external.runtimeFile),
      infoStatus: infoRes.status,
    }).toStrictEqual({
      exitCode: null,
      runtimeExists: true,
      infoStatus: 200,
    });
  });

  it("spawns managed maltord sidecar, verifies credentials, and stops cleanly via stdin.end()", async () => {
    const dataDir = createTempDir("maltor-dm-managed-");
    const manager = createDaemonManager({
      mode: "development",
      env: { PATH: process.env.PATH ?? "" },
      userDataPath: dataDir,
      maltordBinaryPath: MALTORD_BIN,
    });
    managers.push(manager);

    const creds = await manager.start();
    const runtimePath = path.join(dataDir, "runtime.json");
    const lockPath = path.join(dataDir, "maltord.lock");
    const infoRes = await fetch(`${creds.baseUrl}/api/v1/system/info`, {
      headers: { Authorization: `Bearer ${creds.token}` },
    });
    const infoInstanceId = parseSystemInfoInstanceId(await infoRes.json());

    expect({
      attachmentMode: manager.attachmentMode,
      isLoopback: /^http:\/\/127\.0\.0\.1:\d+$/u.test(creds.baseUrl),
      tokenLongEnough: creds.token.length >= 32,
      runtimeExists: fs.existsSync(runtimePath),
      lockExists: fs.existsSync(lockPath),
      infoStatus: infoRes.status,
      instanceMatches: infoInstanceId === creds.daemonInstanceId,
    }).toStrictEqual({
      attachmentMode: "managed-sidecar",
      isLoopback: true,
      tokenLongEnough: true,
      runtimeExists: true,
      lockExists: true,
      infoStatus: 200,
      instanceMatches: true,
    });

    await Promise.all([manager.stop(), manager.stop()]);
    expect({
      attachmentMode: manager.attachmentMode,
      runtimeExists: fs.existsSync(runtimePath),
      lockExists: fs.existsSync(lockPath),
    }).toStrictEqual({
      attachmentMode: null,
      runtimeExists: false,
      lockExists: false,
    });
    await expect(manager.getCredentials()).rejects.toThrow(/not started/iu);
  });

  it("falls back to an ephemeral loopback port when the default port is occupied", async () => {
    const blocker = await tryOccupyLoopbackPort(14_310);
    if (blocker !== null) {
      blockers.push(blocker);
    }

    const dataDir = createTempDir("maltor-dm-fallback-");
    const manager = createDaemonManager({
      mode: "development",
      env: { PATH: process.env.PATH ?? "" },
      userDataPath: dataDir,
      maltordBinaryPath: MALTORD_BIN,
    });
    managers.push(manager);

    const creds = await manager.start();
    expect(manager.attachmentMode).toBe("managed-sidecar");
    expect(new URL(creds.baseUrl).port).not.toBe("14310");

    const infoRes = await fetch(`${creds.baseUrl}/api/v1/system/info`, {
      headers: { Authorization: `Bearer ${creds.token}` },
    });
    expect(infoRes.status).toBe(200);
  });

  it("re-probes runtime.json and attaches as attached-external on lock contention (AlreadyRunning)", async () => {
    const dataDir = createTempDir("maltor-dm-lock-");
    const decoyDir = createTempDir("maltor-dm-decoy-");
    const external = await spawnExternalMaltord(dataDir);
    externals.push(external);

    const manager = createDaemonManager({
      mode: "development",
      env: { PATH: process.env.PATH ?? "" },
      userDataPath: dataDir,
      devRuntimeFilePath: path.join(decoyDir, "missing-runtime.json"),
      maltordBinaryPath: MALTORD_BIN,
    });
    managers.push(manager);

    const creds = await manager.start();
    expect({
      attachmentMode: manager.attachmentMode,
      baseUrl: creds.baseUrl,
      daemonInstanceId: creds.daemonInstanceId,
    }).toStrictEqual({
      attachmentMode: "attached-external",
      baseUrl: external.baseUrl,
      daemonInstanceId: external.daemonInstanceId,
    });

    await manager.stop();
    expect(external.child.exitCode).toBeNull();
  });

  it("fails closed with redacted diagnostics on invalid binary and stderr secrets", async () => {
    const dataDir = createTempDir("maltor-dm-fail-");

    const missingBinManager = createDaemonManager({
      mode: "production",
      env: { PATH: process.env.PATH ?? "" },
      userDataPath: dataDir,
      maltordBinaryPath: path.join(dataDir, "does-not-exist-maltord"),
    });
    await expect(missingBinManager.start()).rejects.toThrow(
      /Failed to spawn maltord/iu
    );
    expect(missingBinManager.attachmentMode).toBeNull();

    const secret = "e".repeat(64);
    const failScriptManager = createDaemonManager({
      mode: "production",
      env: { PATH: process.env.PATH ?? "" },
      userDataPath: dataDir,
      maltordBinaryPath: MALTORD_BIN,
      spawnImpl: createNodeScriptSpawn(
        `process.stderr.write("fatal: Authorization: Bearer ${secret} MALTOR_AUTH_TOKEN=${secret}\\n"); process.exit(1);`
      ),
    });
    await expect(failScriptManager.start()).rejects.toSatisfy(
      (err: unknown) => {
        const message = err instanceof Error ? err.message : String(err);
        return !message.includes(secret) && message.includes("[REDACTED]");
      }
    );
  });

  it("rejects hostile stdout token leaks and poisoned or oversized runtime.json files", async () => {
    const dataDir = createTempDir("maltor-dm-hostile-");
    const secret = "e".repeat(64);

    const leakedChildren: ChildProcess[] = [];
    const leakManager = createDaemonManager({
      mode: "production",
      env: { PATH: process.env.PATH ?? "" },
      userDataPath: dataDir,
      maltordBinaryPath: MALTORD_BIN,
      shutdownTimeoutMs: 250,
      spawnImpl: createNodeScriptSpawn(
        `process.stdout.write(${JSON.stringify(
          `${JSON.stringify({
            type: "maltord:ready",
            host: "127.0.0.1",
            port: 4310,
            baseUrl: "http://127.0.0.1:4310",
            daemonInstanceId: "550e8400-e29b-41d4-a716-446655440000",
            runtimeFile: path.join(dataDir, "runtime.json"),
            token: secret,
          })}\n`
        )}); setInterval(() => {}, 1000);`,
        (child) => {
          leakedChildren.push(child);
        }
      ),
    });
    managers.push(leakManager);
    await expect(leakManager.start()).rejects.toThrow(/token/iu);
    const [leakedChild] = leakedChildren;
    expect(
      leakedChild !== undefined &&
        (leakedChild.exitCode !== null || leakedChild.signalCode !== null)
    ).toBeTruthy();

    const probeCalled: string[] = [];
    const spyFetch: typeof fetch = async (input) => {
      probeCalled.push(requestInputToUrl(input));
      return await Promise.resolve(new Response(null, { status: 200 }));
    };

    const poisonedRuntime = path.join(dataDir, "poisoned-runtime.json");
    fs.writeFileSync(
      poisonedRuntime,
      JSON.stringify({
        baseUrl: "http://evil.example.com:4310",
        token: secret,
        daemonInstanceId: "550e8400-e29b-41d4-a716-446655440000",
      })
    );
    const poisonedManager = createDaemonManager({
      mode: "development",
      env: { PATH: process.env.PATH ?? "" },
      userDataPath: dataDir,
      devRuntimeFilePath: poisonedRuntime,
      maltordBinaryPath: path.join(dataDir, "does-not-exist-maltord"),
      fetchImpl: spyFetch,
    });
    await expect(poisonedManager.start()).rejects.toThrow(/Failed to spawn/iu);

    const oversizedRuntime = path.join(dataDir, "oversized-runtime.json");
    fs.writeFileSync(oversizedRuntime, " ".repeat(70_000));
    const oversizedManager = createDaemonManager({
      mode: "development",
      env: { PATH: process.env.PATH ?? "" },
      userDataPath: dataDir,
      devRuntimeFilePath: oversizedRuntime,
      maltordBinaryPath: path.join(dataDir, "does-not-exist-maltord"),
      fetchImpl: spyFetch,
    });
    await expect(oversizedManager.start()).rejects.toThrow(/Failed to spawn/iu);
    expect(probeCalled).toStrictEqual([]);
  });

  it("aborts in-flight start() cleanly when stop() is called during probe or startup leaving zero running process", async () => {
    const probeDir = createTempDir("maltor-dm-stop-probe-");
    const runtimePath = path.join(probeDir, "runtime.json");
    const instanceId = "550e8400-e29b-41d4-a716-446655440000";
    fs.writeFileSync(
      runtimePath,
      JSON.stringify({
        baseUrl: "http://127.0.0.1:14319",
        token: "a".repeat(64),
        daemonInstanceId: instanceId,
      })
    );

    const probeEntered = Promise.withResolvers<boolean>();
    const releaseProbe = Promise.withResolvers<boolean>();
    let spawnCount = 0;

    const probeManager = createDaemonManager({
      mode: "development",
      env: { PATH: process.env.PATH ?? "" },
      userDataPath: probeDir,
      maltordBinaryPath: MALTORD_BIN,
      fetchImpl: async () => {
        probeEntered.resolve(true);
        await releaseProbe.promise;
        return Response.json({ daemonInstanceId: instanceId }, { status: 200 });
      },
      spawnImpl: (command, args, spawnOptions) => {
        spawnCount += 1;
        return spawn(command, args, spawnOptions);
      },
    });
    managers.push(probeManager);

    const probeStartPromise = probeManager.start();
    await probeEntered.promise;
    const probeStopPromise = probeManager.stop();
    releaseProbe.resolve(true);

    await expect(probeStartPromise).rejects.toThrow(/stop/iu);
    await probeStopPromise;
    expect({
      spawnCount,
      attachmentMode: probeManager.attachmentMode,
    }).toStrictEqual({
      spawnCount: 0,
      attachmentMode: null,
    });

    // Race stop() while sidecar child has spawned and is awaiting startup readiness.
    const spawnDir = createTempDir("maltor-dm-stop-spawn-");
    const spawnedChildren: ChildProcess[] = [];
    const spawnedGate = Promise.withResolvers<boolean>();

    const spawnManager = createDaemonManager({
      mode: "production",
      env: { PATH: process.env.PATH ?? "" },
      userDataPath: spawnDir,
      maltordBinaryPath: MALTORD_BIN,
      shutdownTimeoutMs: 500,
      spawnImpl: createNodeScriptSpawn(
        "process.stdin.resume(); process.stdin.on('end', () => process.exit(0)); setInterval(() => {}, 1000);",
        (child) => {
          spawnedChildren.push(child);
          spawnedGate.resolve(true);
        }
      ),
    });
    managers.push(spawnManager);

    const startPromise = spawnManager.start();
    await spawnedGate.promise;
    const stopPromise = spawnManager.stop();

    await expect(startPromise).rejects.toThrow(/stop/iu);
    await stopPromise;
    const [spawnedChild] = spawnedChildren;
    expect({
      exited:
        spawnedChild !== undefined &&
        (spawnedChild.exitCode !== null || spawnedChild.signalCode !== null),
      attachmentMode: spawnManager.attachmentMode,
    }).toStrictEqual({
      exited: true,
      attachmentMode: null,
    });
    await expect(spawnManager.getCredentials()).rejects.toThrow(
      /not started/iu
    );
  });

  it("awaits stderr flush on early exit before checking AlreadyRunning lock contention", async () => {
    const dataDir = createTempDir("maltor-dm-stderr-flush-");
    const decoyDir = createTempDir("maltor-dm-stderr-decoy-");
    const external = await spawnExternalMaltord(dataDir);
    externals.push(external);

    const manager = createDaemonManager({
      mode: "development",
      env: { PATH: process.env.PATH ?? "" },
      userDataPath: dataDir,
      devRuntimeFilePath: path.join(decoyDir, "missing-runtime.json"),
      maltordBinaryPath: MALTORD_BIN,
      spawnImpl: createFakeExitBeforeStderrFlushSpawn(
        "error: LockError(AlreadyRunning)\n"
      ),
    });
    managers.push(manager);

    const creds = await manager.start();
    expect({
      attachmentMode: manager.attachmentMode,
      baseUrl: creds.baseUrl,
      daemonInstanceId: creds.daemonInstanceId,
    }).toStrictEqual({
      attachmentMode: "attached-external",
      baseUrl: external.baseUrl,
      daemonInstanceId: external.daemonInstanceId,
    });
  });

  it("rejects symlinked runtime.json files without probing", async (ctx) => {
    const dataDir = createTempDir("maltor-dm-symlink-");
    const otherDir = createTempDir("maltor-dm-other-");
    const realRuntime = path.join(otherDir, "runtime.json");
    const instanceId = "550e8400-e29b-41d4-a716-446655440000";
    fs.writeFileSync(
      realRuntime,
      JSON.stringify({
        baseUrl: "http://127.0.0.1:14320",
        token: "b".repeat(64),
        daemonInstanceId: instanceId,
      })
    );

    const symlinkPath = path.join(dataDir, "runtime.json");
    try {
      fs.symlinkSync(realRuntime, symlinkPath);
    } catch (error) {
      const code =
        error instanceof Error && "code" in error ? error.code : undefined;
      if (code === "EPERM" || code === "ENOTSUP") {
        ctx.skip();
        return;
      }
      throw error;
    }

    const probeCalled: string[] = [];
    const symlinkManager = createDaemonManager({
      mode: "development",
      env: { PATH: process.env.PATH ?? "" },
      userDataPath: dataDir,
      maltordBinaryPath: path.join(dataDir, "does-not-exist-maltord"),
      fetchImpl: async (input) => {
        probeCalled.push(requestInputToUrl(input));
        return await Promise.resolve(
          Response.json({ daemonInstanceId: instanceId }, { status: 200 })
        );
      },
    });
    await expect(symlinkManager.start()).rejects.toThrow(/Failed to spawn/iu);
    expect(probeCalled).toStrictEqual([]);
  });

  it("rejects arbitrary frame.runtimeFile path injection while stopping the child", async () => {
    const otherDir = createTempDir("maltor-dm-inject-other-");
    const injectDir = createTempDir("maltor-dm-inject-");
    const realRuntime = path.join(otherDir, "runtime.json");
    const instanceId = "550e8400-e29b-41d4-a716-446655440000";
    fs.writeFileSync(
      realRuntime,
      JSON.stringify({
        baseUrl: "http://127.0.0.1:14320",
        token: "b".repeat(64),
        daemonInstanceId: instanceId,
      })
    );

    const injectedChildren: ChildProcess[] = [];
    const injectManager = createDaemonManager({
      mode: "production",
      env: { PATH: process.env.PATH ?? "" },
      userDataPath: injectDir,
      maltordBinaryPath: MALTORD_BIN,
      shutdownTimeoutMs: 500,
      fetchImpl: async () =>
        await Promise.resolve(
          Response.json({ daemonInstanceId: instanceId }, { status: 200 })
        ),
      spawnImpl: createNodeScriptSpawn(
        `process.stdin.resume(); process.stdin.on('end', () => process.exit(0)); process.stdout.write(${JSON.stringify(
          `${JSON.stringify({
            type: "maltord:ready",
            host: "127.0.0.1",
            port: 14_320,
            baseUrl: "http://127.0.0.1:14320",
            daemonInstanceId: instanceId,
            runtimeFile: realRuntime,
          })}\n`
        )}); setInterval(() => {}, 1000);`,
        (child) => {
          injectedChildren.push(child);
        }
      ),
    });
    managers.push(injectManager);

    await expect(injectManager.start()).rejects.toThrow(/runtime/iu);
    const [injectedChild] = injectedChildren;
    expect(
      injectedChild !== undefined &&
        (injectedChild.exitCode !== null || injectedChild.signalCode !== null)
    ).toBeTruthy();
    expect(injectManager.attachmentMode).toBeNull();
  });

  it("handles async child.stdin and child error events without crashing and redacts logged secrets", async () => {
    const dataDir = createTempDir("maltor-dm-errors-");
    const { logger, warnings } = createSpyLogger();
    const spawnedChildren: ChildProcess[] = [];
    const secret = "f".repeat(64);

    const manager = createDaemonManager({
      mode: "development",
      env: { PATH: process.env.PATH ?? "" },
      userDataPath: dataDir,
      maltordBinaryPath: MALTORD_BIN,
      logger,
      spawnImpl: (command, args, spawnOptions) => {
        const child = spawn(command, args, spawnOptions);
        spawnedChildren.push(child);
        return child;
      },
    });
    managers.push(manager);

    await manager.start();
    const [spawnedChild] = spawnedChildren;
    expect(spawnedChild).toBeDefined();

    expect(() => {
      spawnedChild?.stdin?.emit(
        "error",
        new Error(`write EPIPE Authorization: Bearer ${secret}`)
      );
      spawnedChild?.emit(
        "error",
        new Error(`ECONNRESET MALTOR_AUTH_TOKEN=${secret}`)
      );
    }).not.toThrow();

    const serializedWarnings = JSON.stringify(warnings);
    expect(serializedWarnings).not.toContain(secret);
    expect(serializedWarnings).toContain("[REDACTED]");
  });

  it("binds cleanly and passes /api/v1/system/info when MALTOR_HOST=localhost and MALTOR_PORT=0", async () => {
    const dataDir = createTempDir("maltor-dm-localhost-");
    const manager = createDaemonManager({
      mode: "development",
      env: {
        PATH: process.env.PATH ?? "",
        MALTOR_HOST: "localhost",
        MALTOR_PORT: "0",
      },
      userDataPath: dataDir,
      maltordBinaryPath: MALTORD_BIN,
    });
    managers.push(manager);

    const creds = await manager.start();
    expect(manager.attachmentMode).toBe("managed-sidecar");
    expect(creds.baseUrl).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/u);

    const infoRes = await fetch(`${creds.baseUrl}/api/v1/system/info`, {
      headers: { Authorization: `Bearer ${creds.token}` },
    });
    expect(infoRes.status).toBe(200);
    expect(parseSystemInfoInstanceId(await infoRes.json())).toBe(
      creds.daemonInstanceId
    );

    await manager.stop();
    expect(manager.attachmentMode).toBeNull();
  });

  it("ignores MALTOR_DEV_RUNTIME_FILE in production mode instead of attaching to dev runtimes", async () => {
    const devDataDir = createTempDir("maltor-dm-prod-devrt-dev-");
    const prodDataDir = createTempDir("maltor-dm-prod-devrt-prod-");
    const external = await spawnExternalMaltord(devDataDir);
    externals.push(external);

    let spawnedInProd = false;
    const manager = createDaemonManager({
      mode: "production",
      env: {
        PATH: process.env.PATH ?? "",
        MALTOR_DEV_RUNTIME_FILE: external.runtimeFile,
      },
      userDataPath: prodDataDir,
      maltordBinaryPath: MALTORD_BIN,
      spawnImpl: () => {
        spawnedInProd = true;
        return spawn(process.execPath, ["-e", "process.exit(1)"], {
          stdio: ["pipe", "pipe", "pipe"],
          windowsHide: true,
        });
      },
    });
    managers.push(manager);

    await expect(manager.start()).rejects.toThrow(/maltord/iu);
    expect({
      spawnedInProd,
      attachmentMode: manager.attachmentMode,
    }).toStrictEqual({
      spawnedInProd: true,
      attachmentMode: null,
    });
  });

  it("recovers on-demand after managed sidecar crash and trips circuit breaker after restart budget", async () => {
    const dataDir = createTempDir("maltor-dm-crash-");
    let nowMs = 1000;
    let spawnCount = 0;
    const spawnedChildren: ChildProcess[] = [];

    const manager = createDaemonManager({
      mode: "production",
      env: { PATH: process.env.PATH ?? "" },
      userDataPath: dataDir,
      maltordBinaryPath: MALTORD_BIN,
      maxRestartsInWindow: 2,
      restartWindowMs: 60_000,
      now: () => nowMs,
      spawnImpl: (command, args, spawnOptions) => {
        spawnCount += 1;
        const child = spawn(command, args, spawnOptions);
        spawnedChildren.push(child);
        return child;
      },
    });
    managers.push(manager);

    const creds1 = await manager.start();
    expect(manager.currentBaseUrl).toBe(creds1.baseUrl);

    const [child0] = spawnedChildren;
    if (child0 === undefined) {
      throw new Error("Expected first spawned sidecar");
    }
    child0.kill("SIGKILL");
    await waitUntilChildExits(child0, 5000);
    await delay(30);
    expect(manager.currentBaseUrl).toBeNull();

    const creds2 = await manager.getCredentials();
    expect({
      spawnCount,
      differentInstance: creds2.daemonInstanceId !== creds1.daemonInstanceId,
      currentBaseUrl: manager.currentBaseUrl,
    }).toStrictEqual({
      spawnCount: 2,
      differentInstance: true,
      currentBaseUrl: creds2.baseUrl,
    });

    nowMs += 5000;
    const [, child1] = spawnedChildren;
    if (child1 === undefined) {
      throw new Error("Expected second spawned sidecar");
    }
    child1.kill("SIGKILL");
    await waitUntilChildExits(child1, 5000);
    await delay(30);
    const creds3 = await manager.getCredentials();
    expect(creds3.daemonInstanceId).not.toBe(creds2.daemonInstanceId);

    nowMs += 5000;
    const child2 = spawnedChildren.at(2);
    if (child2 === undefined) {
      throw new Error("Expected third spawned sidecar");
    }
    child2.kill("SIGKILL");
    await waitUntilChildExits(child2, 5000);
    await delay(30);
    await expect(manager.getCredentials()).rejects.toThrow(
      /restart budget|crashed repeatedly/iu
    );
  });
});

describe("daemon-manager sidecar host and port resolution", () => {
  const tempDirs: string[] = [];

  const createTempDir = (prefix: string): string => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
    tempDirs.push(dir);
    return dir;
  };

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  const captureSpawnArgs = async (
    env: NodeJS.ProcessEnv,
    mode: "development" | "production" = "development"
  ): Promise<readonly string[]> => {
    const dataDir = createTempDir("maltor-dm-args-");
    let capturedArgs: readonly string[] = [];
    const manager = createDaemonManager({
      mode,
      env: { PATH: process.env.PATH ?? "", ...env },
      userDataPath: dataDir,
      maltordBinaryPath: MALTORD_BIN,
      spawnImpl: (_command, args) => {
        capturedArgs = args;
        return spawn(process.execPath, ["-e", "process.exit(1)"], {
          stdio: ["pipe", "pipe", "pipe"],
          windowsHide: true,
        });
      },
    });
    await expect(manager.start()).rejects.toThrow(/maltord/iu);
    return capturedArgs;
  };

  it.each([
    { raw: "", expected: "127.0.0.1" },
    { raw: "127.0.0.1", expected: "127.0.0.1" },
    { raw: "localhost", expected: "127.0.0.1" },
    { raw: "::1", expected: "::1" },
    { raw: "[::1]", expected: "::1" },
    { raw: "0.0.0.0", expected: "127.0.0.1" },
    { raw: "192.168.1.10", expected: "127.0.0.1" },
  ])(
    "normalizes MALTOR_HOST=$raw to --host $expected",
    async ({ raw, expected }) => {
      const env = raw === "" ? {} : { MALTOR_HOST: raw };
      expect(resolvePreferredSidecarHost(env)).toBe(expected);
      const args = await captureSpawnArgs(env);
      expect(getArgValue(args, "--host")).toBe(expected);
    }
  );

  it.each([
    { raw: "", mode: "development" as const, expected: "14310" },
    { raw: "", mode: "production" as const, expected: "4310" },
    { raw: "0", mode: "development" as const, expected: "0" },
    { raw: "14310", mode: "development" as const, expected: "14310" },
    { raw: "65535", mode: "development" as const, expected: "65535" },
    { raw: "65536", mode: "development" as const, expected: "14310" },
    { raw: "-1", mode: "development" as const, expected: "14310" },
    { raw: "abc", mode: "development" as const, expected: "14310" },
    { raw: "04310", mode: "development" as const, expected: "14310" },
  ])(
    "normalizes MALTOR_PORT=$raw in $mode mode to --port $expected",
    async ({ raw, mode, expected }) => {
      const env = raw === "" ? {} : { MALTOR_PORT: raw };
      expect(resolvePreferredSidecarPort(mode, env)).toBe(expected);
      const args = await captureSpawnArgs(env, mode);
      expect(getArgValue(args, "--port")).toBe(expected);
    }
  );

  it("loads sidecar binary, host, port, dataDir, allowedOrigins, and forceFileSecrets from MALTOR_DEV_CONFIG_FILE in development mode", async () => {
    const dir = createTempDir("maltor-dm-devcfg-");
    const devDataDir = path.join(dir, "custom-data");
    const customBin = path.join(dir, "custom-maltord");
    const configFile = path.join(dir, "desktop-dev-config.json");
    fs.writeFileSync(
      configFile,
      JSON.stringify({
        daemonBin: customBin,
        host: "localhost",
        port: 15_555,
        dataDir: devDataDir,
        allowedOrigins: ["http://127.0.0.1:5200", "http://localhost:5200"],
        forceFileSecrets: true,
      })
    );

    let capturedCommand = "";
    let capturedArgs: readonly string[] = [];
    let capturedForceFileSecrets: string | undefined;
    const manager = createDaemonManager({
      mode: "development",
      env: { PATH: process.env.PATH ?? "", MALTOR_DEV_CONFIG_FILE: configFile },
      spawnImpl: (command, args, spawnOptions) => {
        capturedCommand = command;
        capturedArgs = args;
        capturedForceFileSecrets = spawnOptions.env?.MALTOR_FORCE_FILE_SECRETS;
        return spawn(process.execPath, ["-e", "process.exit(1)"], {
          stdio: ["pipe", "pipe", "pipe"],
          windowsHide: true,
        });
      },
    });
    await expect(manager.start()).rejects.toThrow(/maltord/iu);

    expect({
      command: capturedCommand,
      host: getArgValue(capturedArgs, "--host"),
      port: getArgValue(capturedArgs, "--port"),
      dataDir: getArgValue(capturedArgs, "--data-dir"),
      hasLoopbackOrigin: capturedArgs.includes("http://127.0.0.1:5200"),
      hasLocalhostOrigin: capturedArgs.includes("http://localhost:5200"),
      forceFileSecrets: capturedForceFileSecrets,
    }).toStrictEqual({
      command: customBin,
      host: "127.0.0.1",
      port: "15555",
      dataDir: devDataDir,
      hasLoopbackOrigin: true,
      hasLocalhostOrigin: true,
      forceFileSecrets: "1",
    });
  });

  it("ignores MALTOR_DEV_CONFIG_FILE in production mode and warns on malformed dev config", async () => {
    const dir = createTempDir("maltor-dm-devcfg-bad-");
    const configFile = path.join(dir, "bad.json");
    fs.writeFileSync(configFile, JSON.stringify({ port: "not-a-number" }));

    const { logger, warnings } = createSpyLogger();
    let capturedArgs: readonly string[] = [];
    const devManager = createDaemonManager({
      mode: "development",
      env: { PATH: process.env.PATH ?? "", MALTOR_DEV_CONFIG_FILE: configFile },
      userDataPath: dir,
      maltordBinaryPath: MALTORD_BIN,
      logger,
      spawnImpl: (_command, args) => {
        capturedArgs = args;
        return spawn(process.execPath, ["-e", "process.exit(1)"], {
          stdio: ["pipe", "pipe", "pipe"],
          windowsHide: true,
        });
      },
    });
    await expect(devManager.start()).rejects.toThrow(/maltord/iu);
    expect(getArgValue(capturedArgs, "--port")).toBe("14310");
    expect(
      warnings.some((w) => w.message.includes("MALTOR_DEV_CONFIG_FILE"))
    ).toBeTruthy();

    const validConfigFile = path.join(dir, "valid.json");
    fs.writeFileSync(validConfigFile, JSON.stringify({ port: 15_999 }));
    const prodManager = createDaemonManager({
      mode: "production",
      env: {
        PATH: process.env.PATH ?? "",
        MALTOR_DEV_CONFIG_FILE: validConfigFile,
      },
      userDataPath: dir,
      maltordBinaryPath: MALTORD_BIN,
      spawnImpl: (_command, args) => {
        capturedArgs = args;
        return spawn(process.execPath, ["-e", "process.exit(1)"], {
          stdio: ["pipe", "pipe", "pipe"],
          windowsHide: true,
        });
      },
    });
    await expect(prodManager.start()).rejects.toThrow(/maltord/iu);
    expect(getArgValue(capturedArgs, "--port")).toBe("4310");
  });
});
