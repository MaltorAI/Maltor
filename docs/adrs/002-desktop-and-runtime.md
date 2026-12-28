# ADR 002: Tauri v2 Desktop Shell and Rust Daemon Core

- **Status**: Superseded by [ADR 006](./006-electron-thin-shell-and-rust-sidecar.md)

## Context

Maltor requires a local daemon (`maltord`) serving HTTP/WS, SQLite state, PTY terminals, Git worktrees, and ACP agent processes across macOS, Windows, and Linux. The desktop client must bundle the Web UI and manage a local daemon without duplicating business logic, and installers must stay small enough for routine distribution.

## Decision

1. **Tauri v2 desktop with in-process daemon core**: `apps/desktop` embeds `crates/daemon-core` in-process (`tokio::spawn` bound to `127.0.0.1`) rather than spawning a sidecar process. The shell also detects and attaches to an already-running system `maltord` service when present. Close-to-tray behavior keeps background work alive. Single signed binary target is roughly 12 MB.
2. **Zero business logic in Tauri IPC**: `#[tauri::command]` exposes only thin OS shell primitives (window chrome, tray, menus, native dialogs, notifications, `maltor://` deep links). The renderer communicates with `daemon-core` exclusively over loopback HTTP + WebSocket, keeping the same protocol as remote hosts.
3. **Standalone daemon from the same core**: `apps/daemon` (`maltord`) links the identical `crates/daemon-core` into a zero-dependency binary (~15 MB). Cargo feature `embed-web` (`rust-embed`) bundles compressed `apps/web` assets so `maltord start --web` works offline with no extra download; `--web <path>` overrides the embedded assets. `embed-web` is disabled in Tauri desktop builds to avoid asset duplication.
4. **Storage and OS adapters**:
   - `rusqlite` with bundled SQLite in WAL mode, `rusqlite_migration` over plain `.sql` migrations.
   - `portable-pty` for cross-platform PTY support, eliminating `node-pty`'s Linux compiler requirements.
   - System `git` CLI subprocesses (`shell: false`) rather than `libgit2`, preserving SSH-agent, commit signing, hooks, and user Git config fidelity.
   - OS keyring on desktop, with automatic `0600` local encrypted file fallback on headless Linux and `MALTOR_FORCE_FILE_SECRETS=1` for CI/agent test runs.
5. **Reject Electron 45 + Node 24**: larger installer (~110 MB) and `node-pty` Linux native build friction.

## Rejected Alternatives

| Alternative | Why rejected |
| --- | --- |
| Tauri v2 + Node/Bun sidecar | ~45–55 MB installer plus WebView quirks without achieving native binary or single-runtime savings. |
| Go sidecar runtime | No official Go ACP SDK and dual-binary signing/distribution complexity. |
| Native GPU UI stacks (GPUI, MyGo) | Immediate-mode canvas breaks browser accessibility, CJK IME, and tablet ergonomics, and forfeits the React rich-text, diff, and diagramming ecosystem. |

## Consequences

- One Rust core powers both the desktop-embedded daemon and standalone `maltord`.
- Desktop client logic remains a pure web workbench over loopback HTTP/WS.
- Rust toolchain and Cargo gate become mandatory for runtime changes.

## Revisit Triggers

- Revisit embedded/web asset strategy if WebView bundle-size or embedded asset limits become a constraint.
- Re-evaluate `portable-pty` or `rusqlite` if Windows ConPTY or SQLite extension needs diverge.
