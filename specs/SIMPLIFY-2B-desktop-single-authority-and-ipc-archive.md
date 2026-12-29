# SIMPLIFY-2B: 桌面端单权威源收敛与未用 IPC 归档留档

- Status: Verified <!-- Spec Ready | In Progress | In Audit | Verified -->
- Tier: T2 <!-- T2 | T3 -->
- Packages: `packages/contract`, `apps/desktop`, `apps/web`, `docs/notes`
- Out of Scope: `crates/daemon-core` 基础设施去重与 `scripts/dev.mjs` / `packages/ui` 清理（留至 `SIMPLIFY-2C`）。

## Acceptance Criteria

- [x] **AC-1（5 个未用 IPC 完整归档并双处留档）**：`archive/desktop-ipc-primitives` 分支与带注释标签 `archive/desktop-ipc-primitives-2026-12` 指向清理前完整基线（`6f9a30c`）；`docs/notes/archived-desktop-ipc.md`、`docs/notes/README.md` 与 `apps/desktop/AGENTS.md`（保持 `<= 1.5 KB`）清晰记录分支、标签、提交 SHA、5 个原语（`pickDirectory`/`showNotification`/`setBadgeCount`/`setProgressBar`/`confirmDialog`）对应文件清单与恢复命令；随后从 `packages/contract/src/desktop-bridge.ts`、`apps/desktop/src/{preload,main}` 中移除这 5 个无生产调用原语，并将仅桌面落盘用的 `DesktopWindowStateSchema` 迁入 `apps/desktop/src/main/window-state.ts`。
- [x] **AC-2（主题与缩放单权威源，消除防回声握手环）**：`packages/ui` `themeStore` 成为主题与背景色唯一持久化权威，从 `shell-prefs.ts` 移除 `themeSource`/`backgroundColor` 持久化并改用单 Zod 对象校验，`desktop-theme-sync.ts` 删除多标志防回声握手与假切换往返；Main 进程 `shell-prefs.json` 成为缩放唯一权威，Preload `setZoomFactor` 仅发 IPC（不再先调 `webFrame.setZoomFactor`），Renderer 删除 `localStorage["maltor.desktop.zoomFactor"]` 与启动覆盖推送。
- [x] **AC-3（`open-target` Preload 缓冲替代双通道握手 + IPC 样板收口）**：Preload 模块加载时挂载单一 `ipcRenderer.on(openTarget)` 缓冲数组，`onOpenTarget(cb)` 订阅即回放缓冲，删除 `openTargetReady`/`openTargetNotReady` 双通道与 React StrictMode refcount 状态机；仅在不可信边界 `ipcMain` 执行一次 Zod 校验（移除 Preload 侧重复 Zod 校验），抽取 `onChecked` 收口 sender 校验并移除 `ipc.ts` 冗余 `IPC_*` 转发别名；`desktop-shell-routing.ts` 复用 `SettingsTab` 与单一 basename helper 并清死导出。
- [x] **AC-4（桌面实窗 E2E 与全仓门禁通过）**：全仓 `pnpm check` 与真实 Electron 实窗 E2E（`pnpm test:e2e:electron`）全绿。

## Verification Evidence

- **AC-1**: `archive/desktop-ipc-primitives` 分支与 `archive/desktop-ipc-primitives-2026-12` 标签固定在基线 `6f9a30c`；`docs/notes/archived-desktop-ipc.md`、`docs/notes/README.md` 与 `apps/desktop/AGENTS.md` 均已留档；5 个无调用原语（`pickDirectory`/`showNotification`/`onNotificationClick`/`setBadgeCount`/`setProgressBar`/`confirmDialog`）已从 `packages/contract/src/desktop-bridge.ts` 与 `apps/desktop` 清理，`DesktopWindowStateSchema` 迁至 `apps/desktop/src/main/window-state.ts`。
- **AC-2**: `apps/desktop/src/main/shell-prefs.ts` 改为单 Zod schema 仅持久化 `zoomFactor`（保留 0700/0600 原子读写）；`apps/web/src/lib/desktop-theme-sync.ts` 删除多标志防回声握手与假切换往返；`preload/index.ts` `setZoomFactor` 仅走 IPC，`apps/web/src/features/settings/zoom.ts` 删除 `localStorage` 双存与启动覆盖推送，共享 `DESKTOP_ZOOM_STEP`。
- **AC-3**: `preload/index.ts` 启动时挂单 `ipcRenderer.on(openTarget)` 缓冲并由 `onOpenTarget` 回放，删除 `openTargetReady`/`openTargetNotReady` 双通道与 refcount；移除 Preload 重复 Zod 校验，仅在 `ipcMain` 单点校验；`ipc.ts` 抽取 `onChecked` 并删 `IPC_*` 转发别名；`desktop-shell-routing.ts` 复用 `SettingsTab` 与 `extractTargetBasename`。
- **AC-4**: `pnpm test:e2e:electron`（真实 Electron 实窗 + 真 `maltord` 6.2s 绿灯）与全仓 `pnpm check` 全绿，净删约 973 行代码。
- **TDD Receipt**:
  1. **Seam & failures covered**: `shell-prefs.ts`（损坏/超限/非普通文件回退、zoom clamp）、`desktop-theme-sync.ts`（首屏 hydration、OS 切换、强制主题隔离、预览不染原生壳）、`zoom.ts`（单权威同步与边界 clamp）、`ipc.ts`（`assertAllowedSender` 拒绝非授权发送者与非法 payload）、`open-targets.ts` + `electron-smoke.spec.ts`（真实窗口深链与 sidecar 生命周期）。
  2. **Red**: 清理 5 个 IPC 与 `DesktopWindowState` 后经编译/单测/lint 暴露 `apps/desktop` 需显式声明 `zod` 依赖及 mock bridge 残余，逐一修复。
  3. **Green**: `pnpm exec vitest run packages/contract apps/desktop apps/web`（403/403）、`pnpm test:e2e:electron`（1/1，6.2s）、`pnpm check` 全绿。
- **Compromises / Uncovered**: `buildConfirmDialogMessageBoxOptions` 仍保留在 `apps/desktop/src/main/ipc.ts` 仅供主进程原生退出确认框使用。
