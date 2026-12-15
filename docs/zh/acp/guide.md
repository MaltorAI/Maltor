# ACP 工程指南

## 1. ACP 是什么（以及不是什么）

ACP（Agent Client Protocol）是由 Zed 和 JetBrains 发起的开放 JSON-RPC 2.0 协议。它定义了编辑器或编排器（**Client**，这里指 `maltord`）与编码代理进程（**Agent**，例如 Claude Code 适配器、Codex 适配器、Gemini CLI 或 OpenCode）之间的通信契约。

ACP 与 MCP 解决的是栈中不同的层次：

| 协议 | 边界 | 职责 |
| --- | --- | --- |
| **ACP** | Client（`maltord`）↔ Agent CLI | 会话生命周期、认证、提示词、流式更新、权限审批、取消 |
| **MCP** | Agent CLI ↔ 工具 / 数据 | 工具发现与执行、资源读取 |

客户端通过在 `session/new`（或 `session/load` / `session/resume`）中传入 `mcpServers`，向 ACP 会话注入 MCP 服务器。

---

## 2. 传输与分帧

标准的本地传输方式是在所启动子进程的 `stdin` 和 `stdout` 上使用以换行分隔的 JSON-RPC 2.0（NDJSON）。

本地启动 ACP agent 的规则：

- 使用 `shell: false` 启动。Shell 启动脚本或 MOTD 横幅会破坏 `stdout` 的分帧。
- 将 `stderr` 输出到诊断日志，绝不送入 JSON-RPC 解析器。
- 绝不要向 `stdout` 写入非 JSON-RPC 输出。

HTTP 和 WebSocket 远程传输存在于 v2 / SDK 的实验性子路径（`@agentclientprotocol/sdk/experimental/*`），但 stdio NDJSON 仍是所有 CLI 都支持的基础方式。

---

## 3. SDK 入口（`@agentclientprotocol/sdk@2.15.x`）

npm 包版本（`2.15.x`）与协议版本**并不**对应。导入根包 `.` 仍然默认使用 **ACP v1 Stable（`PROTOCOL_VERSION = 1`）**。

| 入口 | 协议目标 | 稳定性 |
| --- | --- | --- |
| `@agentclientprotocol/sdk` | ACP v1（`PROTOCOL_VERSION = 1`） | 稳定（Maltor 默认基线） |
| `@agentclientprotocol/sdk/unstable` | ACP v1 + 不稳定的 v1 扩展 | 不稳定的扩展 |
| `@agentclientprotocol/sdk/experimental/v2` | ACP v2 Preview（`PROTOCOL_VERSION = 2`） | **未冻结**；线协议和 API 可能在不同版本间破坏性变更 |
| `@agentclientprotocol/sdk/experimental/v2/unstable` | ACP v2 Preview + 不稳定的新增内容 | **未冻结** |

`@agentclientprotocol/sdk@2.15.x` 声明了 `peerDependencies: { zod: "^3.25.76 || ^4.0.0", "@modelcontextprotocol/server": "^2.4.0" }`。

---

## 4. 端到端生命周期走查（ACP v1 基线）

```mermaid
sequenceDiagram
    participant C as Client (maltord)
    participant A as Agent CLI

    C->>A: initialize (protocolVersion, clientInfo, clientCapabilities)
    A-->>C: InitializeResult (protocolVersion, agentInfo, agentCapabilities, authMethods)

    opt session/new returns auth_required
        C->>A: authenticate (methodId)
        A-->>C: AuthenticateResult
    end

    C->>A: session/new (cwd, mcpServers, optional systemPrompt)
    A-->>C: NewSessionResult (sessionId, modes, configOptions)

    C->>A: session/prompt (ContentBlock[])
    loop During turn
        A-->>C: session/update (chunks, tool_call, plan, usage_update, ...)
        opt Tool needs approval
            A->>C: session/request_permission (sessionId, toolCall, options)
            C-->>A: PermissionResult (outcome)
        end
        opt Structured user input
            A->>C: elicitation/create
            C-->>A: ElicitationResult
        end
    end
    A-->>C: PromptResult (stopReason)
```

