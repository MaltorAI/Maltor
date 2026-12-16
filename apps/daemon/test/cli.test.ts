import fs from "node:fs";
import path from "node:path";

import { DaemonInstanceIdSchema } from "@maltor/contract";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createOriginHostPolicy } from "#infrastructure/auth/origin-host";
import { resolveDaemonConfig } from "#runtime/env";

import type {
  UtilityParentPort,
  UtilityParentPortMessageEvent,
} from "../src/cli";
import { attachParentPortBridge, parseCliArgs } from "../src/cli";

const INSTANCE_ID = DaemonInstanceIdSchema.parse(
  "00000000-0000-4000-8000-000000000042"
);

describe("maltord cli and desktop origin policy", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("applies env overrides in non-test modes with strict CLI > env > default precedence", () => {
    vi.stubEnv("MALTOR_HOST", "localhost");
    vi.stubEnv("MALTOR_PORT", "14555");
    vi.stubEnv("MALTOR_DATA_DIR", "/tmp/maltor-env-data");
    vi.stubEnv("MALTOR_DB_PATH", "/tmp/maltor-custom/db.sqlite");
    vi.stubEnv("MALTOR_LOG_LEVEL", "debug");

    const fromEnv = resolveDaemonConfig({ mode: "development" });
    expect({
      host: fromEnv.host,
      port: fromEnv.port,
      dataDir: fromEnv.dataDir,
      dbPath: fromEnv.dbPath,
      logLevel: fromEnv.logLevel,
    }).toStrictEqual({
      host: "localhost",
      port: 14_555,
      dataDir: path.resolve("/tmp/maltor-env-data"),
      dbPath: path.resolve("/tmp/maltor-custom/db.sqlite"),
      logLevel: "debug",
    });

    const cliWins = resolveDaemonConfig({
      mode: "development",
      host: "127.0.0.1",
      port: 14_999,
      dataDir: "/tmp/maltor-cli-data",
      dbPath: "/tmp/maltor-cli-db.sqlite",
      logLevel: "warn",
    });
    expect({
      host: cliWins.host,
      port: cliWins.port,
      dataDir: cliWins.dataDir,
      dbPath: cliWins.dbPath,
      logLevel: cliWins.logLevel,
    }).toStrictEqual({
      host: "127.0.0.1",
      port: 14_999,
      dataDir: path.resolve("/tmp/maltor-cli-data"),
      dbPath: path.resolve("/tmp/maltor-cli-db.sqlite"),
      logLevel: "warn",
    });
  });

  it("isolates test mode from ambient MALTOR_* env defaults", () => {
    vi.stubEnv("MALTOR_HOST", "localhost");
    vi.stubEnv("MALTOR_PORT", "14555");
    vi.stubEnv("MALTOR_DATA_DIR", "/tmp/maltor-ambient-should-be-ignored");
    vi.stubEnv("MALTOR_DB_PATH", "/tmp/maltor-ambient.sqlite");
    vi.stubEnv("MALTOR_LOG_LEVEL", "trace");
    vi.stubEnv("MALTOR_ALLOWED_ORIGINS", "http://ambient.invalid:9999");
    vi.stubEnv("MALTOR_SESSION_TOKEN", "ambient-token-should-be-ignored");

    const testConfig = resolveDaemonConfig({ mode: "test" });
    try {
      expect({
        host: testConfig.host,
        port: testConfig.port,
        dbPath: testConfig.dbPath,
        logLevel: testConfig.logLevel,
        extraAllowedOrigins: testConfig.extraAllowedOrigins,
      }).toStrictEqual({
        host: "127.0.0.1",
        port: 0,
        dbPath: path.join(testConfig.dataDir, "maltor.sqlite"),
        logLevel: "silent",
        extraAllowedOrigins: [],
      });
      expect(testConfig.dataDir).not.toBe(
        path.resolve("/tmp/maltor-ambient-should-be-ignored")
      );
      expect(testConfig.sessionToken).not.toBe(
        "ambient-token-should-be-ignored"
      );
    } finally {
      fs.rmSync(testConfig.dataDir, { recursive: true, force: true });
    }
  });

  it.each([
    {
      label: "non-numeric MALTOR_PORT",
      envKey: "MALTOR_PORT",
      envValue: "abc",
      expectedError: /MALTOR_PORT/u,
    },
    {
      label: "out-of-range MALTOR_PORT",
      envKey: "MALTOR_PORT",
      envValue: "70000",
      expectedError: /MALTOR_PORT/u,
    },
    {
      label: "invalid MALTOR_LOG_LEVEL",
      envKey: "MALTOR_LOG_LEVEL",
      envValue: "verbose",
      expectedError: /MALTOR_LOG_LEVEL/u,
    },
  ])("rejects $label", ({ envKey, envValue, expectedError }) => {
    vi.stubEnv(envKey, envValue);
    expect(() => resolveDaemonConfig({ mode: "development" })).toThrow(
      expectedError
    );
  });

  it("parses --port 0 and production flags cleanly", () => {
    const parsed = parseCliArgs([
      "--env",
      "production",
      "--host",
      "127.0.0.1",
      "--port",
      "0",
      "--data-dir",
      "/tmp/maltor-data",
    ]);

    expect(parsed).toStrictEqual({
      mode: "production",
      host: "127.0.0.1",
      port: 0,
      dataDir: "/tmp/maltor-data",
    });
  });

  it("posts maltord:ready via utilityProcess parentPort", () => {
    const posted: unknown[] = [];
    const started = vi.fn<() => void>();
    const stop = vi.fn<() => Promise<void>>(async () => {
      await Promise.resolve();
    });

    const parentPort: UtilityParentPort = {
      postMessage: (message) => {
        posted.push(message);
      },
      on: () => {
        // No-op in readiness test.
      },
      start: () => {
        started();
      },
    };

    attachParentPortBridge(
      {
        baseUrl: "http://127.0.0.1:4310",
        host: "127.0.0.1",
        port: 4310,
        daemonInstanceId: INSTANCE_ID,
        stop,
      },
      parentPort,
      () => {
        // No-op in readiness test.
      }
    );

    expect(started).toHaveBeenCalledOnce();
    expect(posted).toStrictEqual([
      {
        type: "maltord:ready",
        baseUrl: "http://127.0.0.1:4310",
        host: "127.0.0.1",
        port: 4310,
        daemonInstanceId: INSTANCE_ID,
      },
    ]);
  });

  it("handles maltord:shutdown via utilityProcess parentPort cleanly", async () => {
    const listeners: ((event: UtilityParentPortMessageEvent) => void)[] = [];
    const closed = vi.fn<() => void>();
    const onComplete = vi.fn<() => void>();
    const stop = vi.fn<(reason?: string) => Promise<void>>(async () => {
      await Promise.resolve();
    });

    const parentPort: UtilityParentPort = {
      postMessage: () => {
        // No-op in shutdown test.
      },
      on: (_event, listener) => {
        listeners.push(listener);
      },
      off: (_event, listener) => {
        const index = listeners.indexOf(listener);
        if (index !== -1) {
          listeners.splice(index, 1);
        }
      },
      close: () => {
        closed();
      },
    };

    attachParentPortBridge(
      {
        baseUrl: "http://127.0.0.1:4310",
        host: "127.0.0.1",
        port: 4310,
        daemonInstanceId: INSTANCE_ID,
        stop,
      },
      parentPort,
      () => {
        onComplete();
      }
    );

    listeners[0]?.({ data: { type: "other" } });
    expect(stop).not.toHaveBeenCalled();

    listeners[0]?.({ data: { type: "maltord:shutdown" } });
    await vi.waitFor(() => {
      expect(onComplete).toHaveBeenCalledOnce();
    });

    expect(stop).toHaveBeenCalledWith("parent_port_shutdown");
    expect(closed).toHaveBeenCalledOnce();
    expect(listeners).toHaveLength(0);
  });

  it("allows explicit app://maltor origin while rejecting other non-http schemes", () => {
    const policy = createOriginHostPolicy({
      host: "127.0.0.1",
      port: 4310,
      extraAllowedOrigins: ["app://maltor"],
    });

    expect(policy.validateOrigin("app://maltor")).toStrictEqual({
      ok: true,
      normalizedOrigin: "app://maltor",
    });
    expect(policy.validateOrigin("app://evil").ok).toBeFalsy();
    expect(() =>
      createOriginHostPolicy({
        host: "127.0.0.1",
        port: 4310,
        extraAllowedOrigins: ["app://evil"],
      })
    ).toThrow("Unsupported origin protocol");
  });
});
