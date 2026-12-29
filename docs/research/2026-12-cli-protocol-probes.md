# CLI 协议与本机零 Token 探针实测档案（总—分式）

- **探测日期**：2026-12-16 ~ 2026-12-18（ACP v2 Preview 生态核查及 `agy 1.6.4` 零 Token 复核：2026-12-26）
- **实测版本**：`agy 1.6.4`（含 `1.5.32` 基线延迟数据） | `pi 1.10.0` | `claude 2.1.322` | `codex 0.177.4` | `cursor-agent 2.0.9` | `@agentclientprotocol/sdk 2.15.0` | ACP Registry（46 agents，2026-12-14）
- **性质**：外部实证快照（非 Maltor 常青契约；Maltor 自身驱动与协议契约见 [`crates/agents/docs/protocol-and-drivers.md`](../../crates/agents/docs/protocol-and-drivers.md)）
- **有效期 / 复核提示**：外部 CLI、ACP 适配器与 SDK 迭代迅速；实现新原生驱动、升级目标 CLI 版本或放开新能力前，必须重新运行零 Token 探针复核。

---

## 1. 定义与口径

### 1.1 列粒度规则（`CLI × 协议入口`）

总表中的**每一列严格代表一个独立的「CLI 产品 × 协议入口」组合**，禁止把原生协议与官方 ACP 适配器混入同一列：

- **双入口 CLI 拆为两列**：
  - `Claude · 原生 stream-json` vs `Claude · claude-agent-acp`
  - `Codex · 原生 app-server` vs `Codex · codex-acp`
