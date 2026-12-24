import type { DesktopShellCommand } from "@maltor/contract";
import { clampDesktopZoomFactor } from "@maltor/contract";
import type { ContextMenuParams, MenuItemConstructorOptions } from "electron";
import { BrowserWindow, Menu, nativeTheme, screen, shell } from "electron";

import {
  IPC_FULLSCREEN_CHANGE,
  IPC_SHELL_COMMAND,
  IPC_ZOOM_CHANGE,
} from "./ipc";
import type { DesktopLogger } from "./logger";
import {
  APP_ORIGIN,
  isAllowedExternalUrl,
  isAllowedRendererOrigin,
} from "./security";
import {
  getTrafficLightPosition,
  getWindowBackgroundColor,
  getWindowTitleBarOptions,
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

export type ContextMenuInput = Pick<
  ContextMenuParams,
  "isEditable" | "selectionText" | "editFlags"
>;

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
 * and broadcasts `maltor:zoom-change` so renderer Settings and `--desktop-zoom` stay live-synced.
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

/** Builds a minimal native context menu template for editable fields or non-empty text selections. */
export const buildContextMenuTemplate = (
  params: ContextMenuInput
): MenuItemConstructorOptions[] => {
  if (params.isEditable) {
    return [
      { role: "cut", enabled: params.editFlags.canCut },
      { role: "copy", enabled: params.editFlags.canCopy },
      { role: "paste", enabled: params.editFlags.canPaste },
      { type: "separator" },
      { role: "selectAll", enabled: params.editFlags.canSelectAll },
    ];
  }

  if (params.selectionText.trim().length > 0) {
    return [
      { role: "copy", enabled: params.editFlags.canCopy },
      { role: "selectAll", enabled: params.editFlags.canSelectAll },
    ];
  }

  return [];
};

export const syncWindowAppearance = (
  window: BrowserWindow,
  shouldUseDarkColors: boolean,
  platform: NodeJS.Platform = process.platform
): void => {
  if (window.isDestroyed()) {
    return;
  }
  window.setBackgroundColor(getWindowBackgroundColor(shouldUseDarkColors));
  const titleBarOptions = getWindowTitleBarOptions(
    shouldUseDarkColors,
    platform
  );
  if (
    "titleBarOverlay" in titleBarOptions &&
    typeof window.setTitleBarOverlay === "function"
  ) {
    window.setTitleBarOverlay(titleBarOptions.titleBarOverlay);
  }
};

export interface CreateMainWindowOptions {
  preloadPath: string;
  devOrigin?: string;
  userDataPath?: string;
  logger: DesktopLogger;
}

const openExternalSafely = async (
  url: string,
  context: string,
  logger: DesktopLogger
): Promise<void> => {
  try {
    await shell.openExternal(url);
  } catch (error) {
    logger.warn(`Failed to open external URL from ${context}`, error);
  }
};

const loadStartUrlSafely = async (
  window: BrowserWindow,
  startUrl: string,
  logger: DesktopLogger
): Promise<void> => {
  try {
    await window.loadURL(startUrl);
  } catch (error) {
    logger.error(`Failed to load renderer URL ${startUrl}`, error);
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
        }
      : loadWindowState({
          userDataPath: options.userDataPath,
          getWorkArea: (bounds) => screen.getDisplayMatching(bounds).workArea,
          logger: options.logger,
        });

  const window = new BrowserWindow({
    width: initialState.width,
    height: initialState.height,
    ...(initialState.x === undefined ? {} : { x: initialState.x }),
    ...(initialState.y === undefined ? {} : { y: initialState.y }),
    minWidth: MIN_WINDOW_WIDTH,
    minHeight: MIN_WINDOW_HEIGHT,
    title: "Maltor",
    backgroundColor: getWindowBackgroundColor(nativeTheme.shouldUseDarkColors),
    ...getWindowTitleBarOptions(
      nativeTheme.shouldUseDarkColors,
      process.platform
    ),
    webPreferences: {
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
      webviewTag: false,
      preload: options.preloadPath,
    },
  });

  if (initialState.isMaximized) {
    window.maximize();
  }

  const detachWindowState =
    options.userDataPath === undefined
      ? null
      : attachWindowStatePersistence(
          window,
          options.userDataPath,
          options.logger
        );

  const handleThemeUpdated = (): void => {
    syncWindowAppearance(
      window,
      nativeTheme.shouldUseDarkColors,
      process.platform
    );
  };
  nativeTheme.on("updated", handleThemeUpdated);
  window.on("closed", () => {
    nativeTheme.off("updated", handleThemeUpdated);
    detachWindowState?.();
  });

  const emitFullscreenState = (isFullscreen: boolean): void => {
    if (!window.isDestroyed() && !window.webContents.isDestroyed()) {
      window.webContents.send(IPC_FULLSCREEN_CHANGE, isFullscreen);
    }
  };
  window.on("ready-to-show", () => {
    syncTrafficLights(window);
  });
  window.webContents.on("did-finish-load", () => {
    syncTrafficLights(window);
  });
  window.on("enter-full-screen", () => {
    emitFullscreenState(true);
  });
  window.on("leave-full-screen", () => {
    emitFullscreenState(false);
    syncTrafficLights(window);
  });

  window.webContents.on("zoom-changed", (_event, zoomDirection) => {
    const delta =
      zoomDirection === "in" ? DESKTOP_ZOOM_STEP : -DESKTOP_ZOOM_STEP;
    applyWindowZoom(window, window.webContents.getZoomFactor() + delta);
  });

  window.webContents.on("context-menu", (_event, params) => {
    const template = buildContextMenuTemplate(params);
    if (template.length > 0) {
      Menu.buildFromTemplate(template).popup({ window });
    }
  });

  window.webContents.setWindowOpenHandler(({ url }) => {
    if (isAllowedExternalUrl(url)) {
      void openExternalSafely(url, "window open handler", options.logger);
    }
    return { action: "deny" };
  });

  window.webContents.on("will-navigate", (event, targetUrl) => {
    if (isAllowedRendererOrigin(targetUrl, options.devOrigin)) {
      return;
    }
    event.preventDefault();
    if (isAllowedExternalUrl(targetUrl)) {
      void openExternalSafely(targetUrl, "blocked navigation", options.logger);
    }
  });

  const startUrl =
    options.devOrigin !== undefined && options.devOrigin.trim().length > 0
      ? options.devOrigin
      : `${APP_ORIGIN}/`;

  void loadStartUrlSafely(window, startUrl, options.logger);

  return window;
};
