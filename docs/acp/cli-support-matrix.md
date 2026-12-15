# ACP CLI Support Matrix

**Probed date**: 2026-12-14

## Provenance

- **Primary baseline**: `agentclientprotocol/registry/.protocol-matrix/latest.json` (43 agents live-probed on `2026-12-14T22:45:24Z`; 42 succeeded `initialize`, and all 42 negotiated `protocolVersion: 1` on the default v1 probe).
- **Secondary verification**: Direct inspection of open-source adapter/CLI source code:
  - `@agentclientprotocol/claude-agent-acp@0.117.1`
  - `@agentclientprotocol/codex-acp@2.15.0`
  - `google-gemini/gemini-cli@0.73.0`
  - `anomalyco/opencode` (dev / `2.5.1`)
  - `MoonshotAI/kimi-code@2.10.0`
  - `QwenLM/qwen-code@0.30.0`
  - `block/goose@1.63.0`
  - `pi-acp@0.0.36`
- **Closed-source CLIs** (`cursor`, `github-copilot-cli`, `kiro`): Only registry probe output is verified. Cells not exposed by the registry probe are marked `Unverified (probe locally)`.

## Feature Matrix

| Feature / Capability | Claude Code (`claude-acp`) | Codex CLI (`codex-acp`) | Gemini CLI (`gemini`) | OpenCode (`opencode`) | GitHub Copilot (`copilot-cli`) | Cursor (`cursor`) | Kiro CLI (`kiro`) | Goose (`goose`) | Qwen Code (`qwen-code`) | Kimi Code (`kimi-code`) | Pi (`pi-acp`) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **Integration** | Official adapter (`@agentclientprotocol/claude-agent-acp`, npx/bin) | Official adapter (`@agentclientprotocol/codex-acp`, npx) | Native (`gemini --acp`, npx) | Native (`opencode acp`, bin) | Native (`@github/copilot --acp`, npx) | Native (`cursor-agent acp`, bin) | Native (`kiro-cli acp`, bin) | Native (`goose acp`, bin) | Native (`@qwen-code/qwen-code --acp`, npx) | Native (`@moonshot-ai/kimi-code acp`, npx) | Community adapter (`pi-acp`, npx) |
| **Probed Version** | `0.117.1` | `2.15.0` | `0.73.0` | `2.5.1` | `1.0.125` (registry `1.0.126`) | `2026.12.10` | `3.10.2` | `1.63.0` | `0.30.0` | `2.10.0` | `0.0.36` |
| **ACP v1 (Stable)** | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes |
| **ACP v2 Preview** | Yes (dual v1+v2 in adapter) | Yes (dual v1+v2 in adapter) | No (v1 only) | No (v1 in dev source; v2 tracked) | Unverified (probe locally) | Unverified (probe locally) | Unverified (probe locally) | No (v1 only) | No (v1 only) | No (v1 only) | No (SDK 0.26, v1 only) |
| **Auth Methods** | `terminal` | `agent` | `agent` | `terminal` | `terminal` | `agent` | `terminal` | `agent` | `agent` | `terminal` | `terminal` |
| **MCP (`stdio`)** | Yes | Yes | Yes | Yes | Yes | Unverified (probe locally) | Unverified (probe locally) | Yes | Yes | Yes | Yes |
| **MCP (`Streamable HTTP`)** | Yes | Yes | Yes | Yes | Unverified (probe locally) | Unverified (probe locally) | Unverified (probe locally) | Unverified (probe locally) | Yes | Yes | No (`http: false`) |
| **MCP (`SSE`)** | Yes | No (`sse: false`) | Yes | No (`sse: false`) | Unverified (probe locally) | Unverified (probe locally) | Unverified (probe locally) | Unverified (probe locally) | Yes | Yes | No (`sse: false`) |
| **`systemPrompt` injection** | Yes | Yes | No | No | Unverified (probe locally) | Unverified (probe locally) | Unverified (probe locally) | No | Yes | No | No |
| **`loadSession` (`session/load`)** | Yes | Yes | Yes | Yes | Yes | Yes | No | Yes | Yes | Yes | Yes |
| **`session/list`** | Yes | Yes | No | Yes | Yes | Yes | No | Yes | Yes | Yes | Yes |
| **`session/resume`** | Yes | Yes | No | Yes | No | No | No | No | Yes | Yes | No |
| **`session/fork`** | Yes | Yes | No | Yes | No | No | No | No | No | Yes | No |
| **`session/set_model` (v1 legacy)** | No (use `configOptions`) | Yes | Partial (`invalid_params` on probe) | No (use `configOptions`) | Yes | Partial (`invalid_params` on probe) | Auth-gated on probe | No | Partial (`invalid_params` on probe) | Partial (`invalid_params` on probe) | No |
| **`usage_update` telemetry** | Yes | Yes | Yes | No (not in `prompt.rs`) | Unverified (probe locally) | Unverified (probe locally) | Unverified (probe locally) | Yes | No (not in `acpAgent.ts`) | Yes | Yes |
| **Image input (`promptCapabilities.image`)** | Yes | Yes | Yes (+audio) | Yes | Unverified (probe locally) | Unverified (probe locally) | Unverified (probe locally) | Unverified (probe locally) | Yes (+audio) | Yes | Yes |
| **`elicitation` (structured forms/questions)** | Yes | Yes | No | Yes (`form`) | Unverified (probe locally) | Unverified (probe locally) | Unverified (probe locally) | Yes | No | Yes | Unverified (probe locally) |

## Implications for Maltor

- **Capability-driven calls**: Read `initialize` capabilities at runtime and gate `session/list`, `session/resume`, `session/fork`, `session/set_model`, `configOptions`, and MCP transports on what the agent actually advertises.
- **Fallback when `systemPrompt` is absent**: When an agent does not advertise `systemPrompt`, prepend Maltor's system instructions to the first `session/prompt` turn.
- **Fallback when HTTP MCP is absent**: When an agent does not advertise Streamable HTTP MCP (for example `pi-acp`), mark HTTP MCP unsupported in driver capability checks or bridge through a local `stdio` MCP proxy if needed later.
- **Probe closed-source CLIs locally**: Run a local `initialize` + `session/new` probe against `cursor`, `copilot-cli`, and `kiro` before claiming support for unverified capabilities.
