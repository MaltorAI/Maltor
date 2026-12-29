# Maltor

[English](./README.md) | [Documentation (English)](./docs/README.md)

Maltor 是一个本地优先的多 Agent 产品与工程编排器。它将需求讨论转化为显式任务图，并通过 Agent Client Protocol (ACP) 与内置 Streamable HTTP MCP 服务器在隔离的 Git worktree 中执行任务。

Maltor 由单二进制 **Rust** 运行时（`crates/*` + `maltord`，支持可选 `embed-web` 离线 UI 打包）、轻量化 **Electron** 桌面壳（`apps/desktop`，通过 `127.0.0.1` 管理随包附带的 `maltord` sidecar，自动连接外部 `maltord`，关闭至托盘）与 **React 19** 桌面与宽屏平板 Web 工作台（`apps/web`）组成；架构上同时为未来的 **Expo（React Native）** 移动端伙伴应用（`apps/mobile`，规划中，尚未入仓）与零知识端到端加密 WebSocket 中继预留了协议与分层授权边界。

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

## 常用命令速查

| 命令 | 用途 |
| --- | --- |
| `pnpm dev` | 监听契约、`maltord` 与 Web 壳 |
| `pnpm dev:desktop` | 启动 Vite 与 Electron 桌面壳及本地 `maltord` sidecar（`electron-vite dev`） |
| `pnpm dev:web:mock` | 使用 MSW Mock 独立运行 Web 壳（`VITE_MSW=true`） |
| `pnpm contract:gen` | 从 `crates/contract` OpenAPI 3.1 重新生成 `@maltor/contract` TS SDK 与 Zod v4 校验器 |
| `pnpm check` | 完整质量门禁（`rust:check`、`contract:check`、`build`、`build:design`、`fmt:check`、`lint`、`knip`、`test:unit`、`spec:check`） |
| `pnpm fmt` | 使用 `cargo fmt` 与 `oxfmt` 格式化仓库代码 |
| `pnpm lint` | 类型感知 lint 与类型检查（`oxlint --type-aware --type-check`） |
| `pnpm knip` | 检测未使用的文件、导出与依赖 |
| `pnpm test` / `pnpm test:watch` | 运行单元与集成测试套件 |
| `pnpm test:e2e` | 运行全部 Playwright E2E 套件（Web、紧凑视口、Design System 与 Electron 实窗冒烟） |
| `pnpm test:e2e:electron` | 单独运行 Electron 实窗 + 真实 `maltord` sidecar 冒烟 E2E |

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
| `apps/desktop` | 轻量化 Electron 桌面壳，通过 `127.0.0.1` 管理 `maltord` sidecar |
| `apps/web` | React 19 桌面与宽屏平板 Web 工作台（`>= 768px`），支持多宿主机并发连接 |
| `apps/design-system` | 独立的内部 UI 展示与组件工作台，仅消费 `@maltor/ui` |
| `apps/mobile`（规划中） | 预留的 `Apache-2.0` Expo（React Native）移动端伙伴应用路径（尚未入仓） |

## 开源协议

Maltor 采用分层授权模型（详见 [LICENSING.md](./LICENSING.md) 与 [ADR 005](./docs/adrs/005-licensing-and-cloud-delivery.md)）：

- **`Apache-2.0`**（[`LICENSE-APACHE`](./LICENSE-APACHE)）：`apps/mobile`、`apps/design-system`、`packages/contract`、`packages/ui`
- **`AGPL-3.0-only`**（[`LICENSE-AGPL-3.0`](./LICENSE-AGPL-3.0)）：`crates/*`、`apps/daemon`、`apps/desktop`、`apps/web`

## 文档导航

- [架构概览（英文）](./docs/architecture/overview.md) — 进程拓扑、Sidecar 生命周期与按需恢复时序图、Monorepo DAG 与安全边界。
- [文档索引（英文）](./docs/README.md) — 技术栈基线、ACP 指南、工程备忘与架构决策记录（ADR）。
- [贡献指南](./CONTRIBUTING.md) 与 [安全策略](./.github/SECURITY.md) — 分层授权、CLA、验证流程与私密漏洞上报通道。
- [Agent 指引](./AGENTS.md) — 防腐架构宪章与面向编码 Agent 的渐进式披露入口（英文）。
