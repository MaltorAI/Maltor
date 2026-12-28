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
  DesktopTitlebarInset,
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
  DesktopTitlebarInsetSchema,
  LocalDaemonCredentialsSchema,
} from "@maltor/contract/desktop-bridge";
import type { IpcRendererEvent } from "electron";
import { contextBridge, ipcRenderer, webFrame } from "electron";

import { SHELL_IPC_CHANNELS } from "../shared/ipc-channels";

const {
  invoke: IPC_INVOKE,
  send: IPC_SEND,
  event: IPC_EVENT,
} = SHELL_IPC_CHANNELS;

const INIT_ARG_PREFIX = "--maltor-init=";

interface PreloadInitPayload {
  readonly isPackaged: boolean;
  readonly titlebarInset: DesktopTitlebarInset;
  readonly draggableTitlebar: boolean;
  readonly initialFullscreen: boolean;
  readonly initialWindowFocused: boolean;
  readonly menuOwnsWorkspaceShortcuts: boolean;
}

// Disable trackpad two-finger pinch browser zoom while preserving deliberate Route A UI zoom.
try {
  webFrame.setVisualZoomLevelLimits(1, 1);
} catch {
  // Ignore if unsupported in minimal test harnesses.
}

const resolveDesktopPlatform = (): DesktopPlatform => {
  if (process.platform === "darwin" || process.platform === "win32") {
    return process.platform;
  }
  return "linux";
};

const platform = resolveDesktopPlatform();

const defaultInitPayload = (): PreloadInitPayload => ({
  isPackaged: false,
  titlebarInset: platform === "darwin" ? "leading" : "trailing",
  draggableTitlebar: true,
  initialFullscreen: false,
  initialWindowFocused: true,
  menuOwnsWorkspaceShortcuts: platform === "darwin",
});

const decodeBase64Url = (value: string): string | null => {
  if (value.length === 0 || value.length > 4096) {
    return null;
  }
  try {
    const normalized = value.replaceAll("-", "+").replaceAll("_", "/");
    const padded = normalized.padEnd(
      normalized.length + ((4 - (normalized.length % 4)) % 4),
      "="
    );
    const binary = globalThis.atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.codePointAt(index) ?? 0;
    }
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const parseInitPayload = (): PreloadInitPayload => {
  const fallback = defaultInitPayload();
  if (!Array.isArray(process.argv)) {
    return fallback;
  }
  const rawArg = process.argv.find((arg) => arg.startsWith(INIT_ARG_PREFIX));
  if (rawArg === undefined) {
    return fallback;
  }
  const decoded = decodeBase64Url(rawArg.slice(INIT_ARG_PREFIX.length));
  if (decoded === null) {
    return fallback;
  }
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(decoded);
  } catch {
    return fallback;
  }
  if (!isRecord(parsedJson)) {
    return fallback;
  }
  const parsedInset = DesktopTitlebarInsetSchema.safeParse(
    parsedJson.titlebarInset
  );
  return {
    isPackaged:
      typeof parsedJson.isPackaged === "boolean"
        ? parsedJson.isPackaged
        : fallback.isPackaged,
    titlebarInset: parsedInset.success
      ? parsedInset.data
      : fallback.titlebarInset,
    draggableTitlebar:
      typeof parsedJson.draggableTitlebar === "boolean"
        ? parsedJson.draggableTitlebar
        : fallback.draggableTitlebar,
    initialFullscreen:
      typeof parsedJson.initialFullscreen === "boolean"
        ? parsedJson.initialFullscreen
        : fallback.initialFullscreen,
    initialWindowFocused:
      typeof parsedJson.initialWindowFocused === "boolean"
        ? parsedJson.initialWindowFocused
        : fallback.initialWindowFocused,
    menuOwnsWorkspaceShortcuts:
      typeof parsedJson.menuOwnsWorkspaceShortcuts === "boolean"
        ? parsedJson.menuOwnsWorkspaceShortcuts
        : fallback.menuOwnsWorkspaceShortcuts,
  };
};

const initPayload = parseInitPayload();

interface PreloadDocumentLike {
  readonly documentElement: {
    readonly dataset: Record<string, string | undefined>;
  } | null;
  addEventListener: (
    type: string,
    listener: () => void,
    options?: { readonly once?: boolean }
  ) => void;
}

