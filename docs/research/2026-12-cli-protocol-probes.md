# CLI 协议与本机零 Token 探针实测档案

- **探测日期**：2026-12-16 ~ 2026-12-18
- **实测版本**：`agy 1.5.32` | `pi 1.10.0` | `claude 2.1.322` | `codex 0.177.4` | `cursor-agent 2.0.9` | `@agentclientprotocol/sdk 2.15.0` | ACP Registry（46 agents，2026-12-14）
- **性质**：外部实证快照（非 Maltor 常青契约；Maltor 自身驱动与协议契约见 [`packages/agents/docs/protocol-and-drivers.md`](../../packages/agents/docs/protocol-and-drivers.md)）
- **有效期 / 复核提示**：外部 CLI、ACP 适配器与 SDK 迭代迅速；实现新原生驱动、升级目标 CLI 版本或放开新能力前，必须重新运行零 Token 探针复核。

---

## 1. 12-CLI 实测能力矩阵

### 数据溯源与边界

- **官方 ACP Registry**：`registry.json`（46 个 agent）与 `.protocol-matrix/latest.json`（探测时间 `2026-12-14T22:45:24Z`；43 个参与探测，42 个 `initialize` 成功，全部 42 个协商至 `protocolVersion: 1`）。
- **SDK 实查**：`@agentclientprotocol/sdk@2.15.0` 的 `peerDependencies` 为 `{ zod: "^3.25.76 || ^4.0.0", "@modelcontextprotocol/server": "^2.4.0" }`；`env_var` **不是** SDK 2.15.0 合法鉴权变体（仅支持 `agent` 与 `terminal` 流程）。
- **开源适配器/CLI 源码核对**：`claude-agent-acp@0.117.1`、`codex-acp@2.15.0`、`gemini-cli@0.73.0`、`opencode@2.5.1`、`kimi-code@2.10.0`、`qwen-code@0.30.0`、`goose@1.63.0`、`pi-acp@0.0.36`。
- **本机真机只读/零 Token 探针（2026-12-16 ~ 17）**：`agy 1.5.32`、`cursor-agent`（Grok `2.0.9` / `2026.12.10`）、`pi 1.10.0`、`claude 2.1.322`、`codex 0.177.4`。
- **闭源 CLI 诚实标注**：`cursor`、`copilot-cli`、`kiro` 未被 Registry 或本机探针覆盖的单元格一律标记 `待本地实测`。

