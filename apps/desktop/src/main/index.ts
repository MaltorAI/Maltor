import path from "node:path";

import { DESKTOP_ZOOM_FACTOR_DEFAULT } from "@maltor/contract";
import type { BrowserWindow } from "electron";
import { app, Menu, nativeTheme, utilityProcess } from "electron";

import { createDaemonManager, resolveDesktopMode } from "./daemon-manager";
import { registerDesktopIpcHandlers } from "./ipc";
import { createQuitCoordinator } from "./lifecycle";
import { initDesktopLogger } from "./logger";
import { buildApplicationMenu } from "./menu";
import { createPowerBlocker } from "./power";
import { mountAppProtocolHandler, registerAppProtocolScheme } from "./protocol";
import { createSecretStore } from "./secrets";
import { APP_ORIGIN, DEFAULT_DEV_RENDERER_ORIGIN } from "./security";
import type { DesktopTrayHandle } from "./tray";
import { createDesktopTray } from "./tray";
import {
  applyWindowZoom,
  createMainWindow,
  DESKTOP_ZOOM_STEP,
  sendShellCommand,
  syncWindowAppearance,
} from "./window";

const DEV_APP_ID = "ai.maltor.app.dev";
const PROD_APP_ID = "ai.maltor.app";

const mode = resolveDesktopMode({
  isPackaged: app.isPackaged,
  env: process.env,
});

app.setAppUserModelId(mode === "development" ? DEV_APP_ID : PROD_APP_ID);

if (mode === "development") {
  const customUserData = process.env.MALTOR_DESKTOP_USER_DATA?.trim();
  app.setPath(
    "userData",
    customUserData !== undefined && customUserData.length > 0
      ? path.resolve(customUserData)
      : path.join(app.getPath("appData"), "Maltor-Dev")
  );
}

// Acquire single-instance lock after userData path resolution so isolated dev/test profiles do not collide.
const hasSingleInstanceLock = app.requestSingleInstanceLock();
if (!hasSingleInstanceLock) {
  app.exit(0);
}

registerAppProtocolScheme();

const devOrigin =
  mode === "development"
    ? (process.env.MALTOR_DEV_WEB_URL ?? DEFAULT_DEV_RENDERER_ORIGIN)
    : undefined;

const rendererRoot =
  process.env.MALTOR_RENDERER_DIR ??
  path.resolve(import.meta.dirname, "../renderer");
const preloadPath = path.resolve(import.meta.dirname, "../preload/index.cjs");
const userDataPath = app.getPath("userData");

const logger = initDesktopLogger();
const powerBlocker = createPowerBlocker();
const secretStore = createSecretStore();

const daemonManager = createDaemonManager({
  mode,
  env: process.env,
  resourcesPath: process.resourcesPath,
  userDataPath,
  allowedOrigins:
    devOrigin === undefined ? [APP_ORIGIN] : [APP_ORIGIN, devOrigin],
  forkProcess: (modulePath, args, forkOptions) => {
    const child = utilityProcess.fork(modulePath, args, forkOptions);
    return {
      pid: child.pid,
      stderr: child.stderr,
      stdout: child.stdout,
      postMessage: (message) => {
        const send = child.postMessage.bind(child);
        send(message);
      },
      kill: () => child.kill(),
      onMessage: (listener) => {
        child.on("message", listener);
        return () => {
          child.off("message", listener);
        };
      },
      onExit: (listener) => {
        child.on("exit", listener);
        return () => {
          child.off("exit", listener);
        };
      },
    };
  },
  logger,
});

let mainWindow: BrowserWindow | null = null;
let trayHandle: DesktopTrayHandle | null = null;

const quitCoordinator = createQuitCoordinator({
  cleanup: async () => {
    trayHandle?.destroy();
    trayHandle = null;
    powerBlocker.releaseAll();
    try {
      await daemonManager.stop();
    } catch (error) {
      logger.error("Error stopping local maltord during shutdown", error);
    }
  },
  onSignal: (signal) => {
    logger.info(`Received ${signal}; shutting down desktop shell`);
  },
  onExit: (code) => {
    app.exit(code);
  },
});

