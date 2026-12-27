import type {
  DesktopLoginItemState,
  DesktopNotificationClickPayload,
  DesktopOpenTarget,
  DesktopShellCommand,
  DesktopTitlebarInset,
  MaltorDesktopBridge,
} from "@maltor/contract";
import { useEffect, useState } from "react";

import type { AnyDesktopPlatform } from "./runtime";
import { isMacPlatform, resolveHostTitlebarInset } from "./runtime";

const MAX_DOCUMENT_FILENAME_LENGTH = 4096;

let lastDocumentStateBridge: MaltorDesktopBridge | null = null;
let lastDocumentStateKey: string | null = null;

export interface HostShellCapabilities {
  readonly isDesktop: boolean;
  readonly allowCompact: boolean;
  readonly titlebarInset: DesktopTitlebarInset;
  readonly draggableTitlebar: boolean;
  readonly initialFullscreen: boolean;
  readonly menuOwnsWorkspaceShortcuts: boolean;
  readonly supportsZoom: boolean;
  readonly supportsLoginItem: boolean;
}

export interface SyncHostDocumentTitleOptions {
  readonly hostLabel: string | null;
  readonly representedFilename: string;
  readonly documentEdited: boolean;
}

export interface DesktopShellBindings {
  readonly onShellCommand?: (command: DesktopShellCommand) => void;
  readonly onNotificationClick?: (
    payload: DesktopNotificationClickPayload
  ) => void;
  readonly onOpenTarget?: (target: DesktopOpenTarget) => void;
  readonly hasBlockingWork?: boolean;
}

const extractTargetBasename = (filePath: string): string =>
  filePath.split(/[/\\]/u).findLast((segment) => segment.length > 0) ??
  filePath;

/** Returns the optional native desktop bridge injected onto `window`. */
export const getDesktopBridge = (): MaltorDesktopBridge | undefined =>
  globalThis.window?.__MALTOR_DESKTOP__;

/** Returns the raw desktop platform identifier when running inside the native shell. */
export const getHostPlatform = (): AnyDesktopPlatform | undefined =>
  getDesktopBridge()?.platform;

/** Computes semantic shell capabilities so pages and features never inspect OS names or the bridge directly. */
export const getHostShellCapabilities = (): HostShellCapabilities => {
  const bridge = getDesktopBridge();
  const isDesktop = bridge !== undefined;
  const isMac = isMacPlatform(bridge?.platform);
  return {
    isDesktop,
    allowCompact: !isDesktop,
    titlebarInset: resolveHostTitlebarInset(bridge),
    draggableTitlebar: bridge?.draggableTitlebar ?? (isDesktop && isMac),
    initialFullscreen: bridge?.initialFullscreen === true,
    menuOwnsWorkspaceShortcuts:
      bridge?.menuOwnsWorkspaceShortcuts ?? (isDesktop && isMac),
    supportsZoom: isDesktop,
    supportsLoginItem: isDesktop,
  };
};

