import crypto from "node:crypto";

import { DomainError, domainContract } from "@maltor/contract";
import { implement } from "@orpc/server";
import { RPCHandler } from "@orpc/server/fetch";
import { Hono } from "hono";
import type { Logger } from "pino";

import type { ApprovalGate } from "#features/approvals/index";
import type { ProjectService } from "#features/projects/index";
import type { ThreadService } from "#features/threads/index";
import type { OriginHostPolicy } from "#infrastructure/auth/origin-host";
import type { TokenStore } from "#infrastructure/auth/token";
import { extractBearerToken } from "#infrastructure/auth/token";
import { SqliteDomainError } from "#infrastructure/sqlite/client";
import { runWithLogContext } from "#infrastructure/telemetry/context";
import type { ResolvedDaemonConfig } from "#runtime/env";
import { createDomainError, toOrpcError } from "#transport/errors";
import type { HttpHost } from "#transport/http";
import { createHttpHost } from "#transport/http";

export interface ComposedHttp {
  httpHost: HttpHost;
}

interface RpcRequestContext {
  authorizationHeader: string | undefined;
}

const DOMAIN_RPC_PREFIXES = [
  "/rpc/projects/",
  "/rpc/threads/",
  "/rpc/approvals/",
] as const;

const CORS_ALLOW_METHODS = "GET, POST, OPTIONS";
const CORS_ALLOW_HEADERS = "Authorization, Content-Type, X-Request-Id";
const CORS_MAX_AGE = "600";

const isDomainRpcPath = (pathname: string): boolean =>
  DOMAIN_RPC_PREFIXES.some((prefix) => pathname.startsWith(prefix));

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

export const composeHttp = (options: {
  config: ResolvedDaemonConfig;
  originHostPolicy: OriginHostPolicy;
  tokenStore: TokenStore;
  isReady: () => boolean;
  logger: Logger;
  projects: ProjectService;
  threads: ThreadService;
  approvals: ApprovalGate;
}): ComposedHttp => {
  const baseHttpHost = createHttpHost({
    daemonInstanceId: options.config.daemonInstanceId,
    version: options.config.version,
    dataDir: options.config.dataDir,
    web: options.config.web,
    originHostPolicy: options.originHostPolicy,
    tokenStore: options.tokenStore,
    isReady: options.isReady,
    logger: options.logger,
  });

  const osImpl = implement(domainContract).$context<RpcRequestContext>();

  const requireAuth = osImpl.middleware(({ context, next }) => {
    const token = extractBearerToken(context.authorizationHeader);
    if (!options.tokenStore.verify(token)) {
      throw toOrpcError(
        createDomainError("UNAUTHORIZED", "Invalid or missing bearer token")
      );
    }
    return next();
  });

  const mapDomainErrors = osImpl.middleware(async ({ next }) => {
    try {
      return await next();
    } catch (error) {
      if (error instanceof DomainError || error instanceof SqliteDomainError) {
        throw toOrpcError(error.envelope);
      }
      throw error;
    }
  });

  const domainRouter = osImpl.router({
    projects: {
      list: osImpl.projects.list
        .use(requireAuth)
        .use(mapDomainErrors)
        .handler(() => options.projects.list()),
      create: osImpl.projects.create
        .use(requireAuth)
        .use(mapDomainErrors)
        .handler(({ input }) => options.projects.create(input)),
      get: osImpl.projects.get
        .use(requireAuth)
        .use(mapDomainErrors)
        .handler(({ input }) => options.projects.get(input.projectId)),
      update: osImpl.projects.update
        .use(requireAuth)
        .use(mapDomainErrors)
        .handler(({ input }) => options.projects.update(input)),
      delete: osImpl.projects.delete
        .use(requireAuth)
        .use(mapDomainErrors)
        .handler(({ input }) => options.projects.delete(input.projectId)),
    },
    threads: {
      list: osImpl.threads.list
        .use(requireAuth)
        .use(mapDomainErrors)
        .handler(({ input }) => options.threads.list(input)),
      create: osImpl.threads.create
        .use(requireAuth)
        .use(mapDomainErrors)
        .handler(({ input }) => options.threads.create(input)),
      get: osImpl.threads.get
        .use(requireAuth)
        .use(mapDomainErrors)
        .handler(({ input }) => options.threads.get(input.threadId)),
      sendMessage: osImpl.threads.sendMessage
        .use(requireAuth)
        .use(mapDomainErrors)
        .handler(({ input }) => options.threads.sendMessage(input)),
      interrupt: osImpl.threads.interrupt
        .use(requireAuth)
        .use(mapDomainErrors)
        .handler(
          async ({ input }) => await options.threads.interrupt(input.threadId)
        ),
      listEvents: osImpl.threads.listEvents
        .use(requireAuth)
        .use(mapDomainErrors)
        .handler(({ input }) => options.threads.listEvents(input)),
    },
    approvals: {
      listPending: osImpl.approvals.listPending
        .use(requireAuth)
        .use(mapDomainErrors)
        .handler(({ input }) => ({
          approvals: options.approvals.listPending(input?.threadId),
        })),
      resolve: osImpl.approvals.resolve
        .use(requireAuth)
        .use(mapDomainErrors)
        .handler(({ input }) => options.approvals.resolve(input)),
    },
  });

  const domainRpcHandler = new RPCHandler(domainRouter);

  const app = new Hono();

  app.all("*", async (c) => {
    const { pathname } = new URL(c.req.raw.url);
    if (!isDomainRpcPath(pathname)) {
      return await baseHttpHost.app.fetch(c.req.raw);
    }

    const requestId = c.req.header("x-request-id") ?? crypto.randomUUID();

    return await runWithLogContext(
      {
        requestId,
        daemonInstanceId: options.config.daemonInstanceId,
      },
      async () => {
        const validation = options.originHostPolicy.validateRequest(
          c.req.header("host"),
          c.req.header("origin")
        );
        if (!validation.ok) {
          return withAppliedHeaders(
            c.json(validation.error, 403),
            requestId,
            undefined
          );
        }

        if (c.req.method === "OPTIONS") {
          const preflightHeaders = new Headers();
          applyCorsAndRequestIdHeaders(
            preflightHeaders,
            requestId,
            validation.normalizedOrigin
          );
          return new Response(null, {
            status: 204,
            headers: preflightHeaders,
          });
        }

        const { matched, response } = await domainRpcHandler.handle(c.req.raw, {
          prefix: "/rpc",
          context: {
            authorizationHeader: c.req.header("authorization"),
          },
        });
        if (matched) {
          return withAppliedHeaders(
            response,
            requestId,
            validation.normalizedOrigin
          );
        }

        return withAppliedHeaders(
          c.json(
            createDomainError("NOT_FOUND", "RPC procedure not found"),
            404
          ),
          requestId,
          validation.normalizedOrigin
        );
      }
    );
  });

  return {
    httpHost: {
      ...baseHttpHost,
      app,
    },
  };
};
