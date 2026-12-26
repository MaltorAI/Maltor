# `apps/daemon` (`maltord`)

Stateful host runtime and composition root (`AGPL-3.0`): HTTP/OpenAPI, multiplexed WS, SQLite WAL, Streamable HTTP MCP (`/mcp`), Git worktrees, PTY pool, and wiring for `process` + `agents`. _(Legacy Node 24 `@maltor/daemon` remains active until Wave 4 cutover to Rust `crates/daemon-core` + `apps/daemon` — [RUST-TAURI-MIGRATION.md](../../specs/RUST-TAURI-MIGRATION.md).)_

## Hard Rules

1. **Boundaries**: Zero imports from `apps/web`, `apps/desktop`, `apps/mobile`, or raw ACP SDK types ([ADR 001](../../docs/adrs/001-monorepo-package-boundaries.md)).
2. **Layering**: `compose/` wires adapters; `features/` depend on trait/interface ports only (no cross-feature internals or direct SQLite/HTTP/PTY imports); `infrastructure/` isolates SQLite, PTY, Git CLI (`shell: false`), keyring, and auth.
3. **Subprocesses**: Route all agent spawns through the `process` substrate (`shell: false`, safe `NO_PROXY` literal merge, numeric `127.0.0.1` `/mcp`).

## References

- [Architecture Overview](../../docs/architecture/overview.md) · [Agent Substrate Docs](../../packages/agents/docs/README.md)
