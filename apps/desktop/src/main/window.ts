import type {
  DesktopNotificationClickPayload,
  DesktopOpenTarget,
  DesktopShellCommand,
} from "@maltor/contract/desktop-bridge";
import { clampDesktopZoomFactor } from "@maltor/contract/desktop-bridge";
import type {
  ContextMenuParams,
  Event as ElectronEvent,
  MenuItemConstructorOptions,
} from "electron";
import {
  BrowserWindow,
  clipboard,
  Menu,
  nativeTheme,
  screen,
  shell,
} from "electron";

import {
  IPC_FULLSCREEN_CHANGE,
  IPC_NATIVE_THEME_CHANGE,
  IPC_NOTIFICATION_CLICK,
  IPC_OPEN_TARGET,
  IPC_SHELL_COMMAND,
  IPC_WINDOW_FOCUS_CHANGE,
  IPC_ZOOM_CHANGE,
} from "./ipc";
import type { DesktopLogger } from "./logger";
import {
  APP_ORIGIN,
  classifyNavigationUrl,
  classifyPopupUrl,
  sanitizeExternalUrl,
} from "./security";
import {
  getMenuOwnsWorkspaceShortcuts,
  getTitlebarInset,
  getTrafficLightPosition,
  getWindowBackgroundColor,
  getWindowTitleBarOptions,
  isDraggableTitlebar,
  updateTitleBarOverlayTheme,
} from "./window-chrome";
import {
  attachWindowStatePersistence,
  DEFAULT_WINDOW_HEIGHT,
  DEFAULT_WINDOW_WIDTH,
  loadWindowState,
  MIN_WINDOW_HEIGHT,
  MIN_WINDOW_WIDTH,
} from "./window-state";

export const DESKTOP_ZOOM_STEP = 0.1;
export const WINDOW_REVEAL_FALLBACK_MS = 2000;

const EXTERNAL_OPEN_DEDUPE_MS = 250;
const INIT_ARG_PREFIX = "--maltor-init=";

export interface BrowserInputLike {
  readonly type: string;
  readonly key: string;
  readonly code?: string;
  readonly control: boolean;
  readonly meta: boolean;
  readonly alt: boolean;
  readonly shift: boolean;
}

export type ContextMenuInput = Pick<
  ContextMenuParams,
  | "isEditable"
  | "selectionText"
  | "editFlags"
  | "linkURL"
  | "misspelledWord"
  | "dictionarySuggestions"
  | "x"
  | "y"
>;

export interface ContextMenuActions {
  readonly isPackaged: boolean;
  readonly onReplaceMisspelling?: (suggestion: string) => void;
  readonly onAddWordToDictionary?: (word: string) => void;
  readonly onOpenExternal?: (url: string) => void;
  readonly onCopyLink?: (url: string) => void;
  readonly onInspectElement?: (x: number, y: number) => void;
}

export interface TrafficLightWindow {
  isDestroyed: () => boolean;
  isFullScreen: () => boolean;
  setWindowButtonPosition?: (position: { x: number; y: number } | null) => void;
}

export interface ZoomableWindow extends TrafficLightWindow {
  readonly webContents: {
    isDestroyed: () => boolean;
    setZoomFactor: (factor: number) => void;
    send: (channel: string, ...args: unknown[]) => void;
  };
}

const windowStateFlushers = new WeakMap<BrowserWindow, () => void>();
const windowRevealers = new WeakMap<BrowserWindow, () => void>();

/** Synchronously flushes any debounced window geometry/fullscreen state for `window`. */
export const flushWindowState = (window: BrowserWindow | null): void => {
  if (window === null || window.isDestroyed()) {
    return;
  }
  windowStateFlushers.get(window)?.();
};

/** Reveals a hidden main window after renderer first-paint (`shell:window-ready`). */
export const revealMainWindow = (window: BrowserWindow | null): void => {
  if (window === null || window.isDestroyed()) {
    return;
  }
  windowRevealers.get(window)?.();
};

const encodePreloadInitArg = (payload: {
  readonly isPackaged: boolean;
  readonly initialFullscreen: boolean;
  readonly initialWindowFocused: boolean;
  readonly platform: NodeJS.Platform;
}): string => {
  const encoded = Buffer.from(
    JSON.stringify({
      isPackaged: payload.isPackaged,
      titlebarInset: getTitlebarInset(payload.platform),
      draggableTitlebar: isDraggableTitlebar(payload.platform),
      initialFullscreen: payload.initialFullscreen,
      initialWindowFocused: payload.initialWindowFocused,
      menuOwnsWorkspaceShortcuts: getMenuOwnsWorkspaceShortcuts(
        payload.platform
      ),
    }),
    "utf-8"
  ).toString("base64url");
  return `${INIT_ARG_PREFIX}${encoded}`;
};