- **Pi 仅保留原生入口**：`Pi · 原生 --mode rpc`（社区适配器 `pi-acp` 不纳入矩阵，排除原因见 [§3.3](#33-pi原生---mode-rpc)）。
- **自带 ACP 的 CLI 各占一列**：`agy acp`、`opencode acp`、`cursor-agent acp`、`@github/copilot --acp`、`kiro-cli acp`、`goose acp`、`qwen-code --acp`、`kimi-code acp`、`gemini --acp`。
- **排布顺序**：Tier-1 原生列 → Tier-1 官方 ACP 适配器列 → Tier-1 自带 ACP 列 → Tier-2 自带 ACP 列。

### 1.2 统一状态符号字典

| 符号 | 含义 |
| --- | --- |
| `✅` | 原生/标准协议一等支持 |
| `🧩` | 需非标准扩展、私有 `_meta`、斜杠命令文本或外挂 `--extension` 实现（详见对应 §3 分档案） |
| `🔄` | 协议本身无一等原语，需宿主层兜底模拟（如 `cancel` + FIFO 队列、Git checkpoint handoff） |
| `⚠️` | 已实测存在部分支持、行为陷阱或仅见公开文档/社区提案而未经本仓实发验证 |
| `❌` | 明确不支持（含协议未定义且无已知扩展） |
| `❓` | 尚未被 Registry 或本机探针覆盖（待本地实测，绝不猜填） |

### 1.3 数据溯源与证据边界

- **官方 ACP Registry**：`registry.json`（46 个 agent）与 `.protocol-matrix/latest.json`（探测时间 `2026-12-14T22:45:24Z`；43 个参与探测，42 个 `initialize` 成功，全部 42 个协商至 `protocolVersion: 1`）。
- **SDK 实查**：`@agentclientprotocol/sdk@2.15.0` 的 `peerDependencies` 为 `{ zod: "^3.25.76 || ^4.0.0", "@modelcontextprotocol/server": "^2.4.0" }`；`env_var` **不是** SDK 2.15.0 合法鉴权变体（仅支持 `agent` 与 `terminal` 流程）。
- **开源适配器 / CLI 源码核对**：`claude-agent-acp@0.117.1`、`codex-acp@2.15.0`、`gemini-cli@0.73.0`、`opencode@2.5.1`、`kimi-code@2.10.0`、`qwen-code@0.30.0`、`goose@1.63.0`、`pi-acp@0.0.36`（仅留排除依据）。
- **本机真机只读 / 零 Token 探针（2026-12-16 ~ 26）**：`agy 1.6.4`（基线 `1.5.32`）、`cursor-agent`（Grok `2.0.9` / `2026.12.10`）、`pi 1.10.0`、`claude 2.1.322`、`codex 0.177.4`。
- **第一方官方文档核对（2026-12-26）**：Antigravity `headless.md` / `acp.md` 与 `agy changelog`（`1.5.30–1.6.4`）、OpenCode `opencode serve` 官方 OpenAPI/SSE 文档（本机未安装 `opencode`）。
- **闭源 CLI 诚实标注**：`cursor`、`copilot-cli`、`kiro` 未被 Registry 或本机探针覆盖的单元格一律标记 `❓`。

### 1.4 能力超集行分组

总表纵向（行）按 6 大能力域组织，涵盖当前三大原生协议与 ACP v1/v2 全部关键维度：

- **A. 基础、协议与进程模型**：层级、线协议、ACP v1/v2 握手、进程复用模型、冷启动与元数据发现。
- **B. 会话与历史控制**：新建/加载/列举/恢复/分叉/回滚。
- **C. 运行期控制**：`steer`（半途插话）、`follow_up`/队列、`cancel`/`interrupt`、`compact`、`systemPrompt`。
- **D. 权限、交互与 MCP**：审批回调、`elicitation`、原生子代理、`MCP stdio/HTTP/SSE/over-ACP`。
- **E. 输入、观测与计费**：多模态输入、窗口占用、单轮/累计 Token 口径、订阅额度窗（5h/7d）。
- **F. 鉴权、隔离与沙箱**：鉴权方式、无头/SSH 登录、多 Profile 隔离、本地 HTTP MCP 沙箱连通性。

---

## 2. 总：全量能力超集矩阵（行 = 能力超集，列 = `CLI × 协议入口`）

> 单元格仅放「符号 + 极短锚点」；字段名、公式、踩坑细节与源码证据一律见 **§3 分档案**。

| 能力项 | Claude<br/>原生 `stream-json` | Codex<br/>原生 `app-server` | Pi<br/>原生 `--mode rpc` | Claude<br/>`claude-agent-acp` | Codex<br/>`codex-acp` | Antigravity<br/>`agy acp` | OpenCode<br/>`opencode acp` | Cursor<br/>`cursor-agent acp` | Copilot<br/>`--acp` | Kiro<br/>`kiro-cli acp` | Goose<br/>`goose acp` | Qwen<br/>`--acp` | Kimi<br/>`acp` | Gemini (旧)<br/>`--acp` |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **详档锚点** | [§3.1](#31-claude-code原生-stream-json--claude-agent-acp) | [§3.2](#32-openai-codex原生-app-server--codex-acp) | [§3.3](#33-pi原生---mode-rpc) | [§3.1](#31-claude-code原生-stream-json--claude-agent-acp) | [§3.2](#32-openai-codex原生-app-server--codex-acp) | [§3.4](#34-google-antigravityagy-acp) | [§3.5](#35-opencodeopencode-acp) | [§3.6](#36-cursorcursor-agent-acp) | [§3.7](#37-github-copilotcopilot---acp) | [§3.8](#38-kirokiro-cli-acp) | [§3.9](#39-goosegoose-acp) | [§3.10](#310-qwen-codeqwen-code---acp) | [§3.11](#311-kimi-codekimi-code-acp) | [§3.12](#312-旧版-gemini-cligemini---acp) |
| **A. 基础与进程** |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| 定位层级 | Tier 1 | Tier 1 | Tier 1 | Tier 1（过渡/备用） | Tier 1（过渡/备用） | Tier 1 | Tier 1 | Tier 2 | Tier 2 | Tier 2 | Tier 2 | Tier 2 | Tier 2 | Tier 2（遗留） |
| 实测版本 | `2.1.322` | `0.177.4` | `1.10.0` | `0.117.1` | `2.15.0` | `1.6.4`（基线 `1.5.32`） | `2.5.1` | `2026.12.10` / `2.0.9` | `1.0.125` | `3.10.2` | `1.63.0` | `0.30.0` | `2.10.0` | `0.73.0` |
| 线协议 / 传输 | NDJSON（`stdio`） | JSON-RPC 2.0（`stdio`/`unix`/`ws`） | LF JSONL（非 JSON-RPC） | ACP JSON-RPC（`stdio`） | ACP JSON-RPC（`stdio`） | ACP JSON-RPC（`stdio`） | ACP JSON-RPC（`stdio`） | ACP JSON-RPC（`stdio`） | ACP JSON-RPC（`stdio`） | ACP JSON-RPC（`stdio`） | ACP JSON-RPC（`stdio`） | ACP JSON-RPC（`stdio`） | ACP JSON-RPC（`stdio`） | ACP JSON-RPC（`stdio`） |
| 初始化握手 | `initialize` 可选（`system/init`） | 必发 `initialize` + `initialized` | 无（直发 `get_state`） | ACP v1 `✅` | ACP v1 `✅` | ACP v1 `✅`（`1.6.4` 实测 282ms） | ACP v1 `✅` | ACP v1 `✅`（冷启 2,105ms） | ACP v1 `✅` | ACP v1 `✅` | ACP v1 `✅` | ACP v1 `✅` | ACP v1 `✅` | ACP v1 `✅` |
| ACP v2 Preview | — | — | — | `🧩` 实验开关 | `🧩` 双栈协商 | `❌`（降级 v1） | `❓` | `❓` | `❓` | `❓` | `❓` | `❓` | `❓` | `❓` |
| 进程复用模型 | 1 会话 1 常驻进程 | 1 进程 N Thread | 1 会话 1 进程 | 默认按隔离 | 默认按隔离 | 多路（热开 ~16ms）/ `--process-per-session` | 默认按隔离 | 需暖池（冷启慢） | 默认按隔离 | 默认按隔离 | 默认按隔离 | 默认按隔离 | 默认按隔离 | 默认按隔离 |
| 元数据发现源 | `system/init` | `model/list` 等 RPC | `get_state`/`get_available_models` | ACP 标准 | ACP 标准 | `configOptions` + 异步更新 | ACP 标准 | `initialize._meta` | ❓ | ❓ | ❓ | ❓ | ❓ | ❓ |
| **B. 会话与历史** |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| `loadSession` | `✅`（`--resume`） | `✅`（`thread/resume`） | `✅`（`switch_session`） | `✅` | `✅` | `✅`（14ms / 跨重启 21ms） | `✅` | `✅` | `✅` | `❌` | `✅` | `✅` | `✅` | `✅` |
| `session/list` | `❓` | `✅`（`thread/turns/list` 等） | `🧩` 扫 session dir | `✅` | `✅` | `⚠️` 零步返回空 | `✅` | `✅` | `✅` | `❌` | `✅` | `✅` | `✅` | `❌` |
| `session/resume` | `✅`（`--resume`） | `✅`（`thread/resume`） | `✅`（`--session`） | `✅` | `✅` | `✅`（6–11ms） | `✅` | `❌` | `❌` | `❌` | `❌` | `✅` | `✅` | `❌` |
| `session/fork` | `✅`（`--fork-session`） | `✅`（`thread/fork`） | `🧩` `get_entries`+`fork` | `✅` | `✅` | `✅` | `✅` | `❌` | `❌` | `❌` | `❌` | `❌` | `✅` | `❌` |
| `rewind` / `revert` | `✅`（`--resume-session-at`） | `✅`（`thread/revert`） | `🧩` `fork`+`switch_session` | `❌` | `❌` | `❌` | `❌` | `❌` | `❌` | `❌` | `❌` | `❌` | `❌` | `❌` |
| **C. 运行期控制** |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| `steer`（半途插话） | `✅`（`priority: now`） | `✅`（`turn/steer`） | `✅`（`steer`） | `🧩` `_session/steering` 生态 | `🧩` `_session/steering` 生态 | `⚠️` 官方称并发 `session/prompt` 即 steer（待抓包） | `🧩` 社区 `_session/steering` | `❌` | `❌` | `❌` | `❌` | `❌` | `❌` | `❌` |
| `follow_up` / 队列 | `✅`（`next` / `later`） | `🔄` | `✅`（`follow_up`+`queue_update`） | `🔄` | `🔄` | `🔄` | `🔄` | `🔄` | `🔄` | `🔄` | `🔄` | `🔄` | `🔄` | `🔄` |
| `cancel` / `interrupt` | `✅` | `⚠️` 需进程组兜底 | `⚠️` 先 `clear_queue` 再 `abort` | `✅` | `✅` | `✅` | `✅` | `✅` | `✅` | `✅` | `✅` | `✅` | `✅` | `✅` |
| `compact`（上下文压缩） | `🧩` 发 `/compact` turn | `✅`（`thread/compact/start`） | `✅`（`compact` RPC） | `❌` | `❌` | `❌` | `❌` | `🧩` `_meta` `/compact` | `❌` | `❌` | `❌` | `❌` | `❌` | `❌` |
| `systemPrompt` 注入 | `✅` | `✅` | `🧩` `before_agent_start` | `✅` | `✅` | `🧩` `_meta.antigravity` | `❌` | `❓` | `❓` | `❓` | `❌` | `✅` | `❌` | `❌` |
| **D. 权限、交互与 MCP** |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| 工具逐次审批 | `✅`（`can_use_tool`） | `✅`（10 类服务端请求） | `🧩` 扩展 `tool_call` | `✅` | `✅` | `✅` | `✅` | `✅` | `✅` | `✅` | `✅` | `✅` | `✅` | `✅` |
| `elicitation` | `✅` | `⚠️` 禁 `approval_policy: never` | `✅`（`extension_ui_request`） | `✅` | `✅` | `⚠️` 部分确认 | `✅`（`form`） | `❓` | `❓` | `❓` | `✅` | `❌` | `✅` | `❌` |
| MCP `stdio` | `✅` | `✅` | `✅`（`mcp.json` / 扩展） | `✅` | `✅` | `✅`（实测透传 `env`） | `✅` | `❓` | `✅` | `❓` | `✅` | `✅` | `✅` | `✅` |
| MCP `HTTP` | `✅`（`--mcp-config` + 运行期） | `✅`（`config.toml` + reload） | `🧩` `pi.registerMcpServer` | `✅` | `✅` | `✅`（实时握手通过） | `✅` | `❓` | `❓` | `❌`（CLI 有 `--url`） | `❓` | `✅` | `✅` | `✅` |
| MCP `SSE` | `❓` | `❓` | `❓` | `✅` | `❌` | `⚠️` 未宣告（走 POST） | `❌` | `❓` | `❓` | `❓` | `❓` | `✅` | `✅` | `✅` |
| MCP over ACP | — | — | — | `✅`（`acp: true`） | `✅`（`acp: true`） | `❌` | `❌` | `❓` | `❓` | `❌` | `❓` | `❓` | `❓` | `❓` |
| **E. 输入、观测与计费** |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| 多模态（图 / 音 / 嵌入） | `✅`（图） | `✅`（图） | `✅`（图） | `✅`（图） | `✅`（图） | `✅`（图/音/嵌入） | `✅`（图） | `❓` | `❓` | `❓` | `❓` | `✅`（图/音） | `✅`（图） | `✅`（图/音） |
| `context_usage` 占用 | `✅`（`get_context_usage`） | `✅` | `✅`（`get_session_stats`） | `✅` | `✅` | `✅`（`usage_update`） | `❌` | `❓` | `❓` | `❓` | `✅` | `❌` | `✅` | `✅` |
| `turn_usage` 计费 | `✅` 分段累加+`modelUsage` delta | `✅` 线程累计差分 | `✅` 互斥+含 `cost` | `✅` | `✅` | `⚠️` 待实发核对 `turnUsage` | `❌` | `❓` | `❓` | `❓` | `✅` | `❌` | `✅` | `✅` |
| 订阅额度窗（5h/7d） | `✅`（`rate_limit_event`） | `✅`（`account/rateLimits/read`） | `❌` | `❌` | `❌` | `❌`（旁路 `/usage`） | `❌` | `❌` | `❌` | `❌` | `❌` | `❌` | `❌` | `❌` |
| **F. 鉴权、隔离与沙箱** |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| 鉴权流程 | OAuth / API Key | DeviceCode / API Key | OAuth / API Key | `terminal` | `agent` | `oauth-personal` / `terminal-login` 等 | `terminal` | `agent` | `terminal` | `terminal` | `agent` | `agent` | `terminal` | `agent` |
| 无头 / SSH 登录 | `claude setup-token` / API Key | `chatgptDeviceCode` | `pi auth login --no-browser` | 同左 CLI | 同左 CLI | `agy login --no-browser` | `❓` | `❓` | `❓` | `❓` | `❓` | `❓` | `❓` | `❓` |
| 多 Profile 隔离 | `CLAUDE_CONFIG_DIR`（禁 `realpath`）/ `--bare` | `CODEX_HOME` + `file` 存储 | `--agent-dir` + `--session-dir` | 同左 CLI | 同左 CLI | `--gemini-dir` + 文件存储 | `❓` | `❓` | `❓` | `❓` | `❓` | `❓` | `❓` | `❓` |
| 沙箱下连本机 HTTP MCP | `❓` 待实测 | `✅` 实测 20ms `ready` | `❓` | `❓` | `❓` | `❓` 待实测 | `❓` 待实测 | `❓` | `❓` | `❌` | `❓` | `❓` | `❓` | `❓` |

### 2.2 全量 46 款官方 ACP Registry HTTP MCP 声明实测（2026-12-18）

- **探测范围与方法**：拉取官方 CDN `registry.json` 全部 **46 个 Agent**，在 macOS arm64、`/tmp` 临时隔离目录中仅发送零 Token 的 `initialize` 握手，按 `initialize.agentCapabilities.mcpCapabilities.http !== true` 判定是否需走 `stdio → HTTP` 桥接。
- **初始化结果**：**44/46 初始化成功**；2 个上游 `uvx` 包装启动报错（`fast-agent` 缺 `fast_agent_acp`、`minion-code` 缺 `acp.text_block`）。
- **声明 `http: true`（34/44，77%）**：绝大多数主流 ACP Agent 声明支持 Streamable HTTP MCP；其中 `claude-acp` 与 `codex-acp` 额外声明 `mcpCapabilities.acp: true`（MCP over ACP）。
- **未声明 HTTP MCP（10/44，23%）**：明确声明 `http: false` 的 5 个（`corust-agent`、`deepagents`、`harn`、`kiro`、`pi-acp`）与字段缺失/空的 5 个（`cline`、`cortex-code`、`crow-cli`、`dirac`、`poolside`）。该实测直接验证了内置轻量 `stdio → HTTP` 桥接器（`maltord mcp-bridge`）覆盖长尾生态的必要性（注：本次为声明级探测，不含登录后真实握手；其中 `kiro` CLI 自身另有 `--url` 配置路径）。

---

## 3. 分：逐个 CLI 档案

### 3.1 Claude Code（原生 `stream-json` / `claude-agent-acp`）

1. **入口与定位**：Tier 1。Maltor 主力路线走**原生 `stream-json`**（CLI `2.1.322`，协议层仅约 600–900 行，2–3 人周，ROI 最高）；`claude-agent-acp`（`0.117.1`）仅作 ACP 基准与生态对照（本机未安装该适配器）。
2. **协议与方言细节**：
   - 原生启动：`claude -p --output-format stream-json --input-format stream-json --verbose --include-partial-messages`；双向 NDJSON `control_request`/`control_response`（SDK 仅薄壳，可零依赖直连）。
   - `initialize` 可选（首条 `user` 默认初始化）；推送 `system/init`（含 `tools`/`skills`/`slash_commands`/`capabilities`）。
   - 半途 `steer`：向 `stdin` 写 `{"type":"user","priority":"now|next|later"}`（在工具边界折入，会切分 turn segment）。
   - 分叉/回滚：`--resume <id> --fork-session` / `--resume-session-at <msgId>`（需配 `--resume-drops-turn` 校验）。
   - 上下文压缩：发 `text: "/compact"` 的 `user` 消息（独立 turn，大 session 可耗时数分钟）+ `get_context_usage`。
   - `claude-agent-acp` 适配器在 ACP v2 Preview 下支持通过 `CLAUDE_AGENT_ACP_EXPERIMENTAL_V2` / `protocolVersion: 2` 路由，并声明 `mcpCapabilities.acp: true`。
3. **Token / 额度 / 上下文口径**：`result.usage` 仅报主循环单段（steer 分段需累加）；`result.modelUsage` 为**进程级累计**（需做 delta，`--resume` 清零）；原生推送 `rate_limit_event`（5h / 7d 利用率 & `resetsAt`）+ `get_usage`。
4. **关键陷阱与 Workaround**：
   - `--permission-prompt-tool=stdio` 与 SDK `canUseTool` 互斥；原生子代理权限不走宿主回调。
   - 忽略未知 `system/*` 子类型，严格基于 `system/init` 中的 `claude_code_version` 与 `capabilities` 做特性门控。
   - 存在 `managed-mcp.json` 时禁用 `--strict-mcp-config`。
5. **鉴权、多 Profile 与沙箱实态**：
   - 必须使用 `CLAUDE_CONFIG_DIR`（**禁改 `HOME`**，且 spawn 保留未 `realpath` 的字面路径防断 macOS Keychain；绝不拷 `.credentials.json`）；`--bare` 跳过 OAuth/Keychain 走纯 API Key 隔离。
   - 无头登录：`claude setup-token` + `CLAUDE_CODE_OAUTH_TOKEN` 或 `ANTHROPIC_API_KEY`。
   - 运行期 MCP：启动 `--mcp-config` + `mcp_set_servers`/`mcp_status`/`mcp_reconnect`。
6. **待实发验证项**：严格网络沙箱模式下连接 `127.0.0.1:<port>/mcp` 连通性（见 [§5](#5-仍需实发-prompt-轮次验证的遗留项)）。

### 3.2 OpenAI Codex（原生 `app-server` / `codex-acp`）

1. **入口与定位**：Tier 1。Maltor 主力路线走**原生 `codex app-server`**（CLI `0.177.4`，`generate-ts --experimental` 可直接导出 104 个 TS 类型；精简消费核心 22 条通知 + 10 个请求约 3–4 周）；`codex-acp`（`2.15.0`）仅作 ACP 基准对照（本机未安装该适配器）。
2. **协议与方言细节**：
   - 双向标准 JSON-RPC 2.0（`stdio://` / `unix://` / `ws://`）；**1 进程多路复用 N 个 Thread**（`initialize` + `initialized` 一次，`thread/start` 近 0ms 秒开）。
   - `initialize` 必带 `capabilities.experimentalApi: true`（否则 `collaborationMode/list` 报 `-32600`）；`model/list` 无需登录即可调用。
   - 半途 `steer`：`turn/steer`（需校验 `expectedTurnId`；忽略 `settings`/`additionalContext`；靠 `clientUserMessageId` 对账）。
   - 分叉/回滚：**`thread/revert {threadId, beforeTurnId}`**（不是 `thread/rollback`）+ `thread/fork {beforeTurnId}`。
   - 主动压缩：原生 RPC `thread/compact/start`。
   - 权限审批：10 个服务端请求（`commandExecution`/`fileChange`/`permissions` 等）+ `approvalPolicy` / `approvalsReviewer` / `sandboxPolicy` 三轴。
   - `codex-acp` 支持双栈按连接协商 v1/v2 并声明 `mcpCapabilities.acp: true`。
3. **Token / 额度 / 上下文口径**：`thread/tokenUsage/updated` 仅报 `last`/`total` **线程累计**（需差分 + 回退检测）；`cachedInputTokens` **包含在** `inputTokens` 内；`account/rateLimits/read` 返回 5h / 周额度快照。
4. **关键陷阱与 Workaround**：
   - 启动设 `CODEX_INTERNAL_ORIGINATOR_OVERRIDE` 防污染共享 `models_cache`。
   - 除 `full-access` 外 `thread/resume` 一律先以 `sandbox: "read-only"` 加载，到 `turn/start` 再下发 `sandboxPolicy`。
   - `full-access` 禁用 `approval_policy: "never"`（会吞掉 MCP/浏览器 elicitation），改用 `granular` 并保留 `mcp_elicitations: true`。
   - `turn/interrupt` 不保证清理 unified exec 启动的子命令，需进程组兜底。
   - `config.toml` 显式 `[analytics] enabled = false`。
   - `thread/revert` 需翻页 `thread/turns/list` 找 `beforeTurnId`，且响应 `turns` 恒空需重新水合。
5. **鉴权、多 Profile 与沙箱实态**：
   - `CODEX_HOME` 强制 `cli_auth_credentials_store="file"` 隔离于 `auth.json`（选 `keyring` 会跨 Profile 污染 Keychain）；可用 shadow-home 软链共享目录 + 私有 `auth.json`。
   - SSH 登录：`account/login/start {type:"chatgptDeviceCode"}` 或 `apiKey`。
   - **本地 HTTP MCP 实测定论**：`codex sandbox -P :workspace` 确实经 macOS Seatbelt `network-outbound` 拦截模型 Shell 的 `curl http://127.0.0.1:...`，但 Codex 宿主 Rust 进程连 `[mcp_servers.maltor] url = "http://127.0.0.1:<port>/mcp"` 完全不受阻断（20ms `ready`，完成 `initialize` + `tools/list`），支持 `config/mcpServer/reload`。
6. **待实发验证项**：真实 `thread/revert` 多页分页与重新水合竞态。

### 3.3 Pi（原生 `--mode rpc`）

1. **入口与定位**：Tier 1。**仅支持原生 `pi --mode rpc`**（`1.10.0`，MVP 1.5–3 周，完整版含回滚/扩展审批/MCP 5–9 周）。
   - _排除说明_：社区适配器 `pi-acp`（实测 `0.0.36`）在 `session/new` 报错且宣告 `http: false`，已从总表剔除。
2. **协议与方言细节**：
   - 严格 LF JSONL（**非 JSON-RPC**，自定义 `{id?, type}`；**严禁 Node `readline`**）；1 会话 1 进程（同进程可 `switch_session`）。
   - 无 `initialize`，启动直发 `get_state` / `get_available_models` / `get_commands`。
   - 半途 `steer` 与队列：独立 `steer` 与 `follow_up` 命令 + `queue_update` 推送。
   - 分叉/回滚：无顶层 `navigate_tree` RPC，需遍历 `get_entries`（`leafId->parentId`）+ `fork {entryId}` + `switch_session`。
   - 主动压缩：`compact` + `set_auto_compaction` + `compaction_start`/`end`。
   - 审批与 MCP：无内置逐次审批；启动注入单份 `--extension` 同时承担 `tool_call` → `ctx.ui.confirm`（`extension_ui_request`/`response`）、`pi.registerMcpServer`（Pi 0.99+）与 `before_agent_start`。
3. **Token / 额度 / 上下文口径**：`message_end.message.usage` 中 `input`/`cacheRead`/`cacheWrite` **互斥**，`reasoning` **含于** `output`，带精确 `cost`；同 turn 多条需累加。无大厂订阅窗；`get_session_stats.contextUsage` 报窗口占用。
4. **关键陷阱与 Workaround**：
   - **40 小时挂死源码实证根因（`earendil-works/pi` @ `12e384ec`）**：`bash.ts:23-44,162-172` 中 `timeout` 无默认值；`rpc-types.ts:54-56` / `rpc-mode.ts:579-600` 无 `timeout` 字段；`rpc-mode.ts:409-434` / `rpc-client.ts:556-605` 的 30s 超时仅覆盖预检、服务端无 turn 截止时间；`sdk.ts:340-350` 中 `httpIdleTimeoutMs: 0` 会映射为 `2147483647ms`（**24.8 天**）。
   - 真正结束信号：必须等 `agent_settled` 而非 `agent_end`；对 `disposition: "handled"` 命令型 prompt 需结合 `get_state` 确认空闲。
   - 中止与关停顺序：先 `clear_queue` 再 `abort`；优雅退出仅关 `stdin`（EOF）；手动压缩中 `abort` 不可靠，Stop 必要时直接杀进程。
   - v1.10.0 无模型时 `get_state.model` 返回 `{ id: "unknown", ... }` 占位；内置参数必须拆为两个 argv（禁用 `--opt=value`）。
5. **鉴权、多 Profile 与沙箱实态**：`--agent-dir` / `PI_CODING_AGENT_DIR` + `--session-dir` 彻底隔离；短命探针必加 `--offline`（防后台刷目录触发 OAuth token 轮换竞态）与 `--no-approve`（防 trust 弹窗提前退出）；无头登录 `pi auth login <provider> --no-browser`。
6. **待实发验证项**：高并发负载下 `pi.registerMcpServer` 稳定性与 `extension_ui_request` 延迟。

### 3.4 Google Antigravity（`agy acp`）

1. **入口与定位**：Tier 1，原生自带 ACP Server（本机实测 `/Users/changjunjie/.local/bin/agy`，2026-12-26 复核版本 **`1.6.4`**，Mach-O arm64；会话延迟基线来自 `1.5.32` 实测）。**注意别名偏移**：官方 Registry 登记为 `antigravity`，本机为 `agy`，探测需支持有序别名表 `["agy", "antigravity"]`。
   - **其他第一方入口定位（均不适合替代 `agy acp` 作为编排器主通道）**：
     - `agy --input-format stream-json --output-format stream-json`：无头多轮批处理管道（详见下方对比表），**不是**类似 Claude 的双向交互控制协议；
     - `agy server` / `--hub`（及 `--server` / `--no-server`）：共享本地 CLI server 与本地 Web UI，未公开面向第三方多语言编排器的稳定 RPC 契约；
     - `google-antigravity` Python SDK：自带编译 runtime binary，面向 Python 脚本/API Key 管道，不适合作为复用本机 `agy` 登录态的宿主主协议。
2. **协议与方言细节**：
   - `initialize` 耗时：基线 `1.5.32` 73–538ms（全新临时配置目录 300–450ms）；`1.6.4` 隔离目录实测 **282ms**；发送 `protocolVersion: 2` 时**仍干净降级为 `1`**，同时返回 camelCase 与 snake_case 双字段（`loadSession`/`load_session`、`sessionCapabilities`/`session_capabilities`、`mcpCapabilities`/`mcp_capabilities`）。
   - **默认多路复用**：首个 `session/new` 冷启 3.75–4.3s，同进程热开第二会话 **~16ms**；**隔离模式** `--process-per-session` 约 3.4–3.9s / 会话（`1.6.1` 修复 front router 作为 PID 1 时 worker 提前退出的问题）。
   - 返回 `models`（`1.5.32` 基线 20 个）、`modes`（`default` / `accept-edits` / `auto` / `plan`）、`configOptions`（`model`/`thought_level`/`mode`）、`_meta.antigravity.tier`，异步推 `available_commands_update`（15 条，含零 turn 的 `/usage`）与 `usage_update`（`used: 0, size: 1048576`）。
   - `session/load`（同进程 ~14ms / 跨重启 ~21ms）、`session/resume`（~6–11ms）、`session/fork`（支持按某条 agent 消息分叉；旧名 `unstable_forkSession` 报 `-32601`）、`session/set_mode`/`set_config_option`/`set_model`/`close`（幂等）、`additionalDirectories` 全通。
   - **错误码与会话边界**（官方 `acp.md`）：未知 session ID 或非 CLI 会话（Antigravity App / IDE 会话）调用 `load`/`fork`/`prompt`/`set_*` 返回 `-32002`（`Session not found: <id>`）。`session/list` 方法可用，零步会话返回 `{"sessions":[]}`；`1.5.32` 起支持可选 `cwd` 过滤（非法/非绝对路径报 `-32602`）并修复 `file://` URI 解码；`1.6.1` 修复跨 `cwd` `load`/`resume` 后 Shell 命令仍在原目录执行的问题。
   - **`agentCapabilities._meta.antigravity`**：`1.6.4` `initialize` 响应实测返回 `{"tier": true, "systemPrompt": {"append": true}, "autoReview": true, "turnUsage": true}`（此前基线文档提及的 `eagerMcpServers` / `forceAllToolsEager` 未出现在 `1.6.4` `initialize` 响应中，若使用需在 `session/new` 入参侧复核）。
   - **运行期语义（官方 `acp.md` 声明）**：
     - **Steering**：_"Sending a prompt while a turn runs steers that turn instead of starting a new one."_（即并发 `session/prompt` 直接原地 steer；仍待实发 prompt 抓包验证事件序）；
     - **Cancel**：终止打开的工具调用并放弃挂起权限请求；
     - **附件上限**：图片、音频、视频、PDF 与嵌入资源，单附件 20 MiB、单次 prompt 内联媒体总计 30 MiB。
   - **为何不走 `agy --input-format stream-json`（与 Claude `stream-json` 及 `agy acp` 对照）**：

     | 维度 | `agy --input-format stream-json`（`1.6.4` 官方 `headless.md`） | `agy acp` |
     | --- | --- | --- |
     | 双向控制协议 | ❌ 明确拒绝 `control_request` / `control_response`（`ERROR`、`exit 2` 终止会话） | ✅ 标准 ACP JSON-RPC 双向请求 |
     | 工具逐次审批 | ❌ 无回调；未提前写 `settings.json` `permissions.allow` 的请求 **soft-deny**（继续跑完、`exit 0`、仅打 `stderr`），或需 `--dangerously-skip-permissions` | ✅ 完整权限审批（pause turn 等 Allow/Deny） |
     | 输入块类型 | 仅 `{"event":"user","message":{"content": ...}}`，且 block **只支持 `text`**（其他类型 `ERROR`、`exit 1`） | ✅ 图/音/视频/PDF/嵌入资源 |
     | 半途 `steer` | ❌ 文档要求等当前 turn 的 `result` 后再发下一条 | ✅ 文档明确并发 `session/prompt` 原地 `steer` |
     | 取消（`cancel`） | ⚠️ 仅 `SIGINT`（返回 `INTERRUPTED`） | ✅ 协议取消 |
     | 斜杠命令 | `/model` / `/usage` 等 CLI 自答命令直接 `ERROR`、`exit 2`（需另起 `agy -p /model` 或 `agy usage --json`） | ✅ 原生菜单，`/usage` 零 turn |
     | 交互与扩展 | ❌ 无 `elicitation`、无 inline diff 流、无会话级动态 MCP 注入 | ✅ `elicitation`、inline diff、会话级 `stdio` + Streamable HTTP MCP |
     | 输出/用量范围 | 单进程多轮 `init` 仅发一次；`result.response` 为**单轮**，`num_turns`/`duration_seconds`/`usage` 为**会话累计** | ✅ `usage_update` + `/usage` |

     _(注：`1.6.0` 起无头 `-p` / `stream-json` 会话默认不出现在 Remote Control 列表与搜索中，直至交互恢复；`1.6.1` 起 `--output-format stream-json` 中 `read_file` 输出默认去掉 `<line>:` 行号前缀。)_
3. **Token / 额度 / 上下文口径**：
   - ACP 推 `usage_update` + `_meta.antigravity.turnUsage`（非零计费结构待实发 prompt 验证）；
   - `1.5.31` 起 ACP 新增 `/usage`（通过 `available_commands_update` 宣告），零模型 turn 返回实时上下文占用、累计 token（含 resume/fork 历史）与刷新后的账号额度；
   - CLI `agy usage --output-format json|stream-json` 可作为旁路额度探测入口；**实测未登录时返回纯文本错误（`Error: Please sign in to view account usage...`）而非 JSON 信封**，调用方必须容错非 JSON 输出。
4. **关键陷阱与 Workaround**：
   - **`terminal-login` 能力门控（重要纠错）**：`1.6.4` 零 Token 实测确认，`initialize.params.clientCapabilities.auth.terminal: true` **才会**返回 `{"id":"terminal-login","type":"terminal","args":["--login"]}`；未声明该能力时仅返回 `oauth-personal`、`gemini-api-key`、`agent-platform`（此前 `1.5.32` 记为「无 `terminal-login` id」系探针未声明 `auth.terminal: true` 所致）。
   - `--gemini-dir` **必须传绝对路径**；`--app-data-dir` **必须传相对路径**（绝对路径报 `-32603`）。
   - `type: "sse"` 陷阱：`mcpCapabilities` 仅宣告 `{"http": true}`（无 `sse` 与 `acp`），传入 `sse` 会走 Streamable HTTP POST 别名，不会发起传统 SSE `GET /endpoint`。
   - `elicitation` 部分确认：二进制含 ACP `elicitation/create` 且内置 MCP 客户端宣告 `elicitation: { form, url }`，但启动期收到的 MCP elicitation 被自动回 `cancel`、未转发到 ACP（`1.6.2` 修复了批准 MCP elicitation 后 `unexpected end of JSON input` 的故障）。
   - **未认证 `stream-json` 阻塞实测**：隔离目录设 `AGY_CLI_FORCE_FILE_TOKEN_STORAGE=1` 且未登录时，即使加 `--no-server`，`agy --input-format stream-json --output-format stream-json` 仍向 `stderr` 打印 Google OAuth URL 并阻塞等待（实测 8s 超时），不会像 `agy acp` 那样立即返回 JSON-RPC `-32000 Authentication required`。
   - **`1.6.0–1.6.3` 关键修复备忘**：`AGY_CLI_DISABLE_AUTO_UPDATE` 现同时接受 `1` / `on` / `true`（`1.6.2` 前仅 `true`）；`1.6.1` 修复 macOS Keychain 并发 refresh 触发 `errSecDuplicateItem` / exit 45 误登出；`1.6.2` 调整为 `ask` 规则恒优先于 `allow`、修复 ADC token 过期、`agy acp` 通知在 `PreToolUse` rewrite 后显示真实改写参数，以及 `useG1Credits` 被忽略的问题。
5. **鉴权、多 Profile 与沙箱实态**：
   - `initialize` 返回 `auth: { logout: {} }` 与上述 3/4 个 `authMethods`；CLI 无头登录 `agy login --no-browser` 与 `agy acp --login`。
   - 禁改 `HOME`（会断 macOS Keychain 报 `-32000 Authentication required`）；隔离多账号/无头测试必须设 `AGY_CLI_FORCE_FILE_TOKEN_STORAGE=1` 与 `AGY_CLI_DISABLE_AUTO_UPDATE=1`。
   - Streamable HTTP MCP（`127.0.0.1:<port>/mcp`）在多路复用与 `--process-per-session` 下均实测握手通过（默认懒加载、透传 `Authorization`/自定义头且与共享 OAuth store 隔离，关闭发 `DELETE /mcp`）；`stdio` MCP 透传 `env` 实测通过。
6. **待实发验证项**：非空 `session/list`、非零 `turnUsage` 口径、运行期 `elicitation/create`、`steer` 真实线协议事件序、已登录态下 `agy usage --output-format json` 结构与 `stream-json` 负例返回码、严格沙箱下本机 HTTP MCP（见 [§5](#5-仍需实发-prompt-轮次验证的遗留项)）。

### 3.5 OpenCode（`opencode acp`）

1. **入口与定位**：Tier 1，原生自带 ACP Server（`2.5.1`；本机未安装，以下 `opencode serve` 信息来自第一方官方文档核对）。
   - **第一方原生服务入口（补充）**：OpenCode 除 `opencode acp` 外，还提供无头 HTTP 服务 **`opencode serve`**（默认监听 `127.0.0.1:4096`，暴露 OpenAPI 3.1 规范文档于 `/doc`、支持 `--port`/`--hostname`/`--cors`、`OPENCODE_SERVER_PASSWORD` Basic Auth 与 SSE 事件流如 `/global/event`，以及官方 `@opencode/sdk` 客户端）。若后续需弥补 `opencode acp` 缺少 `usage_update`、`systemPrompt` 与标准 `steer` 的能力短板，可单独评估 `opencode serve` 原生接口。
2. **协议与方言细节**：ACP v1 稳定握手；支持 `loadSession`、`session/list`、`session/resume`、`session/fork`、`elicitation`（`form`）；社区围绕 `opencode acp` 推动预标准 `_session/steering`（返回 `injected` / `promptRequired`），但默认标准 ACP v1 路径仍是排队等 turn 结束。
3. **Token / 额度 / 上下文口径**：`opencode acp` 下 `usage_update` ❌，无订阅额度窗。
4. **关键陷阱**：`opencode acp` 不支持 `systemPrompt`；注意社区文档中的「OpenCode v2」指其自身大版本，不等同于 ACP `protocolVersion: 2`。
5. **鉴权 / 隔离 / MCP**：`terminal` 鉴权；`stdio` / `HTTP` MCP ✅，`SSE` ❌。
6. **待实发验证项**：严格沙箱下连 `127.0.0.1:<port>/mcp`、`_session/steering` 实际版本支持情况，以及 `opencode serve` 本机实测探测（OpenAPI schema、SSE 事件格式、取消/审批与用量口径）。

### 3.6 Cursor（`cursor-agent acp`）

1. **入口与定位**：Tier 2，闭源，原生自带 ACP Server（本机实测 `2026.12.10` / Grok `2.0.9`）。
2. **协议与方言细节**：ACP v1 稳定握手，但冷启动 `initialize` 耗时 **2,105ms**（需有限暖进程池避免逐轮冷启）。将 `availableCommands`（含 `/compact`）与 `modelState.availableModels` 直接放在 `initialize._meta` 中。
3. **Token / 额度 / 上下文口径**：`usage_update` ❓（待实测）。
4. **关键陷阱**：宿主必须同时消费 `initialize._meta`、`session/new.configOptions` 与异步 `available_commands_update` 三类来源；不支持 `session/resume` 与 `session/fork`。
5. **鉴权 / 隔离 / MCP**：`agent` 鉴权；`stdio`/`HTTP`/`SSE` MCP 与 `elicitation`/多模态均为 ❓（闭源未覆盖）。
6. **待实发验证项**：MCP 全项、`systemPrompt`、`usage_update`、`elicitation`、多模态。

### 3.7 GitHub Copilot（`@github/copilot --acp`）

- **入口与版本**：Tier 2，`1.0.125`（闭源）。
- **已核实能力**：ACP v1 握手 ✅、`loadSession` ✅、`session/list` ✅、`MCP stdio` ✅、`terminal` 鉴权；`session/resume` ❌、`session/fork` ❌。
- **待实测**：`MCP HTTP/SSE`、`systemPrompt`、`usage_update`、多模态、`elicitation`。

### 3.8 Kiro（`kiro-cli acp`）

- **入口与版本**：Tier 2，`3.10.2`（闭源）。
- **已核实能力**：ACP v1 握手 ✅、`terminal` 鉴权；`loadSession` ❌、`session/list` ❌、`session/resume` ❌、`session/fork` ❌、ACP `MCP HTTP: false`（注：CLI 自身另有 `--url` 配置路径）。
- **待实测**：`MCP stdio/SSE`、`systemPrompt`、`usage_update`、多模态、`elicitation`。

### 3.9 Goose（`goose acp`）

- **入口与版本**：Tier 2，`1.63.0`。
- **已核实能力**：ACP v1 握手 ✅、`loadSession` ✅、`session/list` ✅、`MCP stdio` ✅、`usage_update` ✅、`elicitation` ✅、`agent` 鉴权；`systemPrompt` ❌、`session/resume` ❌、`session/fork` ❌。
- **待实测**：`MCP HTTP/SSE`、多模态。

### 3.10 Qwen Code（`@qwen-code/qwen-code --acp`）

- **入口与版本**：Tier 2，`0.30.0`。
- **已核实能力**：ACP v1 握手 ✅、`MCP stdio/HTTP/SSE` ✅、`systemPrompt` ✅、`loadSession` ✅、`session/list` ✅、`session/resume` ✅、多模态（图+音）✅、`agent` 鉴权；`session/fork` ❌、`usage_update` ❌、`elicitation` ❌。

### 3.11 Kimi Code（`@moonshot-ai/kimi-code acp`）

- **入口与版本**：Tier 2，`2.10.0`。
- **已核实能力**：ACP v1 握手 ✅、`MCP stdio/HTTP/SSE` ✅、`loadSession` ✅、`session/list` ✅、`session/resume` ✅、`session/fork` ✅、`usage_update` ✅、多模态（图）✅、`elicitation` ✅、`terminal` 鉴权；`systemPrompt` ❌。

### 3.12 旧版 Gemini CLI（`gemini --acp`）

- **入口与版本**：Tier 2（遗留），`0.73.0`。
- **已核实能力**：ACP v1 握手 ✅、`MCP stdio/HTTP/SSE` ✅、`loadSession` ✅、`usage_update` ✅、多模态（图+音）✅、`agent` 鉴权；`systemPrompt` ❌、`session/list` ❌、`session/resume` ❌、`session/fork` ❌、`elicitation` ❌。

---

## 4. 跨驱动共性实证陷阱与本机环境坑位

1. **Electron 宿主环境污染**：拉起任何 CLI 子进程前必须删除 `ELECTRON_RUN_AS_NODE`（否则子 Node 工具以 Electron 启动）与父级会话变量（`CLAUDE_*` 等），并合并注入 `NO_PROXY=127.0.0.1,localhost,::1,.ts.net` 防系统代理劫持本地 MCP（严禁写 CIDR）。
2. **禁止使用 Node.js `readline` 分帧**：`readline` 会把合法 JSON 字符串中的 Unicode 行分隔符 `U+2028` / `U+2029` 切碎；必须使用纯 UTF-8 字节按 `0x0A` 切分（去可选 `\r`）加单行硬字节上限的帧解析器。
3. **`~` 展开与 Keychain 字面路径矛盾**：禁用 `shell: true` 时必须手工展开 `~`，但传给 `claude` 的 `CLAUDE_CONFIG_DIR` 不可用 `realpath` 改写用户软链路径（否则 macOS Keychain 索引失配）。
4. **`~/.nub/shims/npm` 退出码 1 陷阱与缺失适配器**：探测机上 `which npm` 返回 `0`（指向 `~/.nub/shims/npm`），但执行 `npm --version` 返回 `1`（shim 拦截直调）；同时原生 `claude 2.1.322` 与 `codex 0.177.4` 在位而 `claude-agent-acp` / `codex-acp` 未安装。包管理器探测必须实际运行 `--version` 校验退出码 `0`（不可仅信 `which`）。
5. **进程多路复用策略实态**：Codex `app-server` 是一等 1 进程 N 线程；`agy acp` 默认多路复用（热开 16ms）也支持 `--process-per-session`（3.4–3.9s 强隔离）；Pi 与 Claude Code 为 1 会话 1 进程；长尾通用 ACP 适配器质量参差，默认应按 1 会话 1 进程隔离防队头阻塞与崩溃扩散。

---

## 5. 仍需实发 Prompt 轮次验证的遗留项

以下项目因本轮严格执行零 Token 只读探针或受限于操作系统环境，**尚未完成实机闭环验证**：

- [ ] **`agy` 非空 `session/list` 输出结构**：需实际发送至少 1 轮非空 prompt 后，验证 `session/list` 返回字段、排序与分页行为。
- [ ] **`agy` 非零 `_meta.antigravity.turnUsage` 计费结构**：需在真实模型推理轮次后校验输入/缓存/输出/思考 token 口径与 `usage_update` 的关系。
- [ ] **`agy` 实时 `elicitation/create` 触发链路**：验证工具执行期间触发 MCP/ACP elicitation 时宿主是否能收到标准 `elicitation/create` 回调而非自动 `cancel`。
- [ ] **`agy` 运行期 `steer` 真实线协议抓包**：官方 `acp.md` 已明确运行中再发 `session/prompt` 即原地 `steer`；需实发一轮长任务 + 并发 `session/prompt` 验证实际事件序与中断边界。
- [ ] **已登录态 `agy 1.6.4` `usage --output-format json` 与 `stream-json` 负例核对**：采集 `agy usage --output-format json` 的真实字段结构（不含个人敏感值），并验证已登录态下 `agy --input-format stream-json` 对 `control_request`、`/model` 与未知 `event` 的真实返回 JSON 与退出码（本次隔离未登录环境因阻塞等待 OAuth URL 未能覆盖）。
- [ ] **Windows 原生进程树清理与 ConPTY**：在 Windows 真机验证 Job Object（`KILL_ON_JOB_CLOSE`）/`taskkill` 清理孙进程树、`.cmd` 参数转义与 ConPTY 终端稳定性。
- [ ] **非 Codex 引擎严格沙箱下本机 HTTP MCP 验证**：实机验证 Claude Code、`agy`、OpenCode 在各自严格网络沙箱模式下连接 `127.0.0.1:<port>/mcp` 是否与 Codex 一样畅通无阻。
- [ ] **真实 Codex `thread/revert` 多页分页与状态水合竞态**、**Pi 高并发扩展 MCP 与审批延迟**。
