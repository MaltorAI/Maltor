# Maltor

[English](./README.md) | [文档中心](./docs/zh/README.md)

Maltor 是一个本地优先的多 Agent 产品与工程编排器。它将需求讨论转化为显式任务图，并通过 Agent Client Protocol (ACP) 与内置 MCP 服务器在隔离的 Git worktree 中执行任务。

客户端包括轻量化 Electron 桌面端和响应式 Web/Mobile 端，支持同时连接多个本地或远程 `maltord` 宿主机。

## 当前状态

文档与架构基线已就绪，下一步进入实现阶段。

## 仓库结构

| 包 | 职责 |
| --- | --- |
| `packages/contract` | 共享 Zod v4 schema、`@orpc/contract` 契约、WS 事件信封、规范 ID 与错误码 |
| `apps/daemon` | `maltord` Node 24 运行时（HTTP/oRPC、多路复用 WS、`node:sqlite`、ACP 进程池、Streamable HTTP MCP、Git worktree、`node-pty`） |
| `apps/web` | React 19 响应式 Web Shell 与未来 PWA，支持多宿主机并发连接 |
| `apps/desktop` | 轻量化 Electron 45 壳应用，打包 `apps/web` 并管理本地 `maltord` 生命周期 |

## 文档导航

- [文档中心](./docs/zh/README.md) — 架构概览、技术栈基线、ACP 指南、工程备忘、架构决策记录（ADR）与代码模式。
- [Agent 指引](./AGENTS.md) — 面向编码 Agent 的渐进式披露入口（英文）。
