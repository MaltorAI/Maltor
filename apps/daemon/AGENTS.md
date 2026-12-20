# `apps/daemon` (`@maltor/daemon`, `maltord`)

## Role

Stateful Node 24 (`>= 24.15 LTS`) host runtime and composition root: Hono HTTP + oRPC, multiplexed `ws`, `node:sqlite` + Drizzle (`1.0.0-rc.6`), Streamable HTTP MCP v2 (`/mcp`), Git worktrees, `node-pty@1.1.0`, and wiring for `@maltor/process` and `@maltor/agents`. Pure API/WS runtime (does not bundle `apps/web`; optional `--web [path]` static serving at runtime).

## Internal Boundaries

- `compose/` — per-domain wiring modules (no monolithic composition root). Injects `@maltor/process` into `@maltor/agents` and translates substrate events/IDs to `@maltor/contract` at the daemon boundary.
- `features/` — domain logic depending only on ports/interfaces (never concrete `infrastructure/` adapters or peer feature internals); keep pure state/domain logic separate from runtime/persistence bindings.
- `infrastructure/` — concrete daemon-owned adapters (SQLite, PTY, Git, auth, telemetry).
- `transport/` & `runtime/` — HTTP/WS transport, lifecycle, crash reconciliation, power management.

## Hard Restrictions

- Enforce global package boundaries ([ADR 001](../../docs/adrs/001-monorepo-package-boundaries.md)): zero imports from `@maltor/web`, `@maltor/desktop`, or raw `@agentclientprotocol/sdk` (enforced by `oxlint.config.ts`).
- `node-pty` is allowed **only** inside the PTY adapter boundary under `infrastructure/` (path allowlist in `oxlint.config.ts`).
- Direct process spawning (`node:child_process`, `execa`) is restricted to allowlisted infrastructure adapters; agent subprocess spawning MUST go through `@maltor/process` (`ProcessRegistry` / `createProcessSpawner`) wired in `compose/`.

## References

- [Architecture Overview](../../docs/architecture/overview.md) & [ADR 001](../../docs/adrs/001-monorepo-package-boundaries.md)
- [Agent Substrate Docs (`@maltor/agents`)](../../packages/agents/docs/README.md)
- [Process Supervision Rules (`@maltor/process`)](../../packages/process/AGENTS.md)
- [Maintenance Watchlist & Upgrade Triggers](../../docs/notes/README.md)
