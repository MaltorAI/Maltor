# `@maltor/agents` Substrate Architecture

> [!IMPORTANT]
> **Doc-Code Sync Requirement**: Any change altering package dependency boundaries, core driver seams, or the daemon orchestration split MUST update this document and its `zh/` mirror in the same PR.

## 1. Parallel Package Topology

Maltor isolates low-level runtime mechanics into stateless capability packages (`@maltor/process` and `@maltor/agents`) parallel to `@maltor/contract`, with `apps/daemon` (`maltord`) acting as the single stateful composition root. See [ADR 001](../../../docs/adrs/001-monorepo-package-boundaries.md) for the full monorepo boundary rules enforced by `oxlint.config.ts`.

```mermaid
flowchart TD
    Process["@maltor/process (Zero-dep Node 24 process groups and reaping)"]
    Agents["@maltor/agents (Stateless multi-driver agent substrate)"]
    Contract["@maltor/contract (Single public Web/Desktop/RPC wire contract)"]
    Daemon["apps/daemon (Stateful host: SQLite, locks, PTY pool, ACL mapping, features)"]
    Web["apps/web (Responsive Web Shell)"]
    Desktop["apps/desktop (Thin Electron Shell)"]

    Daemon --> Process
    Daemon --> Agents
    Daemon --> Contract
    Web --> Contract
    Desktop --> Contract
```

Two intentional missing edges anchor the substrate:

- **Zero edge between `@maltor/agents` and `@maltor/contract`**: Keeps `@maltor/contract` as the sole public wire schema and forces an explicit daemon anti-corruption layer (`toContractAgentEvent()`).
- **Zero edge from `@maltor/agents` to `@maltor/process`**: Forces every driver to accept an injected structural `ProcessSpawner` port, eliminating implicit `child_process.spawn` bypasses.

## 2. Multi-Driver Compute Architecture

`@maltor/agents` unifies generic ACP v1 CLIs and selective Tier-1 native protocol drivers behind four public seams (`AgentDriver`, `AgentConnection`, `AgentSession`, `CanonicalAgentEvent`) so upper layers stay protocol-agnostic while retaining high-leverage native capabilities (`steer`, native `fork`/rewind, quota windows, active `compact`). New methods and event variants are exposed only when backed by real drivers. For protocol contracts and transport invariants, see [Protocol & Drivers](./protocol-and-drivers.md).

```mermaid
flowchart LR
    Daemon["@maltor/daemon (Composition Root & Anti-Corruption Layer)"]
    Interface["AgentDriver / AgentConnection / AgentSession"]

    AcpV1["ACP v1 Driver (Quarantined ACP SDK + thin dialect adapters)"]
    NativePi["Native Pi Driver (pi --mode rpc)"]
    NativeClaude["Native Claude Driver (claude stream-json)"]
    NativeCodex["Native Codex Driver (codex app-server)"]

    Spawner["Injected ProcessSpawner (from @maltor/process via daemon)"]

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

- All identifiers inside `@maltor/agents` (`sessionId`, `runId`, `toolCallId`, `optionId`, `messageId`) are **opaque strings** with zero knowledge of `@maltor/contract` branded schemas, `hostId`, or SQLite keys.
- `apps/daemon` translates `CanonicalAgentEvent` via `toContractAgentEvent()`, attaching host-scoped metadata (`daemonInstanceId`, `threadId`, `hostId`) at the boundary.
- `AgentSession.startTurn` enforces single-flight `SESSION_BUSY`, emits explicit `turn_started`, and reports dual-scope telemetry (`context_usage_updated` and `turn_usage_reported`).

### Disabled ACP v1 `fs/*` and `terminal/*` Client Callbacks

`createAcpV1Driver` intentionally advertises empty `clientCapabilities: {}` during `initialize`:

- **Workspace & sandbox isolation**: File boundaries come from isolated Git worktrees (`cwd`) and OS process sandboxes, never client-intercepted file RPCs.
- **Single execution plane**: Avoids split-brain execution between agent-native tools and daemon callbacks; host capabilities are delivered uniformly via Maltor's built-in Streamable HTTP MCP server (`/mcp`).
- **Strict PTY & filesystem separation**: Interactive shells (`node-pty`) remain strictly inside `apps/daemon`, keeping `@maltor/agents` free of host filesystem mutations.

## 3. Stateful Daemon Orchestration vs. Stateless Substrate

Multi-agent delegation (parent-child trees, Git worktrees, depth/permission fences, bearer tokens, and reactive wakeup coalescing) is inherently stateful and lives inside `@maltor/daemon` with a hexagonal split between its pure domain core and host adapters. `@maltor/agents` remains strictly stateless.

| Layer | Owns | Must NOT Own |
| --- | --- | --- |
| `@maltor/daemon` orchestration core | Pure state machines, DAG/tree invariants, depth fence, permission ceiling, wakeup coalescer, port interfaces | Concrete SQLite, Hono HTTP, Git CLI, or driver imports |
| `@maltor/daemon` orchestration adapters | Built-in Streamable HTTP `/mcp` server, SHA-256 token registry, SQLite `subagents` repo, Git worktree adapter, event bus | Driver wire-protocol parsing |
| `@maltor/agents` substrate | Stateless hooks only: MCP server config injection, system prompt framing, provider-native subagent event normalization | Subagent tree state, token registries, SQLite tables, worktrees, or wakeup queues |

For exact runtime thresholds, idle eviction, fork/handoff rules, and orchestrator MCP policies, see [Runtime Policies](./runtime-policies.md).

## Related Documents

- [Documentation Index](./README.md)
- [Runtime Policies](./runtime-policies.md)
- [Protocol & Drivers](./protocol-and-drivers.md)
- [Delivery Roadmap](./roadmap.md)
- [ADR 001: Monorepo Package Boundaries](../../../docs/adrs/001-monorepo-package-boundaries.md)
- [Maltor Architecture Overview](../../../docs/architecture/overview.md)
