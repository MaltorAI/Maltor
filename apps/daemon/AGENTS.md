# `apps/daemon` (`maltord`)

Thin standalone CLI + optional `--web` (`embed-web`) host binary (`AGPL-3.0`) wrapping `maltor-daemon-core::transport`.

## Module Layout

- `src/lib.rs`: Re-exports `maltor_daemon_core::transport::{error, http, mcp, state, ws}` and composes `build_maltord_router_with_ws_hub` with optional `web::build_web_router`.
- `src/cli.rs` & `src/main.rs`: `clap` CLI grammar (`start`, `mcp-bridge`), stderr tracing, OS signal shutdown, and `--web`-aware `start_maltord` wrapper.
- `src/web.rs`: `--web [path]` static directory / optional `embed-web` (`rust-embed` + `mime_guess`) SPA fallback router with traversal/symlink/reserved-prefix guards.

## Hard Rules

1. **Boundaries**: Zero imports from `apps/web`, `apps/desktop*`, `apps/mobile`, or raw ACP SDK types ([ADR 001](../../docs/adrs/001-monorepo-package-boundaries.md)). Keep `clap` and `embed-web` strictly inside `apps/daemon` (never push them down into `crates/daemon-core`).
2. **Reuse core transport**: All HTTP `/api/v1/*`, `/ws`, `/mcp`, and headless lifecycle logic lives in `crates/daemon-core/src/transport/**`; never duplicate transport routers or auth guards here.

## References

- [Architecture Overview](../../docs/architecture/overview.md) · [`crates/daemon-core/AGENTS.md`](../../crates/daemon-core/AGENTS.md)
