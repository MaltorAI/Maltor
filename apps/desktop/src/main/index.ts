import path from "node:path";

import type {
  DesktopBeforeQuitStatus,
  DesktopNotificationClickPayload,
  DesktopShellCommand,
} from "@maltor/contract/desktop-bridge";
import { DESKTOP_ZOOM_FACTOR_DEFAULT } from "@maltor/contract/desktop-bridge";
import type { BrowserWindow } from "electron";
import {
  app,
  dialog,
  Menu,
  nativeTheme,
  shell,
  utilityProcess,
} from "electron";

import { createDaemonManager, resolveDesktopMode } from "./daemon-manager";
import {
  buildConfirmDialogMessageBoxOptions,
  registerDesktopIpcHandlers,
} from "./ipc";
import { createQuitCoordinator } from "./lifecycle";
import { initDesktopLogger } from "./logger";
import { buildApplicationMenu } from "./menu";
import {
  createOpenTargetQueue,
  extractOpenTargetsFromArgv,
} from "./open-targets";
import { createPowerBlocker } from "./power";
import { mountAppProtocolHandler, registerAppProtocolScheme } from "./protocol";
import { createSecretStore } from "./secrets";
import {
  APP_ORIGIN,
  DEFAULT_DEV_RENDERER_ORIGIN,
  isAllowedDeepLinkUrl,
  isAllowedExternalUrl,
} from "./security";
import type { ShellPrefs } from "./shell-prefs";
import {
  loadShellPrefs,
  resolveShellBackgroundColor,
  saveShellPrefs,
} from "./shell-prefs";
import type { DesktopTrayHandle } from "./tray";
import { createBadgeOverlayImage, createDesktopTray } from "./tray";
import {
  applyWindowZoom,
  createMainWindow,
  DESKTOP_ZOOM_STEP,
  flushWindowState,
  sendNotificationClick,
  sendOpenTarget,
  sendShellCommand,
  syncWindowAppearance,
} from "./window";

const DEV_APP_ID = "ai.maltor.app.dev";
const PROD_APP_ID = "ai.maltor.app";
const MALTOR_DOCS_URL = "https://maltor.ai/docs";

const mode = resolveDesktopMode({
  isPackaged: app.isPackaged,
  env: process.env,
});

app.setAppUserModelId(mode === "development" ? DEV_APP_ID : PROD_APP_ID);

// Honor MALTOR_DESKTOP_USER_DATA in any unpackaged run (dev or production E2E) before acquiring the single-instance lock.
const customUserData = app.isPackaged
  ? undefined
  : process.env.MALTOR_DESKTOP_USER_DATA?.trim();
if (customUserData !== undefined && customUserData.length > 0) {
  app.setPath("userData", path.resolve(customUserData));
} else if (mode === "development") {
  app.setPath("userData", path.join(app.getPath("appData"), "Maltor-Dev"));
}

// Acquire single-instance lock after userData path resolution so isolated dev/test profiles do not collide.
const hasSingleInstanceLock = app.requestSingleInstanceLock();
if (!hasSingleInstanceLock) {
  app.exit(0);
}

