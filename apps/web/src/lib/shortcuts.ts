import type {
  ConflictBehavior,
  HotkeyCallbackContext,
  HotkeyPlatform,
  UseHotkeyTarget,
} from "@tanstack/react-hotkeys";
import {
  detectPlatform,
  formatForDisplay,
  useDefaultHotkeysOptions,
  useHotkey,
} from "@tanstack/react-hotkeys";

import { focusScopeManager } from "@/lib/focus-scope";
import {
  isLinuxPlatform,
  isMacPlatform,
  isWindowsPlatform,
} from "@/lib/platform";

/** Single declarative source of truth for Maltor desktop/web platform shortcuts. */
export const APP_SHORTCUTS = {
  openSettings: "Mod+,",
  toggleSidebar: "Mod+B",
  toggleTerminal: "Mod+J",
  toggleInspect: "Mod+Alt+B",
  swapPanes: "Mod+Shift+S",
} as const;

export type AppShortcutId = keyof typeof APP_SHORTCUTS;

export type AppShortcutHandler = (
  event: KeyboardEvent,
  context: HotkeyCallbackContext
) => void;

export interface UseAppShortcutOptions {
  /** Soft-disables firing while keeping the registration conflict-checked. */
  readonly enabled?: boolean | (() => boolean);
  /** Allows firing while a `dialog-drawer` scope is active (defaults to `true` for `openSettings`). */
  readonly allowInDialog?: boolean;
  /** Explicit platform override; defaults to provider platform or `resolveHotkeyPlatform()`. */
  readonly platform?: HotkeyPlatform;
  readonly conflictBehavior?: ConflictBehavior;
  readonly ignoreInputs?: boolean | "auto";
  readonly preventDefault?: boolean | "always";
  readonly stopPropagation?: boolean;
  readonly requireReset?: boolean;
  readonly target?: UseHotkeyTarget;
}

/** Resolves the active `HotkeyPlatform`, prioritizing the Electron desktop bridge when present. */
export const resolveHotkeyPlatform = (): HotkeyPlatform => {
  const desktopPlatform = globalThis.window?.__MALTOR_DESKTOP__?.platform;
  if (isMacPlatform(desktopPlatform)) {
    return "mac";
  }
  if (isWindowsPlatform(desktopPlatform)) {
    return "windows";
  }
  if (isLinuxPlatform(desktopPlatform)) {
    return "linux";
  }
  return detectPlatform();
};

/** Formats an application shortcut for tooltips and menus (`⌘B` on macOS, `Ctrl+B` on Win/Linux). */
export const formatAppShortcut = (
  id: AppShortcutId,
  platform: HotkeyPlatform = resolveHotkeyPlatform()
): string =>
  // oxlint-disable-next-line typescript/no-deprecated -- Non-component formatter passes explicit platform per TanStack Hotkeys guidance.
  formatForDisplay(APP_SHORTCUTS[id], {
    platform,
    ...(platform === "mac" ? { separatorToken: "" } : {}),
  });

/**
 * Registers a declarative Maltor shortcut via `@tanstack/react-hotkeys` with focus-scope safety:
 * - Yields `Ctrl+*` shortcuts to xterm PTY on non-macOS while terminal scope is active;
 *   macOS `Cmd+*` (`metaKey`) does not conflict with terminal `Ctrl+*` and stays active.
 * - Allows `openSettings` (`Mod+,`) inside dialogs/inputs; blocks background workspace shortcuts
 *   while a modal `dialog-drawer` scope is active unless `allowInDialog` is explicitly set.
 */
export const useAppShortcut = (
  id: AppShortcutId,
  handler: AppShortcutHandler,
  options?: UseAppShortcutOptions
): void => {
  const providerDefaults = useDefaultHotkeysOptions();
  const effectivePlatform =
    options?.platform ?? providerDefaults.platform ?? resolveHotkeyPlatform();
  const allowInDialog = options?.allowInDialog ?? id === "openSettings";
  const callerEnabled = options?.enabled;

  useHotkey(
    APP_SHORTCUTS[id],
    (event, context) => {
      handler(event, context);
    },
    {
      ...(options?.conflictBehavior === undefined
        ? {}
        : { conflictBehavior: options.conflictBehavior }),
      ...(options?.ignoreInputs === undefined
        ? {}
        : { ignoreInputs: options.ignoreInputs }),
      ...(options?.preventDefault === undefined
        ? {}
        : { preventDefault: options.preventDefault }),
      ...(options?.stopPropagation === undefined
        ? {}
        : { stopPropagation: options.stopPropagation }),
      ...(options?.requireReset === undefined
        ? {}
        : { requireReset: options.requireReset }),
      ...(options?.target === undefined ? {} : { target: options.target }),
      platform: effectivePlatform,
      enabled: () => {
        if (
          typeof callerEnabled === "function"
            ? !callerEnabled()
            : callerEnabled === false
        ) {
          return false;
        }
        const activeScope = focusScopeManager.getActiveScope();
        // On Win/Linux, Mod resolves to Ctrl and must yield to terminal PTY apps (e.g. tmux Ctrl+B).
        if (activeScope === "terminal" && effectivePlatform !== "mac") {
          return false;
        }
        if (activeScope === "dialog-drawer" && !allowInDialog) {
          return false;
        }
        return true;
      },
    }
  );
};
