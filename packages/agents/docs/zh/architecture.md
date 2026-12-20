# `@maltor/agents` 算力底座架构

> [!IMPORTANT]
> **文档与代码同步要求**：任何修改包依赖边界、核心驱动接缝或 Daemon 编排职责切分的代码变更，必须在同一 PR 中同步更新英文主文档与本 `zh/` 镜像。

## 1. 平行包拓扑

Maltor 将底层运行时机制拆分为与 `@maltor/contract` 平行并列的无状态能力包（`@maltor/process` 与 `@maltor/agents`），由 `apps/daemon`（`maltord`）作为唯一的有状态装配根。由 `oxlint.config.ts` 强制执行的完整单仓边界规则见 [ADR 001](../../../../docs/zh/adrs/001-monorepo-package-boundaries.md)。

```mermaid
flowchart TD
    Process["@maltor/process (零依赖 Node 24 进程组与树级回收)"]
    Agents["@maltor/agents (无状态多驱动 Agent 算力底座)"]
    Contract["@maltor/contract (全仓唯一面向 Web/Desktop/RPC 的公共契约)"]
    Daemon["apps/daemon (唯一有状态宿主：SQLite、锁、PTY 池、防腐映射、业务模块)"]
    Web["apps/web (响应式 Web 壳)"]
    Desktop["apps/desktop (薄 Electron 桌面壳)"]

    Daemon --> Process
    Daemon --> Agents
    Daemon --> Contract
    Web --> Contract
    Desktop --> Contract
```

两条刻意不存在的依赖边锚定了算力底座边界：

- **`@maltor/agents` 与 `@maltor/contract` 之间零依赖**：保持 `@maltor/contract` 为唯一公共线协议真源，并强制在 Daemon 边界通过显式防腐层（`toContractAgentEvent()`）映射。
- **`@maltor/agents` 不依赖 `@maltor/process`**：强制所有驱动接收外部注入的结构化 `ProcessSpawner` 端口，彻底杜绝隐式 `child_process.spawn` 绕过。

## 2. 多驱动算力架构

`@maltor/agents` 将通用 ACP v1 CLI 与选择性 Tier-1 原生协议驱动统一收口在四层公共接缝（`AgentDriver`、`AgentConnection`、`AgentSession`、`CanonicalAgentEvent`）之后，使上层与具体协议解耦，同时保留高杠杆原生能力（`steer`、原生 `fork`/回滚、额度窗口、主动 `compact`）。新方法与事件变体仅在有真实驱动支撑时才对外暴露。协议契约与传输不变量见[协议与驱动规范](./protocol-and-drivers.md)。

```mermaid
flowchart LR
    Daemon["@maltor/daemon (宿主装配根与防腐层)"]
    Interface["AgentDriver / AgentConnection / AgentSession"]

    AcpV1["ACP v1 驱动 (隔离的 ACP SDK + 薄方言适配器)"]
    NativePi["原生 Pi 驱动 (pi --mode rpc)"]
    NativeClaude["原生 Claude 驱动 (claude stream-json)"]
    NativeCodex["原生 Codex 驱动 (codex app-server)"]

    Spawner["注入的 ProcessSpawner (由 Daemon 适配自 @maltor/process)"]

    Daemon --> Interface
    Daemon -. "注入" .-> Spawner
    Interface --> AcpV1
    Interface --> NativePi
    Interface --> NativeClaude
    Interface --> NativeCodex
    AcpV1 --> Spawner
    NativePi --> Spawner
    NativeClaude --> Spawner
    NativeCodex --> Spawner
```

### 不透明 ID 与 Daemon 防腐边界

- `@maltor/agents` 内部所有标识符（`sessionId`、`runId`、`toolCallId`、`optionId`、`messageId`）均为**不透明字符串**，完全不感知 `@maltor/contract` 品牌类型、`hostId` 或 SQLite 主外键。
- `apps/daemon` 经 `toContractAgentEvent()` 翻译 `CanonicalAgentEvent`，并在边界附着宿主作用域元数据（`daemonInstanceId`、`threadId`、`hostId`）。
- `AgentSession.startTurn` 强制执行单飞 `SESSION_BUSY` 校验，显式发射 `turn_started`，并按双口径上报用量遥测（`context_usage_updated` 与 `turn_usage_reported`）。

### 禁用 ACP v1 `fs/*` 与 `terminal/*` 客户端回调

`createAcpV1Driver` 在 `initialize` 阶段刻意声明空的 `clientCapabilities: {}`：

- **工作区与沙箱隔离**：文件系统边界依托独立 Git Worktree（`cwd`）与操作系统进程沙箱，绝不依赖客户端拦截文件 RPC。
- **单一执行平面**：避免 Agent 原生工具与 Daemon 回调出现执行脑裂；所有宿主能力均通过 Maltor 内置 Streamable HTTP MCP 服务（`/mcp`）统一交付。
- **严格的 PTY 与文件系统隔离**：交互式终端（`node-pty`）严格留在 `apps/daemon` 内部，确保 `@maltor/agents` 永远不直接修改宿主机文件。

## 3. 有状态 Daemon 编排 vs 无状态算力底座

多 Agent 委派（父子任务树、Git Worktree、深度与权限围栏、Bearer 令牌与被动唤醒合并）本质上是强有状态编排，驻留在 `@maltor/daemon` 内部，并在纯领域内核与宿主适配器之间保持严格的六边形分离；`@maltor/agents` 始终保持严格无状态。

| 层级 | 负责内容 | 禁止承担的内容 |
| --- | --- | --- |
| `@maltor/daemon` 编排纯内核 | 纯状态机、DAG/任务树不变量、深度围栏、权限天花板、唤醒合并器、端口接口 | 具体 SQLite、Hono HTTP、Git CLI 或驱动实现导入 |
| `@maltor/daemon` 编排宿主适配器 | 内置 Streamable HTTP `/mcp` 服务、SHA-256 令牌表、SQLite `subagents` 仓储、Git Worktree 适配器、事件总线 | 驱动底层线协议解析 |
| `@maltor/agents` 算力底座 | 仅提供无状态钩子：MCP 服务配置注入、系统提示词装帧、提供商原生子 Agent 事件归一化 | 子 Agent 树状态、令牌注册表、SQLite 表、Worktree 或唤醒队列 |

精确的运行时阈值、空闲回收、分叉/交接规则与编排器 MCP 策略见[运行时策略](./runtime-policies.md)。

## 关联文档

- [文档索引](./README.md)
- [运行时策略](./runtime-policies.md)
- [协议与驱动规范](./protocol-and-drivers.md)
- [交付路线图](./roadmap.md)
- [ADR 001：单仓包边界约束](../../../../docs/zh/adrs/001-monorepo-package-boundaries.md)
- [Maltor 架构总览](../../../../docs/zh/architecture/overview.md)
