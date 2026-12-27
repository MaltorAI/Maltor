# `packages/contract` (`@maltor/contract`)

Client-safe protocol and multi-host connection SDK (`Apache-2.0`) shared by `apps/web` and `apps/mobile` (Expo): generated TS types, fetch SDK, and Zod v4 validators from `crates/contract` (`pnpm contract:gen`), desktop bridge types (`window.__MALTOR_DESKTOP__`), and the UI-free `@maltor/contract/hosts` connection engine (`HostConnectionPool`, `HostConnection`, `createHostApiClient`).

## Hard Rules

1. **Pure cross-platform JS/TS (`ES2024`)**: Must run unmodified in browsers and Expo (React Native) with zero DOM (`window`/`document`) or Node runtime assumptions; inject `WebSocketFactory`, `FetchFn`, and `ConnectionClock` at module seams.
2. **Forbidden imports & licensing**: Zero imports from `@maltor/ui`, `apps/*`, `node:*`, or `@tauri-apps/*`. Never copy `AGPL-3.0` code from `apps/web`, `apps/daemon`, or `crates/*` into this `Apache-2.0` package.
3. **Wire parity**: HTTP clients validate responses against `./generated/zod` and auto-inject `IdempotencyKey` on mutating endpoints; WS frames conform strictly to `WsClientFrame` / `WsServerControlFrame` (`host.status` always-on, `pty.output` focused-only).

## References

- [Architecture Overview](../../docs/architecture/overview.md) · [Tech Stack](../../docs/tech-stack/README.md)
