import type {
  DesktopNotificationPayload,
  DesktopPlatform,
  DesktopShellCommand,
  DesktopThemeSource,
  LocalDaemonCredentials,
  MaltorDesktopBridge,
} from "@maltor/contract/desktop-bridge";
import {
  clampDesktopZoomFactor,
  DesktopNotificationPayloadSchema,
  DesktopShellCommandSchema,
  LocalDaemonCredentialsSchema,
} from "@maltor/contract/desktop-bridge";
import type { IpcRendererEvent } from "electron";
import { contextBridge, ipcRenderer, webFrame } from "electron";

const IPC_GET_LOCAL_DAEMON_CREDENTIALS = "maltor:get-local-daemon-credentials";
const IPC_PICK_DIRECTORY = "maltor:pick-directory";
const IPC_OPEN_EXTERNAL = "maltor:open-external";
const IPC_SET_THEME_SOURCE = "maltor:set-theme-source";
const IPC_GET_FULLSCREEN_STATE = "maltor:get-fullscreen-state";
const IPC_FULLSCREEN_CHANGE = "maltor:fullscreen-change";
const IPC_SHELL_COMMAND = "maltor:shell-command";
const IPC_ZOOM_CHANGE = "maltor:zoom-change";
const IPC_SYNC_ZOOM_FACTOR = "maltor:sync-zoom-factor";
const IPC_SHOW_NOTIFICATION = "maltor:show-notification";

const resolveDesktopPlatform = (): DesktopPlatform => {
  if (process.platform === "darwin" || process.platform === "win32") {
    return process.platform;
  }
  return "linux";
};

const desktopBridge: MaltorDesktopBridge = {
  platform: resolveDesktopPlatform(),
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
  setThemeSource: async (theme: DesktopThemeSource): Promise<void> => {
    await ipcRenderer.invoke(IPC_SET_THEME_SOURCE, theme);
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
  showNotification: async (
    payload: DesktopNotificationPayload
  ): Promise<void> => {
    const validated = DesktopNotificationPayloadSchema.parse(payload);
    await ipcRenderer.invoke(IPC_SHOW_NOTIFICATION, validated);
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
