# 协议策略与跨驱动契约

> [!IMPORTANT]
> **文档与代码同步要求**：任何修改协议处理、驱动契约、多路复用规则或跨驱动传输不变量的代码变更，必须在同一 PR 中同步更新英文主文档与 `zh/protocol-and-drivers.md`。

> [!NOTE]
> **带日期的实证档案**：各版本 CLI 兼容矩阵、探针实测耗时与具体 CLI 参数细则归档于 [CLI 协议探针实证档案（2026-12）](../../../../docs/research/2026-12-cli-protocol-probes.md)。交付里程碑与待真机验证项见[交付路线图](./roadmap.md)。

## 1. 双轨协议策略

> **文档同步标记**：保持驱动拓扑与 `@maltor/agents` 公共导出（`AgentDriver`、`AgentConnection`、`AgentSession`、`CanonicalAgentEvent`）及 `oxlint.config.ts` 一致。

Maltor 将**通用 ACP v1 基线**（覆盖 40+ 款生态 CLI，仅针对文档化 `_meta` 扩展挂载极薄纯函数方言）与**选择性 Tier-1 原生协议驱动**统一收口在同一 `AgentDriver` 接口之后：

- **原生 ACP v1**：Google Antigravity（`agy`）与 OpenCode 原生走 `acp-v1`（连同约 40 款 Tier-2 Registry CLI 与 Tier-3 自定义命令）。
- **选择性 Tier-1 原生驱动**：Claude Code（`native-claude`）、OpenAI Codex（`native-codex`）与 Pi（`native-pi`）使用专用原生驱动，以解锁 ACP v1 缺失或降级的高杠杆能力（`steer`、原生 `fork`/回滚、订阅额度窗口、主动 `compact`、可靠的 MCP/审批钩子）。
- **ACP 与 MCP 分层**：ACP / 原生 CLI 协议负责宿主↔CLI 的生命周期、轮次、流式输出与审批；**MCP** 负责 CLI↔工具的发现与执行（经 `mcpServers` 或驱动原生注册注入）。

```mermaid
flowchart LR
    Daemon["apps/daemon (宿主与防腐层)"] --> Seam["AgentDriver 接缝 (@maltor/agents)"]
    Seam --> ACP["acp-v1 (Antigravity、OpenCode、40+ Registry CLI)"]
    Seam --> Pi["native-pi (pi --mode rpc)"]
    Seam --> Claude["native-claude (claude stream-json)"]
    Seam --> Codex["native-codex (codex app-server)"]
```

## 2. ACP v1 基线契约

> **文档同步标记**：保持本契约与 `createAcpV1Driver` 及其一致性测试同步。

```mermaid
sequenceDiagram
    participant C as Client ("@maltor/agents acp-v1")
    participant A as Agent CLI

    C->>A: initialize (protocolVersion=1, clientInfo, clientCapabilities={})
    A-->>C: InitializeResult (protocolVersion, agentInfo, agentCapabilities, authMethods)
    opt "session/new 返回 auth_required"
        C->>A: authenticate (methodId)
        A-->>C: AuthenticateResult
    end
    C->>A: session/new (cwd, mcpServers, optional systemPrompt)
    A-->>C: NewSessionResult (sessionId, modes, configOptions)
    C->>A: session/prompt (ContentBlock[])
    loop 活跃轮次期间
        A-->>C: session/update (chunks, tool_call, usage_update, ...)
        opt 工具需要审批
            A->>C: session/request_permission
            C-->>A: RequestPermissionResponse (selected 或 cancelled)
        end
        opt 结构化用户输入
            A->>C: elicitation/create
            C-->>A: ElicitationResult
        end
    end
    A-->>C: PromptResult (stopReason)
```

- **根入口导入与 SDK 隔离**：**仅**导入稳定根入口 `@agentclientprotocol/sdk`（对应 ACP v1 `PROTOCOL_VERSION = 1`）。原始 SDK 类型严格隔离在 `@maltor/agents` 的 ACP 驱动边界内部（由 `oxlint.config.ts` 强制执行），绝不出现在公共导出中。
- **禁用客户端 `fs/*` 与 `terminal/*` 回调**：`initialize` 必须声明空的 `clientCapabilities: {}`（禁用 `fs` 与 `terminal`）。所有宿主能力统一通过 Maltor 内置 Streamable HTTP MCP 服务（`/mcp`）提供。
- **Fail-Closed 权限审批与交互请求**：`session/request_permission` 经 `clientPolicy` 预过滤；未注册处理器或 `approvalLeaseMs` 到期时严格返回 `cancelled`（绝不自动放行）。确定性收敛 `auth_required` / 轮次中 `auth_expired`，并在策略边界内处理结构化 `elicitation/create`。
- **命令别名与三源元数据发现**：在登录态 `PATH`、vendor 目录及有序 `systemCommandAliases`（如 `["agy", "antigravity"]`）中解析二进制，并校验 `<binary> --version` 退出码为 `0`（反 Shim 守卫）。同时从三处采集模型、模式与斜杠命令：`initialize._meta`、`session/new.configOptions` 与异步 `available_commands_update`。

## 3. 多路复用策略

