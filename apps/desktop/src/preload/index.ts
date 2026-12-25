import type {
  DesktopBeforeQuitStatus,
  DesktopConfirmDialogOptions,
  DesktopDocumentState,
  DesktopLoginItemState,
  DesktopNotificationClickPayload,
  DesktopNotificationPayload,
  DesktopOpenTarget,
  DesktopPlatform,
  DesktopProgressBarState,
  DesktopShellCommand,
  DesktopThemeSource,
  LocalDaemonCredentials,
  MaltorDesktopBridge,
} from "@maltor/contract/desktop-bridge";
import {
  clampDesktopZoomFactor,
  DesktopBeforeQuitStatusSchema,
  DesktopConfirmDialogOptionsSchema,
  DesktopDocumentStateSchema,
  DesktopHexColorSchema,
  DesktopLoginItemStateSchema,
  DesktopNotificationClickPayloadSchema,
  DesktopNotificationPayloadSchema,
  DesktopOpenTargetSchema,
  DesktopProgressBarStateSchema,
  DesktopShellCommandSchema,
  DesktopThemeSourceSchema,
  LocalDaemonCredentialsSchema,
} from "@maltor/contract/desktop-bridge";
import type { IpcRendererEvent } from "electron";
import { contextBridge, ipcRenderer, webFrame } from "electron";

const IPC_GET_LOCAL_DAEMON_CREDENTIALS = "maltor:get-local-daemon-credentials";
const IPC_PICK_DIRECTORY = "maltor:pick-directory";
const IPC_OPEN_EXTERNAL = "maltor:open-external";
const IPC_SET_THEME_SOURCE = "maltor:set-theme-source";
const IPC_GET_NATIVE_THEME_SHOULD_USE_DARK =
  "maltor:get-native-theme-should-use-dark";
const IPC_NATIVE_THEME_CHANGE = "maltor:native-theme-change";
const IPC_GET_FULLSCREEN_STATE = "maltor:get-fullscreen-state";
const IPC_FULLSCREEN_CHANGE = "maltor:fullscreen-change";
const IPC_GET_WINDOW_FOCUS_STATE = "maltor:get-window-focus-state";
const IPC_WINDOW_FOCUS_CHANGE = "maltor:window-focus-change";
const IPC_SHELL_COMMAND = "maltor:shell-command";
const IPC_ZOOM_CHANGE = "maltor:zoom-change";
const IPC_SYNC_ZOOM_FACTOR = "maltor:sync-zoom-factor";
const IPC_SHOW_NOTIFICATION = "maltor:show-notification";
const IPC_NOTIFICATION_CLICK = "maltor:notification-click";
const IPC_OPEN_TARGET = "maltor:open-target";
const IPC_OPEN_TARGET_READY = "maltor:open-target-ready";
const IPC_OPEN_TARGET_NOT_READY = "maltor:open-target-not-ready";
const IPC_SET_BADGE_COUNT = "maltor:set-badge-count";
const IPC_SET_PROGRESS_BAR = "maltor:set-progress-bar";
const IPC_CONFIRM_DIALOG = "maltor:confirm-dialog";
const IPC_GET_LOGIN_ITEM_SETTINGS = "maltor:get-login-item-settings";
const IPC_SET_LOGIN_ITEM_SETTINGS = "maltor:set-login-item-settings";
const IPC_SET_DOCUMENT_STATE = "maltor:set-document-state";
const IPC_REPORT_BEFORE_QUIT_STATUS = "maltor:report-before-quit-status";

// Disable trackpad two-finger pinch browser zoom while preserving deliberate Route A UI zoom.
try {
  webFrame.setVisualZoomLevelLimits(1, 1);
} catch {
  // Ignore if unsupported in minimal test harnesses.
}

let activeOpenTargetListenerCount = 0;

const resolveDesktopPlatform = (): DesktopPlatform => {
  if (process.platform === "darwin" || process.platform === "win32") {
    return process.platform;
  }
  return "linux";
};

