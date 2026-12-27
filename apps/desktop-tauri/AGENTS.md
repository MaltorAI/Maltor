# `apps/desktop-tauri`

Tauri v2 thin native desktop shell (`maltor-desktop`, `AGPL-3.0-only`) bundling `apps/web/dist` and embedding `maltor-daemon-core` on `127.0.0.1` (or attaching to an active `maltord`).

## Hard Rules

1. **Zero business IPC**: `src/commands.rs` exposes only thin OS shell primitives backing `window.__MALTOR_DESKTOP__` (`src/bridge.js.tpl`). Never add project/thread/run/SQLite/PTY/Git commands; all business traffic flows over loopback HTTP + WebSocket.
2. **No `embed-web` or banned FFI**: Depend on `maltor-daemon-core`, `maltor-contract`, and official Tauri v2 plugins only — never `apps/daemon`, `reqwest`, `rustls`, `ring`, `openssl-sys`, `aws-lc-sys`, or `libgit2`. Keep `unsafe_code = "forbid"` and zero non-test `.unwrap()`/`.expect()`.
3. **Tauri v2 ACL & three-engine safety**: Declare permissions only in `capabilities/default.json`. Preserve macOS Overlay titlebar (`44px`), Linux `WEBKIT_DISABLE_DMABUF_RENDERER` pre-GTK policy, Windows `disable_drag_drop_handler()` (no `additionalBrowserArgs` override), close-to-tray, and `QuitCoordinator` blocking-work guard.

## References

- [tauri-shell](../../.agents/skills/tauri-shell/SKILL.md) · [webview-quirks](../../.agents/skills/webview-quirks/SKILL.md) · [ADR 002](../../docs/adrs/002-desktop-and-runtime.md)
