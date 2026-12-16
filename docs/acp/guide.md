# ACP Engineering Guide

## 1. What ACP Is (and Is Not)

ACP (Agent Client Protocol) is an open JSON-RPC 2.0 protocol created by Zed and JetBrains. It defines the wire contract between an editor or orchestrator (**Client**, here `maltord`) and a coding agent process (**Agent**, such as the Claude Code adapter, Codex adapter, Gemini CLI, or OpenCode).

ACP and MCP solve different layers of the stack:

| Protocol | Boundary | Responsibility |
| --- | --- | --- |
| **ACP** | Client (`maltord`) ↔ Agent CLI | Session lifecycle, authentication, prompts, streaming updates, permission approvals, cancellation |
| **MCP** | Agent CLI ↔ Tools / Data | Tool discovery and execution, resource reads |

Clients inject MCP servers into an ACP session by passing `mcpServers` in `session/new` (or `session/load` / `session/resume`).

---

## 2. Transport and Framing

The standard local transport is newline-delimited JSON-RPC 2.0 (NDJSON) over the spawned child process's `stdin` and `stdout`.

Rules for spawning an ACP agent locally:

- Spawn with `shell: false`. Shell startup scripts or MOTD banners corrupt `stdout` framing.
- Route `stderr` to diagnostic logs, never to the JSON-RPC parser.
- Never write non-JSON-RPC output to `stdout`.

HTTP and WebSocket remote transports exist in v2 / SDK experimental subpaths (`@agentclientprotocol/sdk/experimental/*`), while stdio NDJSON remains the baseline supported across all CLIs.

---

## 3. SDK Entrypoints (`@agentclientprotocol/sdk@2.15.x`)

The npm package version (`2.15.x`) does **not** match the protocol version. Importing the root package `.` still defaults to **ACP v1 Stable (`PROTOCOL_VERSION = 1`)**.

| Entrypoint | Protocol Target | Stability |
| --- | --- | --- |
| `@agentclientprotocol/sdk` | ACP v1 (`PROTOCOL_VERSION = 1`) | Stable (Maltor default baseline) |
| `@agentclientprotocol/sdk/unstable` | ACP v1 + unstable v1 extensions | Unstable extensions |
| `@agentclientprotocol/sdk/experimental/v2` | ACP v2 Preview (`PROTOCOL_VERSION = 2`) | **Not frozen**; wire protocol and API may break between releases |
| `@agentclientprotocol/sdk/experimental/v2/unstable` | ACP v2 Preview + unstable additions | **Not frozen** |

`@agentclientprotocol/sdk@2.15.x` declares `peerDependencies: { zod: "^3.25.76 || ^4.0.0", "@modelcontextprotocol/server": "^2.4.0" }`.

---

## 4. End-to-End Lifecycle Walkthrough (ACP v1 Baseline)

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

### Step 1: `initialize`

Negotiate `protocolVersion`, exchange `clientInfo` / `agentInfo`, exchange `clientCapabilities` / `agentCapabilities`, and receive `authMethods`.

**Capability-driven rule**: never call optional methods (`session/list`, `session/fork`, `session/resume`, `systemPrompt`, or HTTP MCP) unless the agent advertises them in `initialize`.

### Step 2: `authenticate`

If `session/new` returns `auth_required`, authenticate using one of the advertised `authMethods`: `agent` auth, `terminal` auth, or `env_var`.

### Step 3: `session/new`

Pass:

- `cwd`: target workspace or Git worktree path.
- `mcpServers`: required array in v1 (pass `[]` if none).
- `systemPrompt` (optional): `{ mode: "append" | "override", content }`, sent only if advertised in capabilities.

Returns `{ sessionId, modes, configOptions }`.

### Step 4: `session/prompt`

Send prompt `ContentBlock[]` (text, image if `promptCapabilities.image` is advertised, or embedded context).

In ACP v1, `session/prompt` **blocks** until the turn completes and returns `{ stopReason }` (`end_turn | max_tokens | max_turn_requests | refusal | cancelled`).

### Step 5: Async Notifications and Client Callbacks

While `session/prompt` is in flight:

- **`session/update`** (Agent → Client notification): streams `agent_message_chunk`, `agent_thought_chunk`, `tool_call`, `tool_call_update`, `plan` / `plan_update`, `config_option_update`, `usage_update` (`used`, `size`, optional `cost`), `available_commands_update`, `subagent_update`, and related events.
- **`session/request_permission`** (Agent → Client request): blocking approval request `{ sessionId, toolCall, options }`; client replies `{ outcome }`. Permission prompts are advisory on the agent side; actual filesystem isolation comes from Git worktrees and OS process boundaries.
- **`elicitation/create`** (Agent → Client request): structured user questions when both sides advertise support.
- **`session/cancel`** (Client → Agent notification): aborts the active turn.

### Step 6: Resumption and Cleanup

Depending on advertised capabilities:

