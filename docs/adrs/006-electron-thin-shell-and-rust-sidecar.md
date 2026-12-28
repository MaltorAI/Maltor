# ADR 006: Electron Thin Shell and Rust `maltord` Sidecar

- **Status**: Accepted (supersedes [ADR 002](./002-desktop-and-runtime.md))

## Context

Maltor is a local-first multi-agent engineering workbench featuring high-throughput terminals (`@xterm/xterm`), Shiki-powered code and diff views, streaming Markdown with Mermaid/KaTeX, node-graph and drag-and-drop surfaces, sandboxed MCP Apps iframes, and platform-calibrated desktop chrome across macOS, Windows, and Linux.

[ADR 002](./002-desktop-and-runtime.md) originally chose Tauri v2 with in-process `crates/daemon-core` embedding and rejected Electron primarily because pairing Electron with a Node.js daemon incurred `node-pty` / native C++ rebuild friction across platforms alongside a larger installer. Since then, Maltor's entire runtime—SQLite WAL persistence (`rusqlite`), cross-platform PTYs (`portable-pty`), Git CLI worktrees, process-tree reaping (`crates/process`), OS keyring/encrypted secrets, ACP/native agent drivers (`crates/agents`), HTTP/WS/MCP transport (`axum` + `rmcp`), and single-binary `maltord`—has been implemented in pure Rust with zero business IPC in the desktop shell.

Operating the desktop workbench on Tauri v2's three system WebViews (`WKWebView`, `WebView2`, and `WebKitGTK`) introduces recurring cross-engine maintenance costs: Linux `WebKitGTK` DMABUF black-screen workarounds and mandatory blur/backdrop-filter degradation, Windows `WebView2` drag-and-drop handler conflicts, macOS `WKWebView` background-timer throttling, inconsistent CSS/font/DevTools behavior, heavy Linux GTK/WebKitGTK CI headers, slower Rust workspace builds across Tauri proc-macros, and the lack of a uniform real-window Playwright E2E harness across desktop OSes.

## Decision

1. **Electron thin shell with zero native Node addons (`apps/desktop`, `AGPL-3.0-only`)**:
   - Move `apps/desktop` from the Cargo workspace to the `pnpm` workspace as an Electron thin shell built with `electron-vite` and `electron-builder`, keeping its `AGPL-3.0-only` license under [ADR 005](./005-licensing-and-cloud-delivery.md).
   - Keep the Electron main process 100% pure TypeScript/JavaScript with **zero** native Node bindings (no `node-pty`, no `better-sqlite3`, no `node-gyp`, no `asarUnpack` native addons).
   - Enforce zero business logic and zero business IPC in Electron. Preload exposes only the thin OS-shell contract (`window.__MALTOR_DESKTOP__` defined in `@maltor/contract/desktop-bridge`) over `contextBridge` with `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`, and `webSecurity: true`.
   - Serve bundled `apps/web/dist` assets over a traversal-guarded privileged custom protocol (`app://maltor`) with explicit CSP rather than `file://`. Enable Electron Fuses on packaged builds (`RunAsNode: false`, `EnableNodeCliInspectArguments: false`, `OnlyLoadAppFromAsar: true`).
   - Use unified hidden titlebars across all three desktop operating systems with standard Chromium CSS drag regions (`-webkit-app-region: drag` / `no-drag`) in `@maltor/ui` layouts: macOS `hiddenInset` with empirically calibrated traffic lights (`titlebarInset: "leading"`), Windows and Linux `titleBarStyle: "hidden"` with native `titleBarOverlay` (`height: 44`, dynamically synced to the active theme and background color, `titlebarInset: "trailing"`, preserving Windows 11 Snap Layouts), and `draggableTitlebar: true` on all desktop platforms.
   - Remove Linux `WebKitGTK` blur/backdrop-filter degradation from `@maltor/ui` since the Linux desktop renderer is Chromium.

2. **Rust `maltord` single-binary sidecar runtime (`apps/daemon` + `crates/daemon-core`)**:
   - Retain the entire Rust runtime untouched in `crates/*` and `apps/daemon` (`maltord`). Desktop builds bundle a target-matched `maltord` binary (compiled **without** `embed-web` to avoid duplicating `apps/web/dist`) under `extraResources/bin/maltord` (`maltord.exe` on Windows).
   - Standalone `maltord` CLI/server distributions continue to support `embed-web` (`maltord start --web`) unchanged.
   - Desktop startup follows the same two-mode attachment model:
     - **`AttachedExternal`**: probe `MALTOR_DEV_RUNTIME_FILE` or the default data-directory `runtime.json` (`0600`) against numeric loopback `GET /api/v1/system/info` with Bearer auth and `daemonInstanceId` parity. If verified, attach non-destructively and never terminate the external daemon on desktop exit.
     - **`ManagedSidecar`**: otherwise spawn the bundled `maltord` binary with `--fallback-ephemeral-port`, `--ready-stdout`, and `--parent-stdin-eof`. `maltord` writes a single non-secret readiness JSON frame to `stdout` (logs remain strictly on `stderr`), never accepts or prints credentials on argv/stdout, and writes credentials atomically to `0600` `runtime.json` for Electron to read and verify.
   - **Cross-platform graceful shutdown and zero-orphan cleanup**: Electron keeps the sidecar's `stdin` pipe open and closes it (`stdin.end()`) on explicit quit. `maltord --parent-stdin-eof` treats `stdin` EOF identically to `SIGINT`/`SIGTERM`, running its full bounded graceful shutdown (`HTTP -> WS -> domains -> PTYs -> process trees -> SQLite -> runtime.json -> lock`) on macOS, Linux, and Windows alike (avoiding Windows `TerminateProcess` dirty exits) and guaranteeing kernel-enforced cleanup if Electron crashes or receives `SIGKILL`.

