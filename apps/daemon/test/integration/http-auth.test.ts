import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  createHostApiClient,
  DaemonInstanceIdSchema,
  DomainErrorEnvelopeSchema,
  IdempotencyKeySchema,
  SystemEchoOutputSchema,
  SystemHealthOutputSchema,
  SystemInfoOutputSchema,
} from "@maltor/contract";
import {
  zSystemEchoResponse,
  zSystemHealthResponse,
  zSystemInfoResponse,
} from "@maltor/contract/generated/zod";
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { createOriginHostPolicy } from "#infrastructure/auth/origin-host";
import { createTokenStore } from "#infrastructure/auth/token";
import { createLogger } from "#infrastructure/telemetry/logger";
import { resolveDaemonConfig } from "#runtime/env";
import { createHttpHost, resolveLazyWebBundle } from "#transport/http";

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

const createTestHost = (options?: {
  web?: string | true;
  extraAllowedOrigins?: readonly string[];
}) => {
  const dataDir = makeTempDir();
  const managedLogger = createLogger({
    mode: "test",
    dataDir,
    daemonInstanceId: TEST_INSTANCE_ID,
  });
  const originHostPolicy = createOriginHostPolicy({
    host: "127.0.0.1",
    port: 14_310,
    extraAllowedOrigins: options?.extraAllowedOrigins ?? [],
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

  it("serves static assets asynchronously with immutable asset and no-cache HTML headers", async () => {
    const webDir = makeTempDir();
    fs.mkdirSync(path.join(webDir, "assets"), { recursive: true });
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
    fs.writeFileSync(
      path.join(webDir, "assets", "index-abc12345.js"),
      "console.log('hashed asset');",
      "utf-8"
    );
    fs.writeFileSync(
      path.join(webDir, "vendor-abc12345.css"),
      "body { color: black; }",
      "utf-8"
    );

    const { host } = createTestHost({ web: webDir });
    expect(host.capabilities.webStatic).toBeTruthy();

    const readFileSyncSpy = vi.spyOn(fs, "readFileSync");
    const readFileAsyncSpy = vi.spyOn(fs.promises, "readFile");
    try {
      const responses = await Promise.all(
        [
          "/assets/index-abc12345.js",
          "/vendor-abc12345.css",
          "/app.js",
          "/",
          "/hosts/local/tasks",
        ].map(async (requestPath) => {
          const response = await host.app.request(
            `http://127.0.0.1:14310${requestPath}`,
            {
              headers: { host: HOST_HEADER },
            }
          );
          return {
            body: await response.text(),
            cacheControl: response.headers.get("cache-control"),
            status: response.status,
          };
        })
      );

      expect(responses).toStrictEqual([
        {
          body: "console.log('hashed asset');",
          cacheControl: "public, max-age=31536000, immutable",
          status: 200,
        },
        {
          body: "body { color: black; }",
          cacheControl: "public, max-age=31536000, immutable",
          status: 200,
        },
        {
          body: "console.log('maltor');",
          cacheControl: "no-cache",
          status: 200,
        },
        {
          body: "<!doctype html><html><body>Maltor SPA</body></html>",
          cacheControl: "no-cache",
          status: 200,
        },
        {
          body: "<!doctype html><html><body>Maltor SPA</body></html>",
          cacheControl: "no-cache",
          status: 200,
        },
      ]);
      expect(readFileSyncSpy).not.toHaveBeenCalled();
      expect(readFileAsyncSpy).toHaveBeenCalledWith(expect.any(String));
    } finally {
      readFileSyncSpy.mockRestore();
      readFileAsyncSpy.mockRestore();
    }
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

  it("answers allowed cross-origin OPTIONS preflight with 204 and exact CORS headers without auth", async () => {
    const viteOrigin = "http://localhost:5173";
    const { host } = createTestHost({
      extraAllowedOrigins: [viteOrigin],
    });

    const preflightRes = await host.app.request(
      "http://127.0.0.1:14310/rpc/system/info",
      {
        method: "OPTIONS",
        headers: {
          host: HOST_HEADER,
          origin: viteOrigin,
          "access-control-request-method": "POST",
          "access-control-request-headers": "authorization, content-type",
        },
      }
    );

    expect(preflightRes.status).toBe(204);
    expect({
      allowOrigin: preflightRes.headers.get("access-control-allow-origin"),
      vary: preflightRes.headers.get("vary"),
      allowMethods: preflightRes.headers.get("access-control-allow-methods"),
      allowHeaders: preflightRes.headers.get("access-control-allow-headers"),
      maxAge: preflightRes.headers.get("access-control-max-age"),
    }).toStrictEqual({
      allowOrigin: viteOrigin,
      vary: "Origin",
      allowMethods: "GET, POST, OPTIONS",
      allowHeaders: "Authorization, Content-Type, X-Request-Id",
      maxAge: "600",
    });
    expect(preflightRes.headers.get("x-request-id")).toBeTruthy();

    const disallowedPreflight = await host.app.request(
      "http://127.0.0.1:14310/rpc/system/info",
      {
        method: "OPTIONS",
        headers: {
          host: HOST_HEADER,
          origin: "https://evil.example",
        },
      }
    );
    expect(disallowedPreflight.status).toBe(403);
    expect(
      disallowedPreflight.headers.get("access-control-allow-origin")
    ).toBeNull();
  });

  it("preserves exact CORS and x-request-id headers on raw /rpc/* and /mcp responses", async () => {
    const viteOrigin = "http://localhost:5173";
    const { host } = createTestHost({
      extraAllowedOrigins: [viteOrigin],
    });

    const rpcRes = await host.app.request(
      "http://127.0.0.1:14310/rpc/system/info",
      {
        method: "POST",
        headers: {
          host: HOST_HEADER,
          origin: viteOrigin,
          authorization: `Bearer ${TEST_TOKEN}`,
          "content-type": "application/json",
          "x-request-id": "req-cors-rpc",
        },
        body: JSON.stringify({ json: {} }),
      }
    );
    expect(rpcRes.status).toBe(200);
    expect({
      allowOrigin: rpcRes.headers.get("access-control-allow-origin"),
      vary: rpcRes.headers.get("vary"),
      requestId: rpcRes.headers.get("x-request-id"),
    }).toStrictEqual({
      allowOrigin: viteOrigin,
      vary: "Origin",
      requestId: "req-cors-rpc",
    });

    const mcpRes = await host.app.request("http://127.0.0.1:14310/mcp", {
      method: "POST",
      headers: {
        host: HOST_HEADER,
        origin: viteOrigin,
        authorization: `Bearer ${TEST_TOKEN}`,
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        "x-request-id": "req-cors-mcp",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: { name: "ping", arguments: { message: "cors" } },
      }),
    });
    expect(mcpRes.status).toBe(200);
    expect({
      allowOrigin: mcpRes.headers.get("access-control-allow-origin"),
      vary: mcpRes.headers.get("vary"),
      requestId: mcpRes.headers.get("x-request-id"),
    }).toStrictEqual({
      allowOrigin: viteOrigin,
      vary: "Origin",
      requestId: "req-cors-mcp",
    });
  });

  it("includes Vite dev origins by default only in development mode and merges MALTOR_ALLOWED_ORIGINS", () => {
    const previousAllowedOrigins = process.env.MALTOR_ALLOWED_ORIGINS;
    try {
      delete process.env.MALTOR_ALLOWED_ORIGINS;
      const devConfig = resolveDaemonConfig({
        mode: "development",
        host: "127.0.0.1",
        port: 14_310,
        dataDir: makeTempDir(),
      });
      const devPolicy = createOriginHostPolicy({
        host: devConfig.host,
        port: devConfig.port,
        extraAllowedOrigins: devConfig.extraAllowedOrigins,
      });
      expect(devConfig.extraAllowedOrigins).toStrictEqual([
        "http://localhost:5173",
        "http://127.0.0.1:5173",
      ]);
      expect({
        localhost: devPolicy.validateRequest(
          HOST_HEADER,
          "http://localhost:5173"
        ),
        loopback: devPolicy.validateRequest(
          HOST_HEADER,
          "http://127.0.0.1:5173"
        ),
      }).toStrictEqual({
        localhost: { ok: true, normalizedOrigin: "http://localhost:5173" },
        loopback: { ok: true, normalizedOrigin: "http://127.0.0.1:5173" },
      });

      const prodConfig = resolveDaemonConfig({
        mode: "production",
        dataDir: makeTempDir(),
      });
      const testConfig = resolveDaemonConfig({
        mode: "test",
        dataDir: makeTempDir(),
      });
      expect(prodConfig.extraAllowedOrigins).toStrictEqual([]);
      expect(testConfig.extraAllowedOrigins).toStrictEqual([]);

      process.env.MALTOR_ALLOWED_ORIGINS =
        "http://localhost:4173, http://127.0.0.1:4173";
      const envMergedConfig = resolveDaemonConfig({
        mode: "production",
        dataDir: makeTempDir(),
        extraAllowedOrigins: ["https://maltor.local:8443"],
      });
      expect(envMergedConfig.extraAllowedOrigins).toStrictEqual([
        "http://localhost:4173",
        "http://127.0.0.1:4173",
        "https://maltor.local:8443",
      ]);
    } finally {
      if (previousAllowedOrigins === undefined) {
        delete process.env.MALTOR_ALLOWED_ORIGINS;
      } else {
        process.env.MALTOR_ALLOWED_ORIGINS = previousAllowedOrigins;
      }
    }
  });

  it("serves OpenAPI v1 /api/v1/system/{health,info} strangler routes with auth and headers", async () => {
    const { host } = createTestHost();

    const healthRes = await host.app.request(
      "http://127.0.0.1:14310/api/v1/system/health",
      {
        headers: {
          host: HOST_HEADER,
          origin: VALID_ORIGIN,
        },
      }
    );
    const healthBody = zSystemHealthResponse.parse(await healthRes.json());

    const unauthInfo = await host.app.request(
      "http://127.0.0.1:14310/api/v1/system/info",
      { headers: { host: HOST_HEADER } }
    );
    const unauthInfoBody = DomainErrorEnvelopeSchema.parse(
      await unauthInfo.json()
    );

    const authInfo = await host.app.request(
      "http://127.0.0.1:14310/api/v1/system/info",
      {
        headers: {
          host: HOST_HEADER,
          authorization: `Bearer ${TEST_TOKEN}`,
        },
      }
    );
    const infoBody = zSystemInfoResponse.parse(await authInfo.json());

    expect({
      healthStatus: healthRes.status,
      healthOk: healthBody.ok,
      hasRequestId: healthRes.headers.get("x-request-id") !== null,
      unauthStatus: unauthInfo.status,
      unauthCode: unauthInfoBody.code,
      infoStatus: authInfo.status,
      daemonInstanceId: infoBody.daemonInstanceId,
      runtimeVersion: infoBody.runtimeVersion,
    }).toStrictEqual({
      healthStatus: 200,
      healthOk: true,
      hasRequestId: true,
      unauthStatus: 401,
      unauthCode: "UNAUTHORIZED",
      infoStatus: 200,
      daemonInstanceId: TEST_INSTANCE_ID,
      runtimeVersion: process.version,
    });
  });

  it("enforces auth, validation, idempotency, and HostApiClient parity on /api/v1/system/echo", async () => {
    const { host } = createTestHost();
    const v1Headers = {
      host: HOST_HEADER,
      authorization: `Bearer ${TEST_TOKEN}`,
      "content-type": "application/json",
    };

    const unauthEcho = await host.app.request(
      "http://127.0.0.1:14310/api/v1/system/echo",
      {
        method: "POST",
        headers: { host: HOST_HEADER, "content-type": "application/json" },
        body: JSON.stringify({ idempotencyKey: "k-unauth", message: "hi" }),
      }
    );
    const malformedJsonEcho = await host.app.request(
      "http://127.0.0.1:14310/api/v1/system/echo",
      { method: "POST", headers: v1Headers, body: "{not-json" }
    );
    const invalidSchemaEcho = await host.app.request(
      "http://127.0.0.1:14310/api/v1/system/echo",
      {
        method: "POST",
        headers: v1Headers,
        body: JSON.stringify({ idempotencyKey: " ", message: "" }),
      }
    );
    const echoRes1 = await host.app.request(
      "http://127.0.0.1:14310/api/v1/system/echo",
      {
        method: "POST",
        headers: v1Headers,
        body: JSON.stringify({
          idempotencyKey: "v1-key-1",
          message: "hello v1",
        }),
      }
    );
    const echo1 = zSystemEchoResponse.parse(await echoRes1.json());
    const echoRes2 = await host.app.request(
      "http://127.0.0.1:14310/api/v1/system/echo",
      {
        method: "POST",
        headers: v1Headers,
        body: JSON.stringify({
          idempotencyKey: "v1-key-1",
          message: "hello v1",
        }),
      }
    );
    const echo2 = zSystemEchoResponse.parse(await echoRes2.json());
    const echoConflict = await host.app.request(
      "http://127.0.0.1:14310/api/v1/system/echo",
      {
        method: "POST",
        headers: v1Headers,
        body: JSON.stringify({
          idempotencyKey: "v1-key-1",
          message: "conflicting message",
        }),
      }
    );

    const client = createHostApiClient({
      baseUrl: "http://127.0.0.1:14310",
      token: TEST_TOKEN,
      headers: { host: HOST_HEADER },
      fetch: async (input, init) => {
        const req = input instanceof Request ? input : new Request(input, init);
        return await host.app.request(req);
      },
    });
    const clientHealth = await client.system.health();
    const clientInfo = await client.system.info();
    const clientEcho = await client.system.echo({
      message: "via host api client",
      idempotencyKey: IdempotencyKeySchema.parse("idem-client-1"),
    });

    expect({
      unauthStatus: unauthEcho.status,
      malformedStatus: malformedJsonEcho.status,
      malformedCode: DomainErrorEnvelopeSchema.parse(
        await malformedJsonEcho.json()
      ).code,
      invalidStatus: invalidSchemaEcho.status,
      invalidCode: DomainErrorEnvelopeSchema.parse(
        await invalidSchemaEcho.json()
      ).code,
      echo1Status: echoRes1.status,
      echo2Status: echoRes2.status,
      conflictStatus: echoConflict.status,
      conflictCode: DomainErrorEnvelopeSchema.parse(await echoConflict.json())
        .code,
    }).toStrictEqual({
      unauthStatus: 401,
      malformedStatus: 400,
      malformedCode: "INVALID_INPUT",
      invalidStatus: 400,
      invalidCode: "INVALID_INPUT",
      echo1Status: 200,
      echo2Status: 200,
      conflictStatus: 409,
      conflictCode: "IDEMPOTENCY_CONFLICT",
    });
    expect(echo2).toStrictEqual(echo1);
    expect({
      healthOk: clientHealth.ok,
      infoInstanceId: clientInfo.daemonInstanceId,
      echoMessage: clientEcho.message,
      echoInstanceId: clientEcho.daemonInstanceId,
    }).toStrictEqual({
      healthOk: true,
      infoInstanceId: TEST_INSTANCE_ID,
      echoMessage: "via host api client",
      echoInstanceId: TEST_INSTANCE_ID,
    });
  });
});
