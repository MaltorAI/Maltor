# WAVE-3B: 三大 WebView 引擎（`WKWebView` / `WebKitGTK` / `WebView2`）兼容打磨

> [!NOTE]
> **已归档（Superseded by [ADR 006](../../docs/adrs/006-electron-thin-shell-and-rust-sidecar.md) / `WAVE-E1`–`E2`）**：仅保留为历史验收留档。

- Status: Verified <!-- Spec Ready | In Progress | In Audit | Verified -->
- Tier: T2 <!-- T2 | T3 -->
- Packages: `apps/desktop-tauri, packages/ui, apps/web`
- Out of Scope: `跨端 HostConnectionPool 下沉至 packages/contract 与粗指针触控热区放大（归 WAVE-3C）、退役旧 Electron apps/desktop（归 Wave 4A）`

## Acceptance Criteria

- [x] **AC-1（macOS `WKWebView` 后台节流免疫与前台游标快速追平）**：所有轮次推进、审批租约计时、PTY 流与子进程心跳 100% 驻留 Rust `daemon-core`；前端切入后台（`visibilityState === "hidden"`）时暂停冗余客户端心跳定时器以避免 `WKWebView` 定时器冻结引发误判掉线，切回前台或窗口重新获焦时立即触发连接探活与基于 `{ daemonInstanceId, lastSeq }` 的无损增量补齐；macOS 桌面窗口启用 `Overlay` 标题栏与 `44px` 红绿灯安全内边距。
- [x] **AC-2（Linux `WebKitGTK` 零模糊渲染降级、DMABUF 防黑屏开关与双栈平台标识）**：`apps/web/src/lib/platform/` 与 `packages/ui/src/styles/globals.css` 统一兼容新旧平台标识（`macos`/`darwin`、`windows`/`win32`、`linux`）；在 `html[data-platform="linux"]` 下通过 CSS 强制禁用 `backdrop-filter` / `-webkit-backdrop-filter`（回退纯 OKLCH 实色/半透明表面）并在 `composer-controls.tsx` Web Animations 中跳过 `filter: blur(...)` 仅保留透明度/位移过渡；`apps/desktop-tauri` 在 Linux GTK 初始化前提供可测试的 `WEBKIT_DISABLE_DMABUF_RENDERER` 环境策略开关，且 `color-scheme` 与原生壳亮暗主题双向同步。
- [x] **AC-3（Windows `WebView2` 原生拖放解耦、默认启动参数保护与开发态监听隔离）**：`apps/desktop-tauri` 主窗口显式禁用 Tauri 原生文件拖放拦截（`dragDropEnabled: false` / `disable_drag_drop_handler`）以保障页面内 HTML5 Drag-and-Drop 正常工作，同时配合前端冒泡期未处理 `Files` 拖放守卫（`DN-23`）阻止外部文件拖入导航替换整个工作台；保持 `WebView2` 默认浏览器安全/性能参数不被覆盖，配置 `640×480` 最小窗口尺寸与去白屏窗口状态记忆（不含 `VISIBLE` 标志）；`apps/web/vite.config.ts` 忽略 Rust `target/` 与 `apps/desktop-tauri/` 编译产物变动以防开发态热重载风暴。
- [x] **AC-4（跨平台契约单测与回归门禁）**：为 Linux DMABUF 预启动环境策略、双栈平台标识归一化、Linux 禁模糊动画分支与前端未处理文件拖放/打包快捷键守卫补齐参数化单元测试，且 `pnpm check`、`pnpm test:e2e:design` 全绿通过。

## Verification Evidence

- **AC-1**: All run timers/heartbeats/leases run in Rust `daemon-core`; `@maltor/contract/hosts` suspends client ping/pong timers when `notifyVisibilityChange(false)` fires and probes/reconnects immediately with `{ daemonInstanceId, lastSeq }` on `visibilitychange` / `pageshow` / `onWindowFocusChange(true)`; macOS window configures `TitleBarStyle::Overlay` + `44px` traffic-light inset (`apps/desktop-tauri/src/platform.rs`).
- **AC-2**: `apps/web/src/lib/platform/runtime.ts`, `packages/ui/src/blocks/composer/text.ts`, and `packages/ui/src/styles/globals.css` support dual `darwin|macos`, `win32|windows`, and `linux` identifiers; `globals.css` enforces `-webkit-backdrop-filter: none !important; backdrop-filter: none !important;` under `html[data-platform="linux"]`; `composer-controls.tsx` omits `filter: "blur(...)"` keyframes on Linux; `apps/desktop-tauri/src/platform.rs` implements safe pre-GTK `WEBKIT_DISABLE_DMABUF_RENDERER=1` re-exec policy (`resolve_linux_dmabuf_policy`).
- **AC-3**: `apps/desktop-tauri/src/lib.rs` configures `.disable_drag_drop_handler()` (`dragDropEnabled: false`), `640×480` min size, `tauri-plugin-window-state` without `VISIBLE`, and untouched WebView2 default browser args, paired with `guardUnhandledFileDrop` (`DN-23`) in `apps/web/src/lib/platform/runtime.ts`; `apps/web/vite.config.ts` ignores `**/target/**`, `**/apps/desktop-tauri/**`, and `**/src-tauri/target/**`.
- **AC-4**: `apps/web/src/lib/platform/runtime.test.ts` (20 tests), `packages/ui/src/blocks/composer/composer.test.tsx`, `apps/desktop-tauri/src/platform.rs` DMABUF matrix tests, `pnpm check`, and `pnpm test:e2e:design` (`1/1`) all pass.
- **TDD Receipt**:
  1. Seam & failures covered: `apps/web/src/lib/platform` dual-platform normalization, UA fallback, unhandled file-drop guard, packaged shortcut guard, `FlowText` Linux WebKitGTK blur-free keyframes, and `resolve_linux_dmabuf_policy` Wayland+NVIDIA/env matrix.
  2. Red: `runtime.test.ts`, `shortcuts.test.ts` (`macos` resolved `"windows"`), `desktop-shell-routing.test.ts` (`macos` returned `true`), and `composer.test.tsx` (`linuxHasFilter: true`) failed prior to implementation.
  3. Green: `pnpm --filter @maltor/ui test && pnpm --filter @maltor/web test && cargo test -p maltor-desktop && pnpm test:e2e:design` passed with 0 errors.
- **Compromises / Uncovered**: Hardware-specific Linux Wayland + NVIDIA DMABUF driver behavior is verified via deterministic `resolve_linux_dmabuf_policy` unit matrix and Ubuntu 24.04 WebKitGTK build gate.
