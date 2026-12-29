# WAVE-3A: Tauri v2 桌面薄壳与同进程 `daemon-core` 回环嵌入

> [!NOTE]
> **已归档（Superseded by [ADR 006](../../docs/adrs/006-electron-thin-shell-and-rust-sidecar.md) / `WAVE-E2`）**：仅保留为历史验收留档。

- Status: Verified <!-- Spec Ready | In Progress | In Audit | Verified -->
- Tier: T3 <!-- T2 | T3 -->
- Packages: `crates/daemon-core, apps/daemon, apps/desktop-tauri, .github/workflows/ci.yml`
- Out of Scope: `退役旧 Electron apps/desktop 与旧 TS apps/daemon（归 Wave 4A）、Tauri Updater 签名与 Cloudflare 双源发布（归 Wave 4B）、满血原生 Agent 驱动（归 Wave 5）`

## Acceptance Criteria

- [x] **AC-1（零跨 `apps/*` 依赖的回环宿主下沉与安全红线）**：将纯 Rust 回环传输与无头宿主编排（`axum` OpenAPI v1 `/api/v1/*` + `/healthz` + `/readyz`、`/ws`、`rmcp` Streamable HTTP `/mcp`、`DaemonHost` 启停与已运行实例探测，不含 `clap`、`rust-embed` 或任何 Tauri 依赖）下沉至 `crates/daemon-core/src/transport/**` 并由 `apps/daemon` 透明重导出；`apps/desktop-tauri`（`maltor-desktop`，`AGPL-3.0-only`）仅依赖 `maltor-daemon-core`、`maltor-contract` 与官方 Tauri v2 插件，零依赖 `apps/daemon`、零启用 `embed-web`、零引入违规原生/TLS FFI（`openssl-sys`、`ring`、`aws-lc-sys`、`rustls`、`libgit2`），生产代码零 `.unwrap()` / `.expect()`、`unsafe_code = "forbid"`，`AGENTS.md <= 1.5 KB`。
- [x] **AC-2（同进程 `127.0.0.1` 嵌入与系统级 `maltord` 自动探测复用）**：`apps/desktop-tauri` 启动时优先探测 `MALTOR_DEV_RUNTIME_FILE` 或数据目录 `runtime.json` 指向的本地活动 `maltord`（通过带 `Bearer` 鉴权与 `daemonInstanceId` 校验的数字回环 `/api/v1/system/info` 探针验证）；若已存在合法实例则以 `AttachedExternal` 模式复用其凭据且桌面退出时绝不误杀外部 `maltord`；否则以 `EmbeddedInProcess` 模式在同进程 `tokio` 运行时拉起 `127.0.0.1` 回环宿主（若默认端口被非 Maltor 进程占用可安全回退随机回环端口 `0`），并在应用退出时执行幂等有序停机回收全部子进程与锁文件。
- [x] **AC-3（零业务 IPC 铁律、Tauri v2 `capabilities` ACL 与 `window.__MALTOR_DESKTOP__` 完整契约）**：严格采用 Tauri v2 `capabilities/*.json` 最小权限声明（零 v1 `allowlist`、零业务 `#[tauri::command]`），通过 `WebviewWindowBuilder::initialization_script` 注入与 `packages/contract/src/desktop-bridge.ts` 完全兼容的 `window.__MALTOR_DESKTOP__` 薄壳桥接（无需 `apps/web` 引入 `@tauri-apps/*` 耦合）：覆盖本地守护进程凭据读取、目录选择器、严格 `http/https/mailto` 白名单的 `openExternal`、`maltor://` 与文件路径校验入队（拦截控制字符与超长输入）、主题同步与 `shell-prefs.json` 持久化、受控 `0.75..=1.75` 缩放、仅后台触发的原生通知、角标/进度条、平台按钮顺序对齐的确认弹窗、按需登录启动项（macOS/Windows 支持、Linux `supported: false`）与文档编辑态。
- [x] **AC-4（托盘驻留、单实例唤醒、原生菜单与阻塞任务退出守卫）**：接入单实例锁（二次启动聚焦主窗口并转发深链/文件打开目标）；关闭主窗口时阻止销毁并隐藏驻留系统托盘（提供托盘 Show / Settings / Quit 菜单、点击唤醒与 macOS 模板图标）；挂载包含完整预定义 Edit 子菜单（保留 WebView `Cmd/Ctrl+C/V/X/A/Z`）与 Shell 快捷键菜单；显式退出时尊重 `reportBeforeQuitStatus` 阻塞任务确认守卫。
- [x] **AC-5（真实回环宿主集成测试与三端 CI 编译门禁）**：在 `crates/daemon-core` / `apps/desktop-tauri` 编写覆盖 5 类失败模式（畸形 URL/深链拒绝、外部 `maltord` 探针失配/超时回退内嵌、端口占用回退、附着模式退出不杀外部宿主、内嵌模式退出零残留回收）的真实回环集成测试；更新 `.github/workflows/ci.yml` 安装 Ubuntu WebKitGTK/AppIndicator 系统构建依赖，确保 `cargo clippy --workspace --all-targets -- -D warnings` 与 `cargo test --workspace` 全绿且不破坏现有 Electron E2E。