// Replace thick classic Chromium scrollbars on Windows with thin auto-hiding Fluent overlay scrollbars.
if (process.platform === "win32") {
  app.commandLine.appendSwitch("enable-features", "FluentOverlayScrollbar");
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
const mainEntryPath = path.resolve(import.meta.dirname, "index.mjs");
const userDataPath = app.getPath("userData");

const logger = initDesktopLogger();
const powerBlocker = createPowerBlocker();
const secretStore = createSecretStore();
const openTargetQueue = createOpenTargetQueue();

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
let isAppReady = false;
let currentShellPrefs: ShellPrefs = { themeSource: "system" };

const focusMainWindow = (window: BrowserWindow): void => {
  if (window.isDestroyed()) {
    return;
  }
  if (window.isMinimized()) {
    window.restore();
  }
  window.show();
  window.focus();
  if (process.platform === "darwin" && typeof app.show === "function") {
    app.show();
  }
};

const showQuitConfirmationDialog = async (
  status: DesktopBeforeQuitStatus
): Promise<boolean> => {
  if (isAppReady) {
    showOrCreateMainWindow();
  }
  const parent =
    mainWindow !== null && !mainWindow.isDestroyed() ? mainWindow : undefined;
  const detail =
    status.reason !== undefined && status.reason.length > 0
      ? status.reason
      : "Quitting now will interrupt active work in Maltor.";
  const { messageBoxOptions, confirmResponseIndex } =
    buildConfirmDialogMessageBoxOptions({
      type: "warning",
      title: "Quit Maltor?",
      message: "Active work is still running.",
      detail,
      confirmLabel: "Quit",
      cancelLabel: "Cancel",
      destructive: true,
    });
  const result =
    parent === undefined
      ? await dialog.showMessageBox(messageBoxOptions)
      : await dialog.showMessageBox(parent, messageBoxOptions);
  return result.response === confirmResponseIndex;
};

const openDocumentationSafely = async (): Promise<void> => {
  if (!isAllowedExternalUrl(MALTOR_DOCS_URL)) {
    return;
  }
  try {
    await shell.openExternal(MALTOR_DOCS_URL);
  } catch (error) {
    logger.warn("Failed to open Maltor documentation URL", error);
  }
};

const quitCoordinator = createQuitCoordinator({
  confirmQuit: showQuitConfirmationDialog,
  cleanup: async () => {
    flushWindowState(mainWindow);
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
    focusMainWindow(mainWindow);
    return;
  }

  const initialBackgroundColor = resolveShellBackgroundColor(
    currentShellPrefs,
    nativeTheme.shouldUseDarkColors
  );

  mainWindow = createMainWindow({
    preloadPath,
    isPackaged: app.isPackaged,
    userDataPath,
    initialBackgroundColor,
    resolveBackgroundColor: (shouldUseDarkColors) =>
      resolveShellBackgroundColor(currentShellPrefs, shouldUseDarkColors),
    onBeforeClose: (event, window) => {
      if (quitCoordinator.isQuitting()) {
        return;
      }
      // On macOS, clicking the red close button hides the single window to keep WS/PTY/daemon hot (PC-03).
      if (process.platform === "darwin") {
        event.preventDefault();
        window.hide();
        return;
      }
      // On Windows/Linux, route window close through the unified quit coordinator (DI-03).
      event.preventDefault();
      void quitCoordinator.requestQuit();
    },
    onRendererReset: () => {
      openTargetQueue.markRendererNotReady();
      quitCoordinator.setBeforeQuitStatus({ hasBlockingWork: false });
    },
    ...(devOrigin === undefined ? {} : { devOrigin }),
    logger,
  });

  mainWindow.on("closed", () => {
    mainWindow = null;
  });
};

const dispatchShellCommandToMainWindow = (
  command: DesktopShellCommand
): void => {
  const wasClosed = mainWindow === null || mainWindow.isDestroyed();
  showOrCreateMainWindow();
  const target = mainWindow;
  if (
    target === null ||
    target.isDestroyed() ||
    target.webContents.isDestroyed()
  ) {
    return;
  }
  if (wasClosed || target.webContents.isLoading()) {
    target.webContents.once("did-finish-load", () => {
      sendShellCommand(target, command);
    });
    return;
  }
  sendShellCommand(target, command);
};

const dispatchNotificationClickToMainWindow = (
  payload: DesktopNotificationClickPayload
): void => {
  const target = mainWindow;
  if (
    target === null ||
    target.isDestroyed() ||
    target.webContents.isDestroyed()
  ) {
    return;
  }
  if (target.webContents.isLoading()) {
    target.webContents.once("did-finish-load", () => {
      sendNotificationClick(target, payload);
    });
    return;
  }
  sendNotificationClick(target, payload);
};

const adjustMainWindowZoom = (delta: number): void => {
  if (
    mainWindow === null ||
    mainWindow.isDestroyed() ||
    mainWindow.webContents.isDestroyed()
  ) {
    return;
  }
  applyWindowZoom(mainWindow, mainWindow.webContents.getZoomFactor() + delta);
};

const resetMainWindowZoom = (): void => {
  if (
    mainWindow === null ||
    mainWindow.isDestroyed() ||
    mainWindow.webContents.isDestroyed()
  ) {
    return;
  }
  applyWindowZoom(mainWindow, DESKTOP_ZOOM_FACTOR_DEFAULT);
};

const updateBadgeCount = (count: number): void => {
  if (process.platform === "win32") {
    if (mainWindow === null || mainWindow.isDestroyed()) {
      return;
    }
    if (count === 0) {
      mainWindow.setOverlayIcon(null, "");
      return;
    }
    mainWindow.setOverlayIcon(
      createBadgeOverlayImage(count),
      `${count} pending`
    );
    return;
  }

  try {
    app.setBadgeCount(count);
  } catch (error) {
    logger.warn("Failed to update OS dock/taskbar badge count", error);
  }
};

const enqueueTargetsFromArgv = (
  argv: readonly string[],
  workingDirectory?: string
): void => {
  const targets = extractOpenTargetsFromArgv(argv, {
    isPackaged: app.isPackaged,
    mainScriptPath: mainEntryPath,
    ...(workingDirectory === undefined ? {} : { workingDirectory }),
  });
  for (const target of targets) {
    openTargetQueue.enqueue(target);
  }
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
    void quitCoordinator.requestQuit();
  }
});

