import { DESKTOP_TITLEBAR_HEIGHT } from "@maltor/contract";
import { BrowserWindow, nativeTheme, shell } from "electron";

import { IPC_FULLSCREEN_CHANGE } from "./ipc";
import type { DesktopLogger } from "./logger";
import {
  APP_ORIGIN,
  isAllowedExternalUrl,
  isAllowedRendererOrigin,
} from "./security";
import {
  getWindowBackgroundColor,
  getWindowTitleBarOptions,
} from "./window-chrome";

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
  const window = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 900,
    minHeight: 600,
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
  });

  const emitFullscreenState = (isFullscreen: boolean): void => {
    if (!window.isDestroyed() && !window.webContents.isDestroyed()) {
      window.webContents.send(IPC_FULLSCREEN_CHANGE, isFullscreen);
    }
  };
  window.on("enter-full-screen", () => {
    emitFullscreenState(true);
  });
  window.on("leave-full-screen", () => {
    emitFullscreenState(false);
  });

  if (process.platform === "darwin") {
    window.webContents.on("zoom-changed", () => {
      if (!window.isDestroyed() && !window.isFullScreen()) {
        window.setWindowButtonPosition({
          x: 16,
          y: Math.round(
            (DESKTOP_TITLEBAR_HEIGHT * window.webContents.getZoomFactor()) / 2 -
              6
          ),
        });
      }
    });
  }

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
