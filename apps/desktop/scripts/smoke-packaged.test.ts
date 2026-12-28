import { execFileSync, spawn } from "node:child_process";
import type { ChildProcess, SpawnOptions } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import {
  resolvePackagedExecutable,
  runPackagedSmoke,
  verifyPackagedLayout,
} from "./smoke-packaged.mjs";

const REPO_ROOT = path.resolve(import.meta.dirname, "../../..");
const MALTORD_DEBUG_BIN = path.join(
  REPO_ROOT,
  "target",
  "debug",
  process.platform === "win32" ? "maltord.exe" : "maltord"
);

const isPidAlive = (pid: number): boolean => {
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

const ensureDebugMaltordBinary = (): string => {
  if (fs.existsSync(MALTORD_DEBUG_BIN)) {
    return MALTORD_DEBUG_BIN;
  }
  if (process.env.MALTOR_SKIP_CARGO_BUILD === "1") {
    throw new Error(
      `Missing prebuilt maltord binary at ${MALTORD_DEBUG_BIN} (MALTOR_SKIP_CARGO_BUILD=1)`
    );
  }
  execFileSync(
    "cargo",
    ["build", "--quiet", "-p", "maltord", "--bin", "maltord"],
    {
      cwd: REPO_ROOT,
      stdio: "pipe",
    }
  );
  if (!fs.existsSync(MALTORD_DEBUG_BIN)) {
    throw new Error(`Expected built maltord binary at ${MALTORD_DEBUG_BIN}`);
  }
  return MALTORD_DEBUG_BIN;
};

type StubSpawnFn = (
  command: string,
  args: readonly string[],
  options: SpawnOptions
) => ChildProcess;

const createNodeStubSpawn = (
  scriptSource: string,
  onCapture?: (call: {
    command: string;
    args: readonly string[];
    options: SpawnOptions;
  }) => void
): StubSpawnFn => {
  const spawnStub: StubSpawnFn = (command, args, options) => {
    onCapture?.({ command, args, options });
    return spawn(
      process.execPath,
      ["-e", scriptSource, "--", ...args],
      options
    );
  };
  return spawnStub;
};

const createFakeUnpackedLayout = (
  root: string,
  platform: "darwin" | "win32" | "linux",
  options: {
    includeExecutable?: boolean;
    includeSidecar?: boolean;
    includeRenderer?: boolean;
    emptyExecutable?: boolean;
    symlinkExecutable?: boolean;
  } = {}
): {
  unpackedDir: string;
  executablePath: string;
  sidecarPath: string;
  rendererIndexPath: string;
} => {
  const {
    includeExecutable = true,
    includeSidecar = true,
    includeRenderer = true,
    emptyExecutable = false,
    symlinkExecutable = false,
  } = options;

  const unpackedDir = path.join(root, `unpacked-${platform}`);
  let executablePath: string;
  let resourcesDir: string;
  let sidecarName: string;

  if (platform === "darwin") {
    executablePath = path.join(
      unpackedDir,
      "Maltor.app",
      "Contents",
      "MacOS",
      "Maltor"
    );
    resourcesDir = path.join(
      unpackedDir,
      "Maltor.app",
      "Contents",
      "Resources"
    );
    sidecarName = "maltord";
  } else if (platform === "win32") {
    executablePath = path.join(unpackedDir, "Maltor.exe");
    resourcesDir = path.join(unpackedDir, "resources");
    sidecarName = "maltord.exe";
  } else {
    executablePath = path.join(unpackedDir, "maltor");
    resourcesDir = path.join(unpackedDir, "resources");
    sidecarName = "maltord";
  }

  const sidecarPath = path.join(resourcesDir, "bin", sidecarName);
  const rendererIndexPath = path.join(resourcesDir, "renderer", "index.html");

  fs.mkdirSync(unpackedDir, { recursive: true });

  if (includeExecutable) {
    fs.mkdirSync(path.dirname(executablePath), { recursive: true });
    if (symlinkExecutable) {
      const realTarget = path.join(root, "real-bin");
      fs.writeFileSync(realTarget, "binary");
      fs.symlinkSync(realTarget, executablePath);
    } else {
      fs.writeFileSync(
        executablePath,
        emptyExecutable ? "" : "#!/bin/sh\necho ok\n",
        { mode: 0o755 }
      );
    }
  }

  if (includeSidecar) {
    fs.mkdirSync(path.dirname(sidecarPath), { recursive: true });
    fs.writeFileSync(sidecarPath, "sidecar-bytes", { mode: 0o755 });
  }

  if (includeRenderer) {
    fs.mkdirSync(path.dirname(rendererIndexPath), { recursive: true });
    fs.writeFileSync(
      rendererIndexPath,
      '<!doctype html><html><head><script src="/assets/index.js"></script></head><body><div id="root"></div></body></html>'
    );
  }

  return {
    unpackedDir,
    executablePath,
    sidecarPath,
    rendererIndexPath,
  };
};

describe("smoke-packaged", () => {
  const tempDirs: string[] = [];

  const makeTempDir = (prefix: string): string => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
    tempDirs.push(dir);
    return dir;
  };

  afterEach(() => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir !== undefined) {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
  });

  describe("packaged binary layout validation", () => {
    it.each(["darwin", "win32", "linux"] as const)(
      "resolves executable and verifies full packaged layout for %s",
      (platform) => {
        const root = makeTempDir(`maltor-smoke-layout-${platform}-`);
        const expected = createFakeUnpackedLayout(root, platform);

        expect(resolvePackagedExecutable(expected.unpackedDir, platform)).toBe(
          expected.executablePath
        );

        const verified = verifyPackagedLayout(expected.unpackedDir, platform);
        expect(verified).toStrictEqual({
          platform,
          unpackedDir: expected.unpackedDir,
          executablePath: expected.executablePath,
          resourcesDir: path.dirname(path.dirname(expected.sidecarPath)),
          sidecarPath: expected.sidecarPath,
          rendererIndexPath: expected.rendererIndexPath,
        });
      }
    );

    it.each([
      {
        label: "missing executable on darwin",
        platform: "darwin" as const,
        options: { includeExecutable: false },
        pattern: /Packaged Electron executable.*missing/iu,
      },
      {
        label: "missing executable on win32",
        platform: "win32" as const,
        options: { includeExecutable: false },
        pattern: /Packaged Electron executable.*missing/iu,
      },
      {
        label: "missing executable on linux",
        platform: "linux" as const,
        options: { includeExecutable: false },
        pattern: /Packaged Electron executable.*missing/iu,
      },
      {
        label: "empty executable",
        platform: "linux" as const,
        options: { emptyExecutable: true },
        pattern: /empty/iu,
      },
      {
        label: "missing sidecar binary",
        platform: "darwin" as const,
        options: { includeSidecar: false },
        pattern: /Packaged sidecar binary.*missing/iu,
      },
      {
        label: "missing renderer index.html",
        platform: "win32" as const,
        options: { includeRenderer: false },
        pattern: /Packaged renderer index\.html.*missing/iu,
      },
    ])("fails closed on $label", ({ platform, options, pattern }) => {
      const root = makeTempDir("maltor-smoke-invalid-");
      const { unpackedDir } = createFakeUnpackedLayout(root, platform, options);
      expect(() => verifyPackagedLayout(unpackedDir, platform)).toThrow(
        pattern
      );
    });

    it("rejects symlinked packaged executable on POSIX", () => {
      if (process.platform === "win32") {
        return;
      }
      const root = makeTempDir("maltor-smoke-symlink-");
      const { unpackedDir } = createFakeUnpackedLayout(root, "darwin", {
        symlinkExecutable: true,
      });
      expect(() => resolvePackagedExecutable(unpackedDir, "darwin")).toThrow(
        /must not be a symlink/iu
      );
    });

    it("rejects unsupported platforms fail-closed", () => {
      const root = makeTempDir("maltor-smoke-platform-");
      expect(() => resolvePackagedExecutable(root, "freebsd")).toThrow(
        /Unsupported desktop platform/iu
      );
    });
  });

  describe("runPackagedSmoke runtime lifecycle verification", () => {
    it("fails fast when the packaged executable crashes with non-zero exit code", async () => {
      const root = makeTempDir("maltor-smoke-crash-");
      const platform =
        process.platform === "darwin" || process.platform === "win32"
          ? process.platform
          : "linux";
      const { unpackedDir } = createFakeUnpackedLayout(root, platform);

      const startedAt = Date.now();
      await expect(
        runPackagedSmoke({
          unpackedDir,
          platform,
          timeoutMs: 10_000,
          pollIntervalMs: 25,
          spawnImpl: createNodeStubSpawn(
            'process.stderr.write("fatal: fuse init failed\\n"); process.exit(42);'
          ),
        })
      ).rejects.toThrow(/exited early.*code=42.*fuse init failed/iu);

      expect(Date.now() - startedAt).toBeLessThan(5000);
    });

    it("fails fast when the packaged executable is killed by SIGKILL on POSIX", async () => {
      if (process.platform === "win32") {
        return;
      }
      const root = makeTempDir("maltor-smoke-sigkill-");
      const platform = process.platform === "darwin" ? "darwin" : "linux";
      const { unpackedDir } = createFakeUnpackedLayout(root, platform);

      const startedAt = Date.now();
      await expect(
        runPackagedSmoke({
          unpackedDir,
          platform,
          timeoutMs: 10_000,
          pollIntervalMs: 25,
          spawnImpl: createNodeStubSpawn(
            'process.kill(process.pid, "SIGKILL");'
          ),
        })
      ).rejects.toThrow(/exited early.*signal=SIGKILL/iu);

      expect(Date.now() - startedAt).toBeLessThan(5000);
    });

    it("times out fail-closed and reaps hung packaged executable when runtime.json never appears", async () => {
      const root = makeTempDir("maltor-smoke-timeout-");
      const platform =
        process.platform === "darwin" || process.platform === "win32"
          ? process.platform
          : "linux";
      const { unpackedDir } = createFakeUnpackedLayout(root, platform);

      let spawnedPid = -1;
      const baseStub = createNodeStubSpawn("setInterval(() => {}, 60_000);");
      const trackingSpawn: StubSpawnFn = (command, args, options) => {
        const child = baseStub(command, args, options);
        spawnedPid = child.pid ?? -1;
        return child;
      };

      await expect(
        runPackagedSmoke({
          unpackedDir,
          platform,
          timeoutMs: 300,
          pollIntervalMs: 25,
          spawnImpl: trackingSpawn,
        })
      ).rejects.toThrow(/Timed out after 300ms/iu);

      expect(spawnedPid).toBeGreaterThan(0);
      expect(isPidAlive(spawnedPid)).toBeFalsy();
    });

    it("sanitizes env, isolates profile/data dirs, and passes --no-sandbox on Linux", async () => {
      const root = makeTempDir("maltor-smoke-env-");
      const { unpackedDir, executablePath } = createFakeUnpackedLayout(
        root,
        "linux"
      );

      let capturedCommand = "";
      let capturedArgs: readonly string[] = [];
      let capturedEnv: NodeJS.ProcessEnv = {};

      await expect(
        runPackagedSmoke({
          unpackedDir,
          platform: "linux",
          timeoutMs: 5000,
          pollIntervalMs: 25,
          env: {
            ...process.env,
            ELECTRON_RUN_AS_NODE: "1",
            MALTOR_PORT: "9999",
            MALTOR_DEV_WEB_URL: "http://127.0.0.1:5173",
          },
          spawnImpl: createNodeStubSpawn("process.exit(17);", (call) => {
            capturedCommand = call.command;
            capturedArgs = call.args;
            capturedEnv = call.options.env ?? {};
          }),
        })
      ).rejects.toThrow(/exited early.*code=17/iu);

      expect({
        command: capturedCommand,
        hasNoSandbox: capturedArgs.includes("--no-sandbox"),
        hasMockKeychain: capturedArgs.includes("--use-mock-keychain"),
        hasUserDataDir: capturedArgs.some((arg) =>
          arg.startsWith("--user-data-dir=")
        ),
        strippedRunAsNode: capturedEnv.ELECTRON_RUN_AS_NODE,
        strippedDevWebUrl: capturedEnv.MALTOR_DEV_WEB_URL,
        port: capturedEnv.MALTOR_PORT,
        forceFileSecrets: capturedEnv.MALTOR_FORCE_FILE_SECRETS,
        headlessTray: capturedEnv.MALTOR_HEADLESS_TRAY,
        hasIsolatedDirs: [
          capturedEnv.MALTOR_DATA_DIR,
          capturedEnv.HOME,
          capturedEnv.XDG_CONFIG_HOME,
          capturedEnv.APPDATA,
          capturedEnv.LOCALAPPDATA,
        ].every((value) => typeof value === "string" && value.length > 0),
      }).toStrictEqual({
        command: executablePath,
        hasNoSandbox: true,
        hasMockKeychain: false,
        hasUserDataDir: true,
        strippedRunAsNode: undefined,
        strippedDevWebUrl: undefined,
        port: "0",
        forceFileSecrets: "1",
        headlessTray: "1",
        hasIsolatedDirs: true,
      });
    });

    it("passes --use-mock-keychain on darwin so isolated HOME never blocks on Keychain UI", async () => {
      const root = makeTempDir("maltor-smoke-darwin-args-");
      const { unpackedDir, executablePath } = createFakeUnpackedLayout(
        root,
        "darwin"
      );

      let capturedCommand = "";
      let capturedArgs: readonly string[] = [];

      await expect(
        runPackagedSmoke({
          unpackedDir,
          platform: "darwin",
          timeoutMs: 5000,
          pollIntervalMs: 25,
          spawnImpl: createNodeStubSpawn("process.exit(19);", (call) => {
            capturedCommand = call.command;
            capturedArgs = call.args;
          }),
        })
      ).rejects.toThrow(/exited early.*code=19/iu);

      expect({
        command: capturedCommand,
        hasMockKeychain: capturedArgs.includes("--use-mock-keychain"),
        hasNoSandbox: capturedArgs.includes("--no-sandbox"),
        hasUserDataDir: capturedArgs.some((arg) =>
          arg.startsWith("--user-data-dir=")
        ),
      }).toStrictEqual({
        command: executablePath,
        hasMockKeychain: true,
        hasNoSandbox: false,
        hasUserDataDir: true,
      });
    });

    it("boots real target/debug/maltord via packaged stub, verifies /api/v1/system/info Bearer probe, and reaps daemon plus lock/runtime files on shutdown", async () => {
      const maltordBin = ensureDebugMaltordBinary();
      const root = makeTempDir("maltor-smoke-real-");
      const platform =
        process.platform === "darwin" || process.platform === "win32"
          ? process.platform
          : "linux";
      const { unpackedDir } = createFakeUnpackedLayout(root, platform);

      let capturedDataDir = "";
      const stubSource = `
        const { spawn } = require("node:child_process");
        const maltordBin = ${JSON.stringify(maltordBin)};
        const dataDir = process.env.MALTOR_DATA_DIR;
        const port = process.env.MALTOR_PORT ?? "0";
        const sidecar = spawn(
          maltordBin,
          [
            "start",
            "--env",
            "production",
            "--host",
            "127.0.0.1",
            "--port",
            port,
            "--data-dir",
            dataDir,
            "--fallback-ephemeral-port",
            "--parent-stdin-eof",
            "--ready-stdout",
          ],
          { stdio: ["pipe", "pipe", "pipe"], env: process.env }
        );
        sidecar.stderr.on("data", (chunk) => process.stderr.write(chunk));
        let shuttingDown = false;
        const shutdown = () => {
          if (shuttingDown) return;
          shuttingDown = true;
          try { sidecar.stdin.end(); } catch {}
          sidecar.once("exit", () => process.exit(0));
          setTimeout(() => process.exit(1), 8000).unref();
        };
        process.once("SIGTERM", shutdown);
        process.once("SIGINT", shutdown);
        sidecar.once("exit", (code) => {
          if (!shuttingDown) process.exit(code ?? 1);
        });
      `;

      const result = await runPackagedSmoke({
        unpackedDir,
        platform,
        timeoutMs: 20_000,
        shutdownTimeoutMs: 10_000,
        pollIntervalMs: 50,
        spawnImpl: createNodeStubSpawn(stubSource, (call) => {
          capturedDataDir = call.options.env?.MALTOR_DATA_DIR ?? "";
        }),
      });

      expect(result.baseUrl).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/u);
      expect(result.daemonInstanceId).toMatch(/^daemon-[0-9a-f-]+$/iu);
      expect({
        platform: result.platform,
        electronPidPositive: result.electronPid > 0,
        daemonPidPositive: result.daemonPid > 0,
        electronAlive: isPidAlive(result.electronPid),
        daemonAlive: isPidAlive(result.daemonPid),
        hadDataDir: capturedDataDir.length > 0,
        lockExists: fs.existsSync(path.join(capturedDataDir, "maltord.lock")),
        runtimeExists: fs.existsSync(
          path.join(capturedDataDir, "runtime.json")
        ),
        dataDirExists: fs.existsSync(capturedDataDir),
      }).toStrictEqual({
        platform,
        electronPidPositive: true,
        daemonPidPositive: true,
        electronAlive: false,
        daemonAlive: false,
        hadDataDir: true,
        lockExists: false,
        runtimeExists: false,
        dataDirExists: false,
      });
    }, 30_000);

    it("fails closed if maltord.lock or runtime.json lingers after graceful shutdown", async () => {
      const root = makeTempDir("maltor-smoke-linger-");
      const platform =
        process.platform === "darwin" || process.platform === "win32"
          ? process.platform
          : "linux";
      const { unpackedDir } = createFakeUnpackedLayout(root, platform);

      const stubSource = `
        const fs = require("node:fs");
        const http = require("node:http");
        const path = require("node:path");
        const dataDir = process.env.MALTOR_DATA_DIR;
        const token = "smoke-test-token-linger";
        const daemonInstanceId = "daemon-linger-test";
        const server = http.createServer((req, res) => {
          if (req.url === "/api/v1/system/info" && req.headers.authorization === "Bearer " + token) {
            res.writeHead(200, { "content-type": "application/json" });
            res.end(JSON.stringify({ daemonInstanceId }));
            return;
          }
          res.writeHead(401);
          res.end();
        });
        server.listen(0, "127.0.0.1", () => {
          const addr = server.address();
          const port = typeof addr === "object" && addr ? addr.port : 0;
          const baseUrl = "http://127.0.0.1:" + port;
          fs.writeFileSync(
            path.join(dataDir, "maltord.lock"),
            JSON.stringify({ pid: process.pid, daemonInstanceId })
          );
          fs.writeFileSync(
            path.join(dataDir, "runtime.json"),
            JSON.stringify({ baseUrl, host: "127.0.0.1", port, token, daemonInstanceId, pid: process.pid })
          );
        });
        // Intentionally exit on SIGTERM without deleting maltord.lock / runtime.json.
        process.once("SIGTERM", () => {
          server.close(() => process.exit(0));
        });
      `;

      await expect(
        runPackagedSmoke({
          unpackedDir,
          platform,
          timeoutMs: 10_000,
          shutdownTimeoutMs: 600,
          pollIntervalMs: 25,
          spawnImpl: createNodeStubSpawn(stubSource),
        })
      ).rejects.toThrow(/maltord\.lock|runtime\.json/iu);
    });

    it("terminates win32 packaged executable via taskkill WM_CLOSE then /F fallback without /T", async () => {
      const root = makeTempDir("maltor-smoke-win32-shutdown-");
      const { unpackedDir } = createFakeUnpackedLayout(root, "win32");

      let capturedDataDir = "";
      const stubSource = `
        const fs = require("node:fs");
        const http = require("node:http");
        const path = require("node:path");
        const dataDir = process.env.MALTOR_DATA_DIR;
        const token = "smoke-test-token-win32";
        const daemonInstanceId = "daemon-win32-shutdown";
        const server = http.createServer((req, res) => {
          if (req.url === "/api/v1/system/info" && req.headers.authorization === "Bearer " + token) {
            res.writeHead(200, { "content-type": "application/json" });
            res.end(JSON.stringify({ daemonInstanceId }));
            return;
          }
          res.writeHead(401);
          res.end();
        });
        server.listen(0, "127.0.0.1", () => {
          const addr = server.address();
          const port = typeof addr === "object" && addr ? addr.port : 0;
          const baseUrl = "http://127.0.0.1:" + port;
          fs.writeFileSync(
            path.join(dataDir, "maltord.lock"),
            JSON.stringify({ pid: process.pid, daemonInstanceId })
          );
          fs.writeFileSync(
            path.join(dataDir, "runtime.json"),
            JSON.stringify({ baseUrl, host: "127.0.0.1", port, token, daemonInstanceId, pid: process.pid })
          );
        });
        process.once("SIGTERM", () => {
          fs.rmSync(path.join(dataDir, "maltord.lock"), { force: true });
          fs.rmSync(path.join(dataDir, "runtime.json"), { force: true });
          server.close(() => process.exit(0));
        });
      `;

      const taskkillCalls: string[][] = [];
      const fakeTaskkill = async (args: readonly string[]): Promise<void> => {
        taskkillCalls.push([...args]);
        if (args.includes("/F")) {
          const pidIndex = args.indexOf("/PID");
          const pid = Number(args[pidIndex + 1]);
          if (Number.isInteger(pid) && pid > 0) {
            if (process.platform === "win32" && capturedDataDir.length > 0) {
              fs.rmSync(path.join(capturedDataDir, "maltord.lock"), {
                force: true,
              });
              fs.rmSync(path.join(capturedDataDir, "runtime.json"), {
                force: true,
              });
            }
            try {
              process.kill(pid, "SIGTERM");
            } catch {
              // Ignore if already exited.
            }
          }
        }
        await Promise.resolve();
      };

      const result = await runPackagedSmoke({
        unpackedDir,
        platform: "win32",
        timeoutMs: 10_000,
        shutdownTimeoutMs: 400,
        pollIntervalMs: 25,
        spawnImpl: createNodeStubSpawn(stubSource, (call) => {
          capturedDataDir = call.options.env?.MALTOR_DATA_DIR ?? "";
        }),
        taskkillImpl: fakeTaskkill,
      });

      expect(result.platform).toBe("win32");
      expect(taskkillCalls).toStrictEqual([
        ["/PID", String(result.electronPid)],
        ["/PID", String(result.electronPid), "/F"],
      ]);
    });

    it("fails when packaged executable crashes during the post-readiness settle window", async () => {
      const root = makeTempDir("maltor-smoke-post-ready-crash-");
      const platform = process.platform === "win32" ? "win32" : "darwin";
      const { unpackedDir } = createFakeUnpackedLayout(root, platform);

      const stubSource = `
        const fs = require("node:fs");
        const http = require("node:http");
        const path = require("node:path");
        const dataDir = process.env.MALTOR_DATA_DIR;
        const token = "smoke-settle-crash-token";
        const daemonInstanceId = "daemon-settle-crash";
        const server = http.createServer((req, res) => {
          if (req.url === "/api/v1/system/info" && req.headers.authorization === "Bearer " + token) {
            res.writeHead(200, { "content-type": "application/json" });
            res.end(JSON.stringify({ daemonInstanceId }));
            setTimeout(() => {
              process.stderr.write("fatal BrowserWindow init crash\\n");
              process.exit(139);
            }, 30);
            return;
          }
          res.writeHead(401);
          res.end();
        });
        server.listen(0, "127.0.0.1", () => {
          const addr = server.address();
          const port = typeof addr === "object" && addr ? addr.port : 0;
          const baseUrl = "http://127.0.0.1:" + port;
          fs.writeFileSync(
            path.join(dataDir, "runtime.json"),
            JSON.stringify({ baseUrl, host: "127.0.0.1", port, token, daemonInstanceId, pid: process.pid })
          );
        });
      `;

      await expect(
        runPackagedSmoke({
          unpackedDir,
          platform,
          timeoutMs: 10_000,
          settleMs: 500,
          pollIntervalMs: 25,
          spawnImpl: createNodeStubSpawn(stubSource),
        })
      ).rejects.toThrow(/crashed shortly after sidecar readiness.*139/iu);
    });

    it("warns instead of failing when win32 tempRoot cleanup hits EBUSY after clean sidecar shutdown and deduplicates mixed-case env keys", async () => {
      const root = makeTempDir("maltor-smoke-win32-ebusy-");
      const { unpackedDir } = createFakeUnpackedLayout(root, "win32");

      let capturedEnv: NodeJS.ProcessEnv | undefined;
      let capturedDataDir = "";
      const stubSource = `
        const fs = require("node:fs");
        const http = require("node:http");
        const path = require("node:path");
        const dataDir = process.env.MALTOR_DATA_DIR;
        const token = "smoke-win32-ebusy-token";
        const daemonInstanceId = "daemon-win32-ebusy";
        const server = http.createServer((req, res) => {
          if (req.url === "/api/v1/system/info" && req.headers.authorization === "Bearer " + token) {
            res.writeHead(200, { "content-type": "application/json" });
            res.end(JSON.stringify({ daemonInstanceId }));
            return;
          }
          res.writeHead(401);
          res.end();
        });
        server.listen(0, "127.0.0.1", () => {
          const addr = server.address();
          const port = typeof addr === "object" && addr ? addr.port : 0;
          const baseUrl = "http://127.0.0.1:" + port;
          fs.writeFileSync(
            path.join(dataDir, "maltord.lock"),
            JSON.stringify({ pid: process.pid, daemonInstanceId })
          );
          fs.writeFileSync(
            path.join(dataDir, "runtime.json"),
            JSON.stringify({ baseUrl, host: "127.0.0.1", port, token, daemonInstanceId, pid: process.pid })
          );
        });
        process.once("SIGTERM", () => {
          fs.rmSync(path.join(dataDir, "maltord.lock"), { force: true });
          fs.rmSync(path.join(dataDir, "runtime.json"), { force: true });
          server.close(() => process.exit(0));
        });
      `;

      const removedPaths: string[] = [];
      let trackedTempRoot = "";
      const result = await runPackagedSmoke({
        unpackedDir,
        platform: "win32",
        timeoutMs: 10_000,
        shutdownTimeoutMs: 400,
        settleMs: 0,
        pollIntervalMs: 25,
        env: {
          ...process.env,
          Home: "/stale-mixed-case-home",
          AppData: "/stale-mixed-case-appdata",
        },
        spawnImpl: createNodeStubSpawn(stubSource, (call) => {
          capturedEnv = call.options.env;
          capturedDataDir = call.options.env?.MALTOR_DATA_DIR ?? "";
        }),
        taskkillImpl: async (args) => {
          if (args.includes("/F")) {
            const pid = Number(args[args.indexOf("/PID") + 1]);
            if (Number.isInteger(pid) && pid > 0) {
              if (process.platform === "win32" && capturedDataDir.length > 0) {
                fs.rmSync(path.join(capturedDataDir, "maltord.lock"), {
                  force: true,
                });
                fs.rmSync(path.join(capturedDataDir, "runtime.json"), {
                  force: true,
                });
              }
              try {
                process.kill(pid, "SIGTERM");
              } catch {
                // Ignore if already exited.
              }
            }
          }
          await Promise.resolve();
        },
        rmDirImpl: async (dirPath) => {
          removedPaths.push(dirPath);
          if (path.basename(dirPath) === "data") {
            await fs.promises.rm(dirPath, { recursive: true, force: true });
            return;
          }
          trackedTempRoot = dirPath;
          const busyError = Object.assign(new Error("EBUSY: resource busy"), {
            code: "EBUSY",
          });
          throw busyError;
        },
      });

      if (trackedTempRoot.length > 0) {
        fs.rmSync(trackedTempRoot, { recursive: true, force: true });
      }

      expect({
        daemonInstanceId: result.daemonInstanceId,
        removedCount: removedPaths.length,
        mixedCaseHome: capturedEnv?.Home,
        mixedCaseAppData: capturedEnv?.AppData,
        hasCanonicalHome: typeof capturedEnv?.HOME === "string",
        hasCanonicalAppData: typeof capturedEnv?.APPDATA === "string",
      }).toStrictEqual({
        daemonInstanceId: "daemon-win32-ebusy",
        removedCount: 2,
        mixedCaseHome: undefined,
        mixedCaseAppData: undefined,
        hasCanonicalHome: true,
        hasCanonicalAppData: true,
      });
    });
  });
});
