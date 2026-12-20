import crypto from "node:crypto";
import { once } from "node:events";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { Worker } from "node:worker_threads";

import { DaemonInstanceIdSchema } from "@maltor/contract";
import { afterEach, describe, expect, it } from "vitest";
import { z } from "zod";

import type { DaemonHandle } from "#compose/daemon";
import { startDaemon } from "#compose/daemon";
import {
  getRuntimeMetadataPath,
  removeOwnedRuntimeMetadata,
} from "#runtime/env";
import {
  acquireDaemonLock,
  DaemonLockError,
  getDaemonLockPath,
} from "#runtime/lock";

const DAEMON_PKG_ROOT = path.resolve(import.meta.dirname, "../..");
const IMPORT_SPECIFIER_REGEX =
  /\b(?:import|export)\s+(?:[^"']*?\s+from\s+)?["'](?<spec>[^"']+)["']/gu;

const LockFileSchema = z.object({
  daemonInstanceId: z.string(),
  pid: z.number(),
});

const RuntimeMetaSchema = z.object({
  baseUrl: z.string(),
  token: z.string(),
  daemonInstanceId: z.string(),
  port: z.number(),
});

const PackageJsonSchema = z.object({
  dependencies: z.record(z.string(), z.string()),
});

const tempDirs: string[] = [];
const activeDaemons: DaemonHandle[] = [];

const makeTempDir = (): string => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "maltor-lifecycle-test-"));
  tempDirs.push(dir);
  return dir;
};

const packageNameFromSpecifier = (spec: string): string =>
  spec.startsWith("@")
    ? spec.split("/").slice(0, 2).join("/")
    : (spec.split("/")[0] ?? spec);

const reserveFreePort = async (host = "127.0.0.1"): Promise<number> => {
  const probe = net.createServer();
  probe.listen(0, host);
  await once(probe, "listening");
  const addr = probe.address();
  const port = typeof addr === "object" && addr !== null ? addr.port : 0;
  probe.close();
  await once(probe, "close");
  return port;
};

const canBindPort = async (
  port: number,
  host = "127.0.0.1"
): Promise<boolean> => {
  const probe = net.createServer();
  try {
    const listening = once(probe, "listening");
    probe.listen(port, host);
    await listening;
    return true;
  } catch {
    return false;
  } finally {
    if (probe.listening) {
      probe.close();
      await once(probe, "close");
    }
  }
};

const LockWorkerResultSchema = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("acquired"),
    daemonInstanceId: z.string(),
  }),
  z.object({
    status: z.literal("lock_error"),
    code: z.string(),
  }),
  z.object({
    status: z.literal("error"),
    message: z.string(),
  }),
]);

type LockWorkerResult = z.infer<typeof LockWorkerResultSchema>;

const runConcurrentLockRace = async (
  dataDir: string,
  workerCount: number
): Promise<LockWorkerResult[]> => {
  const lockModuleUrl = pathToFileURL(
    path.resolve(DAEMON_PKG_ROOT, "src/runtime/lock.ts")
  ).href;
  const barrierBuffer = new SharedArrayBuffer(8);
  const workerScript = `
    import { parentPort, workerData } from "node:worker_threads";
    const { dataDir, daemonInstanceId, lockModuleUrl, barrierBuffer, workerCount } = workerData;
    const barrier = new Int32Array(barrierBuffer);
    const { acquireDaemonLock, DaemonLockError } = await import(lockModuleUrl);
    const arrived = Atomics.add(barrier, 0, 1) + 1;
    if (arrived === workerCount) {
      Atomics.store(barrier, 1, 1);
      Atomics.notify(barrier, 1);
    } else {
      Atomics.wait(barrier, 1, 0, 5000);
    }
    try {
      acquireDaemonLock(dataDir, daemonInstanceId);
      parentPort.postMessage({ status: "acquired", daemonInstanceId });
    } catch (error) {
      if (error instanceof DaemonLockError || error?.code === "DAEMON_ALREADY_RUNNING") {
        parentPort.postMessage({ status: "lock_error", code: String(error.code) });
      } else {
        parentPort.postMessage({ status: "error", message: String(error) });
      }
    }
  `;

  const workers = Array.from({ length: workerCount }, async () => {
    const daemonInstanceId = DaemonInstanceIdSchema.parse(crypto.randomUUID());
    const worker = new Worker(workerScript, {
      eval: true,
      workerData: {
        dataDir,
        daemonInstanceId,
        lockModuleUrl,
        barrierBuffer,
        workerCount,
      },
    });
    const args: unknown[] = await once(worker, "message");
    await worker.terminate();
    return LockWorkerResultSchema.parse(args[0]);
  });

  return await Promise.all(workers);
};

