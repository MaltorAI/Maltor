import type {
  DesktopBeforeQuitStatus,
  DesktopDocumentState,
  DesktopLoginItemState,
  DesktopOpenTarget,
  DesktopPlatform,
  DesktopShellCommand,
  DesktopThemeSource,
  DesktopTitlebarInset,
  LocalDaemonCredentials,
  MaltorDesktopBridge,
} from "@maltor/contract/desktop-bridge";
import {
  clampDesktopZoomFactor,
  DesktopLoginItemStateSchema,
  DesktopOpenTargetSchema,
  DesktopShellCommandSchema,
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
const MAX_BUFFERED_OPEN_TARGETS = 32;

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

const invoke = async <T>(
  channel: string,
  parse: (raw: unknown) => T,
  ...args: unknown[]
): Promise<T> => {
  const raw: unknown = await ipcRenderer.invoke(channel, ...args);
  return parse(raw);
};

const expectBoolean = (raw: unknown, label: string): boolean => {
  if (typeof raw === "boolean") {
    return raw;
  }
  throw new Error(`Unexpected response from ${label} IPC handler`);
};

const subscribe = <T>(
  channel: string,
  parse: (raw: unknown) => { readonly ok: true; readonly value: T } | null,
  listener: (value: T) => void
): (() => void) => {
  const handler = (_event: IpcRendererEvent, raw: unknown): void => {
    const parsed = parse(raw);
    if (parsed !== null) {
      listener(parsed.value);
    }
  };
  ipcRenderer.on(channel, handler);
  return () => {
    ipcRenderer.removeListener(channel, handler);
  };
};

const parseBooleanEvent = (
  raw: unknown
): { readonly ok: true; readonly value: boolean } | null =>
  typeof raw === "boolean" ? { ok: true, value: raw } : null;

const parseShellCommandEvent = (
  raw: unknown
): { readonly ok: true; readonly value: DesktopShellCommand } | null => {
  const parsed = DesktopShellCommandSchema.safeParse(raw);
  return parsed.success ? { ok: true, value: parsed.data } : null;
};

const parseZoomEvent = (
  raw: unknown
): { readonly ok: true; readonly value: number } | null =>
  typeof raw === "number" && Number.isFinite(raw)
    ? { ok: true, value: clampDesktopZoomFactor(raw) }
    : null;

// Buffer open targets arriving before React mounts (and across StrictMode double-mounts) without handshake IPC.
const openTargetBuffer: DesktopOpenTarget[] = [];
const openTargetListeners = new Set<(target: DesktopOpenTarget) => void>();

ipcRenderer.on(
  IPC_EVENT.openTarget,
  (_event: IpcRendererEvent, rawTarget: unknown): void => {
    const parsed = DesktopOpenTargetSchema.safeParse(rawTarget);
    if (!parsed.success) {
      return;
    }
    if (openTargetListeners.size === 0) {
      if (openTargetBuffer.length >= MAX_BUFFERED_OPEN_TARGETS) {
        openTargetBuffer.shift();
      }
      openTargetBuffer.push(parsed.data);
      return;
    }
    for (const listener of openTargetListeners) {
      listener(parsed.data);
    }
  }
);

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
  getLocalDaemonCredentials: async (): Promise<LocalDaemonCredentials> =>
    await invoke(IPC_INVOKE.getLocalDaemonCredentials, (raw) =>
      LocalDaemonCredentialsSchema.parse(raw)
    ),
  openExternal: async (url: string): Promise<void> => {
    await ipcRenderer.invoke(IPC_INVOKE.openExternal, url);
  },
  setThemeSource: async (
    theme: DesktopThemeSource,
    backgroundColor?: string
  ): Promise<void> => {
    await ipcRenderer.invoke(IPC_INVOKE.setThemeSource, theme, backgroundColor);
  },
  getNativeThemeShouldUseDark: async (): Promise<boolean> =>
    await invoke(IPC_INVOKE.getNativeThemeShouldUseDark, (raw) =>
      expectBoolean(raw, "getNativeThemeShouldUseDark")
    ),
  onNativeThemeChange: (listener) =>
    subscribe(IPC_EVENT.nativeThemeChange, parseBooleanEvent, listener),
  getFullscreenState: async (): Promise<boolean> =>
    await invoke(IPC_INVOKE.getFullscreenState, (raw) =>
      expectBoolean(raw, "getFullscreenState")
    ),
  onFullscreenChange: (listener) =>
    subscribe(IPC_EVENT.fullscreenChange, parseBooleanEvent, listener),
  isWindowFocused: async (): Promise<boolean> =>
    await invoke(IPC_INVOKE.getWindowFocusState, (raw) =>
      expectBoolean(raw, "isWindowFocused")
    ),
  onWindowFocusChange: (listener) =>
    subscribe(IPC_EVENT.windowFocusChange, parseBooleanEvent, listener),
  onShellCommand: (listener) =>
    subscribe(IPC_EVENT.shellCommand, parseShellCommandEvent, listener),
  onZoomChange: (listener) =>
    subscribe(IPC_EVENT.zoomChange, parseZoomEvent, listener),
  onOpenTarget: (listener) => {
    openTargetListeners.add(listener);
    while (openTargetBuffer.length > 0) {
      const next = openTargetBuffer.shift();
      if (next !== undefined) {
        listener(next);
      }
    }
    return () => {
      openTargetListeners.delete(listener);
    };
  },
  getLoginItemSettings: async (): Promise<DesktopLoginItemState> =>
    await invoke(IPC_INVOKE.getLoginItemSettings, (raw) =>
      DesktopLoginItemStateSchema.parse(raw)
    ),
  setLoginItemSettings: async (
    openAtLogin: boolean
  ): Promise<DesktopLoginItemState> =>
    await invoke(
      IPC_INVOKE.setLoginItemSettings,
      (raw) => DesktopLoginItemStateSchema.parse(raw),
      openAtLogin
    ),
  setDocumentState: async (state: DesktopDocumentState): Promise<void> => {
    await ipcRenderer.invoke(IPC_INVOKE.setDocumentState, state);
  },
  reportBeforeQuitStatus: (status: DesktopBeforeQuitStatus): void => {
    ipcRenderer.send(IPC_SEND.reportBeforeQuitStatus, status);
  },
  getZoomFactor: (): number => clampDesktopZoomFactor(webFrame.getZoomFactor()),
  setZoomFactor: (factor: number): number => {
    const clamped = clampDesktopZoomFactor(factor);
    // Main process is the single zoom authority (sets webContents zoom, traffic lights, and broadcasts).
    ipcRenderer.send(IPC_SEND.syncZoomFactor, clamped);
    return clamped;
  },
};

contextBridge.exposeInMainWorld(
  "__MALTOR_DESKTOP__",
  Object.freeze(desktopBridge)
);
