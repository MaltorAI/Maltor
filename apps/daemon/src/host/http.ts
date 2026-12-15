import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import type {
  DaemonInstanceId,
  SystemCapabilities,
  SystemEchoOutput,
} from "@maltor/contract";
import { contract } from "@maltor/contract";
import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import { implement } from "@orpc/server";
import { RPCHandler } from "@orpc/server/fetch";
import { Hono } from "hono";
import type { Logger } from "pino";
import { z } from "zod";

import type { OriginHostPolicy } from "#infrastructure/auth/origin-host";
import type { TokenStore } from "#infrastructure/auth/token";
import { extractBearerToken } from "#infrastructure/auth/token";
import { runWithLogContext } from "#infrastructure/telemetry/context";
import type { WebServeOption } from "#runtime/env";

import { createDomainError, toOrpcError } from "./errors";

const PROTOCOL_VERSION = "0.1.0";
const MAX_IDEMPOTENCY_CACHE_ENTRIES = 1000;

const RESERVED_API_PREFIXES = [
  "/healthz",
  "/readyz",
  "/rpc",
  "/mcp",
  "/ws",
] as const;

const MIME_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".wasm": "application/wasm",
};

const RAW_TRAVERSAL_PATTERN = /(?:^|[/\\])\.\.(?:[/\\]|$)|%2e%2e/iu;

export const resolveLazyWebBundle = (
  version: string,
  dataDir: string
): string => {
  const bundleDir = path.join(dataDir, "web", version);
  const indexHtml = path.join(bundleDir, "index.html");
  if (!fs.existsSync(indexHtml)) {
    throw new Error(
      `Web static bundle for version "${version}" is not cached at ${bundleDir}. Pass --web <path> to serve a local directory.`
    );
  }
  return bundleDir;
};

const resolveWebStaticRoot = (
  web: WebServeOption,
  version: string,
  dataDir: string
): string | null => {
  if (web === undefined) {
    return null;
  }
  if (web === true) {
    return resolveLazyWebBundle(version, dataDir);
  }
  const resolved = path.resolve(web);
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) {
    throw new Error(`Web static directory does not exist: ${resolved}`);
  }
  return resolved;
};

const isReservedApiPath = (pathname: string): boolean =>
  RESERVED_API_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );

const contentTypeForPath = (filePath: string): string => {
  const ext = path.extname(filePath).toLowerCase();
  return MIME_TYPES[ext] ?? "application/octet-stream";
};

const CORS_ALLOW_METHODS = "GET, POST, OPTIONS";
const CORS_ALLOW_HEADERS = "Authorization, Content-Type, X-Request-Id";
const CORS_MAX_AGE = "600";

const appendVaryOrigin = (headers: Headers): void => {
  const existing = headers.get("vary");
  if (existing === null || existing.trim().length === 0) {
    headers.set("vary", "Origin");
    return;
  }
  const tokens = existing
    .split(",")
    .map((part) => part.trim().toLowerCase())
    .filter((part) => part.length > 0);
  if (!tokens.includes("origin")) {
    headers.set("vary", `${existing}, Origin`);
  }
};

const applyCorsAndRequestIdHeaders = (
  headers: Headers,
  requestId: string,
  allowedOrigin: string | undefined
): void => {
  headers.set("x-request-id", requestId);
  if (allowedOrigin !== undefined) {
    headers.set("access-control-allow-origin", allowedOrigin);
    appendVaryOrigin(headers);
    headers.set("access-control-allow-methods", CORS_ALLOW_METHODS);
    headers.set("access-control-allow-headers", CORS_ALLOW_HEADERS);
    headers.set("access-control-max-age", CORS_MAX_AGE);
  }
};

const withAppliedHeaders = (
  response: Response,
  requestId: string,
  allowedOrigin: string | undefined
): Response => {
  const headers = new Headers(response.headers);
  applyCorsAndRequestIdHeaders(headers, requestId, allowedOrigin);
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
};

export interface CreateHttpHostOptions {
  daemonInstanceId: DaemonInstanceId;
  version: string;
  dataDir: string;
  web?: WebServeOption;
  originHostPolicy: OriginHostPolicy;
  tokenStore: TokenStore;
  isReady: () => boolean;
  logger: Logger;
  capabilities?: Partial<SystemCapabilities>;
}

