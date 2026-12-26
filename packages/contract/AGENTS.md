# `packages/contract` (`@maltor/contract`)

Client-safe protocol and multi-host connection SDK (`Apache-2.0`) shared by `apps/web` and `apps/mobile` (Expo): generated TS types, fetch SDK, and Zod v4 validators from `crates/contract` (`pnpm contract:gen`), desktop bridge types (`window.__MALTOR_DESKTOP__`), and UI-free `HostConnectionPool` semantics.

## Hard Rules

1. **Pure cross-platform JS/TS**: Must run unmodified in browsers and Expo (React Native) using standard `fetch` and `WebSocket` only.
2. **Forbidden imports**: Zero imports from `@maltor/ui`, `apps/*`, `node:*`, or `@tauri-apps/*`.

## References

- [Architecture Overview](../../docs/architecture/overview.md) · [Tech Stack](../../docs/tech-stack/README.md)
