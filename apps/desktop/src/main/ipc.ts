import type {
  DesktopThemeSource,
  LocalDaemonCredentials,
} from "@maltor/contract/desktop-bridge";
import {
  DesktopNotificationPayloadSchema,
  DesktopThemeSourceSchema,
} from "@maltor/contract/desktop-bridge";
import type { BrowserWindow, IpcMainEvent, IpcMainInvokeEvent } from "electron";
import { dialog, ipcMain, Notification, shell } from "electron";

import type { DesktopLogger } from "./logger";
import { isAllowedExternalUrl, isAllowedRendererOrigin } from "./security";

export const IPC_GET_LOCAL_DAEMON_CREDENTIALS =
  "maltor:get-local-daemon-credentials";
export const IPC_PICK_DIRECTORY = "maltor:pick-directory";
export const IPC_OPEN_EXTERNAL = "maltor:open-external";
export const IPC_SET_THEME_SOURCE = "maltor:set-theme-source";
export const IPC_GET_FULLSCREEN_STATE = "maltor:get-fullscreen-state";
export const IPC_FULLSCREEN_CHANGE = "maltor:fullscreen-change";
export const IPC_SHELL_COMMAND = "maltor:shell-command";
export const IPC_ZOOM_CHANGE = "maltor:zoom-change";
export const IPC_SYNC_ZOOM_FACTOR = "maltor:sync-zoom-factor";
export const IPC_SHOW_NOTIFICATION = "maltor:show-notification";

export interface RegisterDesktopIpcOptions {
  getCredentials: () => Promise<LocalDaemonCredentials>;
  getMainWindow: () => BrowserWindow | null;
  onSetThemeSource: (theme: DesktopThemeSource) => void;
  onSyncZoomFactor: (factor: number) => void;
  devOrigin?: string;
  logger: DesktopLogger;
}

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
      if (typeof rawUrl !== "string" || !isAllowedExternalUrl(rawUrl)) {
        options.logger.warn("Blocked disallowed external URL IPC request");
        throw new Error("Only http:// and https:// external URLs are allowed");
      }
      await shell.openExternal(rawUrl);
    }
  );

  ipcMain.handle(IPC_SET_THEME_SOURCE, (event, rawTheme: unknown): void => {
    assertAllowedSender(event, options.devOrigin);
    const parsed = DesktopThemeSourceSchema.safeParse(rawTheme);
    if (!parsed.success) {
      options.logger.warn("Blocked invalid theme source IPC request");
      throw new Error("Theme source must be 'system', 'light', or 'dark'");
    }
    options.onSetThemeSource(parsed.data);
  });

  ipcMain.handle(IPC_GET_FULLSCREEN_STATE, (event): boolean => {
    assertAllowedSender(event, options.devOrigin);
    const parentWindow = options.getMainWindow();
    if (parentWindow === null || parentWindow.isDestroyed()) {
      return false;
    }
    return parentWindow.isFullScreen();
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
    if (Notification.isSupported()) {
      new Notification({
        title: parsed.data.title,
        body: parsed.data.body,
      }).show();
    }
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

  ipcMain.on(IPC_SYNC_ZOOM_FACTOR, handleSyncZoomFactor);

  return () => {
    ipcMain.removeHandler(IPC_GET_LOCAL_DAEMON_CREDENTIALS);
    ipcMain.removeHandler(IPC_PICK_DIRECTORY);
    ipcMain.removeHandler(IPC_OPEN_EXTERNAL);
    ipcMain.removeHandler(IPC_SET_THEME_SOURCE);
    ipcMain.removeHandler(IPC_GET_FULLSCREEN_STATE);
    ipcMain.removeHandler(IPC_SHOW_NOTIFICATION);
    ipcMain.removeListener(IPC_SYNC_ZOOM_FACTOR, handleSyncZoomFactor);
  };
};