export interface HttpHost {
  app: Hono;
  capabilities: SystemCapabilities;
  closeMcp: () => Promise<void>;
}

interface RpcRequestContext {
  authorizationHeader: string | undefined;
}

interface CachedEchoEntry {
  message: string;
  output: SystemEchoOutput;
}

export const createHttpHost = (options: CreateHttpHostOptions): HttpHost => {
  const webRoot = resolveWebStaticRoot(
    options.web,
    options.version,
    options.dataDir
  );

  const capabilities: SystemCapabilities = {
    acpV1: options.capabilities?.acpV1 ?? true,
    mcpStreamableHttp: options.capabilities?.mcpStreamableHttp ?? true,
    pty: options.capabilities?.pty ?? true,
    webStatic: webRoot !== null,
  };

  const echoCache = new Map<string, CachedEchoEntry>();

  const osImpl = implement(contract).$context<RpcRequestContext>();

  const requireAuth = osImpl.middleware(({ context, next }) => {
    const token = extractBearerToken(context.authorizationHeader);
    if (!options.tokenStore.verify(token)) {
      throw toOrpcError(
        createDomainError("UNAUTHORIZED", "Invalid or missing bearer token")
      );
    }
    return next();
  });

  const router = osImpl.router({
    system: {
      health: osImpl.system.health.handler(() => ({
        ok: true as const,
        timestamp: new Date().toISOString(),
      })),
      info: osImpl.system.info.use(requireAuth).handler(() => ({
        daemonInstanceId: options.daemonInstanceId,
        protocolVersion: PROTOCOL_VERSION,
        version: options.version,
        platform: process.platform,
        arch: process.arch,
        nodeVersion: process.version,
        capabilities,
      })),
      echo: osImpl.system.echo.use(requireAuth).handler(({ input }) => {
        const existing = echoCache.get(input.idempotencyKey);
        if (existing) {
          if (existing.message !== input.message) {
            throw toOrpcError(
              createDomainError(
                "IDEMPOTENCY_CONFLICT",
                "Idempotency key already used with a different message"
              )
            );
          }
          return existing.output;
        }

        const output: SystemEchoOutput = {
          idempotencyKey: input.idempotencyKey,
          message: input.message,
          echoedAt: new Date().toISOString(),
          daemonInstanceId: options.daemonInstanceId,
        };

        if (echoCache.size >= MAX_IDEMPOTENCY_CACHE_ENTRIES) {
          const oldestKey = echoCache.keys().next().value;
          if (oldestKey !== undefined) {
            echoCache.delete(oldestKey);
          }
        }
        echoCache.set(input.idempotencyKey, {
          message: input.message,
          output,
        });

        return output;
      }),
    },
  });

  const rpcHandler = new RPCHandler(router);

  const mcpHandler = createMcpHandler(
    () => {
      const server = new McpServer({
        name: "maltord",
        version: options.version,
      });

      server.registerTool(
        "ping",
        {
          title: "Ping",
          description: "Check liveness of the maltord MCP server",
          inputSchema: z.object({
            message: z.string().optional(),
          }),
        },
        ({ message }) => ({
          content: [
            {
              type: "text" as const,
              text: JSON.stringify({
                pong: true,
                daemonInstanceId: options.daemonInstanceId,
                message: message ?? "pong",
                timestamp: new Date().toISOString(),
              }),
            },
          ],
        })
      );

      return server;
    },
    {
      onerror: (error) => {
        options.logger.warn({ err: error }, "mcp handler error");
      },
    }
  );

  const app = new Hono();

  // Request-ID AsyncLocalStorage context + strict Host/Origin + exact CORS enforcement on every route.
  app.use("*", async (c, proceed) => {
    const requestId = c.req.header("x-request-id") ?? crypto.randomUUID();
    c.header("x-request-id", requestId);

    await runWithLogContext(
      {
        requestId,
        daemonInstanceId: options.daemonInstanceId,
      },
      async () => {
        const validation = options.originHostPolicy.validateRequest(
          c.req.header("host"),
          c.req.header("origin")
        );
        if (!validation.ok) {
          c.res = withAppliedHeaders(
            c.json(validation.error, 403),
            requestId,
            undefined
          );
          return;
        }

        if (c.req.method === "OPTIONS") {
          const preflightHeaders = new Headers();
          applyCorsAndRequestIdHeaders(
            preflightHeaders,
            requestId,
            validation.normalizedOrigin
          );
          c.res = new Response(null, {
            status: 204,
            headers: preflightHeaders,
          });
          return;
        }

        await proceed();
        c.res = withAppliedHeaders(
          c.res,
          requestId,
          validation.normalizedOrigin
        );
      }
    );
  });

  app.get("/healthz", (c) =>
    c.json(
      {
        ok: true,
        timestamp: new Date().toISOString(),
      },
      200
    )
  );

  app.get("/readyz", (c) => {
    const ready = options.isReady();
    return c.json(
      {
        ok: ready,
        daemonInstanceId: options.daemonInstanceId,
      },
      ready ? 200 : 503
    );
  });

  app.all("/rpc/*", async (c) => {
    const { matched, response } = await rpcHandler.handle(c.req.raw, {
      prefix: "/rpc",
      context: {
        authorizationHeader: c.req.header("authorization"),
      },
    });
    if (matched) {
      return response;
    }
    return c.json(
      createDomainError("NOT_FOUND", "RPC procedure not found"),
      404
    );
  });

  app.all("/mcp", async (c) => {
    const token = extractBearerToken(c.req.header("authorization"));
    if (!options.tokenStore.verify(token)) {
      return c.json(
        createDomainError("UNAUTHORIZED", "Invalid or missing bearer token"),
        401
      );
    }
    return await mcpHandler.fetch(c.req.raw);
  });

  if (webRoot !== null) {
    const resolvedWebRoot = fs.realpathSync(webRoot);

    app.on(["GET", "HEAD"], "*", (c) => {
      const rawUrl = c.req.raw.url;
      if (RAW_TRAVERSAL_PATTERN.test(rawUrl)) {
        return c.json(
          createDomainError("FORBIDDEN_ORIGIN", "Path traversal is forbidden"),
          403
        );
      }

      const rawPathname = new URL(rawUrl).pathname;
      if (isReservedApiPath(rawPathname)) {
        return c.json(createDomainError("NOT_FOUND", "Not found"), 404);
      }

      let decodedPathname: string;
      try {
        decodedPathname = decodeURIComponent(rawPathname);
      } catch {
        return c.json(
          createDomainError("INVALID_INPUT", "Malformed URL path"),
          400
        );
      }

      if (
        decodedPathname.includes("\0") ||
        RAW_TRAVERSAL_PATTERN.test(decodedPathname)
      ) {
        return c.json(
          createDomainError("FORBIDDEN_ORIGIN", "Path traversal is forbidden"),
          403
        );
      }

      const relativePath =
        decodedPathname === "/"
          ? "index.html"
          : decodedPathname.replace(/^\/+/u, "");
      const candidatePath = path.resolve(resolvedWebRoot, relativePath);

      if (
        candidatePath !== resolvedWebRoot &&
        !candidatePath.startsWith(`${resolvedWebRoot}${path.sep}`)
      ) {
        return c.json(
          createDomainError("FORBIDDEN_ORIGIN", "Path traversal is forbidden"),
          403
        );
      }

      const serveFile = (filePath: string): Response => {
        const realFilePath = fs.realpathSync(filePath);
        if (
          realFilePath !== resolvedWebRoot &&
          !realFilePath.startsWith(`${resolvedWebRoot}${path.sep}`)
        ) {
          return c.json(
            createDomainError(
              "FORBIDDEN_ORIGIN",
              "Path traversal is forbidden"
            ),
            403
          );
        }
        const headers = new Headers({
          "content-type": contentTypeForPath(realFilePath),
        });
        if (c.req.method === "HEAD") {
          return new Response(null, { status: 200, headers });
        }
        const body = fs.readFileSync(realFilePath);
        return new Response(body, { status: 200, headers });
      };

      if (fs.existsSync(candidatePath) && fs.statSync(candidatePath).isFile()) {
        return serveFile(candidatePath);
      }

      const indexPath = path.join(resolvedWebRoot, "index.html");
      if (fs.existsSync(indexPath) && fs.statSync(indexPath).isFile()) {
        return serveFile(indexPath);
      }

      return c.json(createDomainError("NOT_FOUND", "Asset not found"), 404);
    });
  }

  return {
    app,
    capabilities,
    closeMcp: async () => {
      await mcpHandler.close();
    },
  };
};
