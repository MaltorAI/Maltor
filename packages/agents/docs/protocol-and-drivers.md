# Protocol Strategy & Cross-Driver Contracts

> [!IMPORTANT]
> **Doc-Code Sync Requirement**: Any change modifying protocol handling, driver contracts, multiplexing rules, or cross-driver transport invariants MUST update this document and `zh/protocol-and-drivers.md` in the same PR.

> [!NOTE]
> **Dated Empirical Evidence**: Versioned CLI support matrices, empirical probe timings, and per-CLI flag dossiers live in [CLI Protocol Probes Dossier (2026-12)](../../../docs/research/2026-12-cli-protocol-probes.md). Delivery milestones and open live-verification items live in [Delivery Roadmap](./roadmap.md).

## 1. Dual-Track Protocol Strategy

> **Doc-Code Sync**: Keep driver topology aligned with `@maltor/agents` public exports (`AgentDriver`, `AgentConnection`, `AgentSession`, `CanonicalAgentEvent`) and `oxlint.config.ts`.

Maltor combines a universal **ACP v1 baseline** (covering 40+ ecosystem CLIs with thin pure-function dialect adapters for documented `_meta` extensions) with **selective Tier-1 native protocol drivers** behind the same `AgentDriver` interface:

- **Native ACP v1**: Google Antigravity (`agy`) and OpenCode run natively on `acp-v1` (plus ~40 Tier-2 registry CLIs and Tier-3 custom commands).
- **Selective Tier-1 Native Drivers**: Claude Code (`native-claude`), OpenAI Codex (`native-codex`), and Pi (`native-pi`) use dedicated native drivers to unlock capabilities ACP v1 omits or degrades (`steer`, native `fork`/rewind, subscription quota windows, active `compact`, reliable MCP/approval hooks).
- **ACP vs. MCP Separation**: ACP / native CLI protocols govern host↔CLI lifecycle, turns, streaming, and approvals; **MCP** governs CLI↔tool discovery and execution (injected via `mcpServers` or driver-native registration).

```mermaid
flowchart LR
    Daemon["apps/daemon (Host & ACL)"] --> Seam["AgentDriver Seam (@maltor/agents)"]
    Seam --> ACP["acp-v1 (Antigravity, OpenCode, 40+ Registry CLIs)"]
    Seam --> Pi["native-pi (pi --mode rpc)"]
    Seam --> Claude["native-claude (claude stream-json)"]
    Seam --> Codex["native-codex (codex app-server)"]
```

## 2. ACP v1 Baseline Contract

> **Doc-Code Sync**: Keep this contract synchronized with `createAcpV1Driver` and its conformance tests.

```mermaid
sequenceDiagram
    participant C as Client ("@maltor/agents acp-v1")
    participant A as Agent CLI

    C->>A: initialize (protocolVersion=1, clientInfo, clientCapabilities={})
    A-->>C: InitializeResult (protocolVersion, agentInfo, agentCapabilities, authMethods)
    opt "session/new returns auth_required"
        C->>A: authenticate (methodId)
        A-->>C: AuthenticateResult
    end
    C->>A: session/new (cwd, mcpServers, optional systemPrompt)
    A-->>C: NewSessionResult (sessionId, modes, configOptions)
    C->>A: session/prompt (ContentBlock[])
    loop Active turn
        A-->>C: session/update (chunks, tool_call, usage_update, ...)
        opt Tool requires approval
            A->>C: session/request_permission
            C-->>A: RequestPermissionResponse (selected or cancelled)
        end
        opt Structured user input
            A->>C: elicitation/create
            C-->>A: ElicitationResult
        end
    end
    A-->>C: PromptResult (stopReason)
```

- **Root SDK Entry & Quarantine**: Import **only** the stable root entry point `@agentclientprotocol/sdk` (targeting ACP v1 `PROTOCOL_VERSION = 1`). Raw SDK types are quarantined strictly inside `@maltor/agents`'s ACP driver boundary (enforced by `oxlint.config.ts`) and never appear on public exports.
- **Disabled Client `fs/*` & `terminal/*` Callbacks**: `initialize` MUST advertise empty `clientCapabilities: {}` (`fs` and `terminal` disabled). Host capabilities flow exclusively through Maltor's Streamable HTTP MCP server (`/mcp`).
- **Fail-Closed Permissions & Elicitation**: Pre-filter `session/request_permission` via `clientPolicy`; return `cancelled` when no handler is registered or when `approvalLeaseMs` expires (never auto-approve). Converge `auth_required` / mid-turn `auth_expired` deterministically, and handle structured `elicitation/create` within policy bounds.
- **Alias & 3-Source Metadata Discovery**: Resolve binaries across login `PATH`, vendor paths, and ordered `systemCommandAliases` (e.g., `["agy", "antigravity"]`), verifying `<binary> --version` exits `0` (anti-shim guard). Ingest models, modes, and slash commands across all 3 sites: `initialize._meta`, `session/new.configOptions`, and async `available_commands_update`.

## 3. Multiplexing Policy

