# `apps/desktop`

Thin native desktop shell (`AGPL-3.0`) bundling `apps/web` and managing local `maltord` lifecycle. _(Legacy Electron 45 `@maltor/desktop` remains active until Wave 4 cutover to Tauri v2 in-process `crates/daemon-core` — [RUST-TAURI-MIGRATION.md](../../specs/RUST-TAURI-MIGRATION.md).)_

## Hard Rules

1. **Zero business logic / zero business IPC**: Expose only thin OS shell primitives (`window.__MALTOR_DESKTOP__`: window chrome, tray, menus, dialogs, background notifications, badges, login item, deep links `maltor://`). All domain data flows over loopback `127.0.0.1` HTTP + WS.
2. **Single shell authorities**: Keep window zoom (`0.75..1.75`), native theme/background sync, macOS traffic-light placement, single-instance lock, and quit/close-to-tray coordination owned by the shell host.
3. **Security**: Strict origin/protocol containment, validated `maltor://` and external `http(s)`/`mailto` links (reject control chars and oversized URLs before parsing). Follow [tauri-shell](../../.agents/skills/tauri-shell/SKILL.md) and `webview-quirks` for Tauri v2 work.

## References

- [ADR 002: Desktop & Runtime](../../docs/adrs/002-desktop-and-runtime.md) · [Architecture Overview](../../docs/architecture/overview.md)
