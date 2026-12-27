# Maltor

[English](./README.md) | [Documentation (English)](./docs/README.md)

Maltor 是一个本地优先的多 Agent 产品与工程编排器。它将需求讨论转化为显式任务图，并通过 Agent Client Protocol (ACP) 与内置 Streamable HTTP MCP 服务器在隔离的 Git worktree 中执行任务。

Maltor 由单二进制 **Rust** 运行时（`crates/*` + `maltord`，支持可选 `embed-web` 离线 UI 打包）、轻量化 **Tauri v2** 桌面壳（`apps/desktop`，进程内嵌入 `crates/daemon-core`，自动连接系统 `maltord`，关闭至托盘）、**React 19** 桌面与宽屏平板 Web 工作台（`apps/web`）以及 **Expo（React Native）** 移动端伙伴应用（`apps/mobile`）组成。客户端通过局域网/Tailscale 直连，或可选的无状态零知识端到端加密 WebSocket 中继（`X25519` 扫码配对，无需账号）通信。

## 环境要求

- **Rust stable**（`2024` edition）
- **Node.js** `>= 24.15.0`（精确版本见 `.nvmrc`）
- **pnpm** `>= 12.0.0`（Corepack / `package.json` 中的 `packageManager` 锁定版本）

## 快速开始

1. 安装依赖：
   ```bash
   pnpm install
   ```
2. 启动本地 Web + Daemon 开发栈（`maltord` 运行于 `127.0.0.1:14310`、Vite Web 壳运行于 `127.0.0.1:5173`）：
   ```bash
   pnpm dev
   ```
3. 或启动完整的桌面端开发栈：
   ```bash
   pnpm dev:desktop
   ```

## 本地配置

- 复制 [`.env.example`](./.env.example) 为 `.env.local`（已被 git 忽略）即可自定义端口、数据目录、日志级别或稳定的开发会话 token。
- 严禁将真实密钥或生产会话 token 提交至 `.env.example` 或 git 历史。
- **多 Worktree 自动隔离**：在辅助 Git worktree 中运行 `pnpm dev` 或 `pnpm dev:desktop` 时，若未显式指定端口或 `MALTOR_PORT_OFFSET`，脚本会自动派生确定性且不冲突的 daemon/web 端口及独立数据目录（`~/.maltor-dev/worktrees/<hash>`）。

## 编辑器支持

仓库内置了 **Zed**（`.zed/settings.json`、`.zed/tasks.json`）与 **VS Code**（`.vscode/settings.json`、`.vscode/extensions.json`、`.vscode/launch.json`）的工作区配置，默认在保存时启用 `oxlint`（`typeAware: true`）与 `oxfmt`。

## 常用命令速查

| 命令 | 用途 |
| --- | --- |
| `pnpm dev` | 监听契约、`maltord` 与 Web 壳 |
| `pnpm dev:desktop` | 启动 Web + Daemon 开发栈并拉起桌面开发壳 |
| `pnpm dev:web:mock` | 使用 MSW Mock 独立运行 Web 壳（`VITE_MSW=true`） |
| `pnpm contract:gen` | 从 `crates/contract` OpenAPI 3.1 重新生成 `@maltor/contract` TS SDK 与 Zod v4 校验器 |
| `pnpm check` | 完整质量门禁（`rust:check`、`contract:check`、`build`、`fmt:check`、`lint`、`knip`、`test:unit`、`spec:check`、`license:check`） |
| `pnpm fmt` | 使用 `oxfmt` 格式化仓库代码 |
| `pnpm lint` | 类型感知 lint 与类型检查（`oxlint --type-aware --type-check`） |
| `pnpm knip` | 检测未使用的文件、导出与依赖 |
| `pnpm test` / `pnpm test:watch` | 运行单元与集成测试套件 |
| `pnpm test:e2e` | 运行 Playwright Web、紧凑视口与桌面端 E2E 测试 |

## 仓库结构

| 路径 | 职责 |
| --- | --- |
| `crates/contract` | Rust 契约唯一来源（`serde`、`utoipa` OpenAPI 3.1），生成 `@maltor/contract` |
| `crates/process` | Rust 进程组派生与跨平台进程树回收 |
| `crates/agents` | 无状态 Rust 多协议 Agent 计算底座（`agent-client-protocol` 与选择性原生驱动） |
| `crates/daemon-core` | 有状态 Rust 宿主机运行时（`tokio`、`axum`、`rusqlite` WAL、`rmcp`、`portable-pty`、系统 `git` CLI、`keyring`） |
| `packages/contract` | 共享 TS SDK、Zod v4 校验器与跨客户端 `HostConnectionPool` |
| `packages/ui` | 纯展示设计系统：OKLCH 语义 token、主题包、Base UI（`shadcn`）原语、区块与布局 |
| `apps/daemon` | `maltord` 独立单二进制封装 `crates/daemon-core` |
| `apps/desktop` | 轻量化 Tauri v2 壳应用，进程内嵌入 `crates/daemon-core` |
| `apps/web` | React 19 桌面与宽屏平板 Web 工作台（`>= 768px`），支持多宿主机并发连接 |
| `apps/mobile` | Expo（React Native）移动端伙伴应用，通过局域网/Tailscale 或端到端加密 WS 中继连接 `maltord` |
| `apps/design-system` | 独立的内部 UI 展示与组件工作台，仅消费 `@maltor/ui` |

## 开源协议

Maltor 采用分层授权模型（详见 [ADR 005](./docs/adrs/005-licensing-and-cloud-delivery.md)）：

- **`Apache-2.0`**：`apps/mobile`、`apps/design-system`、`packages/contract`、`packages/ui`
- **`AGPL-3.0`**：`crates/*`、`apps/daemon`、`apps/desktop`、`apps/web`

## 文档导航

- [文档索引（英文）](./docs/README.md) — 架构概览、技术栈基线、ACP 指南、工程备忘与架构决策记录（ADR）。
- [Agent 指引](./AGENTS.md) — 面向编码 Agent 的渐进式披露入口（英文）。
