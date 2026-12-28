import path from "node:path";

import type {
  DesktopBeforeQuitStatus,
  DesktopNotificationClickPayload,
  DesktopShellCommand,
} from "@maltor/contract/desktop-bridge";
import { DESKTOP_ZOOM_FACTOR_DEFAULT } from "@maltor/contract/desktop-bridge";
import type { BrowserWindow } from "electron";
import { app, dialog, Menu, nativeTheme, shell } from "electron";

import type { DesktopMode } from "./daemon-manager";
import { createDaemonManager } from "./daemon-manager";
import {
  buildConfirmDialogMessageBoxOptions,
  registerDesktopIpcHandlers,
} from "./ipc";
import { createQuitCoordinator, handleMainWindowClose } from "./lifecycle";
import { createDesktopLogger } from "./logger";
import { buildApplicationMenu, MALTOR_DOCS_URL } from "./menu";
import {
  createOpenTargetQueue,
  extractOpenTargetsFromArgv,
} from "./open-targets";
import {
  installAppProtocolHandler,
  registerAppProtocolScheme,
} from "./protocol";
import {
  APP_ORIGIN,
  buildDesktopCsp,
  DEEP_LINK_SCHEME,
  isAllowedExternalUrl,
  sanitizeOpenPathTarget,
  sanitizeOpenUrlTarget,
} from "./security";
import type { ShellPrefs } from "./shell-prefs";
import {
  loadShellPrefs,
  resolveShellBackgroundColor,
  resolveShellZoomFactor,
  saveShellPrefs,
} from "./shell-prefs";
import type { DesktopTrayHandle } from "./tray";
import { createBadgeOverlayImage, createDesktopTray } from "./tray";
import { createDesktopUpdater } from "./updater";
import {
  applyWindowZoom,
  createMainWindow,
  DESKTOP_ZOOM_STEP,
  flushWindowState,
  revealMainWindow,
  sendNotificationClick,
  sendOpenTarget,
  sendShellCommand,
  syncWindowAppearance,
} from "./window";

const DEV_APP_ID = "ai.maltor.app.dev";
const PROD_APP_ID = "ai.maltor.app";
const DEFAULT_DEV_RENDERER_ORIGIN = "http://127.0.0.1:5173";

const resolveDesktopMode = (): DesktopMode => {
  if (app.isPackaged) {
    return "production";
  }
  const explicit = process.env.MALTOR_DESKTOP_MODE?.trim();
  if (explicit === "production" || explicit === "development") {
    return explicit;
  }
  return process.env.MALTOR_DEV_WEB_URL === undefined
    ? "production"
    : "development";
};

const mode = resolveDesktopMode();

app.setAppUserModelId(mode === "development" ? DEV_APP_ID : PROD_APP_ID);

// Honor MALTOR_DESKTOP_USER_DATA in unpackaged runs before acquiring the single-instance lock.
const customUserData = app.isPackaged
  ? undefined
  : process.env.MALTOR_DESKTOP_USER_DATA?.trim();
if (customUserData !== undefined && customUserData.length > 0) {
  app.setPath("userData", path.resolve(customUserData));
} else if (mode === "development") {
  app.setPath("userData", path.join(app.getPath("appData"), "Maltor-Dev"));
}

// Acquire single-instance lock after userData path resolution so isolated profiles do not collide.
const hasSingleInstanceLock = app.requestSingleInstanceLock();
if (!hasSingleInstanceLock) {
  app.exit(0);
}

// Replace thick classic Chromium scrollbars on Windows with thin auto-hiding Fluent overlay scrollbars.
if (process.platform === "win32") {
  app.commandLine.appendSwitch("enable-features", "FluentOverlayScrollbar");
}

// Must execute before app.whenReady() so app://maltor receives standard/secure/fetch privileges.
registerAppProtocolScheme();

if (app.isPackaged) {
  app.setAsDefaultProtocolClient(DEEP_LINK_SCHEME);
}

const devOrigin =
  mode === "development"
    ? (process.env.MALTOR_DEV_WEB_URL ?? DEFAULT_DEV_RENDERER_ORIGIN)
    : undefined;

const webDistDir =
  process.env.MALTOR_RENDERER_DIR ??
  (app.isPackaged
    ? path.join(process.resourcesPath, "renderer")
    : path.resolve(import.meta.dirname, "../renderer"));
const preloadPath = path.resolve(import.meta.dirname, "../preload/index.cjs");
const mainEntryPath = path.resolve(import.meta.dirname, "index.mjs");
const userDataPath = app.getPath("userData");

const logger = createDesktopLogger();
const openTargetQueue = createOpenTargetQueue();

const daemonManager = createDaemonManager({
  mode,
  env: process.env,
  resourcesPath: process.resourcesPath,
  userDataPath,
  ...(devOrigin === undefined
    ? {}
    : { allowedOrigins: [APP_ORIGIN, devOrigin] }),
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
    logger.warn("Failed to open Maltor documentation URL", { error });
  }
};

const persistZoomFactor = (factor: number): void => {
  currentShellPrefs = {
    ...currentShellPrefs,
    zoomFactor: factor,
  };
  saveShellPrefs(userDataPath, currentShellPrefs, logger);
};

const quitCoordinator = createQuitCoordinator({
  confirmQuit: showQuitConfirmationDialog,
  cleanup: async () => {
    flushWindowState(mainWindow);
    trayHandle?.destroy();
    trayHandle = null;
    try {
      await daemonManager.stop();
    } catch (error) {
      logger.error("Error stopping local maltord during shutdown", { error });
    }
  },
  onSignal: (signal) => {
    logger.info(`Received ${signal}; shutting down desktop shell`);
  },
  onExit: (code) => {
    app.exit(code);
  },
});

