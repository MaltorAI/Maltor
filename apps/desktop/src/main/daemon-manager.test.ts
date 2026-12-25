import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";

import { DaemonInstanceIdSchema } from "@maltor/contract";
import { afterEach, describe, expect, it, vi } from "vitest";

import type {
  ForkUtilityProcessFn,
  UtilityProcessForkOptions,
  UtilityProcessLike,
} from "./daemon-manager";
import {
  createDaemonManager,
  readDevRuntimeCredentials,
  resolveDesktopMode,
} from "./daemon-manager";
import { createQuitCoordinator } from "./lifecycle";

const TEST_INSTANCE_ID = DaemonInstanceIdSchema.parse(
  "00000000-0000-4000-8000-000000000099"
);

interface FakeUtilityProcess extends UtilityProcessLike {
  readonly stderr: PassThrough;
  readonly stdout: PassThrough;
  readonly postedMessages: unknown[];
  killCount: number;
  exitOnShutdown: boolean;
  emitMessage: (message: unknown) => void;
  emitExit: (code: number) => void;
}

const createFakeUtilityProcess = (): FakeUtilityProcess => {
  const messageListeners = new Set<(message: unknown) => void>();
  const exitListeners = new Set<(code: number) => void>();
  const stderr = new PassThrough();
  const stdout = new PassThrough();
  const postedMessages: unknown[] = [];

  const emitMessage = (message: unknown): void => {
    for (const listener of messageListeners) {
      listener(message);
    }
  };

  const emitExit = (code: number): void => {
    for (const listener of exitListeners) {
      listener(code);
    }
  };

  const fake: FakeUtilityProcess = {
    pid: 42_424,
    stderr,
    stdout,
    postedMessages,
    killCount: 0,
    exitOnShutdown: true,
    onMessage: (listener) => {
      messageListeners.add(listener);
      return () => {
        messageListeners.delete(listener);
      };
    },
    onExit: (listener) => {
      exitListeners.add(listener);
      return () => {
        exitListeners.delete(listener);
      };
    },
    emitMessage,
    emitExit,
    postMessage(message: unknown): void {
      postedMessages.push(message);
      if (
        fake.exitOnShutdown &&
        typeof message === "object" &&
        message !== null &&
        "type" in message &&
        message.type === "maltord:shutdown"
      ) {
        queueMicrotask(() => {
          emitExit(0);
        });
      }
    },
    kill(): boolean {
      fake.killCount += 1;
      queueMicrotask(() => {
        emitExit(1);
      });
      return true;
    },
  };

  return fake;
};

const isStringRecord = (value: unknown): value is Record<string, string> => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  return Object.values(value).every((item) => typeof item === "string");
};

const readPackageDeps = (
  pkgPath: string
): {
  dependencies: Record<string, string>;
  devDependencies: Record<string, string>;
} => {
  const parsed: unknown = JSON.parse(fs.readFileSync(pkgPath, "utf-8"));
  if (typeof parsed !== "object" || parsed === null) {
    throw new Error(`Invalid package.json at ${pkgPath}`);
  }
  const deps =
    "dependencies" in parsed && isStringRecord(parsed.dependencies)
      ? parsed.dependencies
      : {};
  const devDeps =
    "devDependencies" in parsed && isStringRecord(parsed.devDependencies)
      ? parsed.devDependencies
      : {};
  return { dependencies: deps, devDependencies: devDeps };
};

const tempDirs: string[] = [];

const makeTempDir = (): string => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "maltor-desktop-dm-"));
  tempDirs.push(dir);
  return dir;
};