const DEFAULT_CONTEXT_MENU_ACTIONS: ContextMenuActions = {
  isPackaged: true,
};

// Match physical key `code` alongside `key` because macOS Option combos emit `"Dead"` / diacritics.
const isKeyMatch = (
  key: string,
  code: string | undefined,
  expectedKey: string,
  expectedCode: string
): boolean => key === expectedKey || code === expectedCode;

const isDevToolsShortcut = (
  input: BrowserInputLike,
  key: string,
  isDarwin: boolean
): boolean => {
  const isDevToolsKey =
    isKeyMatch(key, input.code, "i", "KeyI") ||
    isKeyMatch(key, input.code, "j", "KeyJ");
  if (!isDevToolsKey) {
    return false;
  }
  if (isDarwin) {
    return input.meta && input.alt && !input.control;
  }
  return input.control && input.shift && !input.meta && !input.alt;
};

/** Blocks browser-tell shortcuts (reload, DevTools, view-source, print) in packaged builds only (DN-08). */
export const shouldBlockBrowserInput = (
  input: BrowserInputLike,
  platform: NodeJS.Platform,
  isPackaged: boolean
): boolean => {
  if (!isPackaged || input.type !== "keyDown") {
    return false;
  }

  const key = input.key.toLowerCase();
  if (
    isKeyMatch(key, input.code, "f5", "F5") ||
    isKeyMatch(key, input.code, "f12", "F12")
  ) {
    return true;
  }

  const isDarwin = platform === "darwin";
  if (isDevToolsShortcut(input, key, isDarwin)) {
    return true;
  }

  const primaryOnly = isDarwin
    ? input.meta && !input.control
    : input.control && !input.meta;

  if (!primaryOnly || input.alt) {
    return false;
  }

  if (isKeyMatch(key, input.code, "r", "KeyR")) {
    return true;
  }

  return (
    !input.shift &&
    (isKeyMatch(key, input.code, "u", "KeyU") ||
      isKeyMatch(key, input.code, "p", "KeyP"))
  );
};

/** Re-applies exact macOS traffic-light coordinates so AppKit never drifts across zoom/fullscreen transitions. */
export const syncTrafficLights = (
  window: TrafficLightWindow,
  platform: NodeJS.Platform = process.platform
): void => {
  if (
    platform !== "darwin" ||
    window.isDestroyed() ||
    window.isFullScreen() ||
    typeof window.setWindowButtonPosition !== "function"
  ) {
    return;
  }
  window.setWindowButtonPosition(getTrafficLightPosition());
};

/**
 * Single main-process authority for window zoom changes.
 * Clamps to `0.75..1.75` (2 decimals), sets `webContents` zoom, locks macOS traffic lights,
 * and broadcasts `shell:zoom-change` so renderer Settings and CSS stay live-synced.
 */
export const applyWindowZoom = (
  window: ZoomableWindow,
  factor: number
): number => {
  const clamped = clampDesktopZoomFactor(factor);
  if (window.isDestroyed() || window.webContents.isDestroyed()) {
    return clamped;
  }
  window.webContents.setZoomFactor(clamped);
  syncTrafficLights(window);
  window.webContents.send(IPC_ZOOM_CHANGE, clamped);
  return clamped;
};

/** Emits a typed pure-OS shell command to the renderer window when available. */
export const sendShellCommand = (
  window: BrowserWindow | null,
  command: DesktopShellCommand
): void => {
  if (
    window === null ||
    window.isDestroyed() ||
    window.webContents.isDestroyed()
  ) {
    return;
  }
  window.webContents.send(IPC_SHELL_COMMAND, command);
};

/** Emits a notification click route payload to the renderer window when available. */
export const sendNotificationClick = (
  window: BrowserWindow | null,
  payload: DesktopNotificationClickPayload
): void => {
  if (
    window === null ||
    window.isDestroyed() ||
    window.webContents.isDestroyed()
  ) {
    return;
  }
  window.webContents.send(IPC_NOTIFICATION_CLICK, payload);
};

/** Emits a validated deep-link or file open target to the renderer window when available. */
export const sendOpenTarget = (
  window: BrowserWindow | null,
  target: DesktopOpenTarget
): void => {
  if (
    window === null ||
    window.isDestroyed() ||
    window.webContents.isDestroyed()
  ) {
    return;
  }
  window.webContents.send(IPC_OPEN_TARGET, target);
};

