---
name: tauri-shell
description: Tauri v2 thin-shell guardrails for apps/desktop — v2 capabilities ACL, in-process daemon-core embedding, and zero business IPC. Use when building or modifying apps/desktop.
---

# Tauri v2 Thin Shell Guardrails

Prevent Tauri v1 hallucinations and preserve Maltor's decoupled client-daemon boundary inside `apps/desktop`.

## Hard Rules

1. **Zero business `#[tauri::command]` IPC**: Never expose domain/business operations (projects, threads, runs, approvals, SQLite, PTY, Git) over Tauri IPC. `apps/desktop` embeds `crates/daemon-core` in-process on `127.0.0.1` (or attaches to a running system `maltord`), and the WebView talks to it exclusively over loopback HTTP + WebSocket via `@maltor/contract`.
2. **Thin OS shell primitives only**: Tauri commands and plugins may handle only window chrome, tray lifecycle, native menus, OS dialogs, background notifications, dock/taskbar badges, login items,updater, and validated `maltor://` deep links (`window.__MALTOR_DESKTOP__` contract).
3. **Tauri v2 configuration only (never v1)**:
   - Declare permissions in `src-tauri/capabilities/*.json` (never v1 `tauri.allowlist` in `tauri.conf.json`).
   - Use official `@tauri-apps/plugin-*` v2 crates/packages (never deprecated v1 `@tauri-apps/api/*` subpaths removed in v2).
4. **Disable `embed-web` on `daemon-core` in desktop builds**: Tauri already bundles `apps/web/dist`; never duplicate embedded web assets inside the desktop binary.
5. **Three-engine WebView discipline**: Pair every desktop shell/UI change with `webview-quirks` rules (`WKWebView` background throttling settled in Rust `daemon-core`, `WebKitGTK` `data-platform="linux"` no-blur & DMABUF toggle, `WebView2` `dragDropEnabled: false` when HTML5 DnD is active). Query `context7` (`v2.tauri.app`) whenever verifying Tauri v2 APIs.