describe("daemon lifecycle, locking, runtime metadata, and build artifacts", () => {
  afterEach(async () => {
    const daemons = activeDaemons.splice(0);
    await Promise.all(
      daemons.map(async (daemon) => {
        await daemon.stop("test-cleanup");
      })
    );
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir !== undefined) {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
  });

  it("prevents double-start with maltord.lock and reclaims stale locks", () => {
    const dataDir = makeTempDir();
    const id1 = DaemonInstanceIdSchema.parse(
      "11111111-1111-4111-8111-111111111111"
    );
    const id2 = DaemonInstanceIdSchema.parse(
      "22222222-2222-4222-8222-222222222222"
    );

    const lock1 = acquireDaemonLock(dataDir, id1);
    try {
      expect(() => acquireDaemonLock(dataDir, id2)).toThrow(DaemonLockError);
    } finally {
      expect(lock1.release()).toBeTruthy();
    }

    const lockPath = getDaemonLockPath(dataDir);
    fs.writeFileSync(
      lockPath,
      JSON.stringify({
        pid: 999_999_999,
        startedAt: "2020-01-01T00:00:00.000Z",
        daemonInstanceId: id1,
      }),
      "utf-8"
    );

    const lock2 = acquireDaemonLock(dataDir, id2);
    try {
      const current = LockFileSchema.parse(
        JSON.parse(fs.readFileSync(lockPath, "utf-8"))
      );
      expect(current).toMatchObject({
        daemonInstanceId: id2,
        pid: process.pid,
      });
    } finally {
      expect(lock2.release()).toBeTruthy();
    }

    // Corrupt lock within grace window must not be clobbered, while old corrupt lock is reclaimed.
    fs.writeFileSync(lockPath, "{not-json", "utf-8");
    expect(() => acquireDaemonLock(dataDir, id1)).toThrow(DaemonLockError);

    const oldTime = new Date(Date.now() - 5000);
    fs.utimesSync(lockPath, oldTime, oldTime);
    const lock3 = acquireDaemonLock(dataDir, id1);
    try {
      const current = LockFileSchema.parse(
        JSON.parse(fs.readFileSync(lockPath, "utf-8"))
      );
      expect(current.daemonInstanceId).toBe(id1);
    } finally {
      expect(lock3.release()).toBeTruthy();
    }
  });

  it("allows exactly one winner under concurrent acquireDaemonLock races on a fresh dataDir", async () => {
    const workerCount = 6;
    const freshDir = makeTempDir();
    const freshResults = await runConcurrentLockRace(freshDir, workerCount);
    const freshWinners = freshResults.filter(
      (result) => result.status === "acquired"
    );
    const freshLockErrors = freshResults.filter(
      (result) => result.status === "lock_error"
    );

    expect(freshWinners).toHaveLength(1);
    expect(freshLockErrors).toHaveLength(workerCount - 1);

    const freshLockPath = getDaemonLockPath(freshDir);
    const freshWinnerLock = LockFileSchema.parse(
      JSON.parse(fs.readFileSync(freshLockPath, "utf-8"))
    );
    expect(freshWinnerLock.daemonInstanceId).toBe(
      freshWinners[0]?.daemonInstanceId
    );
    expect(fs.readdirSync(freshDir)).toStrictEqual(["maltord.lock"]);
  });

  it("allows exactly one winner under concurrent stale-lock reclaim races", async () => {
    const workerCount = 6;
    const staleDir = makeTempDir();
    const staleLockPath = getDaemonLockPath(staleDir);
    fs.writeFileSync(
      staleLockPath,
      JSON.stringify({
        pid: 999_999_999,
        startedAt: "2020-01-01T00:00:00.000Z",
        daemonInstanceId: DaemonInstanceIdSchema.parse(
          "99999999-9999-4999-8999-999999999999"
        ),
      }),
      "utf-8"
    );

    const staleResults = await runConcurrentLockRace(staleDir, workerCount);
    const staleWinners = staleResults.filter(
      (result) => result.status === "acquired"
    );
    const staleLockErrors = staleResults.filter(
      (result) => result.status === "lock_error"
    );

    expect(staleWinners).toHaveLength(1);
    expect(staleLockErrors).toHaveLength(workerCount - 1);

    const staleWinnerLock = LockFileSchema.parse(
      JSON.parse(fs.readFileSync(staleLockPath, "utf-8"))
    );
    expect(staleWinnerLock.daemonInstanceId).toBe(
      staleWinners[0]?.daemonInstanceId
    );
    expect(fs.readdirSync(staleDir)).toStrictEqual(["maltord.lock"]);
  });

  it("cleans up server, lock, DB, and logger when startup fails after listen", async () => {
    const dataDir = makeTempDir();
    // Pre-creating a directory at runtime.json forces writeRuntimeMetadata() to fail AFTER listenServer().
    fs.mkdirSync(getRuntimeMetadataPath(dataDir), { recursive: true });

    const port = await reserveFreePort("127.0.0.1");

    await expect(
      startDaemon({
        mode: "development",
        host: "127.0.0.1",
        port,
        dataDir,
        logToFile: false,
        hostStatusIntervalMs: 0,
      })
    ).rejects.toThrow(/EISDIR|ENOTDIR|EEXIST|EPERM|EACCES|rename/u);

    expect(fs.existsSync(getDaemonLockPath(dataDir))).toBeFalsy();
    await expect(canBindPort(port, "127.0.0.1")).resolves.toBeTruthy();
  });

  it("writes 0600 runtime.json in development mode and performs idempotent graceful shutdown", async () => {
    const dataDir = makeTempDir();
    let hookRan = false;

    const daemon = await startDaemon({
      mode: "development",
      port: 0,
      dataDir,
      logToFile: false,
      hostStatusIntervalMs: 0,
      reconciliationHooks: [
        {
          name: "probe",
          run: () => {
            hookRan = true;
          },
        },
      ],
    });
    activeDaemons.push(daemon);

    const metaPath = getRuntimeMetadataPath(dataDir);
    const meta = RuntimeMetaSchema.parse(
      JSON.parse(fs.readFileSync(metaPath, "utf-8"))
    );
    const fileMode =
      process.platform === "win32"
        ? 0o600
        : fs.statSync(metaPath).mode % 0o1000;

    expect(hookRan).toBeTruthy();
    expect(fileMode).toBe(0o600);
    expect(meta).toMatchObject({
      baseUrl: daemon.baseUrl,
      token: daemon.token,
      daemonInstanceId: daemon.daemonInstanceId,
      port: daemon.port,
    });

    const foreignId = DaemonInstanceIdSchema.parse(
      "33333333-3333-4333-8333-333333333333"
    );
    expect(removeOwnedRuntimeMetadata(dataDir, foreignId)).toBeFalsy();

    await Promise.all([daemon.stop("sigterm"), daemon.stop("sigint")]);
    expect(fs.existsSync(metaPath)).toBeFalsy();
  });

  it("verifies dist bundles @maltor/* and @agentclientprotocol/sdk while keeping runtime deps external", () => {
    const distDir = path.join(DAEMON_PKG_ROOT, "dist");
    const cliPath = path.join(distDir, "cli.mjs");
    const distDrizzleDir = path.join(distDir, "drizzle");

    expect(fs.existsSync(cliPath)).toBeTruthy();
    expect(
      fs
        .readdirSync(distDrizzleDir)
        .some((entry) =>
          fs.existsSync(path.join(distDrizzleDir, entry, "migration.sql"))
        )
    ).toBeTruthy();

    const pkgJson = PackageJsonSchema.parse(
      JSON.parse(
        fs.readFileSync(path.join(DAEMON_PKG_ROOT, "package.json"), "utf-8")
      )
    );
    const allowedThirdPartyPackages = new Set(
      Object.keys(pkgJson.dependencies).filter(
        (dep) => !dep.startsWith("@maltor/")
      )
    );

    const distFiles = fs
      .readdirSync(distDir, { recursive: true, encoding: "utf-8" })
      .filter((name) => name.endsWith(".mjs"));

    const externalPackages = new Set<string>();
    const unexpectedSpecifiers: string[] = [];

    for (const file of distFiles) {
      const content = fs.readFileSync(path.join(distDir, file), "utf-8");
      for (const match of content.matchAll(IMPORT_SPECIFIER_REGEX)) {
        const spec = match.groups?.spec;
        if (
          spec === undefined ||
          spec.startsWith("node:") ||
          spec.startsWith("./") ||
          spec.startsWith("../")
        ) {
          continue;
        }
        const pkgName = packageNameFromSpecifier(spec);
        externalPackages.add(pkgName);
        if (
          spec.startsWith("@maltor/") ||
          spec === "@agentclientprotocol/sdk" ||
          spec.startsWith("@agentclientprotocol/sdk/") ||
          !allowedThirdPartyPackages.has(pkgName)
        ) {
          unexpectedSpecifiers.push(spec);
        }
      }
    }

    const forbiddenExternalPackages = [...externalPackages].filter(
      (pkg) => pkg.startsWith("@maltor/") || pkg === "@agentclientprotocol/sdk"
    );
    expect(unexpectedSpecifiers).toStrictEqual([]);
    expect(forbiddenExternalPackages).toStrictEqual([]);
    expect(
      ["node-pty", "pino", "zod", "hono", "drizzle-orm"].every((pkg) =>
        externalPackages.has(pkg)
      )
    ).toBeTruthy();
  });
});