/** Builds the native context menu template (DN-06). */
export const buildContextMenuTemplate = (
  params: ContextMenuInput,
  actions: ContextMenuActions = DEFAULT_CONTEXT_MENU_ACTIONS
): MenuItemConstructorOptions[] => {
  const items: MenuItemConstructorOptions[] = [];

  if (params.isEditable) {
    const misspelledWord = params.misspelledWord.trim();
    if (misspelledWord.length > 0) {
      if (params.dictionarySuggestions.length > 0) {
        for (const suggestion of params.dictionarySuggestions) {
          items.push({
            label: suggestion,
            click: () => {
              actions.onReplaceMisspelling?.(suggestion);
            },
          });
        }
        items.push({ type: "separator" });
      }
      items.push(
        {
          label: "Add to Dictionary",
          click: () => {
            actions.onAddWordToDictionary?.(misspelledWord);
          },
        },
        { type: "separator" }
      );
    }

    items.push(
      { role: "undo", enabled: params.editFlags.canUndo },
      { role: "redo", enabled: params.editFlags.canRedo },
      { type: "separator" },
      { role: "cut", enabled: params.editFlags.canCut },
      { role: "copy", enabled: params.editFlags.canCopy },
      { role: "paste", enabled: params.editFlags.canPaste },
      { role: "pasteAndMatchStyle", enabled: params.editFlags.canPaste },
      { type: "separator" },
      { role: "selectAll", enabled: params.editFlags.canSelectAll }
    );
  } else {
    const sanitizedLinkUrl = sanitizeExternalUrl(params.linkURL);
    if (sanitizedLinkUrl !== null) {
      items.push(
        {
          label: "Open in Browser",
          click: () => {
            actions.onOpenExternal?.(sanitizedLinkUrl);
          },
        },
        {
          label: "Copy Link",
          click: () => {
            actions.onCopyLink?.(sanitizedLinkUrl);
          },
        }
      );
    } else if (params.selectionText.trim().length > 0) {
      items.push(
        { role: "copy", enabled: params.editFlags.canCopy },
        { role: "selectAll", enabled: params.editFlags.canSelectAll }
      );
    }
  }

  if (!actions.isPackaged) {
    if (items.length > 0) {
      items.push({ type: "separator" });
    }
    items.push({
      label: "Inspect Element",
      click: () => {
        actions.onInspectElement?.(params.x, params.y);
      },
    });
  }

  return items;
};

export const syncWindowAppearance = (
  window: BrowserWindow,
  shouldUseDarkColors: boolean,
  platform: NodeJS.Platform = process.platform,
  customBackgroundColor?: string
): void => {
  if (window.isDestroyed()) {
    return;
  }
  const backgroundColor = getWindowBackgroundColor(
    shouldUseDarkColors,
    customBackgroundColor
  );
  window.setBackgroundColor(backgroundColor);
  updateTitleBarOverlayTheme(
    window,
    shouldUseDarkColors,
    platform,
    backgroundColor
  );
};

export interface CreateMainWindowOptions {
  readonly preloadPath: string;
  readonly isPackaged?: boolean;
  readonly devOrigin?: string;
  readonly userDataPath?: string;
  readonly initialBackgroundColor?: string;
  readonly resolveZoomFactor?: () => number;
  readonly resolveBackgroundColor?: (shouldUseDarkColors: boolean) => string;
  readonly onZoomChanged?: (factor: number) => void;
  readonly onBeforeClose?: (
    event: ElectronEvent,
    window: BrowserWindow
  ) => void;
  readonly onRendererReset?: () => void;
  readonly logger: DesktopLogger;
}

const openExternalSafely = async (
  url: string,
  context: string,
  logger: DesktopLogger
): Promise<void> => {
  try {
    await shell.openExternal(url);
  } catch (error) {
    logger.warn(`Failed to open external URL from ${context}`, { error });
  }
};

const copyTextSafely = async (
  text: string,
  logger: DesktopLogger
): Promise<void> => {
  try {
    await clipboard.writeText(text);
  } catch (error) {
    logger.warn("Failed to copy link to clipboard from context menu", {
      error,
    });
  }
};

const loadStartUrlSafely = async (
  window: BrowserWindow,
  startUrl: string,
  logger: DesktopLogger
): Promise<void> => {
  if (window.isDestroyed() || window.webContents.isDestroyed()) {
    return;
  }
  try {
    await window.loadURL(startUrl);
  } catch (error) {
    logger.error(`Failed to load renderer URL ${startUrl}`, { error });
  }
};