| 能力项 | Claude Code (`claude-acp`) | Codex (`codex-acp`) | Antigravity (`agy`) | OpenCode (`opencode`) | Pi (`pi-acp` → 原生 RPC) | Cursor (`cursor-agent`) | Copilot (`copilot-cli`) | Kiro (`kiro-cli`) | Goose (`goose`) | Qwen Code (`qwen-code`) | Kimi Code (`kimi-code`) | 旧版 Gemini CLI _(退居 Tier 2)_ |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **定位层级** | Tier 1 | Tier 1 | Tier 1 | Tier 1 | Tier 1 | Tier 2 | Tier 2 | Tier 2 | Tier 2 | Tier 2 | Tier 2 | Tier 2（遗留） |
| **接入方式** | 官方 ACP 适配器 & 原生 `stream-json` | 官方 ACP 适配器 & 原生 `codex app-server` | 原生 ACP（`agy acp` / `--process-per-session`） | 原生 ACP（`opencode acp`） | `pi-acp` 残缺 → 原生 `pi --mode rpc` | 原生 ACP（`cursor-agent acp`） | 原生 ACP（`@github/copilot --acp`） | 原生 ACP（`kiro-cli acp`） | 原生 ACP（`goose acp`） | 原生 ACP（`@qwen-code/qwen-code --acp`） | 原生 ACP（`@moonshot-ai/kimi-code acp`） | 原生 ACP（`gemini --acp`） |
| **实测版本** | `0.117.1`（CLI `2.1.322`） | `2.15.0`（CLI `0.177.4`） | `1.5.32`（本机） | `2.5.1` | `pi-acp 0.0.36` / `pi 1.10.0` | `2026.12.10` / `2.0.9`（本机） | `1.0.125` | `3.10.2` | `1.63.0` | `0.30.0` | `2.10.0` | `0.73.0` |
| **ACP v1 稳定握手** | ✅ | ✅ | ✅（73–538ms；2→1 降级） | ✅ | `pi-acp`：`session/new` 报错 | ✅（本机冷启 2,105ms） | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| **鉴权方式** | `terminal` | `agent` | `oauth-personal` / `gemini-api-key` / `agent-platform` + CLI `--login` / `--no-browser` | `terminal` | `pi auth login --no-browser` | `agent` | `terminal` | `terminal` | `agent` | `agent` | `terminal` | `agent` |
| **MCP (`stdio`)** | ✅ | ✅ | ✅（实测握手+env 透传） | ✅ | 原生 `mcp.json` / 扩展 | 待本地实测 | ✅ | 待本地实测 | ✅ | ✅ | ✅ | ✅ |
| **MCP (`HTTP`)** | ✅ | ✅ | ✅（实测实时握手通过） | ✅ | `pi-acp`: ❌；原生走扩展 | 待本地实测 | 待本地实测 | No (ACP http:false; CLI 有 --url) | 待本地实测 | ✅ | ✅ | ✅ |
| **MCP (`SSE`)** | ✅ | ❌ | ⚠️ 未宣告（走 POST 别名） | ❌ | `pi-acp`: ❌ | 待本地实测 | 待本地实测 | 待本地实测 | 待本地实测 | ✅ | ✅ | ✅ |
| **`systemPrompt`** | ✅ | ✅ | ✅（`_meta.antigravity.systemPrompt.append`） | ❌ | 原生：`before_agent_start` | 待本地实测 | 待本地实测 | 待本地实测 | ❌ | ✅ | ❌ | ❌ |
| **`loadSession`** | ✅ | ✅ | ✅（同进程 ~14ms / 跨重启 ~21ms） | ✅ | 原生：`switch_session` | ✅ | ✅ | ❌ | ✅ | ✅ | ✅ | ✅ |
| **`session/list`** | ✅ | ✅ | ⚠️ 方法可用（零步会话返回空） | ✅ | 原生：扫描 session dir | ✅ | ✅ | ❌ | ✅ | ✅ | ✅ | ❌ |
| **`session/resume`** | ✅ | ✅ | ✅（~6–11ms） | ✅ | 原生：`--session` | ❌ | ❌ | ❌ | ❌ | ✅ | ✅ | ❌ |
| **`session/fork`** | ✅ | ✅ | ✅（返回新 `sessionId`） | ✅ | 原生：`fork {entryId}` | ❌ | ❌ | ❌ | ❌ | ❌ | ✅ | ❌ |
| **`usage_update`** | ✅ | ✅ | ✅（推送 `usage_update` + `_meta.antigravity.turnUsage`） | ❌ | 原生：`message_end.usage` | 待本地实测 | 待本地实测 | 待本地实测 | ✅ | ❌ | ✅ | ✅ |
| **多模态输入** | ✅（图） | ✅（图） | ✅（`image` / `audio` / `embeddedContext`） | ✅（图） | 原生：支持图片 | 待本地实测 | 待本地实测 | 待本地实测 | 待本地实测 | ✅（图+音频） | ✅（图） | ✅（图+音频） |
| **`elicitation`** | ✅ | ✅ | ⚠️ 部分确认（见第 2 节） | ✅（`form`） | 原生：`extension_ui_request` | 待本地实测 | 待本地实测 | 待本地实测 | ✅ | ❌ | ✅ | ❌ |

### 全量 46 款官方 ACP Registry HTTP MCP 声明实测（2026-12-18）

- **探测范围与方法**：拉取官方 CDN `registry.json` 全部 **46 个 Agent**，在 macOS arm64、`/tmp` 临时隔离目录中仅发送零 Token 的 `initialize` 握手，按 `initialize.agentCapabilities.mcpCapabilities.http !== true` 判定是否需走 `stdio → HTTP` 桥接。
- **初始化结果**：**44/46 初始化成功**；2 个上游 `uvx` 包装启动报错（`fast-agent` 缺 `fast_agent_acp`、`minion-code` 缺 `acp.text_block`）。
- **声明 `http: true`（34/44，77%）**：绝大多数主流 ACP Agent 声明支持 Streamable HTTP MCP；其中 `claude-acp` 与 `codex-acp` 额外声明 `mcpCapabilities.acp: true`（MCP over ACP）。
- **未声明 HTTP MCP（10/44，23%）**：明确声明 `http: false` 的 5 个（`corust-agent`、`deepagents`、`harn`、`kiro`、`pi-acp`）与字段缺失/空的 5 个（`cline`、`cortex-code`、`crow-cli`、`dirac`、`poolside`）。该实测直接验证了内置轻量 `stdio → HTTP` 桥接器覆盖长尾生态的必要性（注：本次为声明级探测，不含登录后真实握手；其中 `kiro` CLI 自身另有 `--url` 配置路径）。

