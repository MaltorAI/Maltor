# SIMPLIFY-2A: 跨语言契约单真源与连接池瘦身

- Status: Verified <!-- Spec Ready | In Progress | In Audit | Verified -->
- Tier: T2 <!-- T2 | T3 -->
- Packages: `crates/contract`, `crates/daemon-core`, `packages/contract`, `apps/web`
- Out of Scope: `apps/desktop` IPC 归档与主题/缩放单权威源（留至 `SIMPLIFY-2B`）；`crates/daemon-core` HTTP/1.1/代理基础设施去重与 `scripts/dev.mjs`（留至 `SIMPLIFY-2C`）。

## Acceptance Criteria

- [x] **AC-1（Rust 契约与存储枚举单真源）**：`crates/contract/src/events/thread.rs` 统一定义 `ThreadEventPayload`、`ThreadEvent::from_parts` 及全部契约枚举的 `as_str()`/`FromStr`；`crates/daemon-core/src/storage/records.rs` 删除影子 `ThreadEventPayload` 与 9 对手工 `*_to_str`/`*_from_str`，`crates/daemon-core/src/transport/ws.rs` 复用契约 `as_str()`；OpenAPI 导出剥离仅限 Electron 桥接的非 HTTP `Desktop*` UI Schema（仅保留 Rust 实际使用的 `LocalDaemonCredentials`）。
- [x] **AC-2（`packages/contract` 生成 Schema 单真源与单次 WS 解析）**：`packages/contract` 统一以 `src/generated/{zod,types}.gen.ts` 为 Wire/Thread/WS/Error/ID 单真源，删除手写重复 Schema（`events/thread.ts`、重复 `events/ws.ts` / `errors.ts`、死代码 `DomainError`、`afterSeq` 兼容 shim）；`hosts/connection.ts` 每条 WS 事件仅做一次外层帧解析 + 一次按 `type` 分发的 payload 解析，彻底删除 `normalizeApprovalRecord`/`normalizeThreadEventRecord`/`stripNullishEntries` 字段搬运胶水。
- [x] **AC-3（`HostApiClient` 精简与零重复别名）**：重构 `packages/contract/src/hosts/client.ts` 基于生成 SDK 与统一调用辅助函数消除 17 处重复 `{ ...auth, path }` 样板与冗余输出类型别名，保留完整公共调用语义、幂等键自动注入、Zod 响应校验与错误归一化，同时清理 `hosts/types.ts` 与 `src/index.ts` 中重复的 `SystemEchoOutput` 及 `pool.ts` 反射过滤循环。
- [x] **AC-4（`apps/web` 连接池直连 core + MSW 生产分支解耦）**：`apps/web/src/features/hosts/connection-pool.ts` 直接基于 `corePool.subscribe`/`getSnapshot` 与 `useSyncExternalStore` 暴露状态，删除平行的 `profiles` Map / `listeners` Set / `HostStoreRegistry` / 手抄 18 字段初始副本；将 `MOCK_HOST_PROFILES` 与 MSW 启动收敛至单一 `apps/web/src/mocks/bootstrap.ts`，彻底移除 `connection-pool.ts` 中的 `VITE_MSW` 生产分支。
- [x] **AC-5（端到端契约对账与全仓回归）**：`pnpm contract:check` 零漂移，`packages/contract/test/conformance/generated-parity.test.ts` 真实 Rust `maltord` HTTP+WS 对账全绿，全仓 `pnpm check` 零错误。

## Verification Evidence

- **AC-1**: `crates/contract/src/events/thread.rs` 统一定义 `ThreadEventPayload`、`into_thread_event`、`from_type_and_json` 与 7 个枚举的 `as_str()`/`FromStr`；`crates/daemon-core/src/storage/records.rs` 净减 261 行（删影子枚举与 9 对手工转换表），`crates/daemon-core/src/transport/ws.rs` 删 `thread_event_type_str`；`crates/contract/src/desktop.rs` 与 `openapi.rs` 剥离 15 个非 HTTP Electron UI Schema（仅保留 `LocalDaemonCredentials`）。
- **AC-2**: `packages/contract` 删除手写 `src/events/thread.ts`、死代码 `DomainError`、`afterSeq` 兼容 shim、`WS_THREAD_EVENT_TYPES` 与 `z.brand` 桥接层；`src/hosts/connection.ts` 收敛为外层 `zWsServerControlFrame` 单次解析 + 按 `envelope.type` 单次 payload 解析，彻底删除 `normalizeApprovalRecord`/`normalizeThreadEventRecord`/`normalizeThreadEventPayload`/`stripNullishEntries`。
- **AC-3**: `packages/contract/src/hosts/client.ts` 抽离统一 `invoke` 辅助函数并删除 15 个冗余 `Host*Output` 别名与重复 ID 二次校验；删 `hosts/types.ts` 与 `src/index.ts` 重复 `SystemEchoOutput` 及 `hosts/pool.ts` 反射过滤循环。
- **AC-4**: 删除 `apps/web/src/features/hosts/store.ts`（`HostStoreRegistry` + 18 字段初始副本），`connection-pool.ts` / `pool-context.tsx` 直接基于 `corePool.subscribe`/`getSnapshot`/`getHostState` + `useSyncExternalStore` 消费状态；抽离 `apps/web/src/mocks/bootstrap.ts` 统一 `MOCK_HOST_CONFIGS` 并移除 `connection-pool.ts` 中的 `VITE_MSW` 分支。
- **AC-5**: 全仓 `pnpm check` 19s 全绿（Rust 全仓 + `pnpm contract:check` 零漂移 + `build` + `build:design` + `oxlint` 0 错误 + `knip` 0 问题 + `spec:check` + 51/51 文件 878/878 单测，含 53 项真实 Rust `maltord` HTTP+WS 对账）。
- **TDD Receipt**:
  1. **Seam & failures covered**: Rust `events::thread` 7 枚举 `as_str`/`FromStr` 未知值拒收与 `ThreadEventPayload::from_type_and_json` 9 变体往返、`LocalDaemonCredentials` 非法 URL/空 token 拒收、TS `WsClientFrameSchema` 严格拒收遗留 `afterSeq`、`packages/contract` 实时 Rust `maltord` HTTP+WS 53 项契约对账、`apps/web` `HostConnectionPool` 8 项状态机/重同步/缓存清理测试。
  2. **Red**: `crates/daemon-core` 删影子枚举后经 `cargo clippy` 清除 3 处死代码/无用导入；TS 切生成 Schema 后同步收敛 `contract.test.ts` 中旧 `afterSeq`/`DomainError` 断言与 `generated-parity.test.ts` 桌面 fixture。
  3. **Green**: `pnpm check` 全绿（19s，51/51 文件、878/878 TS 单测 + Rust 全仓 + `contract:check` + `lint` + `knip` + `spec:check`）。
- **Compromises / Uncovered**: None
