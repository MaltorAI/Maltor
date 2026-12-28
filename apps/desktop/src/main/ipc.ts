import path from "node:path";

import type {
  DesktopBeforeQuitStatus,
  DesktopConfirmDialogOptions,
  DesktopDocumentState,
  DesktopLoginItemState,
  DesktopNotificationClickPayload,
  DesktopProgressBarState,
  DesktopThemeSource,
  LocalDaemonCredentials,
} from "@maltor/contract/desktop-bridge";
import {
  DesktopBeforeQuitStatusSchema,
  DesktopConfirmDialogOptionsSchema,
  DesktopDocumentStateSchema,
  DesktopHexColorSchema,
  DesktopNotificationPayloadSchema,
  DesktopProgressBarStateSchema,
  DesktopThemeSourceSchema,
} from "@maltor/contract/desktop-bridge";
import type {
  BrowserWindow,
  IpcMainEvent,
  IpcMainInvokeEvent,
  MessageBoxOptions,
  ProgressBarOptions,
} from "electron";
import {
  app,
  dialog,
  ipcMain,
  nativeTheme,
  Notification,
  shell,
} from "electron";

import { SHELL_IPC_CHANNELS } from "../shared/ipc-channels";
import type { DesktopLogger } from "./logger";
import { classifyNavigationUrl, sanitizeExternalUrl } from "./security";

export const IPC_NATIVE_THEME_CHANGE =
  SHELL_IPC_CHANNELS.event.nativeThemeChange;
export const IPC_FULLSCREEN_CHANGE = SHELL_IPC_CHANNELS.event.fullscreenChange;
export const IPC_WINDOW_FOCUS_CHANGE =
  SHELL_IPC_CHANNELS.event.windowFocusChange;
export const IPC_SHELL_COMMAND = SHELL_IPC_CHANNELS.event.shellCommand;
export const IPC_ZOOM_CHANGE = SHELL_IPC_CHANNELS.event.zoomChange;
export const IPC_NOTIFICATION_CLICK =
  SHELL_IPC_CHANNELS.event.notificationClick;
export const IPC_OPEN_TARGET = SHELL_IPC_CHANNELS.event.openTarget;

/** Strict allowlist of thin shell IPC channels permitted in `ipcMain.handle` / `ipcMain.on`. */
export const ALLOWED_SHELL_IPC_CHANNELS: readonly string[] = [
  ...Object.values(SHELL_IPC_CHANNELS.invoke),
  ...Object.values(SHELL_IPC_CHANNELS.send),
];

export interface RegisterDesktopIpcOptions {
  getCredentials: () => Promise<LocalDaemonCredentials>;
  getMainWindow: () => BrowserWindow | null;
  onSetThemeSource: (
    theme: DesktopThemeSource,
    backgroundColor?: string
  ) => void;
  onSyncZoomFactor: (factor: number) => void;
  onWindowReady?: () => void;
  onFocusMainWindow?: () => void;
  onNotificationClick?: (payload: DesktopNotificationClickPayload) => void;
  onOpenTargetReady?: () => void;
  onOpenTargetNotReady?: () => void;
  onSetBadgeCount?: (count: number) => void;
  onReportBeforeQuitStatus?: (status: DesktopBeforeQuitStatus) => void;
  devOrigin?: string;
  logger: DesktopLogger;
}

/** Translates contract progress-bar state into Electron `BrowserWindow.setProgressBar` arguments. */
export const resolveElectronProgressBarArgs = (
  state: DesktopProgressBarState
): { readonly value: number; readonly options: ProgressBarOptions } => {
  if (state.mode === "none") {
    return { value: -1, options: { mode: "none" } };
  }
  if (state.mode === "indeterminate") {
    return { value: 2, options: { mode: "indeterminate" } };
  }
  const rawProgress = state.progress ?? 0;
  const clamped = Math.max(0, Math.min(1, rawProgress));
  return {
    value: clamped,
    options: { mode: state.mode },
  };
};