---

## 2. Antigravity（`agy 1.5.32`）专项深测记录

- **实测二进制**：`/Users/changjunjie/.local/bin/agy`（`1.5.32`，Mach-O arm64）。
- **初始化与协议协商**：`initialize` 耗时 73–538ms（全新临时配置目录约 300–450ms）；发送 `protocolVersion: 2` 时干净协商降级为 `1`。
- **多路复用 vs 独立进程实测**：
  - **默认多路复用 `agy acp`**：首个 `session/new` 冷启动约 **3.75–4.3s**，同一进程内创建第二个会话热开仅 **~16ms**。
  - **隔离模式 `agy acp --process-per-session`**：每个会话拉起独立 worker，约 **3.4–3.9s / 会话**，换取进程级崩溃域隔离。
- **完整会话生命周期已验证**：
  - `session/new` 返回 `models`（20 个）、`modes`（4 个）、`configOptions`（`model`、`thought_level`、`mode`）、`_meta.antigravity.tier`，并异步推送 `available_commands_update`（15 条命令）与 `usage_update`（`used: 0, size: 1048576`）。
  - `session/load`（同进程 ~14ms，**跨进程重启 ~21ms**）、`session/resume`（~6–11ms）、`session/fork`（返回新 `sessionId`；注意旧名 `unstable_forkSession` 报 `-32601`）、`session/set_mode`、`session/set_config_option`、`session/set_model`、`session/close`（幂等）、`additionalDirectories` 全部实测可用。
  - `session/list` 方法本身正常返回，但对未发送过轮次的零步会话返回 `{"sessions":[]}`。
- **`_meta.antigravity` 方言扩展（实测 + 二进制核实）**：
  - 已观察或确认字段：`systemPrompt.append`、**`eagerMcpServers`**、**`forceAllToolsEager`**、`tier`、`autoReview`、`turnUsage`。
- **实时 MCP 握手验证**：
  - **Streamable HTTP**（`127.0.0.1:<port>/mcp`）：在默认多路复用和 `--process-per-session` 模式下**均实测通过**；正确透传 `Authorization` 与自定义请求头，完整执行 `server/discover` → `initialize` → `notifications/initialized` → `tools/list`，并在关闭时发送 `DELETE /mcp`。
  - **`stdio` MCP**：实测通过，正确透传 `env` 并完成完整握手。
  - **`type: "sse"` 陷阱**：`mcpCapabilities` 仅宣告 `{ http: true }`（无 `sse`）；传入 `type: "sse"` 时实际走 Streamable HTTP POST 别名，**不会**发起传统 SSE `GET /endpoint`。
- **鉴权与无头登录**：
  - `initialize` 返回 `auth: { logout: {} }` 与 `authMethods`: `oauth-personal`、`gemini-api-key`、`agent-platform`（注意并无 `terminal-login` id）。
  - CLI 无头登录入口为 `agy login --no-browser` 与 `agy acp --login`。
- **Profile 隔离与环境变量陷阱**：
  - `--gemini-dir` **必须传绝对路径**；`--app-data-dir` **必须传相对路径**（传绝对路径会以 `-32603` 失败）。
  - 直接覆盖 `HOME` 会破坏 macOS Keychain 读取（触发 `-32000 Authentication required`）。
  - 隔离多账号/无头测试必须设置 `AGY_CLI_FORCE_FILE_TOKEN_STORAGE=1`（禁用 Keychain，改用隔离文件存储 token）与 `AGY_CLI_DISABLE_AUTO_UPDATE=1`（禁止后台自动升级）。
- **`elicitation` 现状（部分确认）**：二进制内存在 ACP `elicitation/create` 逻辑且内置 MCP 客户端宣告 `elicitation: { form, url }`，但启动初始化期收到的 MCP elicitation 被自动回 `cancel`、未转发到 ACP；实时工具/轮次期行为待实发 prompt 验证。

---

## 3. 三大原生协议工程摸底（Pi `1.10.0` / Claude Code `2.1.322` / Codex `0.177.4`）

### 3.1 横向协议对比矩阵

