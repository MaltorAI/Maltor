# Maltor Feature & Migration Ledger

> 本台账按 [feat-ledger 技能规范](../.agents/skills/feat-ledger/SKILL.md) 维护，采用扁平 `specs/` 布局与三段生命周期（`Inbox` → `Active` → `Verified`）。 Rust + Tauri v2 分阶段迁移总蓝图见 [RUST-TAURI-MIGRATION.md](./RUST-TAURI-MIGRATION.md)；外部 CLI 实测依据见 [2026-12-cli-protocol-probes.md](../docs/research/2026-12-cli-protocol-probes.md)。

## 1. Inbox

待立项冻结（`Spec Ready`）的迁移波次与子切片索引（在用户确认前不得跳过契约直接开写代码）：

- **WAVE-0** — Rust 工作区基建、磁盘瘦身（`line-tables-only` + 依赖 `debug=false` + `sccache`）、`clippy` 禁裸 `unwrap`/`unsafe` 硬门禁、分层协议头（`Apache-2.0` / `AGPL-3.0` + PR CLA Bot）、清理遗留 `apps/web/components.json` 与纯净 `crates/contract` 代码生成闭环（砍掉旧兼容别名 `afterSeq` 等，生成 TS SDK + Zod v4 至 `packages/contract/src/generated/`）— 详见 [RUST-TAURI-MIGRATION.md](./RUST-TAURI-MIGRATION.md)（前置：无）
- **WAVE-1A** — `crates/process` 跨平台进程树生命周期（POSIX `setpgid`/`killpg` + Windows Job Object `KILL_ON_JOB_CLOSE` + PID incarnation 防误杀）— 详见 [RUST-TAURI-MIGRATION.md](./RUST-TAURI-MIGRATION.md)（前置：WAVE-0，与 1B/1C 并行）
- **WAVE-1B** — `crates/agents` 无状态多协议底座（官方 `agent-client-protocol` `5.10+`、纯 UTF-8 `\n` `JsonLineFramer`、环境变量净化与 `NO_PROXY` 字面量合并、多 Profile 隔离、Fake-ACP 契约测试）— 详见 [RUST-TAURI-MIGRATION.md](./RUST-TAURI-MIGRATION.md)（前置：WAVE-0，与 1A/1C 并行）
- **WAVE-1C** — `crates/daemon-core` 存储与基础适配器（`rusqlite` `bundled` WAL + `rusqlite_migration`、`portable-pty`、`git` Worktree 适配器、Keyring + `0600` 加密文件回退 + `MALTOR_FORCE_FILE_SECRETS=1`、代理注入）— 详见 [RUST-TAURI-MIGRATION.md](./RUST-TAURI-MIGRATION.md)（前置：WAVE-0，与 1A/1B 并行）
- **WAVE-2** — `crates/daemon-core` 四大领域（`projects / threads / runs / approvals`）编排与 `apps/daemon` (`maltord`) 单二进制交付（`axum` HTTP/WS + `lastSeq` 回放、`rmcp` `3.17+` 数字 IP HTTP MCP、`rust-embed` `--web`）— 详见 [RUST-TAURI-MIGRATION.md](./RUST-TAURI-MIGRATION.md)（前置：WAVE-1A/1B/1C）
- **WAVE-3** — `apps/desktop` Tauri v2 薄壳（同进程 `tokio::spawn` 内嵌 `daemon-core`、托盘驻留、复用系统级 `maltord`、`window.__MALTOR_DESKTOP__`）、三大 WebView 引擎兼容（`WKWebView` / `WebKitGTK` / `WebView2`）、`HostConnectionPool` 下沉至 `packages/contract` 与 `apps/web` 平板触控热区适配 — 详见 [RUST-TAURI-MIGRATION.md](./RUST-TAURI-MIGRATION.md)（前置：WAVE-2）
- **WAVE-4** — 原子切换与遗产瘦身（退役旧 `apps/daemon`、Electron `apps/desktop`、`packages/{process,agents}`、`@orpc/*`、`node-pty`、`drizzle`、`electron-builder`，`oxlint.config.ts` 瘦身 ~70% 及清理旧 `docs/notes/*`）+ GitHub Actions 三端编译与 Cloudflare Pages/R2 双源发布流水线 — 详见 [RUST-TAURI-MIGRATION.md](./RUST-TAURI-MIGRATION.md)（前置：WAVE-3 全量 E2E 对账全绿）
- **WAVE-5** — 满血原生 Agent 驱动（`native-codex`、`native-claude`、`native-pi`）与 `pnpm agents:check-upstream` 自动化协议漂移巡检 PR 流水线 — 详见 [RUST-TAURI-MIGRATION.md](./RUST-TAURI-MIGRATION.md)（前置：WAVE-4）
- **WAVE-6** — `apps/mobile` (Expo) 手机原生伴侣（Phase 6A：`X25519` 扫码直连、`exp.host` 脱敏锁屏审批与灵动岛、国行保活与微信/企微/飞书通知；Phase 6B：Cloudflare Workers + Durable Objects 零知识 E2EE 中继）— 详见 [RUST-TAURI-MIGRATION.md](./RUST-TAURI-MIGRATION.md)（前置：WAVE-4）

## 2. Active

| ID  | Type | Title | Status | Tier | Spec |
| --- | ---- | ----- | ------ | ---- | ---- |

## 3. Verified

| ID | Type | Title | Verified | Notes |
| --- | --- | --- | --- | --- |
| BASE-0 | Docs | 初始化 Rust + Tauri v2 分阶段迁移蓝图与台账入口 | `2026-12-26` | 对应 [RUST-TAURI-MIGRATION.md](./RUST-TAURI-MIGRATION.md)；现有 Agent 底座阶段进度见 [roadmap.md](../packages/agents/docs/roadmap.md) |