/**
 * Builds native `dialog.showMessageBox` options matching per-OS button placement (DN-22, PC-01):
 * - macOS (`NSAlert`) & Windows (`TaskDialogIndirect` with `noLink`): `[confirmLabel, cancelLabel]`.
 * - Linux (GTK): `[cancelLabel, confirmLabel]`.
 * Cancel is always `cancelId`, and becomes `defaultId` whenever `destructive` is true.
 */
export const buildConfirmDialogMessageBoxOptions = (
  options: DesktopConfirmDialogOptions,
  platform: NodeJS.Platform = process.platform
): {
  readonly messageBoxOptions: MessageBoxOptions;
  readonly confirmResponseIndex: number;
} => {
  const confirmFirst = platform === "darwin" || platform === "win32";
  const confirmResponseIndex = confirmFirst ? 0 : 1;
  const cancelId = confirmFirst ? 1 : 0;
  const defaultId =
    options.destructive === true ? cancelId : confirmResponseIndex;

  return {
    messageBoxOptions: {
      type:
        options.type ?? (options.destructive === true ? "warning" : "question"),
      title: options.title,
      message: options.message,
      ...(options.detail === undefined || options.detail.length === 0
        ? {}
        : { detail: options.detail }),
      buttons: confirmFirst
        ? [options.confirmLabel, options.cancelLabel]
        : [options.cancelLabel, options.confirmLabel],
      defaultId,
      cancelId,
      noLink: true,
    },
    confirmResponseIndex,
  };
};

/** Formats a macOS window title reflecting represented document and edited state (DI-08). */
export const formatMacDocumentTitle = (state: DesktopDocumentState): string => {
  const filename = state.representedFilename?.trim() ?? "";
  const baseTitle = filename.length === 0 ? "Maltor" : path.basename(filename);
  return state.documentEdited === true ? `${baseTitle} — Edited` : baseTitle;
};

/** Formats a Windows/Linux window title reflecting represented document and edited state (DI-08). */
export const formatNonMacDocumentTitle = (
  state: DesktopDocumentState
): string => {
  const editedPrefix = state.documentEdited === true ? "*" : "";
  const filename = state.representedFilename?.trim() ?? "";
  if (filename.length === 0) {
    return `${editedPrefix}Maltor`;
  }
  return `${editedPrefix}${path.basename(filename)} - Maltor`;
};

/** Login item APIs are supported natively on macOS and Windows only; Linux returns unsupported. */
export const isLoginItemSupported = (
  platform: NodeJS.Platform = process.platform
): boolean => platform === "darwin" || platform === "win32";

const assertAllowedSender = (
  event: Pick<IpcMainInvokeEvent | IpcMainEvent, "senderFrame">,
  devOrigin: string | undefined
): void => {
  const frameUrl = event.senderFrame?.url;
  if (
    frameUrl === undefined ||
    frameUrl.trim() === "about:blank" ||
    classifyNavigationUrl(frameUrl, devOrigin).kind !== "allow-internal"
  ) {
    throw new Error("Rejected IPC call from unauthorized renderer origin");
  }
};

