# `packages/contract` (`@maltor/contract`)

Client-safe protocol and multi-host connection SDK (`Apache-2.0`) shared by `apps/web` and `apps/mobile` (Expo).

- **Target role (Waves 0–3)**: Holds TS types, fetch SDK, and Zod v4 validators generated from `crates/contract` (`pnpm contract:gen`), canonical desktop bridge types (`window.__MALTOR_DESKTOP__`), and the UI-free `HostConnectionPool` (multi-host WS lifecycle, `(daemonInstanceId, stream)` `lastSeq` replay, and `idempotencyKey` injection).
- **Strangler transition**: Retains existing handwritten `@orpc/contract` + Zod v4 exports alongside `src/generated/` until Wave 4 cutover.

## Hard Rules

1. **Pure cross-platform JS/TS**: Must run unmodified in browsers and Expo (React Native) using standard `fetch` and `WebSocket` only.
2. **Forbidden imports**: Zero imports from `@maltor/ui`, `apps/*`, `node:*`, `electron`, `@tauri-apps/*`, `drizzle-orm*`, or `node-pty`.

## References

- [Architecture Overview](../../docs/architecture/overview.md)
- [Rust + Tauri Migration Plan](../../specs/RUST-TAURI-MIGRATION.md)
