# ACP CLI 支持矩阵

**探测日期**：2026-12-14

## 来源

- **主要基线**：`agentclientprotocol/registry/.protocol-matrix/latest.json`（43 个 agent 于 `2026-12-14T22:45:24Z` 实时探测；42 个成功完成 `initialize`，且这 42 个在默认 v1 探测中均协商为 `protocolVersion: 1`）。
- **二次验证**：直接检查开源适配器/CLI 源码：
  - `@agentclientprotocol/claude-agent-acp@0.117.1`
  - `@agentclientprotocol/codex-acp@2.15.0`
  - `google-gemini/gemini-cli@0.73.0`
  - `anomalyco/opencode`（dev / `2.5.1`）
  - `MoonshotAI/kimi-code@2.10.0`
  - `QwenLM/qwen-code@0.30.0`
  - `block/goose@1.63.0`
  - `pi-acp@0.0.36`
- **闭源 CLI**（`cursor`、`github-copilot-cli`、`kiro`）：只有注册表探测输出经过验证。注册表探测未暴露的单元标记为 `Unverified (probe locally)`。

## 功能矩阵

| 功能 / 能力 | Claude Code (`claude-acp`) | Codex CLI (`codex-acp`) | Gemini CLI (`gemini`) | OpenCode (`opencode`) | GitHub Copilot (`copilot-cli`) | Cursor (`cursor`) | Kiro CLI (`kiro`) | Goose (`goose`) | Qwen Code (`qwen-code`) | Kimi Code (`kimi-code`) | Pi (`pi-acp`) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **集成方式** | 官方适配器（`@agentclientprotocol/claude-agent-acp`，npx/bin） | 官方适配器（`@agentclientprotocol/codex-acp`，npx） | 原生（`gemini --acp`，npx） | 原生（`opencode acp`，bin） | 原生（`@github/copilot --acp`，npx） | 原生（`cursor-agent acp`，bin） | 原生（`kiro-cli acp`，bin） | 原生（`goose acp`，bin） | 原生（`@qwen-code/qwen-code --acp`，npx） | 原生（`@moonshot-ai/kimi-code acp`，npx） | 社区适配器（`pi-acp`，npx） |
| **探测版本** | `0.117.1` | `2.15.0` | `0.73.0` | `2.5.1` | `1.0.125`（注册表为 `1.0.126`） | `2026.12.10` | `3.10.2` | `1.63.0` | `0.30.0` | `2.10.0` | `0.0.36` |
| **ACP v1（稳定）** | 是 | 是 | 是 | 是 | 是 | 是 | 是 | 是 | 是 | 是 | 是 |
| **ACP v2 Preview** | 是（适配器内同时支持 v1+v2） | 是（适配器内同时支持 v1+v2） | 否（仅 v1） | 否（dev 源码为 v1；v2 已跟踪） | Unverified (probe locally) | Unverified (probe locally) | Unverified (probe locally) | 否（仅 v1） | 否（仅 v1） | 否（仅 v1） | 否（SDK 0.26，仅 v1） |
| **认证方式** | `terminal` | `agent` | `agent` | `terminal` | `terminal` | `agent` | `terminal` | `agent` | `agent` | `terminal` | `terminal` |
| **MCP（`stdio`）** | 是 | 是 | 是 | 是 | 是 | Unverified (probe locally) | Unverified (probe locally) | 是 | 是 | 是 | 是 |
| **MCP（`Streamable HTTP`）** | 是 | 是 | 是 | 是 | Unverified (probe locally) | Unverified (probe locally) | Unverified (probe locally) | Unverified (probe locally) | 是 | 是 | 否（`http: false`） |
| **MCP（`SSE`）** | 是 | 否（`sse: false`） | 是 | 否（`sse: false`） | Unverified (probe locally) | Unverified (probe locally) | Unverified (probe locally) | Unverified (probe locally) | 是 | 是 | 否（`sse: false`） |
| **`systemPrompt` 注入** | 是 | 是 | 否 | 否 | Unverified (probe locally) | Unverified (probe locally) | Unverified (probe locally) | 否 | 是 | 否 | 否 |
| **`loadSession`（`session/load`）** | 是 | 是 | 是 | 是 | 是 | 是 | 否 | 是 | 是 | 是 | 是 |
| **`session/list`** | 是 | 是 | 否 | 是 | 是 | 是 | 否 | 是 | 是 | 是 | 是 |
| **`session/resume`** | 是 | 是 | 否 | 是 | 否 | 否 | 否 | 否 | 是 | 是 | 否 |
| **`session/fork`** | 是 | 是 | 否 | 是 | 否 | 否 | 否 | 否 | 否 | 是 | 否 |
| **`session/set_model`（v1 遗留）** | 否（使用 `configOptions`） | 是 | 部分（探测时返回 `invalid_params`） | 否（使用 `configOptions`） | 是 | 部分（探测时返回 `invalid_params`） | 探测时受认证限制 | 否 | 部分（探测时返回 `invalid_params`） | 部分（探测时返回 `invalid_params`） | 否 |
| **`usage_update` 遥测** | 是 | 是 | 是 | 否（`prompt.rs` 中无） | Unverified (probe locally) | Unverified (probe locally) | Unverified (probe locally) | 是 | 否（`acpAgent.ts` 中无） | 是 | 是 |
| **图像输入（`promptCapabilities.image`）** | 是 | 是 | 是（+audio） | 是 | Unverified (probe locally) | Unverified (probe locally) | Unverified (probe locally) | Unverified (probe locally) | 是（+audio） | 是 | 是 |
| **`elicitation`（结构化表单/提问）** | 是 | 是 | 否 | 是（`form`） | Unverified (probe locally) | Unverified (probe locally) | Unverified (probe locally) | 是 | 否 | 是 | Unverified (probe locally) |

## 对 Maltor 的启示

- **能力驱动调用**：运行时读取 `initialize` 能力，并根据 agent 实际声明的内容来启用 `session/list`、`session/resume`、`session/fork`、`session/set_model`、`configOptions` 和 MCP 传输。
- **缺少 `systemPrompt` 时的回退**：当 agent 未声明 `systemPrompt` 时，将 Maltor 的系统指令前置到第一个 `session/prompt` 轮次中。
- **缺少 HTTP MCP 时的回退**：当 agent 未声明 Streamable HTTP MCP（例如 `pi-acp`）时，在 driver 能力检查中标记不支持 HTTP MCP，或以后需要时通过本地 `stdio` MCP 代理桥接。
- **在本地探测闭源 CLI**：在声称支持未验证能力之前，先对 `cursor`、`copilot-cli` 和 `kiro` 运行本地 `initialize` + `session/new` 探测。
