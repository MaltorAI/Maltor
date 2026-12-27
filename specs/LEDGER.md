# Maltor Feature & Migration Ledger

> 本台账按 [feat-ledger 技能规范](../.agents/skills/feat-ledger/SKILL.md) 维护，采用扁平 `specs/` 布局与三段生命周期（`Inbox` → `Active` → `Verified`）。 Rust + Tauri v2 分阶段迁移总蓝图见 [RUST-TAURI-MIGRATION.md](./RUST-TAURI-MIGRATION.md)；外部 CLI 实测依据见 [2026-12-cli-protocol-probes.md](../docs/research/2026-12-cli-protocol-probes.md)。

## 1. Inbox

待立项冻结（`Spec Ready`）的迁移波次与子切片索引（在用户确认前不得跳过契约直接开写代码）：

- **WAVE-5** — 满血原生 Agent 驱动（`native-codex`、`native-claude`、`native-pi`）与 `pnpm agents:check-upstream` 自动化协议漂移巡检 PR 流水线 — 详见 [RUST-TAURI-MIGRATION.md](./RUST-TAURI-MIGRATION.md)（前置：WAVE-4）
- **WAVE-6** — `apps/mobile` (Expo) 手机原生伴侣（Phase 6A：`X25519` 扫码直连、`exp.host` 脱敏锁屏审批与灵动岛、国行保活与微信/企微/飞书通知；Phase 6B：Cloudflare Workers + Durable Objects 零知识 E2EE 中继）— 详见 [RUST-TAURI-MIGRATION.md](./RUST-TAURI-MIGRATION.md)（前置：WAVE-4）

## 2. Active

| ID  | Type | Title | Status | Tier | Spec |
| --- | ---- | ----- | ------ | ---- | ---- |

## 3. Verified

