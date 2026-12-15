import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  DaemonInstanceIdSchema,
  DomainErrorEnvelopeSchema,
  SystemEchoOutputSchema,
  SystemHealthOutputSchema,
  SystemInfoOutputSchema,
} from "@maltor/contract";
import { afterEach, describe, expect, it } from "vitest";
import { z } from "zod";

import { createHttpHost, resolveLazyWebBundle } from "#host/http";
import { createOriginHostPolicy } from "#infrastructure/auth/origin-host";
import { createTokenStore } from "#infrastructure/auth/token";
import { createLogger } from "#infrastructure/telemetry/logger";

const HOST_HEADER = "127.0.0.1:14310";
const VALID_ORIGIN = "http://127.0.0.1:14310";
const TEST_TOKEN = "test-secret-token-value";
const TEST_INSTANCE_ID = DaemonInstanceIdSchema.parse(
  "00000000-0000-4000-8000-000000000001"
);

const OrpcEnvelopeSchema = z.object({ json: z.unknown() });
const OrpcErrorEnvelopeSchema = z.object({
  json: z.object({ code: z.string() }),
});
const HealthzSchema = z.object({ ok: z.boolean() });
const McpCallResultSchema = z.object({
  result: z.object({
    content: z.array(z.object({ type: z.string(), text: z.string() })),
  }),
});
const McpPingPayloadSchema = z.object({
  pong: z.boolean(),
  daemonInstanceId: z.string(),
  message: z.string(),
});

const tempDirs: string[] = [];
const cleanups: (() => Promise<void>)[] = [];

const makeTempDir = (): string => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "maltor-http-test-"));
  tempDirs.push(dir);
  return dir;
};

const createTestHost = (options?: { web?: string | true }) => {
  const dataDir = makeTempDir();
  const managedLogger = createLogger({
    mode: "test",
    dataDir,
    daemonInstanceId: TEST_INSTANCE_ID,
  });
  const originHostPolicy = createOriginHostPolicy({
    host: "127.0.0.1",
    port: 14_310,
  });
  const tokenStore = createTokenStore([TEST_TOKEN]);

  let ready = true;
  const host = createHttpHost({
    daemonInstanceId: TEST_INSTANCE_ID,
    version: "0.1.0",
    dataDir,
    web: options?.web,
    originHostPolicy,
    tokenStore,
    isReady: () => ready,
    logger: managedLogger.logger,
  });

  cleanups.push(async () => {
    await host.closeMcp();
    await managedLogger.flushAndClose();
  });

  return {
    host,
    dataDir,
    setReady: (next: boolean) => {
      ready = next;
    },
  };
};

