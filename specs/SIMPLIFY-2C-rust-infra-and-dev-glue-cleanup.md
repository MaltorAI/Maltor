# SIMPLIFY-2C: Rust 基础设施去重与开发/UI 胶水收口

- Status: Verified <!-- Spec Ready | In Progress | In Audit | Verified -->
- Tier: T2 <!-- T2 | T3 -->
- Packages: `crates/agents`, `crates/daemon-core`, `scripts`, `apps/desktop`, `apps/web`, `packages/ui`, `apps/design-system`
- Out of Scope: Phase 3 Agent 测试 Harness（`pnpm check:agent`、`cargo-nextest`、PBT、CI Artifact Handoff）。

## Acceptance Criteria

- [x] **AC-1（`daemon-core` HTTP/1.1 回环客户端与基础设施去重）**：抽离单一内部模块 `crates/daemon-core/src/transport/loopback_http1.rs` 替代 `transport/mcp.rs` 与 `transport/host.rs` 两套重复手写 HTTP/1.1 + chunked 解码与 3 处 loopback 规范化；`daemon-core/src/proxy/config.rs` 直接复用 `maltor-agents` 导出的 `merge_no_proxy_values`；收敛单一 `ensure_dir_0700` 与单一 UTC RFC-3339 时间格式化辅助函数。
- [x] **AC-2（`daemon-core` 传输/领域/存储样板收口）**：抽离 `validate_host_origin` 供 `transport/http.rs` 与 `transport/mcp.rs` 共用、`replay_idempotent_turn` 收口 `domains/threads.rs` 幂等重放重复逻辑、并用本地声明宏收口 `storage/client.rs` 的 worker 转发样板（零公共签名变更，严守零 `unwrap`/`expect` 与 `unsafe_code = "forbid"`）。
- [x] **AC-3（`scripts/dev.mjs` 与零散 TS 转发胶水清理）**：`scripts/dev.mjs` 移除存在 TOCTOU 竞态的 `assertPort` 预检，桌面 dev 启动参数收敛为单一 JSON 配置文件传递并由 `daemon-manager.ts` 统一解析；删除 `apps/web/src/lib/utils.ts` 与 `packages/ui/src/lib/utils.ts` 1 行 `cn` 转发胶水（调用方直引 `"cn"`）；改造 `scripts/pre-paint-sync.test.ts` 为真实 DOM 行为校验，移除 `apps/design-system/src/main.tsx` 无副作用的 `themeStore.getSnapshot()` 占位调用。
- [x] **AC-4（全仓门禁通过）**：全仓 `pnpm check` 零错误（Rust 全仓 Clippy + 单测/集成测 + `contract:check` + `build` + `build:design` + `fmt:check` + `lint` + `knip` + `test:unit` + `spec:check`）。

## Verification Evidence

- **AC-1**: 新增 `crates/daemon-core/src/transport/loopback_http1.rs`（含 4 项单测）统一替代 `mcp.rs`/`host.rs` 两套 HTTP/1.1 + chunked 解码客户端与 3 处 loopback 规范化；`maltor-agents` 导出 `merge_no_proxy_values`、`LOOPBACK_NO_PROXY_ENTRIES` 与 `time.rs` 单一 UTC RFC-3339 格式化器供 `daemon-core` 直接复用；`ensure_dir_0700` 收口至 `runtime/config.rs`。
- **AC-2**: `transport/http.rs` 抽离 `validate_host_origin` 供 `mcp.rs` 复用；`domains/threads.rs` 抽离 `replay_idempotent_turn` 覆盖全部 3 处幂等重放路径；`storage/client.rs` 通过 `storage_methods!` 本地声明宏收口约 30 个 worker 转发样板（公共签名 100% 不变，零 `unwrap`/`expect`/`unsafe`）。
- **AC-3**: `scripts/dev.mjs` 删除 TOCTOU `assertPort` 预检，桌面开发参数收敛为 `0600` 临时 JSON 经 `MALTOR_DEV_CONFIG_FILE` 传递并由 `daemon-manager.ts` 的 `DesktopDevConfigSchema.strict()` + `O_NOFOLLOW` 有界读取统一解析；删除 `apps/web/src/lib/utils.ts` 与 `packages/ui/src/lib/utils.ts` 1 行 `cn` 转发胶水（7 处调用方直引 `"cn"`）；`apps/design-system/src/main.tsx` 删除无副作用 `themeStore.getSnapshot()` 占位调用，`scripts/pre-paint-sync.test.ts` 升级为真实 DOM 同步行为测试。
- **AC-4**: 全仓 `pnpm check` 全绿（Rust 全仓 Clippy 0 警告 + 全部单测/集成测 + `contract:check` + `build` + `build:design` + `fmt:check` + `oxlint` 0 错误 + `knip` 0 问题 + `spec:check` + 全量 TS 单测）。
- **TDD Receipt**:
  1. **Seam & failures covered**: `loopback_http1`（chunked 解码、超限字节 fail-closed、非回环拒绝、CRLF/NUL 拒绝）、`time.rs`（RFC-3339 格式化）、`daemon-manager.ts`（合法 dev config、损坏 JSON 告警回退、生产模式忽略 `MALTOR_DEV_CONFIG_FILE`）、`pre-paint-sync.test.ts`（`createThemeStore()` 同步写入 `.dark`/`data-code-theme`、系统偏好切换、浅色重置）。
  2. **Red**: 删除 `lib/utils.ts` 与抽取 `loopback_http1` 后通过编译、`oxlint`/`knip` 与 `cargo clippy` 暴露所有调用方与测试基线更新点，逐项收敛。
  3. **Green**: `cargo clippy --workspace --all-targets -- -D warnings`、`cargo test --workspace` 与全仓 `pnpm check` 全部 exit 0。
- **Compromises / Uncovered**: `apps/desktop/src/main/index.ts` 仍直接读取 `MALTOR_DESKTOP_MODE` 与 `MALTOR_DEV_WEB_URL`，故 `scripts/dev.mjs` 保留这两个壳层启动变量并仅将全部 sidecar 参数收口至 `MALTOR_DEV_CONFIG_FILE`。