export const registerDesktopIpcHandlers = (
  options: RegisterDesktopIpcOptions
): (() => void) => {
  let documentState: DesktopDocumentState = {};
  // Retain active Notification instances until click/close/failed so V8 GC cannot drop click listeners.
  const activeNotifications = new Set<Notification>();

  const { invoke, send } = SHELL_IPC_CHANNELS;

  ipcMain.handle(invoke.getLocalDaemonCredentials, async (event) => {
    assertAllowedSender(event, options.devOrigin);
    return await options.getCredentials();
  });

  ipcMain.handle(
    invoke.pickDirectory,
    async (event): Promise<string | null> => {
      assertAllowedSender(event, options.devOrigin);
      const parentWindow = options.getMainWindow();
      const dialogOptions = {
        properties: ["openDirectory", "createDirectory"] as (
          | "openDirectory"
          | "createDirectory"
        )[],
      };
      const result =
        parentWindow !== null && !parentWindow.isDestroyed()
          ? await dialog.showOpenDialog(parentWindow, dialogOptions)
          : await dialog.showOpenDialog(dialogOptions);

      if (result.canceled) {
        return null;
      }
      return result.filePaths[0] ?? null;
    }
  );

  ipcMain.handle(
    invoke.openExternal,
    async (event, rawUrl: unknown): Promise<void> => {
      assertAllowedSender(event, options.devOrigin);
      const sanitizedUrl =
        typeof rawUrl === "string" ? sanitizeExternalUrl(rawUrl) : null;
      if (sanitizedUrl === null) {
        options.logger.warn("Blocked disallowed external URL IPC request");
        throw new Error(
          "Only http://, https://, and mailto: external URLs are allowed"
        );
      }
      await shell.openExternal(sanitizedUrl);
    }
  );

  ipcMain.handle(
    invoke.setThemeSource,
    (event, rawTheme: unknown, rawBackgroundColor?: unknown): void => {
      assertAllowedSender(event, options.devOrigin);
      const parsedTheme = DesktopThemeSourceSchema.safeParse(rawTheme);
      if (!parsedTheme.success) {
        options.logger.warn("Blocked invalid theme source IPC request");
        throw new Error("Theme source must be 'system', 'light', or 'dark'");
      }

      let backgroundColor: string | undefined;
      if (rawBackgroundColor !== undefined) {
        const parsedColor = DesktopHexColorSchema.safeParse(rawBackgroundColor);
        if (!parsedColor.success) {
          options.logger.warn(
            "Blocked invalid background color IPC request in setThemeSource"
          );
          throw new Error("Expected 6-digit #rrggbb hex color");
        }
        backgroundColor = parsedColor.data;
      }

      options.onSetThemeSource(parsedTheme.data, backgroundColor);
    }
  );

  ipcMain.handle(invoke.getNativeThemeShouldUseDark, (event): boolean => {
    assertAllowedSender(event, options.devOrigin);
    return nativeTheme.shouldUseDarkColors;
  });

  ipcMain.handle(invoke.getFullscreenState, (event): boolean => {
    assertAllowedSender(event, options.devOrigin);
    const parentWindow = options.getMainWindow();
    if (parentWindow === null || parentWindow.isDestroyed()) {
      return false;
    }
    return parentWindow.isFullScreen();
  });

  ipcMain.handle(invoke.getWindowFocusState, (event): boolean => {
    assertAllowedSender(event, options.devOrigin);
    const parentWindow = options.getMainWindow();
    if (parentWindow === null || parentWindow.isDestroyed()) {
      return false;
    }
    return parentWindow.isFocused();
  });

  ipcMain.handle(
    invoke.showNotification,
    (event, rawPayload: unknown): void => {
      assertAllowedSender(event, options.devOrigin);
      const parsed = DesktopNotificationPayloadSchema.safeParse(rawPayload);
      if (!parsed.success) {
        options.logger.warn("Blocked invalid notification IPC request");
        throw new Error(
          "Notification payload requires a non-empty title (<= 120 chars) and body (<= 500 chars)"
        );
      }
      // Suppress OS toast notifications while the main window is already focused in the foreground (DI-07).
      const parentWindow = options.getMainWindow();
      if (
        parentWindow !== null &&
        !parentWindow.isDestroyed() &&
        parentWindow.isFocused()
      ) {
        return;
      }
      if (Notification.isSupported()) {
        const notification = new Notification({
          title: parsed.data.title,
          body: parsed.data.body,
        });
        activeNotifications.add(notification);
        const releaseNotification = (): void => {
          activeNotifications.delete(notification);
        };
        const clickPayload: DesktopNotificationClickPayload =
          parsed.data.route === undefined ? {} : { route: parsed.data.route };
        notification.once("click", () => {
          releaseNotification();
          options.onFocusMainWindow?.();
          options.onNotificationClick?.(clickPayload);
        });
        notification.once("close", releaseNotification);
        notification.once("failed", releaseNotification);
        notification.show();
      }
    }
  );

  ipcMain.handle(invoke.setBadgeCount, (event, rawCount: unknown): void => {
    assertAllowedSender(event, options.devOrigin);
    if (
      typeof rawCount !== "number" ||
      !Number.isFinite(rawCount) ||
      rawCount < 0
    ) {
      options.logger.warn("Blocked invalid badge count IPC request");
      throw new Error("Badge count must be a non-negative finite number");
    }
    const normalizedCount = Math.floor(rawCount);
    if (options.onSetBadgeCount !== undefined) {
      options.onSetBadgeCount(normalizedCount);
      return;
    }
    try {
      app.setBadgeCount(normalizedCount);
    } catch (error) {
      options.logger.warn("Failed to update OS dock/taskbar badge count", {
        error,
      });
    }
  });

  ipcMain.handle(invoke.setProgressBar, (event, rawState: unknown): void => {
    assertAllowedSender(event, options.devOrigin);
    const parsed = DesktopProgressBarStateSchema.safeParse(rawState);
    if (!parsed.success) {
      options.logger.warn("Blocked invalid progress bar state IPC request");
      throw new Error("Invalid progress bar state");
    }
    const parentWindow = options.getMainWindow();
    if (parentWindow === null || parentWindow.isDestroyed()) {
      return;
    }
    const { value, options: progressOptions } = resolveElectronProgressBarArgs(
      parsed.data
    );
    parentWindow.setProgressBar(value, progressOptions);
  });

  ipcMain.handle(
    invoke.confirmDialog,
    async (event, rawOptions: unknown): Promise<boolean> => {
      assertAllowedSender(event, options.devOrigin);
      const parsed = DesktopConfirmDialogOptionsSchema.safeParse(rawOptions);
      if (!parsed.success) {
        options.logger.warn("Blocked invalid confirm dialog IPC request");
        throw new Error("Invalid confirm dialog options");
      }
      const { messageBoxOptions, confirmResponseIndex } =
        buildConfirmDialogMessageBoxOptions(parsed.data);
      const parentWindow = options.getMainWindow();
      const result =
        parentWindow !== null && !parentWindow.isDestroyed()
          ? await dialog.showMessageBox(parentWindow, messageBoxOptions)
          : await dialog.showMessageBox(messageBoxOptions);
      return result.response === confirmResponseIndex;
    }
  );

  ipcMain.handle(
    invoke.getLoginItemSettings,
    (event): DesktopLoginItemState => {
      assertAllowedSender(event, options.devOrigin);
      if (!isLoginItemSupported(process.platform)) {
        return { supported: false, openAtLogin: false };
      }
      const settings = app.getLoginItemSettings();
      return {
        supported: true,
        openAtLogin: settings.openAtLogin,
      };
    }
  );

  ipcMain.handle(
    invoke.setLoginItemSettings,
    (event, rawOpenAtLogin: unknown): DesktopLoginItemState => {
      assertAllowedSender(event, options.devOrigin);
      if (typeof rawOpenAtLogin !== "boolean") {
        options.logger.warn("Blocked invalid login item setting IPC request");
        throw new Error("openAtLogin must be a boolean");
      }
      if (!isLoginItemSupported(process.platform)) {
        return { supported: false, openAtLogin: false };
      }
      app.setLoginItemSettings({ openAtLogin: rawOpenAtLogin });
      const updated = app.getLoginItemSettings();
      return {
        supported: true,
        openAtLogin: updated.openAtLogin,
      };
    }
  );

  ipcMain.handle(invoke.setDocumentState, (event, rawState: unknown): void => {
    assertAllowedSender(event, options.devOrigin);
    const parsed = DesktopDocumentStateSchema.safeParse(rawState);
    if (!parsed.success) {
      options.logger.warn("Blocked invalid document state IPC request");
      throw new Error("Invalid document state payload");
    }
    const parentWindow = options.getMainWindow();
    if (parentWindow === null || parentWindow.isDestroyed()) {
      return;
    }
    documentState = {
      ...documentState,
      ...parsed.data,
    };

    if (process.platform === "darwin") {
      if (
        parsed.data.representedFilename !== undefined &&
        typeof parentWindow.setRepresentedFilename === "function"
      ) {
        parentWindow.setRepresentedFilename(parsed.data.representedFilename);
      }
      if (
        parsed.data.documentEdited !== undefined &&
        typeof parentWindow.setDocumentEdited === "function"
      ) {
        parentWindow.setDocumentEdited(parsed.data.documentEdited);
      }
      parentWindow.setTitle(formatMacDocumentTitle(documentState));
      return;
    }

    parentWindow.setTitle(formatNonMacDocumentTitle(documentState));
  });

  const handleSyncZoomFactor = (
    event: IpcMainEvent,
    rawFactor: unknown
  ): void => {
    try {
      assertAllowedSender(event, options.devOrigin);
    } catch {
      options.logger.warn(
        "Blocked zoom sync IPC message from unauthorized renderer origin"
      );
      return;
    }
    if (typeof rawFactor !== "number" || !Number.isFinite(rawFactor)) {
      options.logger.warn("Blocked invalid zoom factor IPC message");
      return;
    }
    options.onSyncZoomFactor(rawFactor);
  };

  const handleReportBeforeQuitStatus = (
    event: IpcMainEvent,
    rawStatus: unknown
  ): void => {
    try {
      assertAllowedSender(event, options.devOrigin);
    } catch {
      options.logger.warn(
        "Blocked before-quit status IPC message from unauthorized renderer origin"
      );
      return;
    }
    const parsed = DesktopBeforeQuitStatusSchema.safeParse(rawStatus);
    if (!parsed.success) {
      options.logger.warn("Blocked invalid before-quit status IPC message");
      return;
    }
    options.onReportBeforeQuitStatus?.(parsed.data);
  };

  const handleOpenTargetReady = (event: IpcMainEvent): void => {
    try {
      assertAllowedSender(event, options.devOrigin);
    } catch {
      options.logger.warn(
        "Blocked open-target ready IPC message from unauthorized renderer origin"
      );
      return;
    }
    options.onOpenTargetReady?.();
  };

  const handleOpenTargetNotReady = (event: IpcMainEvent): void => {
    try {
      assertAllowedSender(event, options.devOrigin);
    } catch {
      options.logger.warn(
        "Blocked open-target not-ready IPC message from unauthorized renderer origin"
      );
      return;
    }
    options.onOpenTargetNotReady?.();
  };

  const handleWindowReady = (event: IpcMainEvent): void => {
    try {
      assertAllowedSender(event, options.devOrigin);
    } catch {
      options.logger.warn(
        "Blocked window-ready IPC message from unauthorized renderer origin"
      );
      return;
    }
    options.onWindowReady?.();
  };

  ipcMain.on(send.syncZoomFactor, handleSyncZoomFactor);
  ipcMain.on(send.reportBeforeQuitStatus, handleReportBeforeQuitStatus);
  ipcMain.on(send.openTargetReady, handleOpenTargetReady);
  ipcMain.on(send.openTargetNotReady, handleOpenTargetNotReady);
  ipcMain.on(send.windowReady, handleWindowReady);

  return () => {
    activeNotifications.clear();
    for (const channel of Object.values(invoke)) {
      ipcMain.removeHandler(channel);
    }
    ipcMain.removeListener(send.syncZoomFactor, handleSyncZoomFactor);
    ipcMain.removeListener(
      send.reportBeforeQuitStatus,
      handleReportBeforeQuitStatus
    );
    ipcMain.removeListener(send.openTargetReady, handleOpenTargetReady);
    ipcMain.removeListener(send.openTargetNotReady, handleOpenTargetNotReady);
    ipcMain.removeListener(send.windowReady, handleWindowReady);
  };
};