describe("http host, auth, oRPC, MCP, and optional --web", () => {
  afterEach(async () => {
    const pendingCleanups = cleanups.splice(0);
    await Promise.all(
      pendingCleanups.map(async (fn) => {
        await fn();
      })
    );
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir !== undefined) {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
  });

  it("rejects missing Host, wrong Host, wrong Origin, and opaque null Origin with 403", async () => {
    const { host } = createTestHost();

    const noHostRes = await host.app.request("http://127.0.0.1:14310/healthz");
    const noHostBody = DomainErrorEnvelopeSchema.parse(await noHostRes.json());
    expect(noHostRes.status).toBe(403);
    expect(noHostBody.code).toBe("FORBIDDEN_ORIGIN");

    const badHostRes = await host.app.request(
      "http://127.0.0.1:14310/healthz",
      {
        headers: { host: "evil.example:14310" },
      }
    );
    expect(badHostRes.status).toBe(403);

    const badOriginRes = await host.app.request(
      "http://127.0.0.1:14310/healthz",
      {
        headers: {
          host: HOST_HEADER,
          origin: "https://evil.example",
        },
      }
    );
    expect(badOriginRes.status).toBe(403);

    const nullOriginRes = await host.app.request(
      "http://127.0.0.1:14310/healthz",
      {
        headers: {
          host: HOST_HEADER,
          origin: "null",
        },
      }
    );
    expect(nullOriginRes.status).toBe(403);
  });

  it("serves /healthz and toggles /readyz between 200 and 503", async () => {
    const { host, setReady } = createTestHost();

    const healthRes = await host.app.request("http://127.0.0.1:14310/healthz", {
      headers: {
        host: HOST_HEADER,
        origin: VALID_ORIGIN,
      },
    });
    const healthBody = HealthzSchema.parse(await healthRes.json());
    expect(healthRes.status).toBe(200);
    expect(healthBody.ok).toBeTruthy();

    const readyOk = await host.app.request("http://127.0.0.1:14310/readyz", {
      headers: { host: HOST_HEADER },
    });
    expect(readyOk.status).toBe(200);

    setReady(false);
    const readyFail = await host.app.request("http://127.0.0.1:14310/readyz", {
      headers: { host: HOST_HEADER },
    });
    expect(readyFail.status).toBe(503);
  });

  it("serves unauthenticated oRPC system.health and auth-protected system.info", async () => {
    const { host } = createTestHost();

    const healthRes = await host.app.request(
      "http://127.0.0.1:14310/rpc/system/health",
      {
        method: "POST",
        headers: {
          host: HOST_HEADER,
          "content-type": "application/json",
        },
        body: JSON.stringify({ json: {} }),
      }
    );
    const healthEnvelope = OrpcEnvelopeSchema.parse(await healthRes.json());
    expect(healthRes.status).toBe(200);
    expect(SystemHealthOutputSchema.parse(healthEnvelope.json).ok).toBeTruthy();

    const unauthInfo = await host.app.request(
      "http://127.0.0.1:14310/rpc/system/info",
      {
        method: "POST",
        headers: {
          host: HOST_HEADER,
          "content-type": "application/json",
        },
        body: JSON.stringify({ json: {} }),
      }
    );
    expect(unauthInfo.status).toBe(401);

    const authInfo = await host.app.request(
      "http://127.0.0.1:14310/rpc/system/info",
      {
        method: "POST",
        headers: {
          host: HOST_HEADER,
          authorization: `Bearer ${TEST_TOKEN}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ json: {} }),
      }
    );
    const infoEnvelope = OrpcEnvelopeSchema.parse(await authInfo.json());
    const info = SystemInfoOutputSchema.parse(infoEnvelope.json);
    expect(authInfo.status).toBe(200);
    expect(info.daemonInstanceId).toBe(TEST_INSTANCE_ID);
  });

  it("enforces oRPC system.echo idempotency replay and 409 conflict", async () => {
    const { host } = createTestHost();

    const headers = {
      host: HOST_HEADER,
      authorization: `Bearer ${TEST_TOKEN}`,
      "content-type": "application/json",
    };

    const echoReq1 = await host.app.request(
      "http://127.0.0.1:14310/rpc/system/echo",
      {
        method: "POST",
        headers,
        body: JSON.stringify({
          json: { idempotencyKey: "key-1", message: "hello world" },
        }),
      }
    );
    const echo1 = SystemEchoOutputSchema.parse(
      OrpcEnvelopeSchema.parse(await echoReq1.json()).json
    );

    const echoReq2 = await host.app.request(
      "http://127.0.0.1:14310/rpc/system/echo",
      {
        method: "POST",
        headers,
        body: JSON.stringify({
          json: { idempotencyKey: "key-1", message: "hello world" },
        }),
      }
    );
    const echo2 = SystemEchoOutputSchema.parse(
      OrpcEnvelopeSchema.parse(await echoReq2.json()).json
    );
    expect(echoReq1.status).toBe(200);
    expect(echo2).toStrictEqual(echo1);

    const echoConflict = await host.app.request(
      "http://127.0.0.1:14310/rpc/system/echo",
      {
        method: "POST",
        headers,
        body: JSON.stringify({
          json: { idempotencyKey: "key-1", message: "different payload" },
        }),
      }
    );
    const conflictBody = OrpcErrorEnvelopeSchema.parse(
      await echoConflict.json()
    );
    expect(echoConflict.status).toBe(409);
    expect(conflictBody.json.code).toBe("IDEMPOTENCY_CONFLICT");
  });

  it("protects /mcp with Bearer auth and serves the ping tool over Streamable HTTP", async () => {
    const { host } = createTestHost();

    const mcpBody = JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: "ping", arguments: { message: "check" } },
    });

    const unauthMcp = await host.app.request("http://127.0.0.1:14310/mcp", {
      method: "POST",
      headers: {
        host: HOST_HEADER,
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
      },
      body: mcpBody,
    });
    expect(unauthMcp.status).toBe(401);

    const authMcp = await host.app.request("http://127.0.0.1:14310/mcp", {
      method: "POST",
      headers: {
        host: HOST_HEADER,
        authorization: `Bearer ${TEST_TOKEN}`,
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
      },
      body: mcpBody,
    });
    expect(authMcp.status).toBe(200);

    const rawBody = await authMcp.text();
    const dataLine = rawBody
      .split(/\r?\n/u)
      .find((line) => line.startsWith("data:"));
    const rpcJson = McpCallResultSchema.parse(
      JSON.parse(
        dataLine === undefined ? rawBody : dataLine.slice("data:".length).trim()
      )
    );
    const parsedPing = McpPingPayloadSchema.parse(
      JSON.parse(rpcJson.result.content[0]?.text ?? "{}")
    );

    expect(parsedPing.pong).toBeTruthy();
    expect(parsedPing.daemonInstanceId).toBe(TEST_INSTANCE_ID);
    expect(parsedPing.message).toBe("check");
  });

  it("serves static files and SPA fallback with --web <dir>", async () => {
    const webDir = makeTempDir();
    fs.writeFileSync(
      path.join(webDir, "index.html"),
      "<!doctype html><html><body>Maltor SPA</body></html>",
      "utf-8"
    );
    fs.writeFileSync(
      path.join(webDir, "app.js"),
      "console.log('maltor');",
      "utf-8"
    );

    const { host } = createTestHost({ web: webDir });
    expect(host.capabilities.webStatic).toBeTruthy();

    const assetRes = await host.app.request("http://127.0.0.1:14310/app.js", {
      headers: { host: HOST_HEADER },
    });
    const assetText = await assetRes.text();
    expect(assetRes.status).toBe(200);
    expect(assetText).toContain("maltor");

    const spaRes = await host.app.request(
      "http://127.0.0.1:14310/hosts/local/tasks",
      {
        headers: { host: HOST_HEADER },
      }
    );
    const spaText = await spaRes.text();
    expect(spaRes.status).toBe(200);
    expect(spaText).toContain("Maltor SPA");
  });

  it("blocks path traversal and symlink escapes under --web and reports missing lazy bundle", async () => {
    const webDir = makeTempDir();
    const outsideDir = makeTempDir();
    const secretFile = path.join(outsideDir, "secret.txt");
    fs.writeFileSync(secretFile, "TOP_SECRET", "utf-8");
    fs.writeFileSync(
      path.join(webDir, "index.html"),
      "<!doctype html><html><body>Maltor SPA</body></html>",
      "utf-8"
    );
    fs.symlinkSync(secretFile, path.join(webDir, "escape.txt"));

    const { host, dataDir } = createTestHost({ web: webDir });

    const doubleEncodedRes = await host.app.request(
      "http://127.0.0.1:14310/%252e%252e/secret.txt",
      {
        headers: { host: HOST_HEADER },
      }
    );
    expect(doubleEncodedRes.status).toBe(403);

    const symlinkRes = await host.app.request(
      "http://127.0.0.1:14310/escape.txt",
      {
        headers: { host: HOST_HEADER },
      }
    );
    expect(symlinkRes.status).toBe(403);

    expect(() => resolveLazyWebBundle("0.1.0", dataDir)).toThrow(/not cached/u);
  });
});