## Verification Evidence

- **AC-1**: `crates/daemon-core/src/transport/{mod,state,error,http,ws,mcp,host}.rs` owns pure loopback HTTP/WS/MCP transport (`axum` + `rmcp`, zero `clap`/`rust-embed`/`tauri`); `apps/daemon` transparently re-exports `maltor_daemon_core::transport::*`; `cargo tree -p maltor-desktop -e normal` verified zero `maltord`, `rust-embed`, `openssl-sys`, `ring`, `aws-lc-sys`, `rustls`, `native-tls`, or `libgit2`; `crates/daemon-core/AGENTS.md` = `1483 B`, `apps/daemon/AGENTS.md` = `1308 B`, `apps/desktop-tauri/AGENTS.md` = `1302 B` (`<= 1536 B`).
- **AC-2**: `attach_or_start_local_daemon` + `probe_external_daemon` (`crates/daemon-core/src/transport/host.rs`) and `DesktopDaemonManager` (`apps/desktop-tauri/src/daemon.rs`) verify loopback `/api/v1/system/info` with `Bearer` auth and matching `daemonInstanceId`, attaching non-destructively in `AttachedExternal` mode or booting in-process on `127.0.0.1` with ephemeral port-`0` fallback on `AddrInUse` and idempotent `ShutdownCoordinator` cleanup on exit.
- **AC-3**: `apps/desktop-tauri/capabilities/default.json` declares Tauri v2 ACL (zero v1 `allowlist`); `apps/desktop-tauri/src/commands.rs` + `src/bridge.js.tpl` expose only thin OS shell primitives implementing all 21 `MaltorDesktopBridge` members on frozen `window.__MALTOR_DESKTOP__` (`security.rs` strict `http/https/mailto` + `maltor://` validation, `prefs.rs` `0600` `shell-prefs.json` + `0.75..=1.75` zoom clamping).
- **AC-4**: `apps/desktop-tauri/src/{lib,tray,menu,lifecycle,open_targets}.rs` wire `tauri-plugin-single-instance` (`deep-link`), close-to-tray (`prevent_close` + `hide`), template tray icon + Show/Settings/Quit menu, macOS App + full predefined Edit submenu (`Cmd/Ctrl+C/V/X/A/Z`), and `QuitCoordinator` blocking-work confirmation guard.
- **AC-5**: `cargo test -p maltor-daemon-core --test embedded_or_attached_host` (`5/5`), `cargo test -p maltor-desktop` (`7/7`), `cargo clippy --workspace --all-targets -- -D warnings`, and `pnpm test:e2e:electron` (`1/1`) all pass; `.github/workflows/ci.yml` installs Ubuntu WebKitGTK/AppIndicator headers.
- **TDD Receipt**:
  1. Seam & failures covered: `attach_or_start_local_daemon` & `apps/desktop-tauri` shell contracts (`security`, `open_targets`, `prefs`, `platform`, `daemon`, `lifecycle`, `commands`) covering hostile/credentialed/hostless URLs & queue cap (`32`), corrupt/stale `runtime.json` & TCP timeout fallback, `AddrInUse` port-`0` fallback, non-destructive external attach `stop()`, and zero-business-IPC guard.
  2. Red: `cargo test -p maltor-daemon-core --test embedded_or_attached_host` failed `0/5` before implementing probe/attach; `cargo test -p maltor-desktop` failed `0/5` initially and caught WHATWG `http:///no-host` normalization (`4/5`) before strict authority check.
  3. Green: `cargo clippy --workspace --all-targets -- -D warnings && cargo test -p maltor-daemon-core -p maltord -p maltor-desktop` passed with 0 warnings.
- **Compromises / Uncovered**: Interactive live-GUI rendering (macOS traffic-light visual alignment, GNOME AppIndicator tray click, Windows WebView2 interactive drag) relies on CI compilation + headless contract suites locally and live desktop sessions for visual confirmation.
