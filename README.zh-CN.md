# Maltor

[English](./README.md) | [Documentation (English)](./docs/README.md)

Maltor 是一个本地优先的多 Agent 产品与工程编排器。它将需求讨论转化为显式任务图，并通过 Agent Client Protocol (ACP) 与内置 MCP 服务器在隔离的 Git worktree 中执行任务。

客户端包括轻量化 Electron 桌面端和面向桌面/宽屏的 Web 工作台，均可同时连接多个本地或远程 `maltord` 宿主机。专用原生移动端伙伴应用（`apps/mobile`）已列入路线图。

## 环境要求

- **Node.js** `>= 24.15.0`（精确版本见 `.nvmrc`）
- **pnpm** `>= 12.0.0`（Corepack / `package.json` 中的 `packageManager` 锁定版本）

## 快速开始

1. 安装依赖：
   ```bash
   pnpm install
   ```
2. 启动本地 Web + Daemon 开发栈（监听 `@maltor/contract`、`maltord` 运行于 `127.0.0.1:14310`、Vite Web 壳运行于 `127.0.0.1:5173`）：
   ```bash
   pnpm dev
   ```
3. 或启动完整的 Electron 桌面端开发栈（等待 Web 与 Daemon 就绪后自动拉起 Electron）：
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
| `pnpm dev` | 构建契约包并同时监听契约、`maltord` 与 Web 壳 |
| `pnpm dev:desktop` | 启动 Web + Daemon 开发栈并拉起 Electron 桌面壳 |
| `pnpm dev:web:mock` | 使用 MSW Mock 独立运行 Web 壳（`VITE_MSW=true`） |
| `pnpm check` | 完整质量门禁（`fmt:check`、`build`、`lint`、`db:check`、`knip`、`test:unit`） |
| `pnpm fmt` | 使用 `oxfmt` 格式化仓库代码 |
| `pnpm lint` | 类型感知 lint 与类型检查（`oxlint --type-aware --type-check`） |
| `pnpm knip` | 检测未使用的文件、导出与依赖 |
| `pnpm test` / `pnpm test:watch` | 运行 Vitest 单元与集成测试 |
| `pnpm test:e2e` | 运行 Playwright Web、紧凑视口与 Electron E2E 测试 |
| `pnpm db:generate` / `pnpm db:check` / `pnpm db:studio` | 生成 Drizzle 迁移、校验零 schema 漂移或打开 Drizzle Studio |

## 仓库结构

| 包 | 职责 |
| --- | --- |
| `packages/contract` | 共享 Zod v4 schema、`@orpc/contract` 契约、WS 事件信封、规范 ID 与错误码 |
| `packages/process` | 纯 Node.js 进程组派生与跨平台进程树回收 |
| `packages/agents` | 无状态多协议 Agent 计算底座（ACP 与原生协议驱动） |
| `packages/ui` | 纯展示设计系统：OKLCH 语义 token、主题包、Base UI（`shadcn`）原语、区块与布局 |
| `apps/daemon` | `maltord` Node 24 运行时（HTTP/oRPC、多路复用 WS、`node:sqlite`、ACP 进程池、Streamable HTTP MCP、Git worktree、`node-pty`） |
| `apps/web` | React 19 桌面与宽屏 Web 工作台，支持多宿主机并发连接 |
| `apps/desktop` | 轻量化 Electron 45 壳应用，打包 `apps/web` 并管理本地 `maltord` 生命周期 |
| `apps/design-system` | 独立的内部 UI 展示与组件工作台，仅消费 `@maltor/ui` |
| `apps/mobile` | 规划中的专用原生移动端伙伴应用，通过共享契约连接 `maltord`（路线图） |

## 文档导航

- [文档索引（英文）](./docs/README.md) — 架构概览、技术栈基线、ACP 指南、工程备忘、架构决策记录（ADR）与代码模式。
- [Agent 指引](./AGENTS.md) — 面向编码 Agent 的渐进式披露入口（英文）。
