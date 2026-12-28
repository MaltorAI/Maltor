# Archived Desktop Shell IPC Primitives

Five tested, security-hardened Electron shell IPC primitives were removed from the active `MaltorDesktopBridge` surface during **`SIMPLIFY-2B`** because `apps/web` has no production UI callers for them yet. Rather than deleting their implementation and tests permanently, they are preserved intact in Git history so future features can restore them directly without rewriting validation, sender checks, or tests from scratch.

## Archive Reference

| Field               | Value                                      |
| ------------------- | ------------------------------------------ |
| **Branch**          | `archive/desktop-ipc-primitives`           |
| **Annotated Tag**   | `archive/desktop-ipc-primitives-2026-12`   |
| **Baseline Commit** | `6f9a30cc0fe525af27cf81ab00e9e5d2a5e8a717` |

## Archived Primitives (5)

| Primitive | Purpose | Original Files in Archive Tag |
| --- | --- | --- |
| `pickDirectory()` | Native OS directory picker dialog | `packages/contract/src/desktop-bridge.ts`, `apps/desktop/src/shared/ipc-channels.ts`, `apps/desktop/src/preload/index.ts`, `apps/desktop/src/main/ipc.ts` |
| `showNotification(payload)` + `onNotificationClick(cb)` | Native OS notification with route-click focus/dispatch | `packages/contract/src/desktop-bridge.ts` (`DesktopNotificationPayloadSchema`, `DesktopNotificationClickPayloadSchema`), `apps/desktop/src/preload/index.ts`, `apps/desktop/src/main/ipc.ts` |
| `setBadgeCount(count)` | Dock / taskbar badge count (`0..9999`) | `packages/contract/src/desktop-bridge.ts`, `apps/desktop/src/preload/index.ts`, `apps/desktop/src/main/ipc.ts`, `apps/desktop/src/main/index.ts` (`updateBadgeCount`) |
| `setProgressBar(state)` | Dock / taskbar progress bar (`none`/`normal`/`indeterminate`/`error`/`paused`) | `packages/contract/src/desktop-bridge.ts` (`DesktopProgressBarStateSchema`), `apps/desktop/src/preload/index.ts`, `apps/desktop/src/main/ipc.ts` |
| `confirmDialog(options)` | Native OS confirmation dialog (`info`/`warning`/`error`/`question`, destructive ordering) | `packages/contract/src/desktop-bridge.ts` (`DesktopConfirmDialogOptionsSchema`), `apps/desktop/src/preload/index.ts`, `apps/desktop/src/main/ipc.ts` |

Corresponding unit tests are preserved in the same tag under `apps/desktop/src/main/ipc.test.ts` and `packages/contract/test/conformance/contract.test.ts`.

## How to Inspect or Restore

```bash
# Inspect any archived file directly without switching branches
git show archive/desktop-ipc-primitives-2026-12:apps/desktop/src/main/ipc.ts
git show archive/desktop-ipc-primitives-2026-12:packages/contract/src/desktop-bridge.ts

# Compare against current HEAD to cherry-pick a specific primitive back
git diff HEAD archive/desktop-ipc-primitives-2026-12 -- apps/desktop/src/main/ipc.ts
```

When restoring any primitive, follow the post-`SIMPLIFY-2B` rule: validate payloads **once** at the untrusted `ipcMain` boundary (no duplicate Zod validation in preload).
