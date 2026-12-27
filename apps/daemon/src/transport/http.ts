import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import type {
  DaemonInstanceId,
  DomainErrorEnvelope,
  SystemCapabilities,
  SystemEchoInput,
  SystemEchoOutput,
} from "@maltor/contract";
import { contract, SystemEchoInputSchema } from "@maltor/contract";
import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import { implement } from "@orpc/server";
import { RPCHandler } from "@orpc/server/fetch";
import type { Context } from "hono";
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
  "/api",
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
const IMMUTABLE_STATIC_CACHE_CONTROL = "public, max-age=31536000, immutable";
const NO_CACHE_STATIC_CACHE_CONTROL = "no-cache";
const CONTENT_HASHED_FILE_PATTERN = /(?:^|\/)[^/]+-[a-z0-9_-]{8,}\.[^/]+$/iu;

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

const isWithinRoot = (rootPath: string, candidatePath: string): boolean =>
  candidatePath === rootPath ||
  candidatePath.startsWith(`${rootPath}${path.sep}`);

const isMissingPathError = (error: unknown): boolean =>
  error instanceof Error &&
  "code" in error &&
  (error.code === "ENOENT" || error.code === "ENOTDIR");

type StaticFileResolution =
  | { kind: "file"; filePath: string }
  | { kind: "forbidden" }
  | { kind: "missing" };

const resolveStaticFile = async (
  webRoot: string,
  candidatePath: string
): Promise<StaticFileResolution> => {
  let realFilePath: string;
  try {
    realFilePath = await fs.promises.realpath(candidatePath);
  } catch (error) {
    if (isMissingPathError(error)) {
      return { kind: "missing" };
    }
    throw error;
  }

  if (!isWithinRoot(webRoot, realFilePath)) {
    return { kind: "forbidden" };
  }

  try {
    const stats = await fs.promises.stat(realFilePath);
    return stats.isFile()
      ? { kind: "file", filePath: realFilePath }
      : { kind: "missing" };
  } catch (error) {
    if (isMissingPathError(error)) {
      return { kind: "missing" };
    }
    throw error;
  }
};

const staticCacheControlForFile = (
  webRoot: string,
  filePath: string
): string => {
  const relativePath = path
    .relative(webRoot, filePath)
    .split(path.sep)
    .join("/");
  if (path.posix.extname(relativePath) === ".html") {
    return NO_CACHE_STATIC_CACHE_CONTROL;
  }
  if (
    relativePath.startsWith("assets/") ||
    CONTENT_HASHED_FILE_PATTERN.test(relativePath)
  ) {
    return IMMUTABLE_STATIC_CACHE_CONTROL;
  }
  return NO_CACHE_STATIC_CACHE_CONTROL;
};

const forbiddenPathResponse = (c: Context): Response =>
  c.json(
    createDomainError("FORBIDDEN_ORIGIN", "Path traversal is forbidden"),
    403
  );

const mountStaticWebRoutes = (app: Hono, webRoot: string): void => {
  // Use `realpathSync.native` so Windows drive-letter casing and 8.3 short-path expansion match `fs.promises.realpath`.
  const resolvedWebRoot = fs.realpathSync.native(webRoot);

  app.on(["GET", "HEAD"], "*", async (c) => {
    const rawUrl = c.req.raw.url;
    if (RAW_TRAVERSAL_PATTERN.test(rawUrl)) {
      return forbiddenPathResponse(c);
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
      return forbiddenPathResponse(c);
    }

    const relativePath =
      decodedPathname === "/"
        ? "index.html"
        : decodedPathname.replace(/^\/+/u, "");
    const candidatePath = path.resolve(resolvedWebRoot, relativePath);

    if (!isWithinRoot(resolvedWebRoot, candidatePath)) {
      return forbiddenPathResponse(c);
    }

    const directResolution = await resolveStaticFile(
      resolvedWebRoot,
      candidatePath
    );
    if (directResolution.kind === "forbidden") {
      return forbiddenPathResponse(c);
    }

    let filePath: string;
    if (directResolution.kind === "file") {
      ({ filePath } = directResolution);
    } else {
      const indexPath = path.join(resolvedWebRoot, "index.html");
      const indexResolution = await resolveStaticFile(
        resolvedWebRoot,
        indexPath
      );
      if (indexResolution.kind === "forbidden") {
        return forbiddenPathResponse(c);
      }
      if (indexResolution.kind === "missing") {
        return c.json(createDomainError("NOT_FOUND", "Asset not found"), 404);
      }
      ({ filePath } = indexResolution);
    }

    const headers = new Headers({
      "cache-control": staticCacheControlForFile(resolvedWebRoot, filePath),
      "content-type": contentTypeForPath(filePath),
    });
    if (c.req.method === "HEAD") {
      return new Response(null, { status: 200, headers });
    }
    const body = await fs.promises.readFile(filePath);
    return new Response(body, { status: 200, headers });
  });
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

  const executeSystemEcho = (
    input: SystemEchoInput
  ):
    | { ok: true; output: SystemEchoOutput }
    | { ok: false; error: DomainErrorEnvelope } => {
    const existing = echoCache.get(input.idempotencyKey);
    if (existing) {
      if (existing.message !== input.message) {
        return {
          ok: false,
          error: createDomainError(
            "IDEMPOTENCY_CONFLICT",
            "Idempotency key already used with a different message"
          ),
        };
      }
      return { ok: true, output: existing.output };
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

    return { ok: true, output };
  };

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
        const result = executeSystemEcho(input);
        if (!result.ok) {
          throw toOrpcError(result.error);
        }
        return result.output;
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

  // Wave-3 OpenAPI v1 strangler bridge so @maltor/contract/hosts works identically
  // against both the legacy TS daemon and the Rust maltord binary during cutover.
  app.get("/api/v1/system/health", (c) =>
    c.json(
      {
        ok: true as const,
        timestamp: new Date().toISOString(),
      },
      200
    )
  );

  app.get("/api/v1/system/info", (c) => {
    const token = extractBearerToken(c.req.header("authorization"));
    if (!options.tokenStore.verify(token)) {
      return c.json(
        createDomainError("UNAUTHORIZED", "Invalid or missing bearer token"),
        401
      );
    }
    return c.json(
      {
        daemonInstanceId: options.daemonInstanceId,
        protocolVersion: PROTOCOL_VERSION,
        version: options.version,
        platform: process.platform,
        arch: process.arch,
        runtimeVersion: process.version,
        capabilities,
      },
      200
    );
  });

  app.post("/api/v1/system/echo", async (c) => {
    const token = extractBearerToken(c.req.header("authorization"));
    if (!options.tokenStore.verify(token)) {
      return c.json(
        createDomainError("UNAUTHORIZED", "Invalid or missing bearer token"),
        401
      );
    }

    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return c.json(
        createDomainError("INVALID_INPUT", "Invalid JSON request body"),
        400
      );
    }

    const parsed = SystemEchoInputSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json(
        createDomainError(
          "INVALID_INPUT",
          parsed.error.issues[0]?.message ?? "Invalid system echo payload"
        ),
        400
      );
    }

    const result = executeSystemEcho(parsed.data);
    if (!result.ok) {
      return c.json(result.error, 409);
    }
    return c.json(result.output, 200);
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
    mountStaticWebRoutes(app, webRoot);
  }

  return {
    app,
    capabilities,
    closeMcp: async () => {
      await mcpHandler.close();
    },
  };
};
