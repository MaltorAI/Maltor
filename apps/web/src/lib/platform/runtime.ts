import type { DesktopPlatform, DesktopTitlebarInset } from "@maltor/contract";

/** Accepts both canonical (`darwin`/`win32`) and alternate (`macos`/`windows`) identifiers. */
export type AnyDesktopPlatform = DesktopPlatform | "macos" | "windows";

export interface DesktopShellGuardBridge {
  readonly platform: AnyDesktopPlatform;
  readonly isPackaged?: boolean;
  readonly titlebarInset?: DesktopTitlebarInset;
  readonly initialFullscreen?: boolean;
  readonly initialWindowFocused?: boolean;
  readonly openExternal?: (url: string) => Promise<void>;
  readonly getFullscreenState?: () => Promise<boolean>;
  readonly onFullscreenChange?: (
    listener: (isFullscreen: boolean) => void
  ) => () => void;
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

/** Returns true for both `"darwin"` and `"macos"` identifiers. */
export const isMacPlatform = (platform: string | null | undefined): boolean =>
  platform === "darwin" || platform === "macos";

/** Returns true for both `"win32"` and `"windows"` identifiers. */
export const isWindowsPlatform = (
  platform: string | null | undefined
): boolean => platform === "win32" || platform === "windows";

/** Returns true for Linux desktop identifiers. */
export const isLinuxPlatform = (platform: string | null | undefined): boolean =>
  platform === "linux";

/** Resolves the semantic titlebar inset side reported by the native shell (or safe platform fallback). */
export const resolveHostTitlebarInset = (
  bridge:
    | Pick<DesktopShellGuardBridge, "platform" | "titlebarInset">
    | undefined
): DesktopTitlebarInset =>
  bridge === undefined
    ? "none"
    : (bridge.titlebarInset ??
      (isMacPlatform(bridge.platform) ? "leading" : "trailing"));

/**
 * Normalizes `"darwin"`/`"win32"`/`"linux"`, `"macos"`/`"windows"`/`"linux"`,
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

const resolveTargetElement = (target: EventTarget | null): Element | null => {
  if (target === null) {
    return null;
  }
  if (typeof Element !== "undefined" && target instanceof Element) {
    return target;
  }
  if (typeof Node !== "undefined" && target instanceof Node) {
    return target.parentElement;
  }
  return null;
};

const isEditableContextTarget = (target: EventTarget | null): boolean => {
  const element = resolveTargetElement(target);
  if (element === null) {
    return false;
  }
  if (
    typeof HTMLElement !== "undefined" &&
    element instanceof HTMLElement &&
    element.isContentEditable
  ) {
    return true;
  }
  return element.closest('input, textarea, [contenteditable="true"]') !== null;
};

const shouldRouteLinkExternally = (
  href: string,
  baseHref: string
): string | null => {
  try {
    const parsed = new URL(href, baseHref);
    if (parsed.protocol === "mailto:") {
      return parsed.href;
    }
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      const baseOrigin = new URL(baseHref).origin;
      if (parsed.origin !== baseOrigin) {
        return parsed.href;
      }
    }
    return null;
  } catch {
    return null;
  }
};

const attachExternalLinkGuard = (
  targetWindow: Window,
  targetDocument: Document,
  openExternal: (url: string) => Promise<void>
): (() => void) => {
  const handleLinkClick = (event: MouseEvent): void => {
    if (event.defaultPrevented || event.button !== 0) {
      return;
    }
    const anchor = resolveTargetElement(event.target)?.closest("a[href]");
    if (
      anchor === null ||
      anchor === undefined ||
      anchor.hasAttribute("download")
    ) {
      return;
    }
    const href = anchor.getAttribute("href");
    if (href === null || href.length === 0) {
      return;
    }
    const externalUrl = shouldRouteLinkExternally(
      href,
      targetWindow.location.href
    );
    if (externalUrl !== null) {
      event.preventDefault();
      // Swallow shell URL-validator rejections so malformed external links never emit unhandled rejections.
      void Promise.resolve(openExternal(externalUrl)).catch(() => {
        // Ignored intentionally; native shell logs/rejects disallowed URLs.
      });
    }
  };
  targetDocument.addEventListener("click", handleLinkClick, true);
  return () => {
    targetDocument.removeEventListener("click", handleLinkClick, true);
  };
};

const attachPackagedGuards = (
  targetWindow: Window,
  targetDocument: Document,
  platform: AnyDesktopPlatform
): (() => void) => {
  // Allow context menu only for editable controls or active text selections in packaged builds (DN-06).
  const handleContextMenu = (event: MouseEvent): void => {
    if (isEditableContextTarget(event.target)) {
      return;
    }
    const selectionText = targetWindow.getSelection()?.toString().trim() ?? "";
    if (selectionText.length > 0) {
      return;
    }
    event.preventDefault();
  };

  // Suppress browser reload/print/view-source/find shortcuts unless app UI already handled them (DN-08).
  const handleKeydown = (event: KeyboardEvent): void => {
    if (event.defaultPrevented) {
      return;
    }
    if (event.key === "F5") {
      event.preventDefault();
      return;
    }
    const hasPrimaryMod = isMacPlatform(platform)
      ? event.metaKey
      : event.ctrlKey;
    if (!hasPrimaryMod || event.altKey) {
      return;
    }
    const lower = event.key.toLowerCase();
    if (
      lower === "r" ||
      lower === "p" ||
      lower === "u" ||
      lower === "f" ||
      lower === "g"
    ) {
      event.preventDefault();
    }
  };

  targetDocument.addEventListener("contextmenu", handleContextMenu);
  targetWindow.addEventListener("keydown", handleKeydown);
  return () => {
    targetDocument.removeEventListener("contextmenu", handleContextMenu);
    targetWindow.removeEventListener("keydown", handleKeydown);
  };
};

const attachDesktopBridgeSync = (
  rootEl: HTMLElement,
  bridge: DesktopShellGuardBridge,
  baseInset: DesktopTitlebarInset,
  isDisposed: () => boolean
): (() => void)[] => {
  const cleanups: (() => void)[] = [];
  let receivedLiveFocusEvent = false;
  const unsubscribeFocus = bridge.onWindowFocusChange((focused) => {
    receivedLiveFocusEvent = true;
    if (!isDisposed()) {
      rootEl.dataset.windowFocused = String(focused);
    }
  });
  if (typeof unsubscribeFocus === "function") {
    cleanups.push(unsubscribeFocus);
  }
  const syncInitialFocus = async (): Promise<void> => {
    try {
      const focused = await bridge.isWindowFocused();
      if (!isDisposed() && !receivedLiveFocusEvent) {
        rootEl.dataset.windowFocused = String(focused);
      }
    } catch {
      // Ignore bridge read failures during early shutdown.
    }
  };
  void syncInitialFocus();

  let receivedLiveFullscreenEvent = false;
  if (typeof bridge.onFullscreenChange === "function") {
    const unsubscribeFullscreen = bridge.onFullscreenChange((fs) => {
      receivedLiveFullscreenEvent = true;
      if (!isDisposed()) {
        rootEl.dataset.fullscreen = String(fs);
        rootEl.dataset.titlebarInset = fs ? "none" : baseInset;
      }
    });
    if (typeof unsubscribeFullscreen === "function") {
      cleanups.push(unsubscribeFullscreen);
    }
  }
  if (typeof bridge.getFullscreenState === "function") {
    const syncInitialFullscreen = async (): Promise<void> => {
      try {
        const fs = await bridge.getFullscreenState?.();
        if (
          !isDisposed() &&
          !receivedLiveFullscreenEvent &&
          typeof fs === "boolean"
        ) {
          rootEl.dataset.fullscreen = String(fs);
          rootEl.dataset.titlebarInset = fs ? "none" : baseInset;
        }
      } catch {
        // Ignore bridge read failures during early shutdown.
      }
    };
    void syncInitialFullscreen();
  }
  return cleanups;
};

/**
 * Stamps `data-host`, `data-platform`, `data-fullscreen`, `data-titlebar-inset`,
 * and `data-window-focused` on `<html>`, blocks accidental Ctrl/Cmd+wheel zoom,
 * prevents unhandled file-drop navigation, routes external anchor clicks to the OS,
 * and guards context menu / browser shortcuts in packaged desktop builds.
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
  const baseInset = resolveHostTitlebarInset(bridge);
  const initFullscreen = bridge?.initialFullscreen === true;

  rootEl.dataset.host = bridge === undefined ? "web" : "desktop";
  rootEl.dataset.platform = normalizeHostPlatform(
    bridge?.platform,
    targetWindow.navigator?.userAgent
  );
  rootEl.dataset.fullscreen = String(initFullscreen);
  rootEl.dataset.titlebarInset = initFullscreen ? "none" : baseInset;
  rootEl.dataset.windowFocused = String(
    bridge?.initialWindowFocused ?? targetDocument.hasFocus()
  );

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
    cleanups.push(
      ...attachDesktopBridgeSync(rootEl, bridge, baseInset, () => disposed)
    );
    // Route external http(s) and mailto anchors out of the desktop webview (DN-14).
    if (typeof bridge.openExternal === "function") {
      cleanups.push(
        attachExternalLinkGuard(
          targetWindow,
          targetDocument,
          bridge.openExternal.bind(bridge)
        )
      );
    }
    if (bridge.isPackaged === true) {
      cleanups.push(
        attachPackagedGuards(targetWindow, targetDocument, bridge.platform)
      );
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

  return () => {
    disposed = true;
    for (const cleanup of cleanups) {
      cleanup();
    }
  };
};