| ID | Type | Title | Verified | Notes |
| --- | --- | --- | --- | --- |
| WAVE-4B | Infra | Tauri/maltord 三端打包签名、`$0` 发布流水线与开源协议门禁 | `2026-12-27` | 规格与审计证据见 [WAVE-4B-release-pipeline-and-license-governance.md](./WAVE-4B-release-pipeline-and-license-governance.md)（`tauri-plugin-updater` `2.14` + HTTPS-only `MALTOR_UPDATER_ENDPOINTS` + `apps/{daemon,desktop}/build.rs` release 防空壳守卫 + `"Check for Updates…"` 菜单接线；Simplify Pass 收敛为单文件 `scripts/release.mjs`、协议校验并入 `scripts/verify-spec.mjs`、`release.yml` 5-job 矩阵合并 macOS arm64+x64 单 runner、18 个纯净发布产物 + GitHub Releases/Cloudflare Pages/R2 与全 40 位 SHA 锁定） |
| WAVE-4A | Arch | 原子切换与旧 TS/Electron 遗产退役瘦身 | `2026-12-27` | 规格与审计证据见 [WAVE-4A-atomic-cutover-and-legacy-retirement.md](./WAVE-4A-atomic-cutover-and-legacy-retirement.md)（退役旧 TS `apps/daemon`/Electron `apps/desktop`/`packages/{process,agents}`/`@orpc/*`/`node-pty`/`drizzle`/`electron*`（`-359` 依赖）、`apps/desktop-tauri`→`apps/desktop`、`oxlint.config.ts` `1,068`→`368` 行、Rust `maltord` `MALTOR_ALLOWED_ORIGINS` + 周期 `host.status` 心跳 + Playwright E2E 全量切换） |
| WAVE-3C | Arch | `HostConnectionPool` 净室下沉至 `packages/contract`、`apps/web` 切换新 SDK 与平板触控热区适配 | `2026-12-26` | 规格与审计证据见 [WAVE-3C-contract-host-pool-and-tablet-touch.md](./WAVE-3C-contract-host-pool-and-tablet-touch.md)（净室 `Apache-2.0` `@maltor/contract/hosts` + Zod v4 校验 + 自动幂等键、`apps/web` 清零 `@orpc/*` 切换 OpenAPI v1 + 真实 Rust `maltord` 对账、`packages/ui` `@media (pointer: coarse)` `44×44px` 触控热区） |
| WAVE-3B | Arch | 三大 WebView 引擎（`WKWebView` / `WebKitGTK` / `WebView2`）兼容打磨 | `2026-12-26` | 规格与审计证据见 [WAVE-3B-webview-engine-compatibility.md](./WAVE-3B-webview-engine-compatibility.md)（`WKWebView` 后台心跳挂起与 `notifyForegroundWake` 即时重同步、Linux `WebKitGTK` `backdrop-filter: none` + `FlowText` 去模糊 + `CommandExt::exec` DMABUF 预启动开关、Windows `WebView2` `dragDropEnabled: false` + `DN-23` 拖放守卫） |
| WAVE-3A | Arch | Tauri v2 桌面薄壳与同进程 `daemon-core` 回环嵌入 | `2026-12-26` | 规格与审计证据见 [WAVE-3A-tauri-thin-shell-and-embedded-daemon.md](./WAVE-3A-tauri-thin-shell-and-embedded-daemon.md)（`crates/daemon-core/src/transport/**` + `attach_or_start_local_daemon`、`apps/desktop-tauri` 最小 `capabilities` ACL + 显式 CSP、零业务 IPC `window.__MALTOR_DESKTOP__` Node `vm` 实跑校验、单通道 `maltor://` 深链与托盘驻留） |
| WAVE-2B | Arch | `apps/daemon` (`maltord`) 传输层、Streamable HTTP MCP 与单二进制交付 | `2026-12-26` | 规格与审计证据见 [WAVE-2B-maltord-http-ws-mcp-and-embed.md](./WAVE-2B-maltord-http-ws-mcp-and-embed.md)（`axum` OpenAPI v1 + `/ws` 512 环形 `lastSeq` 回放 + 32ms PTY 合并、`rmcp` `3.17` 数字回环 `/mcp` + `mcp-bridge`、`embed-web` `20.1 MB` 单二进制） |
| WAVE-2A | Arch | `crates/daemon-core` 四大业务领域编排与宿主运行时生命周期 | `2026-12-26` | 规格与审计证据见 [WAVE-2A-daemon-core-domains-and-runtime.md](./WAVE-2A-daemon-core-domains-and-runtime.md)（`system/projects/threads/approvals/runs` 状态机、双阶段幂等、审批租约超时 Fail-Closed、`ESRCH` `maltord.lock`、常量时间 `TokenStore`、3 级 LRU `WarmConnectionPool`） |
| CI-1 | Infra | 前置 GitHub Actions 三端（`ubuntu-24.04` / `macos-15` / `windows-2025`）Rust Clippy & 测试矩阵与契约漂移门禁 | `2026-12-26` | 更新 [.github/workflows/ci.yml](../.github/workflows/ci.yml) 并补充 Windows Job Object / PID Incarnation 真机集成测试 |
| WAVE-1C | Arch | `crates/daemon-core` 存储与基础适配器（SQLite WAL、PTY、Git Worktree、Keyring 与代理） | `2026-12-26` | 规格与审计证据见 [WAVE-1C-daemon-core-storage-and-adapters.md](./WAVE-1C-daemon-core-storage-and-adapters.md)（`rusqlite` `0.43` `bundled` WAL + 迁移前备份、`portable-pty` 终端池、`maltor-process` 受控 `git` Worktree/`merge-tree`、Keyring + `0600` `ChaCha20Poly1305` 文件回退、零 CIDR `NO_PROXY` 代理） |
| WAVE-1B | Arch | `crates/agents` 无状态多协议底座、防腐分帧、脱敏与 Fake-ACP 契约对账 | `2026-12-26` | 规格与审计证据见 [WAVE-1B-agents-substrate-and-acp-driver.md](./WAVE-1B-agents-substrate-and-acp-driver.md)（官方 `agent-client-protocol` `5.10.0` 驱动隔离、纯 `0x0A` `JsonLineFramer`、环境/`NO_PROXY`/`CLAUDE_CONFIG_DIR`/`agy` 防腐、统一脱敏 + 4KB stderr + 256KB 截断、`fake-acp-agent.mjs` 对账） |
| WAVE-1A | Arch | `crates/process` 跨平台进程树生命周期与防误杀 | `2026-12-26` | 规格与审计证据见 [WAVE-1A-process-tree-lifecycle.md](./WAVE-1A-process-tree-lifecycle.md)（POSIX `setpgid`/`killpg`/`ESRCH` 判亡、Win32 Job Object + `.cmd` `raw_arg` 白名单、`spawn_token` + `KERN_BOOTTIME` PID Incarnation 防复用误杀、非交互环境与有界排空） |
| WAVE-0 | Arch | Rust 工作区基建、分层协议矩阵与 `crates/contract` 代码生成闭环 | `2026-12-26` | 规格与审计证据见 [WAVE-0-rust-workspace-and-contract-codegen.md](./WAVE-0-rust-workspace-and-contract-codegen.md)（Rust `1.101.0`、`utoipa` OpenAPI 3.1 → `openapi-ts` TS/Zod v4、`run-p` 并行 `pnpm check`） |
| BASE-0 | Docs | 初始化 Rust + Tauri v2 分阶段迁移蓝图与台账入口 | `2026-12-26` | 对应 [RUST-TAURI-MIGRATION.md](./RUST-TAURI-MIGRATION.md)；现有 Agent 底座阶段进度见 [roadmap.md](../crates/agents/docs/roadmap.md) |