3. **Loopback `Origin` and `Host` security boundary**:
   - Replace Tauri WebView origin defaults (`tauri://localhost`, `http(s)://tauri.localhost`) in `crates/daemon-core` `OriginHostPolicy` with the Electron custom scheme origin `app://maltor` for loopback binds, retaining strict `Host` validation, no wildcards, no `null` origin, and numeric `127.0.0.1` MCP advertising.
   - All business HTTP and WebSocket traffic continues to flow exclusively over `127.0.0.1` via `@maltor/contract`, keeping identical semantics for local and remote hosts.

4. **Shell updates and running-agent continuity**:
   - **Renderer crashes or reloads** never interrupt the `maltord` sidecar; clients reconnect and replay via `(daemonInstanceId, lastSeq)`.
   - **`AttachedExternal` hosts** (standalone/system `maltord` services or remote hosts) survive desktop shell updates with zero agent interruption; the updated Electron shell re-attaches automatically.
   - **`ManagedSidecar` updates** never silently interrupt active runs: `electron-updater` downloads in the background, defers restart whenever `hasBlockingWork` is active, and requires user confirmation before gracefully stopping the managed sidecar via `stdin` EOF and invoking `quitAndInstall()` (preventing Windows binary file-lock failures and shell/daemon version skew).

5. **Packaging, dual-binary signing, and `$0` update delivery**:
   - Replace Tauri bundler/updater with `electron-builder` and `electron-updater` publishing per-architecture artifacts (macOS `arm64` and `x64` split bundles rather than universal binaries; Windows `x64`/`arm64` NSIS; Linux `x64`/`arm64` AppImage and `.deb`) plus standalone `maltord` (`embed-web`) binaries to GitHub Releases and Cloudflare R2 (`releases.maltorai.com`), keeping HTTPS-only `MALTOR_UPDATER_ENDPOINTS` overrides.
   - Code signing and notarization must sign both the Electron shell and the bundled `extraResources/bin/maltord[.exe]` binary (macOS Developer ID + Hardened Runtime + Apple notarization; Windows Authenticode). On unsigned macOS builds—where Squirrel.Mac prohibits in-place replacement—the updater degrades gracefully to update detection plus external download navigation.

## Rejected Alternatives

| Alternative | Why rejected |
| --- | --- |
| Keep Tauri v2 + in-process `daemon-core` | Ongoing three-engine WebView divergence (`WKWebView`/`WebView2`/`WebKitGTK`), forced Linux visual degradation, heavy Linux GTK/WebKitGTK CI toolchains, slower Rust workspace compiles, and lack of uniform real-window Playwright E2E. |
| Electron + Node.js daemon (`node-pty` / `better-sqlite3`) | Reintroduces native C++ ABI rebuild friction, Electron-version coupling, and duplicates an already-verified pure-Rust daemon core. |
| Detach managed `maltord` across `quitAndInstall()` | Fails on Windows due to executable file locking inside the install directory, introduces shell/daemon protocol skew, and risks orphaned sidecar binaries. |
| macOS Universal Electron bundle | Doubles both Chromium and Rust binary payload (>220 MB) for minimal benefit over explicit `arm64` and `x64` downloads. |

## Consequences

- **Unified Chromium rendering and real desktop E2E**: eliminates WebView-engine drift across macOS, Windows, and Linux and restores Playwright `_electron` real-window verification.
- **Cleaner toolchain separation**: Cargo workspace builds pure Rust runtime crates (`crates/*` + `apps/daemon`) without Tauri proc-macros or Linux WebKitGTK system headers; `pnpm` workspace owns all JS/TS client shells including `apps/desktop`.
- **Larger installer and higher baseline RAM**: installers grow from ~15 MB to ~110–130 MB and idle desktop RAM increases by ~150–300 MB—an accepted trade-off for a developer-oriented AI workbench.
- **OS signing prerequisite for macOS in-place auto-updates**: unlike Tauri's standalone minisign updater, `electron-updater` on macOS requires a Developer ID signed and notarized bundle to apply updates in place; unsigned builds fall back to notifying and linking users to downloads.
- **Dual-binary signing requirement**: release pipelines must explicitly sign the bundled `maltord` sidecar alongside the Electron shell on macOS and Windows.

## Revisit Triggers

- Revisit the default `ManagedSidecar` lifecycle once a first-class user-level `maltord` background service installer (`launchd` / `systemd --user` / Windows Task Scheduler) and restart-resumable agent turn continuation are available, enabling zero-interruption local shell updates by default.
- Revisit Electron packaging or installer footprint if distribution expands to bandwidth-constrained or non-developer audiences where ~120 MB installers become a material barrier.
