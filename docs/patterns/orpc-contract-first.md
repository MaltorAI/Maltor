# Contract-First oRPC

## When to use

- Adding an RPC procedure that both `apps/daemon` and `apps/web` call.
- Mapping domain failures into typed HTTP/RPC errors.
- Wiring a host-scoped client and TanStack Query keys.

## Verified pattern

Define Zod schemas and the contract once in `packages/contract`:

```ts
import { oc } from "@orpc/contract";

export const systemContract = {
  health: oc.output(
    z.object({ ok: z.literal(true), timestamp: z.iso.datetime() })
  ),
  info: oc.output(SystemInfoOutputSchema),
  echo: oc.input(SystemEchoInputSchema).output(SystemEchoOutputSchema),
};
export const contract = { system: systemContract };
```

Domain errors travel as a Zod envelope (`DomainErrorEnvelope`) with the shared `ERROR_CODES` union; map them to `ORPCError` at the HTTP boundary:

```ts
export const toOrpcError = (envelope: DomainErrorEnvelope) =>
  new ORPCError(envelope.code, {
    status: httpStatusForErrorCode(envelope.code),
    message: envelope.message,
    data: {
      retryable: envelope.retryable,
      ...(envelope.details === undefined ? {} : { details: envelope.details }),
    },
  });
```

Implement the same contract on the daemon with per-procedure auth middleware, mounted at `/rpc/*` via `rpcHandler.handle(c.req.raw, { prefix: "/rpc", context: { authorizationHeader } })`:

```ts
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
    info: osImpl.system.info
      .use(requireAuth)
      .handler(() => ({ daemonInstanceId: options.daemonInstanceId })),
  },
});
const rpcHandler = new RPCHandler(router);
```

On the web, create one `RPCLink` per host and prefix Query keys by `hostId`:

```ts
const link = new RPCLink({
  url: `${normalizeBaseUrl(baseUrl)}/rpc`,
  headers: () => {
    const token = options.getToken();
    return token.length > 0 ? { authorization: `Bearer ${token}` } : {};
  },
});
const client: HostRpcClient = createORPCClient(link);
export const hostQueryKeys = {
  health: (hostId: HostId) => ["host", hostId, "system", "health"] as const,
};
```

## Pitfalls to avoid

- Do not add `@orpc/msw`; it only exists on `2.0.0-beta.*` and drags the whole `@orpc/*` family off `1.17.x`.
- Do not duplicate request/response types in `apps/daemon` or `apps/web`; derive them with `InferContractRouterInputs` / `InferContractRouterOutputs`.
- Do not throw plain `Error` from handlers; wrap `DomainErrorEnvelope` so clients receive `code` and `retryable`, and attach `requireAuth` per procedure when only some procedures need auth.
- Never use `["system", ...]` Query keys without the host prefix; two hosts would collide.
