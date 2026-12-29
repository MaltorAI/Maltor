import path from "node:path";

import type {
  DesktopBeforeQuitStatus,
  DesktopDocumentState,
  DesktopLoginItemState,
  DesktopThemeSource,
  LocalDaemonCredentials,
} from "@maltor/contract/desktop-bridge";
import {
  DesktopBeforeQuitStatusSchema,
  DesktopDocumentStateSchema,
  DesktopHexColorSchema,
  DesktopThemeSourceSchema,
  DesktopZoomFactorSchema,
} from "@maltor/contract/desktop-bridge";
import type {
  IpcMainEvent,
  IpcMainInvokeEvent,
  MessageBoxOptions,
} from "electron";
import { app, ipcMain, nativeTheme, shell } from "electron";

import { SHELL_IPC_CHANNELS } from "../shared/ipc-channels";
import type { DesktopLogger } from "./logger";
import { classifyNavigationUrl, sanitizeExternalUrl } from "./security";

/** Strict allowlist of thin shell IPC channels permitted in `ipcMain.handle` / `ipcMain.on`. */
export const ALLOWED_SHELL_IPC_CHANNELS: readonly string[] = [
  ...Object.values(SHELL_IPC_CHANNELS.invoke),
  ...Object.values(SHELL_IPC_CHANNELS.send),
];

export interface ConfirmDialogMessageBoxInput {
  readonly type?: "none" | "info" | "warning" | "error" | "question";
  readonly title: string;
  readonly message: string;
  readonly detail?: string;
  readonly confirmLabel: string;
  readonly cancelLabel: string;
  readonly destructive?: boolean;
}

export interface RegisterDesktopIpcOptions {
  getCredentials: () => Promise<LocalDaemonCredentials>;
  getMainWindow: () => Electron.BrowserWindow | null;
  onSetThemeSource: (
    theme: DesktopThemeSource,
    backgroundColor?: string
  ) => void;
  onSyncZoomFactor: (factor: number) => void;
  onWindowReady?: () => void;
  onReportBeforeQuitStatus?: (status: DesktopBeforeQuitStatus) => void;
  devOrigin?: string;
  logger: DesktopLogger;
}

/**
 * Builds native `dialog.showMessageBox` options matching per-OS button placement (DN-22, PC-01):
 * - macOS (`NSAlert`) & Windows (`TaskDialogIndirect` with `noLink`): `[confirmLabel, cancelLabel]`.
 * - Linux (GTK): `[cancelLabel, confirmLabel]`.
 * Cancel is always `cancelId`, and becomes `defaultId` whenever `destructive` is true.
 */
export const buildConfirmDialogMessageBoxOptions = (
  options: ConfirmDialogMessageBoxInput,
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
  const { invoke, send } = SHELL_IPC_CHANNELS;
  const sendCleanups: (() => void)[] = [];

  const onChecked = (
    channel: string,
    handler: (event: IpcMainEvent, ...args: unknown[]) => void
  ): void => {
    const wrapped = (event: IpcMainEvent, ...args: unknown[]): void => {
      try {
        assertAllowedSender(event, options.devOrigin);
      } catch {
        options.logger.warn(
          `Blocked ${channel} IPC message from unauthorized renderer origin`
        );
        return;
      }
      handler(event, ...args);
    };
    ipcMain.on(channel, wrapped);
    sendCleanups.push(() => {
      ipcMain.removeListener(channel, wrapped);
    });
  };

  ipcMain.handle(invoke.getLocalDaemonCredentials, async (event) => {
    assertAllowedSender(event, options.devOrigin);
    return await options.getCredentials();
  });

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

  onChecked(send.syncZoomFactor, (_event, rawFactor: unknown) => {
    const parsed = DesktopZoomFactorSchema.safeParse(rawFactor);
    if (!parsed.success) {
      options.logger.warn("Blocked invalid zoom factor IPC message");
      return;
    }
    options.onSyncZoomFactor(parsed.data);
  });

  onChecked(send.reportBeforeQuitStatus, (_event, rawStatus: unknown) => {
    const parsed = DesktopBeforeQuitStatusSchema.safeParse(rawStatus);
    if (!parsed.success) {
      options.logger.warn("Blocked invalid before-quit status IPC message");
      return;
    }
    options.onReportBeforeQuitStatus?.(parsed.data);
  });

  onChecked(send.windowReady, () => {
    options.onWindowReady?.();
  });

  return () => {
    for (const channel of Object.values(invoke)) {
      ipcMain.removeHandler(channel);
    }
    for (const cleanup of sendCleanups) {
      cleanup();
    }
  };
};