/** React hook tracking native window fullscreen state without layout gutter flashes (WC-05). */
export const useHostFullscreen = (): boolean => {
  const [isFullscreen, setIsFullscreen] = useState(
    () => getDesktopBridge()?.initialFullscreen === true
  );

  useEffect(() => {
    const bridge = getDesktopBridge();
    if (bridge === undefined) {
      return () => {
        // Browser shell has no native fullscreen chrome reservation.
      };
    }
    let active = true;
    const loadInitial = async (): Promise<void> => {
      try {
        const current = await bridge.getFullscreenState();
        if (active) {
          setIsFullscreen(current);
        }
      } catch {
        // Ignore bridge read failures during early shutdown.
      }
    };
    void loadInitial();
    const unsubscribe = bridge.onFullscreenChange((nextFullscreen) => {
      setIsFullscreen(nextFullscreen);
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  return isFullscreen;
};

/** Opens an external URL in the OS default browser on Desktop or a safe new tab on Web (DN-14). */
export const openExternalUrl = async (url: string): Promise<void> => {
  const bridge = getDesktopBridge();
  if (bridge !== undefined) {
    await bridge.openExternal(url);
    return;
  }
  globalThis.window?.open(url, "_blank", "noopener,noreferrer");
};

/**
 * Formats the shell document/window title matching `formatNonMacDocumentTitle` 1:1
 * so `document.title` updates never clobber a represented file's native OS window title (DI-08).
 */
export const formatAppWindowTitle = (
  hostLabel: string | null | undefined,
  representedFilename = "",
  documentEdited = false
): string => {
  const editedPrefix = documentEdited ? "*" : "";
  const trimmedFilename = representedFilename.trim();
  if (trimmedFilename.length > 0) {
    return `${editedPrefix}${extractTargetBasename(trimmedFilename)} - Maltor`;
  }
  const trimmedHostLabel = hostLabel?.trim() ?? "";
  if (trimmedHostLabel.length > 0) {
    return `${editedPrefix}${trimmedHostLabel} - Maltor`;
  }
  return `${editedPrefix}Maltor`;
};

/**
 * Syncs `document.title` and deduplicated native `setDocumentState` calls (macOS proxy path
 * vs. non-Mac window title fallback).
 */
export const syncHostDocumentTitle = ({
  hostLabel,
  representedFilename,
  documentEdited,
}: SyncHostDocumentTitleOptions): void => {
  const nextTitle = formatAppWindowTitle(
    hostLabel,
    representedFilename,
    documentEdited
  );
  if (
    globalThis.document !== undefined &&
    globalThis.document.title !== nextTitle
  ) {
    globalThis.document.title = nextTitle;
  }

  const bridge = getDesktopBridge();
  if (bridge === undefined) {
    return;
  }

  // On macOS, representedFilename drives the native proxy icon (must be a real path or empty);
  // on Win/Linux, formatNonMacDocumentTitle derives the OS window title from representedFilename.
  const nextFilename = (
    isMacPlatform(bridge.platform)
      ? representedFilename
      : representedFilename || (hostLabel ?? "")
  ).slice(0, MAX_DOCUMENT_FILENAME_LENGTH);
  const nextKey = `${nextFilename}:${String(documentEdited)}`;
  if (lastDocumentStateBridge === bridge && lastDocumentStateKey === nextKey) {
    return;
  }
  lastDocumentStateBridge = bridge;
  lastDocumentStateKey = nextKey;

  const syncDocumentState = async (): Promise<void> => {
    try {
      await bridge.setDocumentState({
        representedFilename: nextFilename,
        documentEdited,
      });
    } catch {
      if (
        lastDocumentStateBridge === bridge &&
        lastDocumentStateKey === nextKey
      ) {
        lastDocumentStateKey = null;
      }
    }
  };
  void syncDocumentState();
};

const HIDDEN_WINDOW_RAF_FALLBACK_MS = 80;

/**
 * Signals the native shell once the first painted frame commits (DN-13).
 * Races double-rAF against a short timer fallback so hidden/unmapped Wayland/WebKitGTK
 * windows (which pause `requestAnimationFrame` while unmapped) reveal without stalling.
 */
export const notifyDesktopWindowReady = (): void => {
  const bridge = getDesktopBridge();
  if (bridge?.notifyReady === undefined) {
    return;
  }
  if (typeof globalThis.requestAnimationFrame !== "function") {
    bridge.notifyReady();
    return;
  }

  let notified = false;
  let outerRafId: number | null = null;
  let innerRafId: number | null = null;
  const fallbackTimer = globalThis.setTimeout(() => {
    fireOnce();
  }, HIDDEN_WINDOW_RAF_FALLBACK_MS);

  const fireOnce = (): void => {
    if (notified) {
      return;
    }
    notified = true;
    globalThis.clearTimeout(fallbackTimer);
    if (
      outerRafId !== null &&
      typeof globalThis.cancelAnimationFrame === "function"
    ) {
      globalThis.cancelAnimationFrame(outerRafId);
    }
    if (
      innerRafId !== null &&
      typeof globalThis.cancelAnimationFrame === "function"
    ) {
      globalThis.cancelAnimationFrame(innerRafId);
    }
    getDesktopBridge()?.notifyReady?.();
  };

  outerRafId = globalThis.requestAnimationFrame(() => {
    outerRafId = null;
    innerRafId = globalThis.requestAnimationFrame(() => {
      innerRafId = null;
      fireOnce();
    });
  });
};

/** Reads the host launch-at-login preference, returning `null` outside the desktop shell. */
export const getHostLoginItemSettings =
  async (): Promise<DesktopLoginItemState | null> => {
    const bridge = getDesktopBridge();
    if (bridge === undefined) {
      return null;
    }
    return await bridge.getLoginItemSettings();
  };

/** Persists the host launch-at-login preference, returning `null` outside the desktop shell. */
export const setHostLoginItemSettings = async (
  openAtLogin: boolean
): Promise<DesktopLoginItemState | null> => {
  const bridge = getDesktopBridge();
  if (bridge === undefined) {
    return null;
  }
  return await bridge.setLoginItemSettings(openAtLogin);
};

/** Subscribes to native menu commands, notification clicks, open targets, and quit-guard status. */
export const subscribeDesktopShellBindings = (
  bindings: DesktopShellBindings
): (() => void) => {
  const bridge = getDesktopBridge();
  if (bridge === undefined) {
    return () => {
      // Browser shell has no native desktop event bindings.
    };
  }
  const cleanups: (() => void)[] = [];
  if (bindings.onShellCommand !== undefined) {
    cleanups.push(bridge.onShellCommand(bindings.onShellCommand));
  }
  if (bindings.onNotificationClick !== undefined) {
    cleanups.push(bridge.onNotificationClick(bindings.onNotificationClick));
  }
  if (bindings.onOpenTarget !== undefined) {
    cleanups.push(bridge.onOpenTarget(bindings.onOpenTarget));
  }
  if (bindings.hasBlockingWork !== undefined) {
    bridge.reportBeforeQuitStatus({
      hasBlockingWork: bindings.hasBlockingWork,
    });
    cleanups.push(() => {
      bridge.reportBeforeQuitStatus({ hasBlockingWork: false });
    });
  }
  return () => {
    for (const cleanup of cleanups) {
      cleanup();
    }
  };
};
