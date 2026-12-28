---
name: electron-shell
description: Electron thin-shell guardrails for apps/desktop — Rust maltord sidecar lifecycle, zero business IPC, zero native Node addons, app://maltor security boundary, unified hidden titlebars, and dual-binary signing. Use when building or modifying apps/desktop.
---

# Electron Thin Shell Guardrails

Preserve Maltor's decoupled client-daemon boundary inside the Electron shell (`apps/desktop`, `AGPL-3.0-only`) defined in [ADR 006](../../../docs/adrs/006-electron-thin-shell-and-rust-sidecar.md) and [apps/desktop/AGENTS.md](../../../apps/desktop/AGENTS.md).

## Hard Rules

1. **Zero business IPC**: Never expose domain/business operations (projects, threads, runs, approvals, SQLite, PTY, Git) over Electron IPC. Preload exposes only the thin OS-shell contract (`window.__MALTOR_DESKTOP__` from `@maltor/contract/desktop-bridge`) over `contextBridge`. The renderer talks to `maltord` exclusively over loopback HTTP + WebSocket via `@maltor/contract`.
2. **Thin OS shell primitives only**: IPC handlers may cover only window chrome, tray lifecycle, native menus, OS dialogs, background notifications, dock/taskbar badges, login items, deep links (`maltor://`), updater, and sidecar attachment state.
3. **Zero native Node addons**: Main and preload processes stay pure TypeScript/JavaScript. Never add `node-pty`, `better-sqlite3`, `keytar`, `node-gyp`, or `asarUnpack` native addons. PTY, SQLite, Git, keyring, keep-alive, and agents stay in Rust `maltord`.
4. **Security boundary**: Enforce `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`, and `webSecurity: true`. Serve bundled `apps/web/dist` over the traversal-guarded privileged `app://maltor` protocol with explicit CSP (never `file://`). Use strict navigation/popup allowlists and open external links only for sanitized `http(s)`/`mailto` URLs. Enable Electron Fuses on packaged builds (`RunAsNode: false`, `EnableNodeCliInspectArguments: false`, `OnlyLoadAppFromAsar: true`).
5. **Sidecar lifecycle**: Probe `MALTOR_DEV_RUNTIME_FILE` or the data-dir `runtime.json` (`0600`) against numeric loopback `GET /api/v1/system/info` (Bearer auth + `daemonInstanceId` parity) and attach non-destructively when verified. Otherwise spawn the bundled `maltord` (`extraResources/bin/maltord[.exe]`, built without `embed-web`) with `--fallback-ephemeral-port --ready-stdout --parent-stdin-eof`, read the single non-secret readiness frame from `stdout`, and read credentials only from `0600` `runtime.json`. Never pass tokens in argv or print them on stdout. Stop managed sidecars via `stdin.end()` so `maltord` runs its bounded graceful shutdown on every OS; never terminate attached external runtimes on exit.
6. **Unified hidden titlebars**: macOS `hiddenInset` with calibrated traffic light position (`leading`); Windows and Linux `titleBarStyle: "hidden"` with native `titleBarOverlay` (`height: 44`, theme-synced color, `trailing`, preserving Windows 11 Snap Layouts). Use standard Chromium CSS drag regions (`-webkit-app-region: drag` / `no-drag`) and `draggableTitlebar: true` on all desktop platforms.
7. **Zero cross-app imports**: Never import `apps/web` or `@maltor/ui` from `apps/desktop`.
8. **Dual-binary signing and updates**: Release builds sign both the Electron shell and the bundled `maltord` binary (macOS Developer ID + Hardened Runtime + notarization; Windows Authenticode). `electron-updater` downloads in the background, defers restart whenever blocking work is active, and requires explicit user confirmation before stopping a managed sidecar via stdin EOF and calling `quitAndInstall()`. Unsigned macOS builds degrade to notify-and-download.