| 维度 | **Pi**（`pi --mode rpc` v1.10.0） | **Claude Code**（`stream-json` v2.1.322） | **OpenAI Codex**（`codex app-server` v0.177.4） |
| --- | --- | --- | --- |
| **线协议** | 严格 LF JSONL（非 JSON-RPC，自定义 `{id?, type}`；**禁 Node `readline`**） | 严格 NDJSON 双向 `control_request`/`control_response`（SDK 仅薄壳，可零依赖直连） | 标准双向 JSON-RPC 2.0（`stdio://` / `unix://` / `ws://`；`generate-ts --experimental` 可直接导出 104 个 TS 类型） |
| **进程模型** | **1 会话 1 进程**（非多路复用；同进程可 `switch_session`） | **1 会话 1 常驻进程**（跨 turn 复用；续跑直写 `user` JSON） | **1 进程多路复用 N 个 Thread**（`initialize` + `initialized` 一次，随后 `thread/start` 近 0ms 秒开） |
| **握手方式** | 无 `initialize`，启动直发 `get_state` / `get_available_models` / `get_commands` | `initialize` 可选（首条 `user` 默认初始化）；推送 `system/init`（含 `tools`/`skills`/`slash_commands`/`capabilities`） | 必须 `initialize`（带 `capabilities.experimentalApi: true`）+ `initialized` 通知；`model/list` 无需登录即可调 |
| **中途 `steer`** | 原生一等公民：`steer` 与 `follow_up` 独立命令 + `queue_update` 推送 | 往 `stdin` 写 `{"type":"user","priority":"now\|next\|later"}`（在工具边界折入，会切分 turn segment） | 原生 `turn/steer`（需校验 `expectedTurnId`；忽略 `settings`/`additionalContext`；靠 `clientUserMessageId` 对账） |
| **分叉 / 回滚** | 无顶层 `navigate_tree` RPC；需遍历 `get_entries`（`leafId->parentId`）+ `fork {entryId}` + `switch_session` | `--resume <id> --fork-session` / `--resume-session-at <msgId>`（需配 `--resume-drops-turn` 校验） | **`thread/revert {threadId, beforeTurnId}`**（注意不是 `thread/rollback`）+ `thread/fork {beforeTurnId}` |
| **Token 账单口径** | `message_end.message.usage`：`input`/`cacheRead`/`cacheWrite` **互斥**，`reasoning` **含于** `output`，含精确 `cost`；同 turn 多条需累加 | `result.usage` 仅主循环单段（steer 分段需累加）；`result.modelUsage` 为**进程级累计**（需做 delta，`--resume` 清零） | `thread/tokenUsage/updated` 仅报 `last`/`total` **线程累计**（需差分+回退检测）；`cachedInputTokens` **包含在** `inputTokens` 内 |
| **订阅额度 / 限流** | 无大厂订阅窗；`get_session_stats.contextUsage` 报窗口占用 | 原生推送 `rate_limit_event`（5h / 7d 利用率 & `resetsAt`）+ `get_usage` | `account/rateLimits/read` 返回 5h / 周额度快照 |
| **上下文压缩** | 原生 RPC `compact` + `set_auto_compaction` + `compaction_start`/`end` | 发 `text: "/compact"` 的 `user` 消息（独立 turn，大 session 可耗时数分钟）+ `get_context_usage` | 原生 RPC `thread/compact/start` |
| **权限审批** | 无内置逐次审批；启动注入 `--extension` 挂 `tool_call` → `ctx.ui.confirm`（`extension_ui_request`/`response`） | 原生双向 `can_use_tool`（`allow`/`deny` + `updatedPermissions`）；注意其原生子代理权限不走宿主回调 | 10 个服务端请求（`commandExecution`/`fileChange`/`permissions` 等）+ `approvalPolicy` / `approvalsReviewer` / `sandboxPolicy` 三轴 |
| **MCP 注入** | `mcp.json` / `pi mcp` 或扩展内 `pi.registerMcpServer`（Pi 0.99+） | 启动 `--mcp-config` + 运行期 `mcp_set_servers`/`mcp_status`/`mcp_reconnect`（有 `managed-mcp.json` 时禁 `--strict-mcp-config`） | `config.toml` `[mcp_servers.*]` + `config/mcpServer/reload`；**本机实测：宿主 Rust HTTP MCP 连 `127.0.0.1` 绕过 macOS Seatbelt 沙箱（20ms `ready`）** |
| **多 Profile 与 Keychain** | `--agent-dir` / `PI_CODING_AGENT_DIR` + `--session-dir` 彻底隔离；短命探针必加 `--offline` | 必须用 `CLAUDE_CONFIG_DIR`（**禁改 `HOME`**，且 spawn 保留未 `realpath` 的字面路径防断 macOS Keychain；绝不拷 `.credentials.json`）；`--bare` 跳过 OAuth/Keychain 纯 API Key 隔离 | `CODEX_HOME` 强制 `cli_auth_credentials_store="file"` 隔离于 `auth.json`（选 `keyring` 会跨 Profile 污染 Keychain）；可用 shadow-home 软链共享目录 + 私有 `auth.json` |
| **SSH / 无头登录** | `pi auth login <provider> --no-browser` + 粘贴回调 URL/授权码 | `claude setup-token` + `CLAUDE_CODE_OAUTH_TOKEN` 或 `ANTHROPIC_API_KEY` | JSON-RPC `account/login/start {type:"chatgptDeviceCode"}`（SSH 首选）或 `apiKey` |
| **参考开发成本** | MVP 1.5–3 周（含回滚+扩展审批+MCP 完整版 5–9 周） | 2–3 人周（协议层约 600–900 行，ROI 最高） | `generate-ts` 1 天，精简消费核心 22 条通知 + 10 个请求约 3–4 周（全量事件归一化工程量显著高于精简版） |