const isPreloadDocumentLike = (
  candidate: unknown
): candidate is PreloadDocumentLike => {
  if (
    typeof candidate !== "object" ||
    candidate === null ||
    !("documentElement" in candidate) ||
    !("addEventListener" in candidate) ||
    typeof candidate.addEventListener !== "function"
  ) {
    return false;
  }
  const root = candidate.documentElement;
  if (root === null) {
    return true;
  }
  return (
    typeof root === "object" &&
    "dataset" in root &&
    typeof root.dataset === "object" &&
    root.dataset !== null
  );
};

const getPreloadDocument = (): PreloadDocumentLike | undefined => {
  const candidate = Reflect.get(globalThis, "document") as unknown;
  return isPreloadDocumentLike(candidate) ? candidate : undefined;
};

const stampInitialRootDataset = (): void => {
  const doc = getPreloadDocument();
  const rootEl = doc?.documentElement;
  if (rootEl === undefined || rootEl === null) {
    return;
  }
  rootEl.dataset.host = "desktop";
  rootEl.dataset.platform = platform;
  rootEl.dataset.fullscreen = String(initPayload.initialFullscreen);
  rootEl.dataset.titlebarInset = initPayload.initialFullscreen
    ? "none"
    : initPayload.titlebarInset;
  rootEl.dataset.windowFocused = String(initPayload.initialWindowFocused);
};

const preloadDocument = getPreloadDocument();
if (preloadDocument !== undefined) {
  if (preloadDocument.documentElement === null) {
    preloadDocument.addEventListener(
      "DOMContentLoaded",
      stampInitialRootDataset,
      { once: true }
    );
  } else {
    stampInitialRootDataset();
  }
}

let activeOpenTargetListenerCount = 0;
let readyNotified = false;