const showOrCreateMainWindow = (): void => {
  if (mainWindow !== null && !mainWindow.isDestroyed()) {
    if (mainWindow.isMinimized()) {
      mainWindow.restore();
    }
    mainWindow.show();
    mainWindow.focus();
    return;
  }

  mainWindow = createMainWindow({
    preloadPath,
    userDataPath,
    ...(devOrigin === undefined ? {} : { devOrigin }),
    logger,
  });

  mainWindow.on("closed", () => {
    mainWindow = null;
  });
};

const openSettingsInMainWindow = (): void => {
  const wasClosed = mainWindow === null || mainWindow.isDestroyed();
  showOrCreateMainWindow();
  const target = mainWindow;
  if (target === null || target.isDestroyed()) {
    return;
  }
  if (wasClosed || target.webContents.isLoading()) {
    target.webContents.once("did-finish-load", () => {
      sendShellCommand(target, "open-settings");
    });
    return;
  }
  sendShellCommand(target, "open-settings");
};

const adjustMainWindowZoom = (delta: number): void => {
  if (mainWindow === null || mainWindow.isDestroyed()) {
    return;
  }
  applyWindowZoom(mainWindow, mainWindow.webContents.getZoomFactor() + delta);
};

const resetMainWindowZoom = (): void => {
  if (mainWindow === null || mainWindow.isDestroyed()) {
    return;
  }
  applyWindowZoom(mainWindow, DESKTOP_ZOOM_FACTOR_DEFAULT);
};

process.once("SIGINT", () => {
  quitCoordinator.handleSignal("SIGINT");
});
process.once("SIGTERM", () => {
  quitCoordinator.handleSignal("SIGTERM");
});

app.on("before-quit", (event) => {
  quitCoordinator.handleBeforeQuit(event);
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});

app.on("activate", () => {
  showOrCreateMainWindow();
});

app.on("second-instance", () => {
  showOrCreateMainWindow();
});

const bootstrap = async (): Promise<void> => {
  await app.whenReady();

  Menu.setApplicationMenu(
    buildApplicationMenu({
      mode,
      platform: process.platform,
      appName: "Maltor",
      onOpenSettings: openSettingsInMainWindow,
      onZoomIn: () => {
        adjustMainWindowZoom(DESKTOP_ZOOM_STEP);
      },
      onZoomOut: () => {
        adjustMainWindowZoom(-DESKTOP_ZOOM_STEP);
      },
      onResetZoom: resetMainWindowZoom,
    })
  );

  const secretStorageAvailable = await secretStore.isAvailable();
  logger.info("Maltor desktop shell starting", {
    mode,
    secretStorageAvailable,
  });

  if (mode === "production") {
    await daemonManager.start();
    mountAppProtocolHandler(rendererRoot);
  } else {
    try {
      await daemonManager.start();
    } catch (error) {
      logger.warn(
        "Dev maltord runtime.json not ready yet; renderer will retry via desktop bridge",
        error
      );
    }
  }

  registerDesktopIpcHandlers({
    getCredentials: async () => await daemonManager.getCredentials(),
    getMainWindow: () => mainWindow,
    onSetThemeSource: (theme) => {
      nativeTheme.themeSource = theme;
      if (mainWindow !== null) {
        syncWindowAppearance(
          mainWindow,
          nativeTheme.shouldUseDarkColors,
          process.platform
        );
      }
    },
    onSyncZoomFactor: (factor) => {
      if (mainWindow !== null) {
        applyWindowZoom(mainWindow, factor);
      }
    },
    ...(devOrigin === undefined ? {} : { devOrigin }),
    logger,
  });

  showOrCreateMainWindow();

  trayHandle = createDesktopTray({
    onShowWindow: showOrCreateMainWindow,
    onQuit: () => {
      app.quit();
    },
    logger,
  });
};

const runMain = async (): Promise<void> => {
  try {
    await bootstrap();
  } catch (error) {
    logger.error("Maltor desktop shell failed to start", error);
    await quitCoordinator.runCleanup();
    app.exit(1);
  }
};

if (hasSingleInstanceLock) {
  void runMain();
}
