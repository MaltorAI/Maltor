import path from "node:path";

import type { BrowserWindow } from "electron";
import { app, nativeTheme, utilityProcess } from "electron";

import { createDaemonManager, resolveDesktopMode } from "./daemon-manager";
import { registerDesktopIpcHandlers } from "./ipc";
import { createQuitCoordinator } from "./lifecycle";
import { initDesktopLogger } from "./logger";
import { createPowerBlocker } from "./power";
import { mountAppProtocolHandler, registerAppProtocolScheme } from "./protocol";
import { createSecretStore } from "./secrets";
import { APP_ORIGIN, DEFAULT_DEV_RENDERER_ORIGIN } from "./security";
import type { DesktopTrayHandle } from "./tray";
import { createDesktopTray } from "./tray";
import { createMainWindow, syncWindowAppearance } from "./window";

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

registerAppProtocolScheme();

const devOrigin =
  mode === "development"
    ? (process.env.MALTOR_DEV_WEB_URL ?? DEFAULT_DEV_RENDERER_ORIGIN)
    : undefined;

const rendererRoot =
  process.env.MALTOR_RENDERER_DIR ??
  path.resolve(import.meta.dirname, "../renderer");
const preloadPath = path.resolve(import.meta.dirname, "../preload/index.cjs");

const logger = initDesktopLogger();
const powerBlocker = createPowerBlocker();
const secretStore = createSecretStore();

const daemonManager = createDaemonManager({
  mode,
  env: process.env,
  resourcesPath: process.resourcesPath,
  userDataPath: app.getPath("userData"),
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
    ...(devOrigin === undefined ? {} : { devOrigin }),
    logger,
  });

  mainWindow.on("closed", () => {
    mainWindow = null;
  });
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

const bootstrap = async (): Promise<void> => {
  await app.whenReady();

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

void runMain();
