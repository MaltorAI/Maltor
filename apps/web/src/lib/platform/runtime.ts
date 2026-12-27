import type { DesktopPlatform } from "@maltor/contract";

/** Accepts both legacy Electron (`darwin`/`win32`) and Tauri/Rust contract (`macos`/`windows`) identifiers. */
export type AnyDesktopPlatform = DesktopPlatform | "macos" | "windows";

export interface DesktopShellGuardBridge {
  readonly platform: AnyDesktopPlatform;
  readonly isPackaged?: boolean;
  readonly isWindowFocused: () => Promise<boolean>;
  readonly onWindowFocusChange: (
    listener: (focused: boolean) => void
  ) => () => void;
}

export interface InstallDesktopShellGuardsOptions {
  readonly window?: Window | undefined;
  readonly document?: Document | undefined;
  readonly bridge?: DesktopShellGuardBridge | undefined;
}

/** Returns true for both legacy `"darwin"` and contract `"macos"` identifiers. */
export const isMacPlatform = (platform: string | null | undefined): boolean =>
  platform === "darwin" || platform === "macos";

/** Returns true for both legacy `"win32"` and contract `"windows"` identifiers. */
export const isWindowsPlatform = (
  platform: string | null | undefined
): boolean => platform === "win32" || platform === "windows";

/** Returns true for Linux desktop identifiers. */
export const isLinuxPlatform = (platform: string | null | undefined): boolean =>
  platform === "linux";

/**
 * Normalizes Electron (`darwin`/`win32`/`linux`), Tauri/Rust (`macos`/`windows`/`linux`),
 * or browser user-agent strings to Maltor's canonical DOM `data-platform` values.
 */
export const normalizeHostPlatform = (
  platform?: string | null,
  userAgent?: string
): DesktopPlatform => {
  if (isMacPlatform(platform)) {
    return "darwin";
  }
  if (isWindowsPlatform(platform)) {
    return "win32";
  }
  if (isLinuxPlatform(platform)) {
    return "linux";
  }
  const ua = (userAgent ?? globalThis.navigator?.userAgent ?? "").toLowerCase();
  if (ua.includes("win")) {
    return "win32";
  }
  if (ua.includes("linux")) {
    return "linux";
  }
  return "darwin";
};

/** Prevents unhandled external file drops from navigating the webview away from the app (DN-23). */
export const guardUnhandledFileDrop = (event: DragEvent): void => {
  if (
    !event.defaultPrevented &&
    event.dataTransfer?.types.includes("Files") === true
  ) {
    event.preventDefault();
  }
};

// Disable accidental Ctrl/Cmd + scroll wheel browser zoom while preserving deliberate Route A zoom.
const guardCtrlWheelZoom = (event: WheelEvent): void => {
  if (event.ctrlKey || event.metaKey) {
    event.preventDefault();
  }
};

/**
 * Stamps `data-platform` and `data-window-focused` on `<html>`, blocks accidental
 * Ctrl/Cmd+wheel zoom, prevents unhandled file-drop navigation, and suppresses
 * browser-tell reload/print/view-source shortcuts in packaged desktop builds (DN-08, DN-23).
 */
export const installDesktopShellGuards = (
  options: InstallDesktopShellGuardsOptions = {}
): (() => void) => {
  const targetWindow = options.window ?? globalThis.window;
  const targetDocument = options.document ?? globalThis.document;
  if (targetWindow === undefined || targetDocument === undefined) {
    return () => {
      // No DOM globals outside browser environments.
    };
  }

  const bridge =
    "bridge" in options
      ? options.bridge
      : (
          targetWindow as Window & {
            __MALTOR_DESKTOP__?: DesktopShellGuardBridge;
          }
        ).__MALTOR_DESKTOP__;
  const rootEl = targetDocument.documentElement;
  rootEl.dataset.platform = normalizeHostPlatform(
    bridge?.platform,
    targetWindow.navigator?.userAgent
  );
  rootEl.dataset.windowFocused = targetDocument.hasFocus() ? "true" : "false";

  let disposed = false;
  const cleanups: (() => void)[] = [];

  if (bridge === undefined) {
    const handleFocus = (): void => {
      rootEl.dataset.windowFocused = "true";
    };
    const handleBlur = (): void => {
      rootEl.dataset.windowFocused = "false";
    };
    targetWindow.addEventListener("focus", handleFocus);
    targetWindow.addEventListener("blur", handleBlur);
    cleanups.push(() => {
      targetWindow.removeEventListener("focus", handleFocus);
      targetWindow.removeEventListener("blur", handleBlur);
    });
  } else {
    const syncInitialFocus = async (): Promise<void> => {
      try {
        const focused = await bridge.isWindowFocused();
        if (!disposed) {
          rootEl.dataset.windowFocused = focused ? "true" : "false";
        }
      } catch {
        // Ignore bridge read failures during early shutdown.
      }
    };
    void syncInitialFocus();
    const unsubscribeFocus = bridge.onWindowFocusChange((focused) => {
      if (!disposed) {
        rootEl.dataset.windowFocused = focused ? "true" : "false";
      }
    });
    if (typeof unsubscribeFocus === "function") {
      cleanups.push(unsubscribeFocus);
    }
  }

  targetWindow.addEventListener("wheel", guardCtrlWheelZoom, {
    passive: false,
  });
  targetWindow.addEventListener("dragover", guardUnhandledFileDrop);
  targetWindow.addEventListener("drop", guardUnhandledFileDrop);
  cleanups.push(() => {
    targetWindow.removeEventListener("wheel", guardCtrlWheelZoom);
    targetWindow.removeEventListener("dragover", guardUnhandledFileDrop);
    targetWindow.removeEventListener("drop", guardUnhandledFileDrop);
  });

  // Suppress browser-tell reload/print/view-source shortcuts in packaged desktop builds only (DN-08).
  if (bridge?.isPackaged === true) {
    const handleKeydown = (event: KeyboardEvent): void => {
      if (event.key === "F5") {
        event.preventDefault();
        return;
      }
      const hasPrimaryMod = isMacPlatform(bridge.platform)
        ? event.metaKey
        : event.ctrlKey;
      if (!hasPrimaryMod || event.altKey) {
        return;
      }
      const lower = event.key.toLowerCase();
      if (lower === "r" || lower === "p" || lower === "u") {
        event.preventDefault();
      }
    };
    targetWindow.addEventListener("keydown", handleKeydown);
    cleanups.push(() => {
      targetWindow.removeEventListener("keydown", handleKeydown);
    });
  }

  return () => {
    disposed = true;
    for (const cleanup of cleanups) {
      cleanup();
    }
  };
};
