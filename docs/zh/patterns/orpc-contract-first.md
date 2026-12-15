# 契约优先的 oRPC

## 何时使用

- 新增同时被 `apps/daemon` 和 `apps/web` 调用的 RPC 过程。
- 把领域失败映射为带类型的 HTTP/RPC 错误。
- 接入按宿主机划分作用域的客户端与 TanStack Query 键。

## 经核实的模式

在 `packages/contract` 中一次性定义 Zod schema 和契约：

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

领域错误以 Zod 信封（`DomainErrorEnvelope`）配合共享的 `ERROR_CODES` 联合传递；在 HTTP 边界映射为 `ORPCError`：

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

在 daemon 中用同一份契约实现，并为每个过程挂载鉴权中间件，随后挂载到 `/rpc/*`（`rpcHandler.handle(c.req.raw, { prefix: "/rpc", context: { authorizationHeader } })`）：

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

在 web 端为每个宿主机创建一个 `RPCLink`，并让 Query 键以 `hostId` 为前缀：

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

## 要避免的坑

- 不要引入 `@orpc/msw`；它只存在于 `2.0.0-beta.*`，会把整个 `@orpc/*` 系列拖离 `1.17.x`。
- 不要在 `apps/daemon` 或 `apps/web` 中重复定义请求/响应类型；用 `InferContractRouterInputs` / `InferContractRouterOutputs` 从契约推导。
- 不要在 handler 中抛出普通 `Error`；包装 `DomainErrorEnvelope` 以获得稳定的 `code` 和 `retryable`，并在只有部分过程需要鉴权时逐个挂载 `requireAuth`。
- 绝不要在 Query 键中省略宿主机前缀而写成 `["system", ...]`；两个宿主机将发生冲突。