- **默认（`isolated_per_session`）—— 1 会话 = 1 OS 进程**：隔离优先是 Maltor 在 ACP v1 与单会话原生驱动（`native-pi`、`native-claude`）上的默认策略，用于隔离崩溃域、环境/Profile 状态与队头阻塞。
- **显式开启（`shared_per_profile`）—— 仅限经验证的多路复用**：仅当驱动显式声明并经验证安全时，才允许同一 Profile/认证边界内的多会话共享单个常驻服务进程。Codex `app-server`（1 进程 → N 线程）与默认 `agy acp`（多路复用热会话创建 vs `--process-per-session` 进程级隔离）均支持多路复用，但在崩溃与 Profile 隔离边界显式确认开启前，Maltor 仍以隔离优先作为默认值。

## 4. 五条跨驱动底座硬不变量

> **文档同步标记**：所有 ACP 与原生驱动合并前必须满足以下全部五条不变量。

1. **Electron 与代理环境清洗**：拉起任意子进程前，必须删除 `ELECTRON_RUN_AS_NODE`、剥离继承的父级 CLI/编排会话变量，并注入 `NO_PROXY=127.0.0.1,localhost,::1`（及小写 `no_proxy`）。
2. **纯 UTF-8 `JsonLineFramer`（严禁 `readline`）**：始终以 `shell: false` 启动，将 `stderr` 严格隔离至有界脱敏诊断流（4 KB 环形缓冲），并按原始 `\n` 字节切分 `stdout`（去可选 `\r`）加单行硬字节上限。严禁使用 Node.js `readline`，因其会按 `U+2028`/`U+2029` 切碎合法 JSON 字符串。
3. **家目录 `~` 展开 vs Keychain 字面路径**：因 `shell: false` 不展开 `~`，启动前必须用 `expandHomePath` + `path.resolve` 规范化路径。对 macOS Keychain 路径敏感的环境变量必须保留展开后的**字面软链路径**；仅在内部策略与归组校验时使用 `realpathSync.native`。
4. **回环 HTTP MCP 替代沙箱 Shell `curl`**：始终通过本机回环 Streamable HTTP MCP（`127.0.0.1:<port>/mcp`）向 Agent 暴露 Daemon 能力，绝不要求 Agent 在 Shell 工具中 `curl` 本机接口，从而避免触发 Shell 沙箱拦截且无需放宽 OS 网络沙箱。
5. **规范的双口径 Token 计费归一化**：先完成各驱动原始字段归一化，再分别发射 `context_usage_updated`（窗口水位）与 `turn_usage_reported`（`scope: "turn" | "session_cumulative"`）：

| 驱动 | 原始线协议语义 | 必须执行的归一化 |
| --- | --- | --- |
| **Pi** | `input`、`cacheRead`、`cacheWrite` 互斥；`reasoning` 含于 `output`；单轮多条 `message_end` | 累加本轮 `message_end.message.usage`，以 `scope: "turn"` 发射 |
| **Claude Code** | `result.usage` 为主循环单段（中途 steer 切分段）；`result.modelUsage` 进程累计（`--resume` 重置） | 按轮累加分段；对 `modelUsage` 做差分并检测重置 |
| **Codex** | `thread/tokenUsage/updated` 上报线程累计 `last`/`total`；`cachedInputTokens` **包含在** `inputTokens` 内 | 做差分与单调重置校验；减去 `cachedInputTokens` 得非缓存输入 |
| **ACP v1** | `usage_update` 上报上下文窗口水位（`used`/`size`）与可选累计费用 | 发射 `context_usage_updated` 与显式 `scope: "turn" \| "session_cumulative"` |

## 5. 四层测试与故障注入策略

> **文档同步标记**：新增驱动或协议不变量时，必须在第 1–2 层（故障模式含第 4 层）补齐测试覆盖。

日常 `pnpm check` 全程离线、零 Token 消耗，数秒内完成：

| 层级 | 位置 | 频率 | 验证范围 |
| --- | --- | --- | --- |
| **第 1 层：单元与状态机** | `packages/agents/src/**/*.test.ts` | 每次 `pnpm check`（< 1 s） | `JsonLineFramer`（`U+2028`/`U+2029`、分片、字节上限）、`redactSecrets`、能力与 Token 归一化、`clientPolicy` `realpathSync.native`、`~` 展开 |
| **第 2 层：Fake Agent 一致性** | `packages/agents/test/conformance/` | 每次 `pnpm check`（2–4 s） | 真实子进程 + stdio 管道 + `@maltor/process` 对接确定性 Fake ACP v1 与原生夹具 + Golden Trace 回放 |
| **第 3 层：真实 CLI 集成** | `packages/agents/test/integration/` | 手动 / 发版前触发 | 本机已装 Tier-1 CLI 零 Token 握手探针与 Registry 漂移对比 |
| **第 4 层：混沌故障注入** | `packages/agents/test/chaos/` | 每次 `pnpm check` / 夜间套件 | 对抗性子进程：（1）流中崩溃与忽略 `SIGTERM` 的僵尸树；（2）畸形 JSONL 与 `U+2028`/`U+2029`；（3）20 MB 输出 + 含密 `stderr` 洪峰；（4）握手挂死与 `approvalLeaseMs` 到期 Fail-Closed；（5）OAuth 探针竞态与轮次中 `auth_expired` |

## 关联文档

- [文档索引](./README.md)
- [算力底座架构](./architecture.md)
- [运行时策略](./runtime-policies.md)
- [交付路线图](./roadmap.md)
- [CLI 协议探针实证档案（2026-12）](../../../../docs/research/2026-12-cli-protocol-probes.md)