const updater = createDesktopUpdater({
  isPackaged: app.isPackaged,
  platform: process.platform,
  logger,
  hasBlockingWork: () => quitCoordinator.getBeforeQuitStatus().hasBlockingWork,
  beforeQuitAndInstall: async () => {
    await quitCoordinator.runCleanup();
  },
  openExternal: async (url: string) => {
    if (isAllowedExternalUrl(url)) {
      await shell.openExternal(url);
    }
  },
  showDialog: async (options) => {
    const parent =
      mainWindow !== null && !mainWindow.isDestroyed() ? mainWindow : undefined;
    const messageBoxOptions: Electron.MessageBoxOptions = {
      type: options.type,
      title: options.title,
      message: options.message,
      buttons: options.buttons,
      ...(options.detail === undefined ? {} : { detail: options.detail }),
      ...(options.defaultId === undefined
        ? {}
        : { defaultId: options.defaultId }),
      ...(options.cancelId === undefined ? {} : { cancelId: options.cancelId }),
    };
    const result =
      parent === undefined
        ? await dialog.showMessageBox(messageBoxOptions)
        : await dialog.showMessageBox(parent, messageBoxOptions);
    return result.response;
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
    resolveZoomFactor: () => resolveShellZoomFactor(currentShellPrefs),
    resolveBackgroundColor: (shouldUseDarkColors) =>
      resolveShellBackgroundColor(currentShellPrefs, shouldUseDarkColors),
    onZoomChanged: persistZoomFactor,
    onBeforeClose: (event, window) => {
      // Unified Close-to-tray on all platforms (macOS, Windows, Linux); explicit Quit exits via QuitCoordinator.
      handleMainWindowClose(event, window, quitCoordinator);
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
  const nextZoom = applyWindowZoom(
    mainWindow,
    mainWindow.webContents.getZoomFactor() + delta
  );
  persistZoomFactor(nextZoom);
};

const resetMainWindowZoom = (): void => {
  if (
    mainWindow === null ||
    mainWindow.isDestroyed() ||
    mainWindow.webContents.isDestroyed()
  ) {
    return;
  }
  const nextZoom = applyWindowZoom(mainWindow, DESKTOP_ZOOM_FACTOR_DEFAULT);
  persistZoomFactor(nextZoom);
};

const checkForUpdatesInteractive = (): void => {
  void (async () => {
    try {
      await updater.checkForUpdates({ interactive: true });
    } catch (error: unknown) {
      logger.warn("Interactive update check failed", { error });
    }
  })();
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
    logger.warn("Failed to update OS dock/taskbar badge count", { error });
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
  // Unified Close-to-tray on all platforms: keep app alive in tray until explicit Quit.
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
  const sanitizedUrl = sanitizeOpenUrlTarget(rawUrl);
  if (sanitizedUrl === null) {
    return;
  }
  openTargetQueue.enqueue({ kind: "url", url: sanitizedUrl });
  if (isAppReady) {
    showOrCreateMainWindow();
  }
});

app.on("open-file", (event, filePath) => {
  event.preventDefault();
  const sanitizedPath = sanitizeOpenPathTarget(filePath);
  if (sanitizedPath === null) {
    return;
  }
  openTargetQueue.enqueue({ kind: "path", filePath: sanitizedPath });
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

  // Load persisted theme source + background + zoom synchronously BEFORE creating BrowserWindow (DN-13, WC-12).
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
      onCheckForUpdates: checkForUpdatesInteractive,
      onQuit: () => {
        void quitCoordinator.requestQuit();
      },
      onOpenDocumentation: () => {
        void openDocumentationSafely();
      },
    })
  );

  logger.info("Maltor desktop shell starting", { mode });

  if (mode === "production") {
    await daemonManager.start();
    const csp = buildDesktopCsp({ isDev: false });
    installAppProtocolHandler({ webDistDir, csp, logger });
  } else {
    try {
      await daemonManager.start();
    } catch (error) {
      logger.warn(
        "Dev maltord runtime.json not ready yet; renderer will retry via desktop bridge",
        { error }
      );
    }
  }

  registerDesktopIpcHandlers({
    getCredentials: async () => {
      try {
        return await daemonManager.getCredentials();
      } catch (error) {
        if (
          mode !== "development" ||
          quitCoordinator.isQuitting() ||
          !(error instanceof Error) ||
          !error.message.includes("has not started")
        ) {
          throw error;
        }
        return await daemonManager.start();
      }
    },
    getMainWindow: () => mainWindow,
    onSetThemeSource: (theme, backgroundColor) => {
      nativeTheme.themeSource = theme;
      const shouldUseDark = nativeTheme.shouldUseDarkColors;
      currentShellPrefs = {
        themeSource: theme,
        ...(currentShellPrefs.zoomFactor === undefined
          ? {}
          : { zoomFactor: currentShellPrefs.zoomFactor }),
        ...(backgroundColor === undefined ? {} : { backgroundColor }),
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
        const applied = applyWindowZoom(mainWindow, factor);
        persistZoomFactor(applied);
      }
    },
    onWindowReady: () => {
      revealMainWindow(mainWindow);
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
    onCheckForUpdates: checkForUpdatesInteractive,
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
    logger.error("Maltor desktop shell failed to start", { error });
    await quitCoordinator.runCleanup();
    app.exit(1);
  }
};

if (hasSingleInstanceLock) {
  void runMain();
}