### 3.2 跨驱动共性实证陷阱

1. **Electron 宿主环境污染**：拉起任何 CLI 子进程前必须删除 `ELECTRON_RUN_AS_NODE`（否则子 Node 工具以 Electron 启动）与父级会话变量（`CLAUDE_*` 等），并注入 `NO_PROXY=127.0.0.1,localhost,::1` 防系统代理劫持本地 MCP。
2. **禁止使用 Node.js `readline` 分帧**：`readline` 会把合法 JSON 字符串中的 Unicode 行分隔符 `U+2028` / `U+2029` 切碎；必须使用纯 UTF-8 字节按 `\n` 切分（去可选 `\r`）加单行硬字节上限的帧解析器。
3. **`~` 展开与 Keychain 字面路径矛盾**：禁用 `shell: true` 时必须手工展开 `~`，但传给 `claude` 的 `CLAUDE_CONFIG_DIR` 不可用 `realpath` 改写用户软链路径（否则 macOS Keychain 索引失配）。
4. **Codex 沙箱与本地 HTTP MCP 实测定论**：本机验证 `codex sandbox -P :workspace` 确实经 macOS Seatbelt `network-outbound` 拦截模型 Shell 里的 `curl http://127.0.0.1:...`，但 Codex 宿主 Rust 进程自身连接 `[mcp_servers.maltor] url = "http://127.0.0.1:<port>/mcp"` 完全不受阻断（20ms `ready`，完成 `initialize` + `tools/list`）。结论：永远通过 MCP 暴露宿主能力，绝不让模型 Shell `curl` 本机端口。

### 3.3 各家关键避坑清单

- **Pi（`1.10.0`）**：
  - **40 小时挂死源码实证根因（`earendil-works/pi` @ `12e384ec`）**：
    - `bash.ts:23-44, 162-172`：`timeout` 可选且**无默认值**，未传时根本不设终止定时器；
    - `rpc-types.ts:54-56` / `rpc-mode.ts:579-600`：RPC `bash` 命令压根没有 `timeout` 字段；
    - `rpc-mode.ts:409-434` / `rpc-client.ts:556-605`：RPC `prompt` 仅在预检阶段确认（30s 超时只覆盖预检），服务端无 turn 截止时间，一旦命令卡住 `agent_settled` 永不到达；
    - `sdk.ts:340-350`：`httpIdleTimeoutMs: 0` 会映射为 `2147483647ms`（约 **24.8 天**）。
  - **真正结束信号**：必须等 `agent_settled` 而非 `agent_end`（之后可能自动重试、溢出压缩或消费排队消息）；对 `disposition: "handled"` 命令型 prompt 需结合 `get_state` 确认空闲。
  - **中止与关停顺序**：必须先 `clear_queue` 再 `abort`；优雅退出仅关闭 `stdin`（EOF）不要立刻补 `SIGTERM`；手动压缩中 `abort` 不可靠，Stop 时必要则直接杀进程。
  - **单扩展桥接 + 探针防坑**：一份 `--extension` 同时承担 `tool_call` 审批、`pi.registerMcpServer` 与 `before_agent_start`；短命探针必加 `--offline`（防后台刷目录触发 OAuth token 轮换竞态）与 `--no-approve`（防 trust 弹窗提前退出）；v1.10.0 无模型时 `get_state.model` 返回 `{ id: "unknown", ... }` 占位；内置参数必须拆为两个 argv（禁用 `--opt=value`）。