const desktopBridge: MaltorDesktopBridge = {
  platform,
  isPackaged: initPayload.isPackaged,
  titlebarInset: initPayload.titlebarInset,
  draggableTitlebar: initPayload.draggableTitlebar,
  initialFullscreen: initPayload.initialFullscreen,
  initialWindowFocused: initPayload.initialWindowFocused,
  menuOwnsWorkspaceShortcuts: initPayload.menuOwnsWorkspaceShortcuts,
  notifyReady: (): void => {
    if (readyNotified) {
      return;
    }
    readyNotified = true;
    ipcRenderer.send(IPC_SEND.windowReady);
  },
  getLocalDaemonCredentials: async (): Promise<LocalDaemonCredentials> => {
    const raw: unknown = await ipcRenderer.invoke(
      IPC_INVOKE.getLocalDaemonCredentials
    );
    return LocalDaemonCredentialsSchema.parse(raw);
  },
  pickDirectory: async (): Promise<string | null> => {
    const raw: unknown = await ipcRenderer.invoke(IPC_INVOKE.pickDirectory);
    if (raw === null) {
      return null;
    }
    if (typeof raw === "string") {
      return raw;
    }
    throw new Error("Unexpected response from pickDirectory IPC handler");
  },
  openExternal: async (url: string): Promise<void> => {
    await ipcRenderer.invoke(IPC_INVOKE.openExternal, url);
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
      IPC_INVOKE.setThemeSource,
      validatedTheme,
      validatedBackground
    );
  },
  getNativeThemeShouldUseDark: async (): Promise<boolean> => {
    const raw: unknown = await ipcRenderer.invoke(
      IPC_INVOKE.getNativeThemeShouldUseDark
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
    ipcRenderer.on(IPC_EVENT.nativeThemeChange, handleNativeThemeChange);
    return () => {
      ipcRenderer.removeListener(
        IPC_EVENT.nativeThemeChange,
        handleNativeThemeChange
      );
    };
  },
  getFullscreenState: async (): Promise<boolean> => {
    const raw: unknown = await ipcRenderer.invoke(
      IPC_INVOKE.getFullscreenState
    );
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
    ipcRenderer.on(IPC_EVENT.fullscreenChange, handleFullscreenChange);
    return () => {
      ipcRenderer.removeListener(
        IPC_EVENT.fullscreenChange,
        handleFullscreenChange
      );
    };
  },
  isWindowFocused: async (): Promise<boolean> => {
    const raw: unknown = await ipcRenderer.invoke(
      IPC_INVOKE.getWindowFocusState
    );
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
    ipcRenderer.on(IPC_EVENT.windowFocusChange, handleFocusChange);
    return () => {
      ipcRenderer.removeListener(
        IPC_EVENT.windowFocusChange,
        handleFocusChange
      );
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
    ipcRenderer.on(IPC_EVENT.shellCommand, handleShellCommand);
    return () => {
      ipcRenderer.removeListener(IPC_EVENT.shellCommand, handleShellCommand);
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
    ipcRenderer.on(IPC_EVENT.zoomChange, handleZoomChange);
    return () => {
      ipcRenderer.removeListener(IPC_EVENT.zoomChange, handleZoomChange);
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
    ipcRenderer.on(IPC_EVENT.notificationClick, handleNotificationClick);
    return () => {
      ipcRenderer.removeListener(
        IPC_EVENT.notificationClick,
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
    ipcRenderer.on(IPC_EVENT.openTarget, handleOpenTarget);
    activeOpenTargetListenerCount += 1;
    if (activeOpenTargetListenerCount === 1) {
      // Notify main on 0 -> 1 transition so cold-launch deep links/files flush immediately.
      ipcRenderer.send(IPC_SEND.openTargetReady);
    }
    return () => {
      if (disposed) {
        return;
      }
      disposed = true;
      ipcRenderer.removeListener(IPC_EVENT.openTarget, handleOpenTarget);
      activeOpenTargetListenerCount = Math.max(
        0,
        activeOpenTargetListenerCount - 1
      );
      if (activeOpenTargetListenerCount === 0) {
        // Re-buffer targets on 1 -> 0 transition so StrictMode or route unmounts never drop open events.
        ipcRenderer.send(IPC_SEND.openTargetNotReady);
      }
    };
  },
  showNotification: async (
    payload: DesktopNotificationPayload
  ): Promise<void> => {
    const validated = DesktopNotificationPayloadSchema.parse(payload);
    await ipcRenderer.invoke(IPC_INVOKE.showNotification, validated);
  },
  setBadgeCount: async (count: number): Promise<void> => {
    if (!Number.isFinite(count) || count < 0) {
      throw new Error("Badge count must be a non-negative finite number");
    }
    await ipcRenderer.invoke(IPC_INVOKE.setBadgeCount, Math.floor(count));
  },
  setProgressBar: async (state: DesktopProgressBarState): Promise<void> => {
    const validated = DesktopProgressBarStateSchema.parse(state);
    await ipcRenderer.invoke(IPC_INVOKE.setProgressBar, validated);
  },
  confirmDialog: async (
    options: DesktopConfirmDialogOptions
  ): Promise<boolean> => {
    const validated = DesktopConfirmDialogOptionsSchema.parse(options);
    const raw: unknown = await ipcRenderer.invoke(
      IPC_INVOKE.confirmDialog,
      validated
    );
    if (typeof raw === "boolean") {
      return raw;
    }
    throw new Error("Unexpected response from confirmDialog IPC handler");
  },
  getLoginItemSettings: async (): Promise<DesktopLoginItemState> => {
    const raw: unknown = await ipcRenderer.invoke(
      IPC_INVOKE.getLoginItemSettings
    );
    return DesktopLoginItemStateSchema.parse(raw);
  },
  setLoginItemSettings: async (
    openAtLogin: boolean
  ): Promise<DesktopLoginItemState> => {
    if (typeof openAtLogin !== "boolean") {
      throw new TypeError("openAtLogin must be a boolean");
    }
    const raw: unknown = await ipcRenderer.invoke(
      IPC_INVOKE.setLoginItemSettings,
      openAtLogin
    );
    return DesktopLoginItemStateSchema.parse(raw);
  },
  setDocumentState: async (state: DesktopDocumentState): Promise<void> => {
    const validated = DesktopDocumentStateSchema.parse(state);
    await ipcRenderer.invoke(IPC_INVOKE.setDocumentState, validated);
  },
  reportBeforeQuitStatus: (status: DesktopBeforeQuitStatus): void => {
    const validated = DesktopBeforeQuitStatusSchema.parse(status);
    ipcRenderer.send(IPC_SEND.reportBeforeQuitStatus, validated);
  },
  getZoomFactor: (): number => clampDesktopZoomFactor(webFrame.getZoomFactor()),
  setZoomFactor: (factor: number): number => {
    const clamped = clampDesktopZoomFactor(factor);
    webFrame.setZoomFactor(clamped);
    // Notify main process so it stays the single zoom authority (re-syncs traffic lights + broadcasts).
    ipcRenderer.send(IPC_SEND.syncZoomFactor, clamped);
    return clamped;
  },
};

contextBridge.exposeInMainWorld(
  "__MALTOR_DESKTOP__",
  Object.freeze(desktopBridge)
);
