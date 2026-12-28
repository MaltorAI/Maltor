# `apps/desktop` (`@maltor/desktop`, `AGPL-3.0-only`)

Thin Electron desktop shell managing a local Rust `maltord` sidecar over `127.0.0.1` HTTP + WS ([ADR 006](../../docs/adrs/006-electron-thin-shell-and-rust-sidecar.md)).

## Hard Guardrails

1. **Zero business IPC**: expose only the thin shell contract (`window.__MALTOR_DESKTOP__` from `@maltor/contract/desktop-bridge`); business traffic uses `127.0.0.1` HTTP/WS directly.
2. **Zero native Node addons**: never add `node-pty`, `better-sqlite3`, `keytar`, or `node-gyp`; PTY/SQLite/Git/Keyring/agents stay in Rust `maltord`.
3. **Security boundary**: enforce `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`, `webSecurity: true`, privileged `app://maltor` static protocol, strict navigation/popup allowlist, and release Fuses.
4. **Sidecar lifecycle**: attach non-destructively to verified local `maltord` before spawning (`--fallback-ephemeral-port --parent-stdin-eof --ready-stdout`); never pass tokens in argv/stdout; stop via `stdin.end()`.
5. **Unified hidden titlebars**: macOS `hiddenInset` (`leading`); Windows/Linux `titleBarStyle: "hidden"` + `titleBarOverlay` (`trailing`, `draggableTitlebar: true`).
6. **Zero cross-app imports**: never import `apps/web` or `@maltor/ui`.
7. **Archived IPC**: before adding `pickDirectory`/`showNotification`/`setBadgeCount`/`setProgressBar`/`confirmDialog`, restore from `archive/desktop-ipc-primitives-2026-12` ([archived-desktop-ipc.md](../../docs/notes/archived-desktop-ipc.md)).