- **Claude Code（`2.1.322`）**：
  - 标准启动：`claude -p --output-format stream-json --input-format stream-json --verbose --include-partial-messages`（`--permission-prompt-tool=stdio` 与 SDK `canUseTool` 互斥）。
  - 忽略未知 `system/*` 子类型，严格基于 `system/init` 中的 `claude_code_version` 与 `capabilities` 做特性门控。
- **OpenAI Codex（`0.177.4`）**：
  - 启动设 `CODEX_INTERNAL_ORIGINATOR_OVERRIDE` 防污染共享 `models_cache`；`initialize` 必带 `capabilities.experimentalApi: true`（否则 `collaborationMode/list` 报 `-32600`）。
  - 五大陷阱：① 除 `full-access` 外 `thread/resume` 一律先以 `sandbox: "read-only"` 加载，到 `turn/start` 再下发 `sandboxPolicy`；② `full-access` 禁用 `approval_policy: "never"`（会吞掉 MCP/浏览器 elicitation），改用 `granular` 并保留 `mcp_elicitations: true`；③ `turn/interrupt` 不保证清理 unified exec 启动的子命令，需进程组兜底；④ `config.toml` 显式 `[analytics] enabled = false`；⑤ 回滚用 `thread/revert`（翻页 `thread/turns/list` 找 `beforeTurnId`，且响应 `turns` 恒空需重新水合）。

---

## 4. 本机环境实测坑位与进程多路复用实态

1. **命令别名偏移（`antigravity` → `agy`）**：官方 ACP Registry 登记二进制名为 `antigravity`，而真机实际安装路径为 `~/.local/bin/agy`。探测必须支持有序别名表（如 `["agy", "antigravity"]`）并在登录 `PATH` 与常见厂商目录中检索。
2. **`cursor-agent` 冷启耗时与三源元数据发现**：`cursor-agent acp`（Grok `2.0.9`）冷启动 `initialize` 耗时 **2,105ms**（需有限暖进程池避免逐轮冷启）；且其将 `availableCommands`（含 `/compact`）与 `modelState.availableModels` 直接放在 `initialize._meta` 中，而其他 CLI 分别通过 `session/new.configOptions` 或异步 `available_commands_update` 提供——宿主必须同时消费这三类来源。
3. **`~/.nub/shims/npm` 退出码 1 陷阱与缺失适配器**：探测机上 `which npm` 返回 `0`（指向 `~/.nub/shims/npm`），但执行 `npm --version` 返回 `1`（shim 拦截直调）；同时原生 `claude 2.1.322` 与 `codex 0.177.4` 在位而 `claude-agent-acp` / `codex-acp` 未安装。因此包管理器探测必须实际运行 `--version` 校验退出码 `0`（不可仅信 `which`）。
4. **进程多路复用实态**：Codex `app-server` 是一等 1 进程 N 线程；`agy acp` 默认多路复用（热开 16ms）也支持 `--process-per-session`（3.4–3.9s 强隔离）；Pi 与 Claude Code 为 1 会话 1 进程；长尾通用 ACP 适配器质量参差，默认应按 1 会话 1 进程隔离防队头阻塞与崩溃扩散。

---

## 5. 仍需实发 Prompt 轮次验证的遗留项

以下项目因本轮严格执行零 Token 只读探针或受限于操作系统环境，**尚未完成实机闭环验证**：

- [ ] **`agy` 非空 `session/list` 输出结构**：需实际发送至少 1 轮非空 prompt 后，验证 `session/list` 返回字段、排序与分页行为。
- [ ] **`agy` 非零 `_meta.antigravity.turnUsage` 计费结构**：需在真实模型推理轮次后校验输入/缓存/输出/思考 token 口径与 `usage_update` 的关系。
- [ ] **`agy` 实时 `elicitation/create` 触发链路**：验证工具执行期间触发 MCP/ACP elicitation 时宿主是否能收到标准 `elicitation/create` 回调而非自动 `cancel`。
- [ ] **Windows 原生进程树清理与 ConPTY**：在 Windows 真机验证 Job Object（`KILL_ON_JOB_CLOSE`）/`taskkill` 清理孙进程树、`.cmd` 参数转义与 ConPTY 终端稳定性。
- [ ] **非 Codex 引擎严格沙箱下本机 HTTP MCP 验证**：实机验证 Claude Code、`agy`、OpenCode 在各自严格网络沙箱模式下连接 `127.0.0.1:<port>/mcp` 是否与 Codex 一样畅通无阻。