### 步骤 1：`initialize`

协商 `protocolVersion`，交换 `clientInfo` / `agentInfo`，交换 `clientCapabilities` / `agentCapabilities`，并获取 `authMethods`。

**能力驱动规则**：除非 agent 在 `initialize` 中声明了相应能力，否则绝不调用可选方法（`session/list`、`session/fork`、`session/resume`、`systemPrompt` 或 HTTP MCP）。

### 步骤 2：`authenticate`

如果 `session/new` 返回 `auth_required`，使用已声明的某个 `authMethods` 进行认证：`agent` 认证、`terminal` 认证或 `env_var`。

### 步骤 3：`session/new`

传入：

- `cwd`：目标工作区或 Git worktree 路径。
- `mcpServers`：v1 中必需数组（没有则传 `[]`）。
- `systemPrompt`（可选）：`{ mode: "append" | "override", content }`，仅在能力中声明时发送。

返回 `{ sessionId, modes, configOptions }`。

### 步骤 4：`session/prompt`

发送提示词 `ContentBlock[]`（文本、图像——若声明了 `promptCapabilities.image`，或嵌入式上下文）。

在 ACP v1 中，`session/prompt` 会**阻塞**直到该轮结束，并返回 `{ stopReason }`（`end_turn | max_tokens | max_turn_requests | refusal | cancelled`）。

### 步骤 5：异步通知与客户端回调

在 `session/prompt` 进行期间：

- **`session/update`**（Agent → Client 通知）：流式发送 `agent_message_chunk`、`agent_thought_chunk`、`tool_call`、`tool_call_update`、`plan` / `plan_update`、`config_option_update`、`usage_update`（`used`、`size`，可选 `cost`）、`available_commands_update`、`subagent_update` 及相关事件。
- **`session/request_permission`**（Agent → Client 请求）：阻塞式审批请求 `{ sessionId, toolCall, options }`；客户端回复 `{ outcome }`。权限提示在 agent 侧是建议性的；实际的文件系统隔离来自 Git worktree 和操作系统进程边界。
- **`elicitation/create`**（Agent → Client 请求）：在双方都声明支持时，用于结构化用户提问。
- **`session/cancel`**（Client → Agent 通知）：中止当前轮。

### 步骤 6：恢复与清理

视已声明的能力而定：

- `session/load`：加载之前的会话并重放历史。
- `session/resume`、`session/list`、`session/fork`、`session/close`、`session/delete`：会话管理方法（仅在声明时调用）。

---

## 5. ACP v1 与 ACP v2 Preview：具体的破坏性变更

下表基于 `@agentclientprotocol/sdk@2.15.0` 的 v1 和 v2 schema：

| 方面 | ACP v1（稳定） | ACP v2 Preview（`PROTOCOL_VERSION = 2`） |
| --- | --- | --- |
| `initialize` | `clientInfo` / `clientCapabilities` 与 `agentInfo` / `agentCapabilities` | 统一的 `info` + `capabilities` |
| 客户端 `fs/*` 与 `terminal/*` | `fs/read_text_file`、`fs/write_text_file`、`terminal/create`、`terminal/output`、`terminal/release`、`terminal/wait_for_exit`、`terminal/kill` | **移除**。工具迁移到 MCP；终端变为 agent 自有的只读展示流（`terminal_update`、`terminal_output_chunk`），外加客户端到 agent 的 `tool_call/cancel` 和 `terminal/cancel` |
| 会话恢复 | `session/load`（重放历史） | 移除 `session/load`；统一到 `session/resume`，可选 `replayFrom` 游标和 `replay_complete` 标记 |
| 模式与配置 | `modes` + `session/set_mode`，与 `configOptions`（`id`）并存 | 移除 `modes` 和 `session/set_mode`；统一到 `configOptions`（`configId`），通过 `session/set_config_option` 设置 |
| 提示词生命周期 | 阻塞式 `session/prompt` 返回 `{ stopReason }` | **非阻塞**：`PromptRequest` 增加 `idempotencyKey`；`PromptResponse` 立即返回 `{ messageId }`；轮次结束通过 `state_update` 通知到达 |
| 权限请求 | `{ sessionId, toolCall, options }` | `{ sessionId, title, description, subject, options }` |
| 认证 | `authenticate` / `logout` | `auth/login` / `auth/logout` / `auth/status` |
| `usage_update` | `used` 和 `size` 为必填 | `used`、`size` 和 `cost` 均为可选补丁字段 |
| 子代理与分帧 | 子代理可选；允许 JSON-RPC 批处理 | 子代理成为基线（子会话继承父会话的权限约束）；移除 JSON-RPC 批处理；新增前向兼容的 `other` 联合类型变体 |

