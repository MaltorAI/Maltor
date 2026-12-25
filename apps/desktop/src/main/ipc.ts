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

import type { DesktopLogger } from "./logger";
import {
  isAllowedRendererOrigin,
  sanitizeAllowedExternalUrl,
} from "./security";

export const IPC_GET_LOCAL_DAEMON_CREDENTIALS =
  "maltor:get-local-daemon-credentials";
export const IPC_PICK_DIRECTORY = "maltor:pick-directory";
export const IPC_OPEN_EXTERNAL = "maltor:open-external";
export const IPC_SET_THEME_SOURCE = "maltor:set-theme-source";
export const IPC_GET_NATIVE_THEME_SHOULD_USE_DARK =
  "maltor:get-native-theme-should-use-dark";
export const IPC_NATIVE_THEME_CHANGE = "maltor:native-theme-change";
export const IPC_GET_FULLSCREEN_STATE = "maltor:get-fullscreen-state";
export const IPC_FULLSCREEN_CHANGE = "maltor:fullscreen-change";
export const IPC_GET_WINDOW_FOCUS_STATE = "maltor:get-window-focus-state";
export const IPC_WINDOW_FOCUS_CHANGE = "maltor:window-focus-change";
export const IPC_SHELL_COMMAND = "maltor:shell-command";
export const IPC_ZOOM_CHANGE = "maltor:zoom-change";
export const IPC_SYNC_ZOOM_FACTOR = "maltor:sync-zoom-factor";
export const IPC_SHOW_NOTIFICATION = "maltor:show-notification";
export const IPC_NOTIFICATION_CLICK = "maltor:notification-click";
export const IPC_OPEN_TARGET = "maltor:open-target";
export const IPC_OPEN_TARGET_READY = "maltor:open-target-ready";
export const IPC_OPEN_TARGET_NOT_READY = "maltor:open-target-not-ready";
export const IPC_SET_BADGE_COUNT = "maltor:set-badge-count";
export const IPC_SET_PROGRESS_BAR = "maltor:set-progress-bar";
export const IPC_CONFIRM_DIALOG = "maltor:confirm-dialog";
export const IPC_GET_LOGIN_ITEM_SETTINGS = "maltor:get-login-item-settings";
export const IPC_SET_LOGIN_ITEM_SETTINGS = "maltor:set-login-item-settings";
export const IPC_SET_DOCUMENT_STATE = "maltor:set-document-state";
export const IPC_REPORT_BEFORE_QUIT_STATUS = "maltor:report-before-quit-status";

export interface RegisterDesktopIpcOptions {
  getCredentials: () => Promise<LocalDaemonCredentials>;
  getMainWindow: () => BrowserWindow | null;
  onSetThemeSource: (
    theme: DesktopThemeSource,
    backgroundColor?: string
  ) => void;
  onSyncZoomFactor: (factor: number) => void;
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
 * - macOS (`NSAlert` puts `buttons[0]` on the right -> `[Cancel] [Confirm]`) & Windows (`TaskDialogIndirect` with `noLink` puts `buttons[0]` on the left -> `[Confirm] [Cancel]`): `[confirmLabel, cancelLabel]`.
 * - Linux (GTK puts `buttons[0]` on the left -> `[Cancel] [Confirm]`): `[cancelLabel, confirmLabel]`.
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
  if (!isAllowedRendererOrigin(frameUrl, devOrigin)) {
    throw new Error("Rejected IPC call from unauthorized renderer origin");
  }
};