- `session/load`: loads a previous session and replays history.
- `session/resume`, `session/list`, `session/fork`, `session/close`, `session/delete`: session management methods (call only when advertised).

---

## 5. ACP v1 vs ACP v2 Preview: Concrete Breaking Changes

The table below reflects `@agentclientprotocol/sdk@2.15.0` v1 and v2 schemas:

| Area | ACP v1 (Stable) | ACP v2 Preview (`PROTOCOL_VERSION = 2`) |
| --- | --- | --- |
| `initialize` | `clientInfo` / `clientCapabilities` and `agentInfo` / `agentCapabilities` | Unified `info` + `capabilities` |
| Client `fs/*` & `terminal/*` | `fs/read_text_file`, `fs/write_text_file`, `terminal/create`, `terminal/output`, `terminal/release`, `terminal/wait_for_exit`, `terminal/kill` | **Removed**. Tools move to MCP; terminals become agent-owned display-only streams (`terminal_update`, `terminal_output_chunk`) plus client-to-agent `tool_call/cancel` and `terminal/cancel` |
| Session resumption | `session/load` (replays history) | `session/load` removed; unified into `session/resume` with optional `replayFrom` cursor and `replay_complete` marker |
| Modes & config | `modes` + `session/set_mode` alongside `configOptions` (`id`) | `modes` and `session/set_mode` removed; unified into `configOptions` (`configId`) via `session/set_config_option` |
| Prompt lifecycle | Blocking `session/prompt` returns `{ stopReason }` | **Non-blocking**: `PromptRequest` adds `idempotencyKey`; `PromptResponse` immediately returns `{ messageId }`; turn completion arrives via `state_update` notifications |
| Permission request | `{ sessionId, toolCall, options }` | `{ sessionId, title, description, subject, options }` |
| Authentication | `authenticate` / `logout` | `auth/login` / `auth/logout` / `auth/status` |
| `usage_update` | `used` and `size` required | `used`, `size`, and `cost` are optional patch fields |
| Subagents & framing | Subagents optional; JSON-RPC batching allowed | Subagents baseline (child sessions inherit parent permission constraints); JSON-RPC batching dropped; forward-compatible `other` union variants added |

---

## 6. Designing Maltor's ACP v1 → v2 Migration Seam

Structure `apps/daemon/src/infrastructure/acp/` so ACP v2 adoption stays isolated behind one internal boundary:

1. **Do not leak raw `@agentclientprotocol/sdk` types outside `infrastructure/acp/`**: Upper layers (`features/planning`, `features/orchestration`, `packages/contract`, `apps/web`) consume Maltor's canonical `AgentDriver` interface and normalized internal events (`text_delta`, `thought_delta`, `tool_update`, `terminal_output`, `usage_patch`, `permission_request`, `turn_finished`, `replay_complete`).
2. **Do not build on deprecated v1 client `fs/*` or `terminal/*` hooks**: Isolate workspaces via Git worktrees (`cwd`) and OS process groups, expose Maltor tools via MCP, and use Maltor's `node-pty` pool for user and verification terminals instead of intercepting agent CLI shells through v1 `terminal/*`.
3. **Model turns asynchronously from Day 1**: `sendPrompt()` returns a turn/message handle and emits `turn_started` / `turn_finished` events. In the v1 driver, the blocking `session/prompt` promise resolves and emits `turn_finished`; in the v2 driver, `state_update` emits `turn_finished`. Upper layers and database rows never assume `session/prompt` is synchronous.
4. **Normalize session config and usage**: Store model, reasoning effort, and mode as generic `{ configId, value }` pairs (bridging v1 `modes`, `configOptions.id`, and `set_model` to v2 `configOptions.configId`), and apply `usage_update` events as partial patches rather than full overwrites.
5. **Store replay cursors and idempotency keys as nullable columns now**: Keep optional `remote_cursor` and `idempotency_key` columns on session/message tables so v2 `replayFrom` and prompt retries require no schema rewrite.
6. **Dual-driver handshake layout**: Organize `infrastructure/acp/` into `driver.ts` (canonical interface), `v1/` (v1 driver), and later `v2/` (v2 driver selected per agent when v2 stabilizes and an agent negotiates `protocolVersion: 2`).
7. **Protocol-neutral persistence**: Persist protocol-neutral tables (`agent_sessions`, `agent_runs`, `agent_events` with `UNIQUE(run_id, seq)`); keep raw ACP wire frames strictly in bounded diagnostic logs/tables (`acp-trace/*.ndjson`), never as application state.
8. **Maltor-owned event identities**: Assign Maltor's own `(daemonInstanceId, runId, seq, eventId)` rather than relying on provider event IDs, which vary or repeat across CLIs.
9. **Boolean capability data and shared conformance**: Model `AgentCapabilities` as pure boolean data and run one shared conformance test suite against both fake v1 and fake v2 drivers so upper layers never branch on provider names.
