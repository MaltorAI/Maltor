import { DaemonInstanceIdSchema } from "@maltor/contract";
import { describe, expect, it, vi } from "vitest";

import { createOriginHostPolicy } from "#infrastructure/auth/origin-host";

import type {
  UtilityParentPort,
  UtilityParentPortMessageEvent,
} from "../src/cli";
import { attachParentPortBridge, parseCliArgs } from "../src/cli";

const INSTANCE_ID = DaemonInstanceIdSchema.parse(
  "00000000-0000-4000-8000-000000000042"
);

describe("maltord cli and desktop origin policy", () => {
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
