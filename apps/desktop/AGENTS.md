# `apps/desktop` (`@maltor/desktop`)

## Role

Thin Electron 45 shell bundling `apps/web`. Manages window, tray, OS dialogs, `powerSaveBlocker`, `safeStorage`, and local `maltord` lifecycle (`utilityProcess.fork()` in production; connects to external Node 24 daemon via `~/.maltor-dev/runtime.json` in development).

## Hard Restrictions

- Zero business logic and zero business IPC in Electron Main/Preload.
- `preload.ts` exposes **only** `window.__MALTOR_DESKTOP__` shell primitives.
- Stage production packaging with `pnpm --filter @maltor/desktop --prod deploy` before running `electron-builder`.
- Zero direct imports from `apps/daemon` internals; communicate over HTTP/WS using `@maltor/contract`.

## References

- [Architecture Overview](../../docs/architecture/overview.md)
- [ADR 002: Desktop & Runtime](../../docs/adrs/002-desktop-and-runtime.md)
- [`node-pty` & Packaging](../../docs/notes/node-pty-and-packaging.md)
