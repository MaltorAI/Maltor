# ADR 002: Desktop Shell and Node 24 Runtime

- **Status**: Accepted

## Context

Maltor's `maltord` runtime requires `node:sqlite`, ACP child-process orchestration, Git worktrees, and `node-pty` terminals on macOS, Windows, and Linux. The desktop client must bundle the Web UI and manage a local `maltord` instance without duplicating business logic or maintaining two SQLite/process-management stacks.

## Decision

1. **Electron 45 over Tauri v2**: Use Electron `45.x` (bundling Node `24.23`) instead of Tauri v2 so desktop and headless daemon share one Node 24 + TypeScript runtime.
2. **Run local `maltord` via `utilityProcess.fork()` in production**: Avoid bundling a second standalone Node binary inside the desktop installer. In development, Electron connects to an externally watched Node 24 daemon via `~/.maltor-dev/runtime.json`.
3. **Require a real Electron CI gate**: CI runs Playwright `_electron.launch()` against real Electron binaries on macOS, Windows, and Linux to verify `node:sqlite`, `node-pty`, and `utilityProcess` parity.
4. **Single C++ native module rule**: Allow only `node-pty@1.1.0` as a C++ native addon (N-API). Reject additional native addons (`better-sqlite3`, Win32 FFI, etc.).
5. **Stage production dependencies with `pnpm deploy`**: Run `pnpm --filter @maltor/desktop --prod deploy` to materialize a clean `node_modules` tree before `electron-builder` packaging.

## Consequences

- One codebase (`apps/daemon`) runs identically on remote Linux servers and inside local desktop installs.
- Desktop installers are larger than Tauri binaries, traded for Node 24 runtime parity and zero Rust/IPC duplication.

## Revisit Triggers

- Re-evaluate `node-pty` Linux installation docs when `node-pty@1.2.0` reaches GA with Linux prebuilds.
- Re-evaluate `utilityProcess.fork()` only if Electron's bundled Node ABI diverges from `node:sqlite` or `node-pty` requirements in a future major release.