export const createMainWindow = (
  options: CreateMainWindowOptions
): BrowserWindow => {
  const initialState =
    options.userDataPath === undefined
      ? {
          width: DEFAULT_WINDOW_WIDTH,
          height: DEFAULT_WINDOW_HEIGHT,
          isMaximized: false,
          isFullScreen: false,
        }
      : loadWindowState({
          userDataPath: options.userDataPath,
          getWorkArea: (bounds) => screen.getDisplayMatching(bounds).workArea,
          logger: options.logger,
        });

  const shouldUseDark = nativeTheme.shouldUseDarkColors;
  const initialBackgroundColor =
    options.initialBackgroundColor ??
    options.resolveBackgroundColor?.(shouldUseDark) ??
    getWindowBackgroundColor(shouldUseDark);

  const window = new BrowserWindow({
    show: false,
    width: initialState.width,
    height: initialState.height,
    ...(initialState.x === undefined ? {} : { x: initialState.x }),
    ...(initialState.y === undefined ? {} : { y: initialState.y }),
    minWidth: MIN_WINDOW_WIDTH,
    minHeight: MIN_WINDOW_HEIGHT,
    title: "Maltor",
    backgroundColor: initialBackgroundColor,
    ...getWindowTitleBarOptions(
      shouldUseDark,
      process.platform,
      initialBackgroundColor
    ),
    webPreferences: {
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
      webviewTag: false,
      preload: options.preloadPath,
      additionalArguments: [
        encodePreloadInitArg({
          isPackaged: options.isPackaged === true,
          initialFullscreen: initialState.isFullScreen,
          initialWindowFocused: true,
          platform: process.platform,
        }),
      ],
    },
  });

  const lockVisualZoom = (): void => {
    if (window.isDestroyed() || window.webContents.isDestroyed()) {
      return;
    }
    void window.webContents.setVisualZoomLevelLimits(1, 1).catch(() => {
      // Ignore when unsupported in mocked webContents environments.
    });
  };
  lockVisualZoom();

  const windowStateHandle =
    options.userDataPath === undefined
      ? null
      : attachWindowStatePersistence(
          window,
          options.userDataPath,
          options.logger
        );
  if (windowStateHandle !== null) {
    windowStateFlushers.set(window, windowStateHandle.flush);
  }

  let revealed = false;
  let revealFallbackTimer: NodeJS.Timeout | null = setTimeout(() => {
    revealFallbackTimer = null;
    revealWindow();
  }, WINDOW_REVEAL_FALLBACK_MS);

  const clearRevealTimer = (): void => {
    if (revealFallbackTimer !== null) {
      clearTimeout(revealFallbackTimer);
      revealFallbackTimer = null;
    }
  };

  const revealWindow = (): void => {
    clearRevealTimer();
    if (revealed || window.isDestroyed()) {
      return;
    }
    revealed = true;
    if (initialState.isMaximized && !initialState.isFullScreen) {
      window.maximize();
    }
    syncTrafficLights(window);
    window.show();
    if (initialState.isFullScreen) {
      window.setFullScreen(true);
    }
  };
  windowRevealers.set(window, revealWindow);

  const handleThemeUpdated = (): void => {
    const nextDark = nativeTheme.shouldUseDarkColors;
    const nextBg = options.resolveBackgroundColor?.(nextDark);
    syncWindowAppearance(window, nextDark, process.platform, nextBg);
    if (!window.isDestroyed() && !window.webContents.isDestroyed()) {
      window.webContents.send(IPC_NATIVE_THEME_CHANGE, nextDark);
    }
  };
  nativeTheme.on("updated", handleThemeUpdated);

  window.on("close", (event) => {
    flushWindowState(window);
    options.onBeforeClose?.(event, window);
  });

  window.on("closed", () => {
    clearRevealTimer();
    nativeTheme.off("updated", handleThemeUpdated);
    windowStateHandle?.detach();
    windowStateFlushers.delete(window);
    windowRevealers.delete(window);
    options.onRendererReset?.();
  });

  const emitFullscreenState = (isFullscreen: boolean): void => {
    if (!window.isDestroyed() && !window.webContents.isDestroyed()) {
      window.webContents.send(IPC_FULLSCREEN_CHANGE, isFullscreen);
    }
  };
  const emitWindowFocusState = (isFocused: boolean): void => {
    if (!window.isDestroyed() && !window.webContents.isDestroyed()) {
      window.webContents.send(IPC_WINDOW_FOCUS_CHANGE, isFocused);
    }
  };

  // Reveal on renderer `shell:window-ready`, `did-fail-load`, or the 2000ms fallback timeout (DN-13).
  window.webContents.once("did-fail-load", revealWindow);
  window.webContents.on("did-start-navigation", (details) => {
    if (details.isMainFrame && !details.isSameDocument) {
      options.onRendererReset?.();
    }
  });
  window.webContents.on("did-finish-load", () => {
    lockVisualZoom();
    if (options.resolveZoomFactor === undefined) {
      syncTrafficLights(window);
    } else {
      applyWindowZoom(window, options.resolveZoomFactor());
    }
  });
  window.on("focus", () => {
    emitWindowFocusState(true);
  });
  window.on("blur", () => {
    emitWindowFocusState(false);
  });
  window.on("enter-full-screen", () => {
    emitFullscreenState(true);
  });
  window.on("leave-full-screen", () => {
    emitFullscreenState(false);
    syncTrafficLights(window);
  });

  window.webContents.on("before-input-event", (event, input) => {
    if (
      shouldBlockBrowserInput(
        input,
        process.platform,
        options.isPackaged === true
      )
    ) {
      event.preventDefault();
    }
  });

  window.webContents.on("zoom-changed", (_event, zoomDirection) => {
    if (window.isDestroyed() || window.webContents.isDestroyed()) {
      return;
    }
    const delta =
      zoomDirection === "in" ? DESKTOP_ZOOM_STEP : -DESKTOP_ZOOM_STEP;
    const nextZoom = applyWindowZoom(
      window,
      window.webContents.getZoomFactor() + delta
    );
    options.onZoomChanged?.(nextZoom);
  });

  window.webContents.on("context-menu", (_event, params) => {
    if (window.isDestroyed() || window.webContents.isDestroyed()) {
      return;
    }
    const template = buildContextMenuTemplate(params, {
      isPackaged: options.isPackaged === true,
      onReplaceMisspelling: (suggestion) => {
        if (!window.isDestroyed() && !window.webContents.isDestroyed()) {
          window.webContents.replaceMisspelling(suggestion);
        }
      },
      onAddWordToDictionary: (word) => {
        if (!window.isDestroyed() && !window.webContents.isDestroyed()) {
          window.webContents.session.addWordToSpellCheckerDictionary(word);
        }
      },
      onOpenExternal: (url) => {
        void openExternalSafely(url, "context menu link", options.logger);
      },
      onCopyLink: (url) => {
        void copyTextSafely(url, options.logger);
      },
      onInspectElement: (x, y) => {
        if (!window.isDestroyed() && !window.webContents.isDestroyed()) {
          window.webContents.inspectElement(x, y);
        }
      },
    });
    if (template.length > 0 && !window.isDestroyed()) {
      Menu.buildFromTemplate(template).popup({ window });
    }
  });

  // Deduplicate external opens when both will-navigate and will-frame-navigate fire on the same main-frame navigation.
  let lastExternalOpenUrl = "";
  let lastExternalOpenAt = 0;
  const openExternalOnce = (url: string, context: string): void => {
    const now = Date.now();
    if (
      url === lastExternalOpenUrl &&
      now - lastExternalOpenAt < EXTERNAL_OPEN_DEDUPE_MS
    ) {
      return;
    }
    lastExternalOpenUrl = url;
    lastExternalOpenAt = now;
    void openExternalSafely(url, context, options.logger);
  };

  window.webContents.setWindowOpenHandler(({ url }) => {
    const decision = classifyPopupUrl(url, options.devOrigin);
    if (decision.kind === "open-external") {
      openExternalOnce(decision.url, "window open handler");
    }
    return { action: "deny" };
  });

  const guardNavigationEvent = (
    details: {
      readonly url: string;
      readonly isMainFrame: boolean;
      preventDefault: () => void;
    },
    context: string
  ): void => {
    const decision = classifyNavigationUrl(details.url, options.devOrigin);
    if (decision.kind === "allow-internal") {
      return;
    }
    details.preventDefault();
    if (details.isMainFrame && decision.kind === "open-external") {
      openExternalOnce(decision.url, context);
    }
  };

  window.webContents.on("will-navigate", (details) => {
    guardNavigationEvent(details, "blocked navigation");
  });

  window.webContents.on("will-frame-navigate", (details) => {
    guardNavigationEvent(details, "blocked frame navigation");
  });

  window.webContents.on("will-redirect", (details) => {
    guardNavigationEvent(details, "blocked redirect");
  });

  const startUrl =
    options.devOrigin === undefined || options.devOrigin.trim().length === 0
      ? `${APP_ORIGIN}/`
      : options.devOrigin;

  void loadStartUrlSafely(window, startUrl, options.logger);

  return window;
};