app.on("activate", () => {
  if (!isAppReady) {
    return;
  }
  showOrCreateMainWindow();
});

// Register macOS open-url / open-file before app.whenReady() so cold-launch OS events are never dropped (DI-02).
app.on("open-url", (event, rawUrl) => {
  event.preventDefault();
  if (!isAllowedDeepLinkUrl(rawUrl)) {
    return;
  }
  openTargetQueue.enqueue({ kind: "url", url: rawUrl.trim() });
  if (isAppReady) {
    showOrCreateMainWindow();
  }
});

app.on("open-file", (event, filePath) => {
  event.preventDefault();
  if (filePath.trim().length === 0) {
    return;
  }
  openTargetQueue.enqueue({ kind: "path", filePath: filePath.trim() });
  if (isAppReady) {
    showOrCreateMainWindow();
  }
});

app.on("second-instance", (_event, argv, workingDirectory) => {
  enqueueTargetsFromArgv(argv, workingDirectory);
  if (!isAppReady) {
    return;
  }
  showOrCreateMainWindow();
});

const bootstrap = async (): Promise<void> => {
  await app.whenReady();
  isAppReady = true;

  // Load persisted theme source + background synchronously BEFORE creating BrowserWindow (DN-13, WC-12).
  currentShellPrefs = loadShellPrefs(userDataPath, logger);
  nativeTheme.themeSource = currentShellPrefs.themeSource;

  app.setAboutPanelOptions({
    applicationName: "Maltor",
    applicationVersion: app.getVersion(),
    copyright: "Copyright © MaltorAI",
  });

  Menu.setApplicationMenu(
    buildApplicationMenu({
      mode,
      isPackaged: app.isPackaged,
      platform: process.platform,
      appName: "Maltor",
      onShellCommand: dispatchShellCommandToMainWindow,
      onZoomIn: () => {
        adjustMainWindowZoom(DESKTOP_ZOOM_STEP);
      },
      onZoomOut: () => {
        adjustMainWindowZoom(-DESKTOP_ZOOM_STEP);
      },
      onResetZoom: resetMainWindowZoom,
      onQuit: () => {
        void quitCoordinator.requestQuit();
      },
      onOpenDocumentation: () => {
        void openDocumentationSafely();
      },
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
    onSetThemeSource: (theme, backgroundColor) => {
      nativeTheme.themeSource = theme;
      const shouldUseDark = nativeTheme.shouldUseDarkColors;
      currentShellPrefs = {
        themeSource: theme,
        ...(backgroundColor === undefined
          ? {}
          : {
              backgroundColor,
              backgroundPolarity: shouldUseDark ? "dark" : "light",
            }),
      };
      saveShellPrefs(userDataPath, currentShellPrefs, logger);

      if (mainWindow !== null) {
        syncWindowAppearance(
          mainWindow,
          shouldUseDark,
          process.platform,
          resolveShellBackgroundColor(currentShellPrefs, shouldUseDark)
        );
      }
    },
    onSyncZoomFactor: (factor) => {
      if (mainWindow !== null) {
        applyWindowZoom(mainWindow, factor);
      }
    },
    onFocusMainWindow: showOrCreateMainWindow,
    onNotificationClick: dispatchNotificationClickToMainWindow,
    onOpenTargetReady: () => {
      openTargetQueue.markRendererReady((target) => {
        sendOpenTarget(mainWindow, target);
      });
    },
    onOpenTargetNotReady: () => {
      openTargetQueue.markRendererNotReady();
    },
    onSetBadgeCount: updateBadgeCount,
    onReportBeforeQuitStatus: (status) => {
      quitCoordinator.setBeforeQuitStatus(status);
    },
    ...(devOrigin === undefined ? {} : { devOrigin }),
    logger,
  });

  // Extract cold-launch deep-link / file targets on Windows & Linux.
  enqueueTargetsFromArgv(process.argv, process.cwd());

  showOrCreateMainWindow();

  trayHandle = createDesktopTray({
    onShowWindow: showOrCreateMainWindow,
    onOpenSettings: () => {
      dispatchShellCommandToMainWindow("open-settings");
    },
    onQuit: () => {
      void quitCoordinator.requestQuit();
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
