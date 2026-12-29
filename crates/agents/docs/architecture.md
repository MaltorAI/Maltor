# `maltor-agents` Substrate Architecture

> [!IMPORTANT]
> **Doc-Code Sync Requirement**: Any change altering package dependency boundaries, core driver seams, or the daemon orchestration split MUST update this document in the same PR.

## 1. Parallel Package Topology

Maltor isolates low-level runtime mechanics into stateless capability crates (`crates/process` and `crates/agents`) parallel to `crates/contract`, with `crates/daemon-core` acting as the single stateful composition root hosted by `apps/daemon` (`maltord`). See [ADR 001](../../../docs/adrs/001-monorepo-package-boundaries.md) and [ADR 006](../../../docs/adrs/006-electron-thin-shell-and-rust-sidecar.md) for the monorepo boundary rules.

```mermaid
flowchart TD
    Process["crates/process (Process groups, tree reaping, Windows .cmd guard)"]
    Agents["crates/agents (Stateless multi-driver agent substrate)"]
    Contract["crates/contract (OpenAPI 3.1 single source of truth)"]
    Daemon["crates/daemon-core (Stateful host: SQLite, locks, PTY pool, ACL mapping, domains)"]
    PkgContract["packages/contract (Generated TS SDK + Zod v4 + HostConnectionPool)"]
    Web["apps/web (React 19 Web Workbench)"]
    Desktop["apps/desktop (Thin Electron Shell)"]

    Daemon --> Process
    Daemon --> Agents
    Daemon --> Contract
    Contract -. "pnpm contract:gen" .-> PkgContract
    Web --> PkgContract
    Desktop --> PkgContract
```

Two intentional missing edges anchor the substrate:

- **Zero edge between `crates/agents` and `crates/contract`**: Keeps `crates/contract` as the sole public wire schema and forces an explicit daemon anti-corruption mapper (`crates/daemon-core/src/domains/runs/mapping.rs`).
- **Zero edge from `crates/agents` to `crates/process`**: Forces every driver to accept an injected `ProcessSpawner` trait (`src/spawner.rs`), eliminating hidden process spawning.

## 2. Multi-Driver Compute Architecture

`maltor-agents` unifies generic ACP v1 CLIs and selective Tier-1 native protocol drivers behind four public seams (`AgentDriver`, `AgentConnection`, `AgentSession`, `CanonicalAgentEvent`) so upper layers stay protocol-agnostic while retaining high-leverage native capabilities (`steer`, native `fork`/rewind, quota windows, active `compact`). New methods and event variants are exposed only when backed by real drivers. For protocol contracts and transport invariants, see [Protocol & Drivers](./protocol-and-drivers.md).

```mermaid
flowchart LR
    Daemon["crates/daemon-core (Composition Root & Anti-Corruption Layer)"]
    Interface["AgentDriver / AgentConnection / AgentSession"]

    AcpV1["ACP v1 Driver (Quarantined ACP SDK + thin dialect adapters)"]
    NativePi["Native Pi Driver (pi --mode rpc)"]
    NativeClaude["Native Claude Driver (claude stream-json)"]
    NativeCodex["Native Codex Driver (codex app-server)"]

    Spawner["Injected ProcessSpawner (from crates/process via daemon)"]

    Daemon --> Interface
    Daemon -. "injects" .-> Spawner
    Interface --> AcpV1
    Interface --> NativePi
    Interface --> NativeClaude
    Interface --> NativeCodex
    AcpV1 --> Spawner
    NativePi --> Spawner
    NativeClaude --> Spawner
    NativeCodex --> Spawner
```

### Opaque IDs & Daemon Anti-Corruption Boundary

- All identifiers inside `crates/agents` (`sessionId`, `runId`, `toolCallId`, `optionId`, `messageId`) are **opaque strings** with zero knowledge of `packages/contract` branded schemas, `hostId`, or SQLite keys.
- `crates/daemon-core` maps `CanonicalAgentEvent` in `src/domains/runs.rs`, attaching host-scoped metadata (`daemonInstanceId`, `threadId`, `hostId`) at the boundary.
- `AgentSession::start_turn` enforces single-flight `AgentError::SessionBusy`, emits explicit `turn_started`, and reports dual-scope telemetry (`context_usage_updated` and `turn_usage_reported`).

### Disabled ACP v1 `fs/*` and `terminal/*` Client Callbacks

`AcpV1Driver` intentionally advertises empty `clientCapabilities: {}` during `initialize`:

- **Workspace & sandbox isolation**: File boundaries come from isolated Git worktrees (`cwd`) and OS process sandboxes, never client-intercepted file RPCs.
- **Single execution plane**: Avoids split-brain execution between agent-native tools and daemon callbacks; host capabilities are delivered uniformly via Maltor's built-in Streamable HTTP MCP server (`/mcp`).
- **Strict PTY & filesystem separation**: Interactive shells (`portable-pty`) remain strictly inside `crates/daemon-core`, keeping the agent substrate free of host filesystem mutations.

## 3. Stateful Daemon Orchestration vs. Stateless Substrate

Multi-agent delegation (parent-child trees, Git worktrees, depth/permission fences, bearer tokens, and reactive wakeup coalescing) is inherently stateful and lives inside `crates/daemon-core` with a hexagonal split between its pure domain core and host adapters. `crates/agents` remains strictly stateless.

| Layer | Owns | Must NOT Own |
| --- | --- | --- |
| `crates/daemon-core` orchestration core | Pure state machines, DAG/tree invariants, depth fence, permission ceiling, wakeup coalescer, port interfaces | Concrete SQLite, axum HTTP, Git CLI, or driver imports |
| `crates/daemon-core` orchestration adapters | Built-in Streamable HTTP `/mcp` server, SHA-256 token registry, SQLite `subagents` repo, Git worktree adapter, event bus | Driver wire-protocol parsing |
| `crates/agents` substrate | Stateless hooks only: MCP server config injection, system prompt framing, provider-native subagent event normalization | Subagent tree state, token registries, SQLite tables, worktrees, or wakeup queues |

For exact runtime thresholds, idle eviction, fork/handoff rules, and orchestrator MCP policies, see [Runtime Policies](./runtime-policies.md).

## Related Documents

- [Documentation Index](./README.md)
- [Runtime Policies](./runtime-policies.md)
- [Protocol & Drivers](./protocol-and-drivers.md)
- [Delivery Roadmap](./roadmap.md)
- [ADR 001: Monorepo Package Boundaries](../../../docs/adrs/001-monorepo-package-boundaries.md)
- [Maltor Architecture Overview](../../../docs/architecture/overview.md)
