# `apps/desktop` (`@maltor/desktop`)

## Role

Thin Electron 45 shell bundling `apps/web`. Owns native window chrome (`mac-desktop`, `windows-desktop`, `linux-desktop`), application menu, tray, OS-native confirm dialogs, background-only notifications + click routing, dock/taskbar badge & progress, represented document state, opt-in login items, single-instance focus and deep-link/open-target forwarding, quit coordination, `powerSaveBlocker`, `safeStorage`, and local `maltord` lifecycle (`utilityProcess.fork()` in production; connects to external Node 24 daemon via `~/.maltor-dev/runtime.json` in development).

## Ownership Map (`apps/desktop/src/`)

- `main/`: `index.ts` (composition root, single-instance lock, lifecycle glue), `window.ts` (main-process zoom authority, traffic-light lock, shell commands), `window-chrome.ts`, `window-state.ts`, `menu.ts`, `tray.ts`, `ipc.ts`, `protocol.ts`, `open-targets.ts`, `shell-prefs.ts`, `security.ts`, `daemon-manager.ts`, `lifecycle.ts` (re-entrancy-safe quit coordinator), `power.ts`, `secrets.ts`, `logger.ts`.
- `preload/index.ts`: exposes **only** `window.__MALTOR_DESKTOP__` thin shell primitives typed in `@maltor/contract/desktop-bridge` — platform/isPackaged, local daemon credentials, theme source + native dark observation, window focus/fullscreen, zoom factor, shell commands, background-only notifications + click routing, badge/progress, native confirm dialogs, login item settings, represented document state, before-quit status, and open-target readiness signaling.

## Hard Restrictions

- Zero business logic and zero business IPC in Electron Main/Preload; every bridge surface is a thin shell primitive (validation + forwarding only).
- Never import `apps/daemon` internals; communicate over HTTP/WS using `@maltor/contract`. The desktop package depends only on `@maltor/contract` (plus Electron and logging).
- Single main-process authorities: window zoom (clamped `0.75..1.75`, broadcast to renderer; never raw Electron zoom menu roles), native theme source/background color sync, macOS traffic-light coordinate locking, and quit coordination (`before-quit`, Cmd+Q, tray quit, Win/Linux close, POSIX signals).
- Security boundaries: context isolation, no node integration, allowlisted app protocol origin, external URLs, and deep links; never widen without a security test.
- Stage production packaging with `pnpm desktop:stage` (`stage:prod`) before running `electron-builder`.

## References

- [Architecture Overview](../../docs/architecture/overview.md)
- [ADR 002: Desktop & Runtime](../../docs/adrs/002-desktop-and-runtime.md)
- [`node-pty` & Packaging](../../docs/notes/node-pty-and-packaging.md)