describe("desktop daemon manager and package boundary", () => {
  afterEach(() => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir !== undefined) {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
  });

  it("enforces strict 4-package boundary in apps/desktop/package.json", () => {
    const pkgPath = path.resolve(
      import.meta.dirname,
      "..",
      "..",
      "package.json"
    );
    const pkg = readPackageDeps(pkgPath);

    const depNames = Object.keys(pkg.dependencies).toSorted();
    expect(depNames).toStrictEqual(["@maltor/contract", "electron-log"]);
    expect(pkg.dependencies["@maltor/daemon"]).toBeUndefined();
    expect(pkg.dependencies["@maltor/web"]).toBeUndefined();
    expect(pkg.devDependencies["@maltor/daemon"]).toBeUndefined();
    expect(pkg.devDependencies["@maltor/web"]).toBeUndefined();
  });

  it("resolves desktop mode from env override and packaged flag", () => {
    expect(resolveDesktopMode({ isPackaged: false, env: {} })).toBe(
      "development"
    );
    expect(resolveDesktopMode({ isPackaged: true, env: {} })).toBe(
      "production"
    );
    expect(
      resolveDesktopMode({
        isPackaged: false,
        env: { MALTOR_DESKTOP_MODE: "production" },
      })
    ).toBe("production");
    expect(
      resolveDesktopMode({
        isPackaged: true,
        env: { MALTOR_DESKTOP_MODE: "development" },
      })
    ).toBe("development");
  });

  it("reads and validates dev runtime.json credentials", async () => {
    const dir = makeTempDir();
    const runtimePath = path.join(dir, "runtime.json");
    fs.writeFileSync(
      runtimePath,
      JSON.stringify({
        baseUrl: "http://127.0.0.1:14310",
        token: "dev-session-token",
        daemonInstanceId: TEST_INSTANCE_ID,
      })
    );

    const parsed = await readDevRuntimeCredentials(runtimePath);
    expect(parsed).toStrictEqual({
      baseUrl: "http://127.0.0.1:14310",
      token: "dev-session-token",
      daemonInstanceId: TEST_INSTANCE_ID,
    });

    const manager = createDaemonManager({
      mode: "development",
      devRuntimeFilePath: runtimePath,
    });
    const creds = await manager.start();
    expect(creds).toStrictEqual(parsed);
    await manager.stop();
  });

  it("forks production utilityProcess with expected args and verifies /readyz", async () => {
    const child = createFakeUtilityProcess();
    let capturedModulePath = "";
    let capturedArgs: string[] = [];
    let capturedOptions: UtilityProcessForkOptions | undefined;

    const forkProcess: ForkUtilityProcessFn = (modulePath, args, options) => {
      capturedModulePath = modulePath;
      capturedArgs = args;
      capturedOptions = options;
      queueMicrotask(() => {
        child.emitMessage({
          type: "maltord:ready",
          baseUrl: "http://127.0.0.1:4310",
          host: "127.0.0.1",
          port: 4310,
          daemonInstanceId: TEST_INSTANCE_ID,
        });
      });
      return child;
    };

    let readyzAttempts = 0;
    const fetchMock: typeof fetch = vi.fn<typeof fetch>(async () => {
      await Promise.resolve();
      readyzAttempts += 1;
      if (readyzAttempts === 1) {
        return new Response("starting", { status: 503 });
      }
      return Response.json({ ok: true }, { status: 200 });
    });

    const manager = createDaemonManager({
      mode: "production",
      env: {},
      resourcesPath: "/opt/Maltor/resources",
      userDataPath: "/tmp/maltor-user-data",
      readyzPollIntervalMs: 5,
      shutdownTimeoutMs: 200,
      forkProcess,
      fetchImpl: fetchMock,
    });

    const creds = await manager.start();

    expect({
      modulePath: capturedModulePath,
      args: capturedArgs,
      serviceName: capturedOptions?.serviceName,
      stdio: capturedOptions?.stdio,
      allowedOrigins: capturedOptions?.env?.MALTOR_ALLOWED_ORIGINS,
    }).toStrictEqual({
      modulePath: path.join(
        "/opt/Maltor/resources",
        "daemon",
        "dist",
        "cli.mjs"
      ),
      args: [
        "--env",
        "production",
        "--host",
        "127.0.0.1",
        "--port",
        "4310",
        "--data-dir",
        "/tmp/maltor-user-data",
      ],
      serviceName: "maltord",
      stdio: "pipe",
      allowedOrigins: "app://maltor",
    });
    expect(capturedOptions?.env?.MALTOR_SESSION_TOKEN).toMatch(
      /^[0-9a-f]{64}$/u
    );
    expect(creds).toStrictEqual({
      baseUrl: "http://127.0.0.1:4310",
      token: capturedOptions?.env?.MALTOR_SESSION_TOKEN,
      daemonInstanceId: TEST_INSTANCE_ID,
    });
    expect(readyzAttempts).toBe(2);

    await Promise.all([manager.stop(), manager.stop()]);
    expect({
      postedMessages: child.postedMessages,
      killCount: child.killCount,
    }).toStrictEqual({
      postedMessages: [{ type: "maltord:shutdown" }],
      killCount: 0,
    });
  });

  it("falls back to kill() when production daemon ignores maltord:shutdown", async () => {
    const child = createFakeUtilityProcess();
    child.exitOnShutdown = false;

    const manager = createDaemonManager({
      mode: "production",
      env: {},
      resourcesPath: "/opt/Maltor/resources",
      userDataPath: "/tmp/maltor-user-data",
      shutdownTimeoutMs: 30,
      forkProcess: () => {
        queueMicrotask(() => {
          child.emitMessage({
            type: "maltord:ready",
            baseUrl: "http://127.0.0.1:4310",
            host: "127.0.0.1",
            port: 4310,
            daemonInstanceId: TEST_INSTANCE_ID,
          });
        });
        return child;
      },
      fetchImpl: vi.fn<typeof fetch>(async () => {
        await Promise.resolve();
        return new Response("ok", { status: 200 });
      }),
    });

    await manager.start();
    await manager.stop();

    expect(child.postedMessages).toStrictEqual([{ type: "maltord:shutdown" }]);
    expect(child.killCount).toBe(1);
  });

  it("propagates early child exit errors with captured stderr", async () => {
    const child = createFakeUtilityProcess();

    const manager = createDaemonManager({
      mode: "production",
      env: {},
      resourcesPath: "/opt/Maltor/resources",
      userDataPath: "/tmp/maltor-user-data",
      forkProcess: () => {
        queueMicrotask(() => {
          child.stderr.write("port already in use\n");
          child.emitExit(1);
        });
        return child;
      },
      fetchImpl: vi.fn<typeof fetch>(async () => {
        await Promise.resolve();
        return new Response("ok", { status: 200 });
      }),
    });

    await expect(manager.start()).rejects.toThrow(
      /maltord exited early with code 1.*port already in use/u
    );
  });

  it("keeps preventing repeated before-quit events until shutdown cleanup completes", async () => {
    const deferred = Promise.withResolvers<undefined>();
    const cleanup = vi.fn<() => Promise<void>>(async () => {
      await deferred.promise;
    });
    const onExit = vi.fn<(code: number) => void>();

    const coordinator = createQuitCoordinator({ cleanup, onExit });

    const firstEvent = { preventDefault: vi.fn<() => void>() };
    coordinator.handleBeforeQuit(firstEvent);

    const secondEvent = { preventDefault: vi.fn<() => void>() };
    coordinator.handleBeforeQuit(secondEvent);

    expect({
      firstPrevented: firstEvent.preventDefault.mock.calls.length,
      secondPrevented: secondEvent.preventDefault.mock.calls.length,
      cleanupCalls: cleanup.mock.calls.length,
      exitCalls: onExit.mock.calls.length,
      cleanupCompleted: coordinator.isCleanupCompleted(),
    }).toStrictEqual({
      firstPrevented: 1,
      secondPrevented: 1,
      cleanupCalls: 1,
      exitCalls: 0,
      cleanupCompleted: false,
    });

    deferred.resolve(undefined);
    await coordinator.runCleanup();
    await Promise.resolve();

    const postCleanupEvent = { preventDefault: vi.fn<() => void>() };
    coordinator.handleBeforeQuit(postCleanupEvent);

    expect({
      cleanupCompleted: coordinator.isCleanupCompleted(),
      exitCalls: onExit.mock.calls,
      postCleanupPrevented: postCleanupEvent.preventDefault.mock.calls.length,
      cleanupCalls: cleanup.mock.calls.length,
    }).toStrictEqual({
      cleanupCompleted: true,
      exitCalls: [[0]],
      postCleanupPrevented: 0,
      cleanupCalls: 1,
    });
  });

  it("prevents before-quit triggered while signal-initiated cleanup is still in flight", async () => {
    const deferred = Promise.withResolvers<undefined>();
    const cleanup = vi.fn<() => Promise<void>>(async () => {
      await deferred.promise;
    });
    const onExit = vi.fn<(code: number) => void>();
    const onSignal = vi.fn<(reason: string) => void>();

    const coordinator = createQuitCoordinator({ cleanup, onExit, onSignal });

    coordinator.handleSignal("SIGTERM");

    const inFlightBeforeQuit = { preventDefault: vi.fn<() => void>() };
    coordinator.handleBeforeQuit(inFlightBeforeQuit);

    expect({
      signalCalls: onSignal.mock.calls,
      inFlightPrevented: inFlightBeforeQuit.preventDefault.mock.calls.length,
      cleanupCalls: cleanup.mock.calls.length,
      exitCalls: onExit.mock.calls.length,
    }).toStrictEqual({
      signalCalls: [["SIGTERM"]],
      inFlightPrevented: 1,
      cleanupCalls: 1,
      exitCalls: 0,
    });

    deferred.resolve(undefined);
    await coordinator.runCleanup();
    await Promise.resolve();

    expect(onExit).toHaveBeenCalledExactlyOnceWith(0);
  });

  it("guards quit with confirmQuit when blocking work is active, stays alive on Cancel, and deduplicates re-entrant prompts", async () => {
    const firstPrompt = Promise.withResolvers<boolean>();
    let confirmCalls = 0;
    const confirmQuit = vi.fn<() => Promise<boolean>>(async () => {
      confirmCalls += 1;
      if (confirmCalls === 1) {
        return await firstPrompt.promise;
      }
      return true;
    });
    const cleanup = vi.fn<() => Promise<void>>(async () => {
      await Promise.resolve();
    });
    const onExit = vi.fn<(code: number) => void>();

    const coordinator = createQuitCoordinator({
      cleanup,
      onExit,
      confirmQuit,
    });
    coordinator.setBeforeQuitStatus({
      hasBlockingWork: true,
      reason: "2 active agent runs in progress.",
    });

    // Two simultaneous quit triggers while dialog is open only show one confirmation dialog.
    const pendingFirst = coordinator.requestQuit();
    const pendingSecond = coordinator.requestQuit();
    firstPrompt.resolve(false);
    const [firstResult, secondResult] = await Promise.all([
      pendingFirst,
      pendingSecond,
    ]);

    expect({
      firstResult,
      secondResult,
      confirmCalls,
      isQuittingAfterCancel: coordinator.isQuitting(),
      cleanupCallsAfterCancel: cleanup.mock.calls.length,
      exitCallsAfterCancel: onExit.mock.calls.length,
    }).toStrictEqual({
      firstResult: false,
      secondResult: false,
      confirmCalls: 1,
      isQuittingAfterCancel: false,
      cleanupCallsAfterCancel: 0,
      exitCallsAfterCancel: 0,
    });

    // A subsequent quit attempt prompts again and proceeds once user confirms.
    const confirmedResult = await coordinator.requestQuit();
    await coordinator.runCleanup();
    await Promise.resolve();

    expect({
      confirmedResult,
      confirmCalls,
      isQuittingAfterConfirm: coordinator.isQuitting(),
      cleanupCallsAfterConfirm: cleanup.mock.calls.length,
      exitCallsAfterConfirm: onExit.mock.calls,
    }).toStrictEqual({
      confirmedResult: true,
      confirmCalls: 2,
      isQuittingAfterConfirm: true,
      cleanupCallsAfterConfirm: 1,
      exitCallsAfterConfirm: [[0]],
    });
  });

  it("proceeds immediately without prompting when blocking work is false", async () => {
    const confirmQuit = vi.fn<() => Promise<boolean>>(async () => {
      await Promise.resolve();
      return false;
    });
    const cleanup = vi.fn<() => Promise<void>>(async () => {
      await Promise.resolve();
    });
    const onExit = vi.fn<(code: number) => void>();

    const coordinator = createQuitCoordinator({
      cleanup,
      onExit,
      confirmQuit,
    });
    const result = await coordinator.requestQuit();
    await coordinator.runCleanup();
    await Promise.resolve();

    expect({
      result,
      confirmCalls: confirmQuit.mock.calls.length,
      isQuitting: coordinator.isQuitting(),
      exitCalls: onExit.mock.calls,
    }).toStrictEqual({
      result: true,
      confirmCalls: 0,
      isQuitting: true,
      exitCalls: [[0]],
    });
  });
});
