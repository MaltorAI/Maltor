# 代码模式

脚手架与日常维护中使用的简短、经核实的参考模式。

## 模式

- [`base-ui-rhea-render-prop.md`](./base-ui-rhea-render-prop.md) — 使用 `render` 而非 Radix `asChild` 的 `shadcn/ui` Base UI（`base-rhea`）组合方式。
- [`drizzle-node-sqlite.md`](./drizzle-node-sqlite.md) — `node:sqlite`（`DatabaseSync`）pragmas、迁移前 `backup()`，以及 Drizzle `1.0.0-rc.6` 配置。
- [`orpc-contract-first.md`](./orpc-contract-first.md) — `@orpc/contract` `1.17.x` + Zod v4 路由、客户端，以及 TanStack Query 按 `hostId` 划分作用域的键。
- [`acp-v1-handshake.md`](./acp-v1-handshake.md) — `@agentclientprotocol/sdk` 的 `shell: false` 启动、`initialize` 能力检查，以及 `infrastructure/acp/` 归一化。