---

## 6. 设计 Maltor 的 ACP v1 → v2 迁移隔离层

组织 `apps/daemon/src/infrastructure/acp/`，使 ACP v2 的引入始终隔离在一个内部边界之后：

1. **不要在 `infrastructure/acp/` 之外泄露原始 `@agentclientprotocol/sdk` 类型**：上层（`features/planning`、`features/orchestration`、`packages/contract`、`apps/web`）只使用 Maltor 的规范 `AgentDriver` 接口和归一化内部事件（`text_delta`、`thought_delta`、`tool_update`、`terminal_output`、`usage_patch`、`permission_request`、`turn_finished`、`replay_complete`）。
2. **不要基于已弃用的 v1 客户端 `fs/*` 或 `terminal/*` 钩子构建**：通过 Git worktree（`cwd`）和操作系统进程组隔离工作区，通过 MCP 暴露 Maltor 工具，并用 Maltor 的 `node-pty` 池运行用户与验证终端，而不是通过 v1 `terminal/*` 拦截 agent CLI 的 shell。
3. **从第一天起就按异步轮次建模**：`sendPrompt()` 返回轮次/消息句柄，并发出 `turn_started` / `turn_finished` 事件。在 v1 driver 中，阻塞的 `session/prompt` promise 结束后发出 `turn_finished`；在 v2 driver 中，`state_update` 发出 `turn_finished`。上层和数据库行绝不假设 `session/prompt` 是同步的。
4. **归一化会话配置与用量**：将模型、推理强度（reasoning effort）和模式存为通用的 `{ configId, value }` 键值对（把 v1 的 `modes`、`configOptions.id` 和 `set_model` 桥接到 v2 的 `configOptions.configId`），并将 `usage_update` 事件作为部分补丁应用，而非整体覆盖。
5. **现在就以可空列存储重放游标和幂等键**：在会话/消息表上保留可选的 `remote_cursor` 和 `idempotency_key` 列，这样 v2 的 `replayFrom` 和提示词重试无需重写 schema。
6. **双 driver 握手布局**：将 `infrastructure/acp/` 组织为 `driver.ts`（规范接口）、`v1/`（v1 driver），以后再加 `v2/`（当 v2 稳定且某个 agent 协商 `protocolVersion: 2` 时，按 agent 选择 v2 driver）。
7. **协议中立的持久化**：持久化协议中立的数据表（`agent_sessions`、`agent_runs`、`agent_events`，带 `UNIQUE(run_id, seq)`）；原始 ACP 线协议帧严格限制在有界的诊断日志/表中（`acp-trace/*.ndjson`），绝不作为应用状态。
8. **Maltor 自有的事件身份**：分配 Maltor 自己的 `(daemonInstanceId, runId, seq, eventId)`，而不是依赖供应商事件 ID——后者在不同 CLI 之间会变化或重复。
9. **布尔能力数据与共享一致性测试**：将 `AgentCapabilities` 建模为纯布尔数据，并针对 fake v1 和 fake v2 driver 运行同一套共享一致性测试，使上层永远不需要按供应商名称分支。