const desktopBridge: MaltorDesktopBridge = {
  platform: resolveDesktopPlatform(),
  isPackaged:
    Array.isArray(process.argv) && process.argv.includes("--maltor-packaged=1"),
  getLocalDaemonCredentials: async (): Promise<LocalDaemonCredentials> => {
    const raw: unknown = await ipcRenderer.invoke(
      IPC_GET_LOCAL_DAEMON_CREDENTIALS
    );
    return LocalDaemonCredentialsSchema.parse(raw);
  },
  pickDirectory: async (): Promise<string | null> => {
    const raw: unknown = await ipcRenderer.invoke(IPC_PICK_DIRECTORY);
    if (raw === null) {
      return null;
    }
    if (typeof raw === "string") {
      return raw;
    }
    throw new Error("Unexpected response from pickDirectory IPC handler");
  },
  openExternal: async (url: string): Promise<void> => {
    await ipcRenderer.invoke(IPC_OPEN_EXTERNAL, url);
  },
  setThemeSource: async (
    theme: DesktopThemeSource,
    backgroundColor?: string
  ): Promise<void> => {
    const validatedTheme = DesktopThemeSourceSchema.parse(theme);
    const validatedBackground =
      backgroundColor === undefined
        ? undefined
        : DesktopHexColorSchema.parse(backgroundColor);
    await ipcRenderer.invoke(
      IPC_SET_THEME_SOURCE,
      validatedTheme,
      validatedBackground
    );
  },
  getNativeThemeShouldUseDark: async (): Promise<boolean> => {
    const raw: unknown = await ipcRenderer.invoke(
      IPC_GET_NATIVE_THEME_SHOULD_USE_DARK
    );
    if (typeof raw === "boolean") {
      return raw;
    }
    throw new Error(
      "Unexpected response from getNativeThemeShouldUseDark IPC handler"
    );
  },
  onNativeThemeChange: (
    listener: (shouldUseDarkColors: boolean) => void
  ): (() => void) => {
    const handleNativeThemeChange = (
      _event: IpcRendererEvent,
      shouldUseDarkColors: unknown
    ): void => {
      if (typeof shouldUseDarkColors === "boolean") {
        listener(shouldUseDarkColors);
      }
    };
    ipcRenderer.on(IPC_NATIVE_THEME_CHANGE, handleNativeThemeChange);
    return () => {
      ipcRenderer.removeListener(
        IPC_NATIVE_THEME_CHANGE,
        handleNativeThemeChange
      );
    };
  },
  getFullscreenState: async (): Promise<boolean> => {
    const raw: unknown = await ipcRenderer.invoke(IPC_GET_FULLSCREEN_STATE);
    if (typeof raw === "boolean") {
      return raw;
    }
    throw new Error("Unexpected response from getFullscreenState IPC handler");
  },
  onFullscreenChange: (
    listener: (isFullscreen: boolean) => void
  ): (() => void) => {
    const handleFullscreenChange = (
      _event: IpcRendererEvent,
      isFullscreen: unknown
    ): void => {
      if (typeof isFullscreen === "boolean") {
        listener(isFullscreen);
      }
    };
    ipcRenderer.on(IPC_FULLSCREEN_CHANGE, handleFullscreenChange);
    return () => {
      ipcRenderer.removeListener(IPC_FULLSCREEN_CHANGE, handleFullscreenChange);
    };
  },
  isWindowFocused: async (): Promise<boolean> => {
    const raw: unknown = await ipcRenderer.invoke(IPC_GET_WINDOW_FOCUS_STATE);
    if (typeof raw === "boolean") {
      return raw;
    }
    throw new Error("Unexpected response from isWindowFocused IPC handler");
  },
  onWindowFocusChange: (
    listener: (isFocused: boolean) => void
  ): (() => void) => {
    const handleFocusChange = (
      _event: IpcRendererEvent,
      isFocused: unknown
    ): void => {
      if (typeof isFocused === "boolean") {
        listener(isFocused);
      }
    };
    ipcRenderer.on(IPC_WINDOW_FOCUS_CHANGE, handleFocusChange);
    return () => {
      ipcRenderer.removeListener(IPC_WINDOW_FOCUS_CHANGE, handleFocusChange);
    };
  },
  onShellCommand: (
    listener: (command: DesktopShellCommand) => void
  ): (() => void) => {
    const handleShellCommand = (
      _event: IpcRendererEvent,
      rawCommand: unknown
    ): void => {
      const parsed = DesktopShellCommandSchema.safeParse(rawCommand);
      if (parsed.success) {
        listener(parsed.data);
      }
    };
    ipcRenderer.on(IPC_SHELL_COMMAND, handleShellCommand);
    return () => {
      ipcRenderer.removeListener(IPC_SHELL_COMMAND, handleShellCommand);
    };
  },
  onZoomChange: (listener: (factor: number) => void): (() => void) => {
    const handleZoomChange = (
      _event: IpcRendererEvent,
      rawFactor: unknown
    ): void => {
      if (typeof rawFactor === "number" && Number.isFinite(rawFactor)) {
        listener(clampDesktopZoomFactor(rawFactor));
      }
    };
    ipcRenderer.on(IPC_ZOOM_CHANGE, handleZoomChange);
    return () => {
      ipcRenderer.removeListener(IPC_ZOOM_CHANGE, handleZoomChange);
    };
  },
  onNotificationClick: (
    listener: (payload: DesktopNotificationClickPayload) => void
  ): (() => void) => {
    const handleNotificationClick = (
      _event: IpcRendererEvent,
      rawPayload: unknown
    ): void => {
      const parsed =
        DesktopNotificationClickPayloadSchema.safeParse(rawPayload);
      if (parsed.success) {
        listener(parsed.data);
      }
    };
    ipcRenderer.on(IPC_NOTIFICATION_CLICK, handleNotificationClick);
    return () => {
      ipcRenderer.removeListener(
        IPC_NOTIFICATION_CLICK,
        handleNotificationClick
      );
    };
  },
  onOpenTarget: (
    listener: (target: DesktopOpenTarget) => void
  ): (() => void) => {
    const handleOpenTarget = (
      _event: IpcRendererEvent,
      rawTarget: unknown
    ): void => {
      const parsed = DesktopOpenTargetSchema.safeParse(rawTarget);
      if (parsed.success) {
        listener(parsed.data);
      }
    };
    let disposed = false;
    ipcRenderer.on(IPC_OPEN_TARGET, handleOpenTarget);
    activeOpenTargetListenerCount += 1;
    if (activeOpenTargetListenerCount === 1) {
      // Notify main on 0 -> 1 transition so cold-launch deep links/files flush immediately.
      ipcRenderer.send(IPC_OPEN_TARGET_READY);
    }
    return () => {
      if (disposed) {
        return;
      }
      disposed = true;
      ipcRenderer.removeListener(IPC_OPEN_TARGET, handleOpenTarget);
      activeOpenTargetListenerCount = Math.max(
        0,
        activeOpenTargetListenerCount - 1
      );
      if (activeOpenTargetListenerCount === 0) {
        // Re-buffer targets on 1 -> 0 transition so StrictMode or route unmounts never drop open events.
        ipcRenderer.send(IPC_OPEN_TARGET_NOT_READY);
      }
    };
  },
  showNotification: async (
    payload: DesktopNotificationPayload
  ): Promise<void> => {
    const validated = DesktopNotificationPayloadSchema.parse(payload);
    await ipcRenderer.invoke(IPC_SHOW_NOTIFICATION, validated);
  },
  setBadgeCount: async (count: number): Promise<void> => {
    if (!Number.isFinite(count) || count < 0) {
      throw new Error("Badge count must be a non-negative finite number");
    }
    await ipcRenderer.invoke(IPC_SET_BADGE_COUNT, Math.floor(count));
  },
  setProgressBar: async (state: DesktopProgressBarState): Promise<void> => {
    const validated = DesktopProgressBarStateSchema.parse(state);
    await ipcRenderer.invoke(IPC_SET_PROGRESS_BAR, validated);
  },
  confirmDialog: async (
    options: DesktopConfirmDialogOptions
  ): Promise<boolean> => {
    const validated = DesktopConfirmDialogOptionsSchema.parse(options);
    const raw: unknown = await ipcRenderer.invoke(
      IPC_CONFIRM_DIALOG,
      validated
    );
    if (typeof raw === "boolean") {
      return raw;
    }
    throw new Error("Unexpected response from confirmDialog IPC handler");
  },
  getLoginItemSettings: async (): Promise<DesktopLoginItemState> => {
    const raw: unknown = await ipcRenderer.invoke(IPC_GET_LOGIN_ITEM_SETTINGS);
    return DesktopLoginItemStateSchema.parse(raw);
  },
  setLoginItemSettings: async (
    openAtLogin: boolean
  ): Promise<DesktopLoginItemState> => {
    if (typeof openAtLogin !== "boolean") {
      throw new TypeError("openAtLogin must be a boolean");
    }
    const raw: unknown = await ipcRenderer.invoke(
      IPC_SET_LOGIN_ITEM_SETTINGS,
      openAtLogin
    );
    return DesktopLoginItemStateSchema.parse(raw);
  },
  setDocumentState: async (state: DesktopDocumentState): Promise<void> => {
    const validated = DesktopDocumentStateSchema.parse(state);
    await ipcRenderer.invoke(IPC_SET_DOCUMENT_STATE, validated);
  },
  reportBeforeQuitStatus: (status: DesktopBeforeQuitStatus): void => {
    const validated = DesktopBeforeQuitStatusSchema.parse(status);
    ipcRenderer.send(IPC_REPORT_BEFORE_QUIT_STATUS, validated);
  },
  getZoomFactor: (): number => clampDesktopZoomFactor(webFrame.getZoomFactor()),
  setZoomFactor: (factor: number): number => {
    const clamped = clampDesktopZoomFactor(factor);
    webFrame.setZoomFactor(clamped);
    // Notify main process so it stays the single zoom authority (re-syncs traffic lights + broadcasts).
    ipcRenderer.send(IPC_SYNC_ZOOM_FACTOR, clamped);
    return clamped;
  },
};

contextBridge.exposeInMainWorld("__MALTOR_DESKTOP__", desktopBridge);