export const registerDesktopIpcHandlers = (
  options: RegisterDesktopIpcOptions
): (() => void) => {
  let documentState: DesktopDocumentState = {};
  // Retain active Notification instances until click/close/failed so V8 GC cannot drop click listeners.
  const activeNotifications = new Set<Notification>();

  ipcMain.handle(IPC_GET_LOCAL_DAEMON_CREDENTIALS, async (event) => {
    assertAllowedSender(event, options.devOrigin);
    return await options.getCredentials();
  });

  ipcMain.handle(IPC_PICK_DIRECTORY, async (event): Promise<string | null> => {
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
  });

  ipcMain.handle(
    IPC_OPEN_EXTERNAL,
    async (event, rawUrl: unknown): Promise<void> => {
      assertAllowedSender(event, options.devOrigin);
      const sanitizedUrl =
        typeof rawUrl === "string" ? sanitizeAllowedExternalUrl(rawUrl) : null;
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
    IPC_SET_THEME_SOURCE,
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

  ipcMain.handle(IPC_GET_NATIVE_THEME_SHOULD_USE_DARK, (event): boolean => {
    assertAllowedSender(event, options.devOrigin);
    return nativeTheme.shouldUseDarkColors;
  });

  ipcMain.handle(IPC_GET_FULLSCREEN_STATE, (event): boolean => {
    assertAllowedSender(event, options.devOrigin);
    const parentWindow = options.getMainWindow();
    if (parentWindow === null || parentWindow.isDestroyed()) {
      return false;
    }
    return parentWindow.isFullScreen();
  });

  ipcMain.handle(IPC_GET_WINDOW_FOCUS_STATE, (event): boolean => {
    assertAllowedSender(event, options.devOrigin);
    const parentWindow = options.getMainWindow();
    if (parentWindow === null || parentWindow.isDestroyed()) {
      return false;
    }
    return parentWindow.isFocused();
  });

  ipcMain.handle(IPC_SHOW_NOTIFICATION, (event, rawPayload: unknown): void => {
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
  });

  ipcMain.handle(IPC_SET_BADGE_COUNT, (event, rawCount: unknown): void => {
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
      options.logger.warn(
        "Failed to update OS dock/taskbar badge count",
        error
      );
    }
  });

  ipcMain.handle(IPC_SET_PROGRESS_BAR, (event, rawState: unknown): void => {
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
    IPC_CONFIRM_DIALOG,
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
    IPC_GET_LOGIN_ITEM_SETTINGS,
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
    IPC_SET_LOGIN_ITEM_SETTINGS,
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

  ipcMain.handle(IPC_SET_DOCUMENT_STATE, (event, rawState: unknown): void => {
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

  ipcMain.on(IPC_SYNC_ZOOM_FACTOR, handleSyncZoomFactor);
  ipcMain.on(IPC_REPORT_BEFORE_QUIT_STATUS, handleReportBeforeQuitStatus);
  ipcMain.on(IPC_OPEN_TARGET_READY, handleOpenTargetReady);
  ipcMain.on(IPC_OPEN_TARGET_NOT_READY, handleOpenTargetNotReady);

  return () => {
    activeNotifications.clear();
    ipcMain.removeHandler(IPC_GET_LOCAL_DAEMON_CREDENTIALS);
    ipcMain.removeHandler(IPC_PICK_DIRECTORY);
    ipcMain.removeHandler(IPC_OPEN_EXTERNAL);
    ipcMain.removeHandler(IPC_SET_THEME_SOURCE);
    ipcMain.removeHandler(IPC_GET_NATIVE_THEME_SHOULD_USE_DARK);
    ipcMain.removeHandler(IPC_GET_FULLSCREEN_STATE);
    ipcMain.removeHandler(IPC_GET_WINDOW_FOCUS_STATE);
    ipcMain.removeHandler(IPC_SHOW_NOTIFICATION);
    ipcMain.removeHandler(IPC_SET_BADGE_COUNT);
    ipcMain.removeHandler(IPC_SET_PROGRESS_BAR);
    ipcMain.removeHandler(IPC_CONFIRM_DIALOG);
    ipcMain.removeHandler(IPC_GET_LOGIN_ITEM_SETTINGS);
    ipcMain.removeHandler(IPC_SET_LOGIN_ITEM_SETTINGS);
    ipcMain.removeHandler(IPC_SET_DOCUMENT_STATE);
    ipcMain.removeListener(IPC_SYNC_ZOOM_FACTOR, handleSyncZoomFactor);
    ipcMain.removeListener(
      IPC_REPORT_BEFORE_QUIT_STATUS,
      handleReportBeforeQuitStatus
    );
    ipcMain.removeListener(IPC_OPEN_TARGET_READY, handleOpenTargetReady);
    ipcMain.removeListener(IPC_OPEN_TARGET_NOT_READY, handleOpenTargetNotReady);
  };
};