- **Default (`isolated_per_session`) — 1 session = 1 OS process**: Isolation-first is Maltor's default across ACP v1 and single-session native drivers (`native-pi`, `native-claude`) to contain crashes, environment/profile state, and head-of-line blocking.
- **Opt-In (`shared_per_profile`) — Verified Multiplexing Only**: Sharing one warm server process across multiple sessions within a single profile/auth boundary is permitted **only** when explicitly declared and verified safe. Both Codex `app-server` (1 process → N threads) and default `agy acp` (multiplexed warm sessions vs. `--process-per-session` worker isolation) support multiplexing, while Maltor keeps isolation-first as the default until a driver's crash and profile boundaries are explicitly opted in.

## 4. Five Cross-Driver Substrate Invariants

> **Doc-Code Sync**: Every ACP and native driver MUST enforce all five invariants before merge.

1. **Electron & Proxy Environment Hygiene**: Delete `ELECTRON_RUN_AS_NODE`, strip inherited parent CLI/orchestrator session variables, and inject `NO_PROXY=127.0.0.1,localhost,::1` (plus lowercase `no_proxy`) before spawning any child process.
2. **Pure UTF-8 `JsonLineFramer` (Never `readline`)**: Always spawn with `shell: false`, route `stderr` strictly to bounded redacted diagnostics (4 KB ring buffer), and split `stdout` on raw `\n` bytes (trimming optional `\r`) with a hard line-byte cap. Never use Node.js `readline`, which splits legal JSON strings on `U+2028`/`U+2029`.
3. **Home `~` Expansion vs. Literal Keychain Paths**: Expand leading `~` via `expandHomePath` + `path.resolve` before spawn (since `shell: false` does not expand `~`). Preserve the expanded **literal symlink path** in spawn env vars where macOS Keychain keying is path-sensitive; use `realpathSync.native` only for internal policy/grouping checks.
4. **Loopback HTTP MCP Over Sandboxed Shell `curl`**: Always expose Maltor daemon tools via loopback Streamable HTTP MCP (`127.0.0.1:<port>/mcp`) rather than asking agents to `curl` daemon endpoints from shell tools, avoiding shell sandbox blocks without weakening OS network sandboxes.
5. **Canonical Dual-Scope Token Accounting Normalization**: Emit `context_usage_updated` (window occupancy) separately from `turn_usage_reported` (`scope: "turn" | "session_cumulative"`) after normalizing provider semantics:

| Driver | Raw Wire Semantics | Required Normalization |
| --- | --- | --- |
| **Pi** | `input`, `cacheRead`, `cacheWrite` mutually exclusive; `reasoning` inside `output`; multiple `message_end` per turn | Sum `message_end.message.usage` per turn; emit `scope: "turn"` |
| **Claude Code** | `result.usage` per main-loop segment (mid-turn steers split segments); `result.modelUsage` process-cumulative (resets on `--resume`) | Sum segments per turn; compute delta on `modelUsage` with reset detection |
| **Codex** | `thread/tokenUsage/updated` reports thread-cumulative `last`/`total`; `cachedInputTokens` **included inside** `inputTokens` | Compute delta with monotonic reset guard; subtract `cachedInputTokens` for uncached input |
| **ACP v1** | `usage_update` reports context window occupancy (`used`/`size`) and optional cumulative cost | Emit `context_usage_updated` and explicit `scope: "turn" \| "session_cumulative"` |

## 5. Four-Layer Testing & Fault-Injection Strategy

> **Doc-Code Sync**: Every new driver or protocol invariant MUST add matching coverage in Layers 1–2 (and Layer 4 for failure modes).

Daily `pnpm check` runs offline with zero token spend and completes in seconds:

| Layer | Location | Cadence | Verification Scope |
| --- | --- | --- | --- |
| **Layer 1: Unit & State-Machine** | `packages/agents/src/**/*.test.ts` | Every `pnpm check` (< 1 s) | `JsonLineFramer` (`U+2028`/`U+2029`, chunk splits, byte caps), `redactSecrets`, capability & token normalization, `clientPolicy` `realpathSync.native`, `~` expansion |
| **Layer 2: Fake-Agent Conformance** | `packages/agents/test/conformance/` | Every `pnpm check` (2–4 s) | Real child processes + stdio pipes + `@maltor/process` against deterministic fake ACP v1 and native fixtures + Golden Trace replay |
| **Layer 3: Real-CLI Integration** | `packages/agents/test/integration/` | Manual / pre-release opt-in | Zero-token handshake probes against locally installed Tier-1 CLIs and registry drift diffs |
| **Layer 4: Chaos Fault Injection** | `packages/agents/test/chaos/` | Every `pnpm check` / nightly | Adversarial child processes: (1) mid-stream crash & `SIGTERM`-ignoring zombie trees, (2) malformed JSONL & `U+2028`/`U+2029`, (3) 20 MB output + secret `stderr` flood, (4) hung handshake & expired `approvalLeaseMs` fail-closed, (5) OAuth probe race & mid-turn `auth_expired` |

## Related Documents

- [Documentation Index](./README.md)
- [Substrate Architecture](./architecture.md)
- [Runtime Policies](./runtime-policies.md)
- [Delivery Roadmap](./roadmap.md)
- [CLI Protocol Probes Dossier (2026-12)](../../../docs/research/2026-12-cli-protocol-probes.md)
