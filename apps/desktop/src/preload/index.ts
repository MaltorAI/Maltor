import type {
  DesktopThemeSource,
  LocalDaemonCredentials,
  MaltorDesktopBridge,
} from "@maltor/contract/desktop-bridge";
import { LocalDaemonCredentialsSchema } from "@maltor/contract/desktop-bridge";
import { contextBridge, ipcRenderer } from "electron";

const IPC_GET_LOCAL_DAEMON_CREDENTIALS = "maltor:get-local-daemon-credentials";
const IPC_PICK_DIRECTORY = "maltor:pick-directory";
const IPC_OPEN_EXTERNAL = "maltor:open-external";
const IPC_SET_THEME_SOURCE = "maltor:set-theme-source";

const desktopBridge: MaltorDesktopBridge = {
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
};

contextBridge.exposeInMainWorld("__MALTOR_DESKTOP__", desktopBridge);
