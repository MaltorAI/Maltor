# `apps/desktop` (`@maltor/desktop`, `AGPL-3.0-only`)

Thin Electron desktop shell managing a local Rust `maltord` sidecar over `127.0.0.1` HTTP + WS ([ADR 006](../../docs/adrs/006-electron-thin-shell-and-rust-sidecar.md)).

## Hard Guardrails

1. **Zero business IPC**: expose only the thin shell contract (`window.__MALTOR_DESKTOP__` from `@maltor/contract/desktop-bridge`). Business traffic uses `127.0.0.1` HTTP/WS directly.
2. **Zero native Node addons**: never add `node-pty`, `better-sqlite3`, `keytar`, or `node-gyp`. PTY, SQLite, Git, Keyring, keep-alive, and agents stay in Rust `maltord`.
3. **Security boundary**: enforce `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`, `webSecurity: true`, privileged `app://maltor` static protocol (no `file://`), strict navigation/popup allowlist, and Electron Fuses in release builds.
4. **Sidecar lifecycle**: probe and attach non-destructively to a verified local `maltord` before spawning a managed sidecar (`--fallback-ephemeral-port --parent-stdin-eof --ready-stdout`). Never pass tokens in argv or read tokens from stdout; stop managed sidecars via `stdin.end()`.
5. **Unified hidden titlebars**: macOS `hiddenInset` + calibrated traffic lights (`leading`); Windows/Linux `titleBarStyle: "hidden"` + `titleBarOverlay` (`trailing`, `draggableTitlebar: true`).
6. **Zero cross-app imports**: never import `apps/web` or `@maltor/ui`.
