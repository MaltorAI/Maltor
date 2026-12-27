# WAVE-2A: `crates/daemon-core` 四大业务领域编排与宿主运行时生命周期

- Status: In Progress <!-- Spec Ready | In Progress | In Audit | Verified -->
- Tier: T3
- Packages: `crates/daemon-core`
- Out of Scope: `axum` HTTP 路由、WebSocket 帧传输、`rmcp` Streamable HTTP `/mcp`、`rust-embed` 静态资源内嵌（归属 `WAVE-2B` `apps/daemon`）、Tauri v2 桌面薄壳（归属 `WAVE-3`）、旧 TS `apps/daemon` 代码修改或删除（归属 `WAVE-4`）

## Acceptance Criteria

- [ ] **AC-1（包边界、异步锁安全与四大领域模块拓扑）**：在 `crates/daemon-core/src/{domains,runtime}/**` 下按 `semantic-paths` 落地 `projects`、`threads`、`runs`、`approvals` 四大领域与 `runtime` 生命周期模块，零引入 `axum` / `rmcp` / Tauri 依赖，遵守 `unsafe_code = "forbid"` 且生产代码零 `.unwrap()` / `.expect()`，绝不跨 `.await` 持有 `std::sync::MutexGuard` / `RwLockGuard`；更新 `crates/daemon-core/AGENTS.md` 并保持 `<= 1.5 KB`（`1536` 字节）。
- [ ] **AC-2（`projects` 与 `threads` 状态机及双阶段幂等键语义）**：`projects` 支持 `list / create / get / update / delete`（缺失目标返回 `ErrorCode::NotFound`）；`threads` 支持 `list / create / get / send_message / interrupt / list_events`（创建时校验 `project_id` 存在性并默认绑定 `"acp-v1"` 与 `ThreadStatus::Idle`；`send_message` 必须在活跃运行冲突检查**之前**校验 `(thread_id, idempotency_key)`——同键同内容幂等返回原 `{user_turn, assistant_turn, run_id}`，同键异内容返回 `ErrorCode::IdempotencyConflict`，同线程并发异键运行返回 `ErrorCode::Conflict`，并在并发唯一索引竞争下无损收敛；`list_events` 基于 `last_seq` 与 `limit` 返回严格递增序号事件及 `latest_seq`）。
- [ ] **AC-3（`runs` 与 `approvals` 闭环、审批租约超时 Fail-Closed 及暖进程池钩子）**：`runs` 将 `CanonicalAgentEvent` 映射并持久化为 SQLite `ThreadEvent` 同时向订阅总线广播，累加助手回复正文并驱动 `ThreadStatus`（`Idle -> Running -> WaitingApproval -> Running -> Idle | Interrupted | Error`）与 `TurnStatus`（`Streaming -> WaitingApproval -> Streaming -> Completed | Interrupted | Failed`）；遇到 `permission_request` 时经 `approvals` 门控支持 `ApprovedOnce`、`ApprovedForSession`（同会话同工具免重复落库拦截）、`Denied`、重复决议 `ErrorCode::Conflict` 以及**可配置 `approval_lease_timeout`（默认 30 分钟）到期自动拒绝并向驱动返回 `PermissionDecision::Cancelled`（Fail-Closed）**；内置 3 级暖进程闲置回收与全局 LRU 上限（默认 `8`，严禁驱逐活跃运行中的连接）连接池策略钩子。
- [ ] **AC-4（单实例排他锁、凭据/Origin 安全策略、孤儿恢复与有序停机）**：`runtime` 实现数据目录（`0700`）、环境端口策略（默认 `127.0.0.1`，`dev: 14310` / `prod: 4310` / `test: 0`）、`<data_dir>/maltord.lock` 排他锁（仅 `ESRCH` 判定陈旧进程死亡并支持回收，释放时核对 `daemonInstanceId` 所有权防误删）、`0600` `runtime.json` 原子落盘与所有权清理、CSPRNG Bearer 主令牌 + Per-Session MCP 令牌常量时间校验 `TokenStore`、环回 `Origin` / `Host` 白名单校验器 `OriginHostPolicy`、启动期 `recover_orphaned_state` + 持久化 `ProcessIncarnation` 孤儿进程清扫，以及幂等有序优雅停机（取消活跃运行与审批 → 关闭暖连接 → 销毁全部 PTY → 回收子进程树 → 关闭 SQLite → 释放 `runtime.json` 与排他锁）。
- [ ] **AC-5（真实 `fake-acp-agent` 与 5 类异常边界集成测试）**：在 `crates/daemon-core/tests/` 下直接拉起真实 SQLite WAL + `RegistryAgentSpawner` + `packages/agents/test/conformance/fake-acp-agent.mjs` 子进程（零业务层 Mock），覆盖完整业务流（项目/线程创建、幂等发消息、流式事件、审批通过/会话记住/拒绝/租约超时 Fail-Closed、`interrupt` 中断、`last_seq` 回放）以及 5 类失败边界（畸形参数/冲突幂等键、审批超时与子进程崩溃 Fail-Closed、同线程并发发消息与并发排他锁竞争、重启孤儿状态与陈旧锁恢复、停机后子进程与文件句柄零泄漏）。

## Verification Evidence

- **AC-1**: TBD
- **AC-2**: TBD
- **AC-3**: TBD
- **AC-4**: TBD
- **AC-5**: TBD
- **TDD Receipt**: TBD
- **Compromises / Uncovered**: None
