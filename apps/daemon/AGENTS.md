# `apps/daemon` (`@maltor/daemon`, `maltord`)

## Role

Node 24 (`>= 24.15 LTS`) host/runtime: Hono HTTP + oRPC server, multiplexed `ws` server, `node:sqlite` + Drizzle ORM (`1.0.0-rc.6`), ACP driver pool, built-in Streamable HTTP MCP v2 (`/mcp`), Git worktrees, and `node-pty@1.1.0`. Pure API/WS runtime; does not bundle `apps/web` at build or publish time (optional static serving via `--web [path]` at runtime).

## Internal Boundaries

- `src/compose/` — split wiring modules per domain (no giant monolithic `compose.ts`).
- `src/features/` — domain logic depending only on ports/interfaces, never concrete infrastructure; no cross-feature private imports.
- `src/infrastructure/{sqlite,acp,pty,git,process,auth,telemetry}/` — concrete adapters.
- `src/transport/` & `src/runtime/` — HTTP/WS transport, lifecycle, crash reconciliation, power management.

## Hard Restrictions

- `node-pty` allowed **only** in `src/infrastructure/pty/**`.
- `node:child_process` and `execa` allowed **only** in `src/infrastructure/{acp,git,process}/**`.
- Raw `@agentclientprotocol/sdk` types allowed **only** in `src/infrastructure/acp/**`.
- Zero imports from `apps/web` or `apps/desktop`.

## References

- [Architecture Overview](../../docs/architecture/overview.md)
- [ACP Guide & Matrix](../../docs/acp/README.md)
- [`node-pty` & Packaging](../../docs/notes/node-pty-and-packaging.md)
- [Dependencies & Caveats](../../docs/notes/dependencies-and-caveats.md)
