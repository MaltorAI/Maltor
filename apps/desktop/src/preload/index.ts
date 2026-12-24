import type {
  DesktopNotificationPayload,
  DesktopPlatform,
  DesktopThemeSource,
  LocalDaemonCredentials,
  MaltorDesktopBridge,
} from "@maltor/contract/desktop-bridge";
import {
  clampDesktopZoomFactor,
  DesktopNotificationPayloadSchema,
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
    return clamped;
  },
};

contextBridge.exposeInMainWorld("__MALTOR_DESKTOP__", desktopBridge);
