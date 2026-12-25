// @vitest-environment happy-dom

import type { MaltorDesktopBridge } from "@maltor/contract";
import { toast } from "@maltor/ui/components/ui/toast";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { setAppLanguage } from "@/i18n";

import {
  applyDesktopZoomFactor,
  getDesktopZoomSnapshot,
  initDesktopZoomSync,
  restoreDesktopZoomFactor,
  subscribeDesktopZoom,
} from "./zoom";

const createMockDesktopBridge = (initialZoom = 1) => {
  let zoom = initialZoom;
  const zoomListeners = new Set<(factor: number) => void>();

  const emitZoomChange = (factor: number) => {
    zoom = factor;
    for (const listener of zoomListeners) {
      listener(factor);
    }
  };

  const bridge: MaltorDesktopBridge = {
    platform: "darwin",
    isPackaged: false,
    getLocalDaemonCredentials: async () =>
      await Promise.resolve({
        baseUrl: "http://127.0.0.1:14310",
        token: "test-token",
      }),
    pickDirectory: async () => await Promise.resolve(null),
    openExternal: async () => {
      await Promise.resolve();
    },
    setThemeSource: async () => {
      await Promise.resolve();
    },
    getNativeThemeShouldUseDark: async () => await Promise.resolve(false),
    onNativeThemeChange: () => () => {
      // No-op stub.
    },
    getFullscreenState: async () => await Promise.resolve(false),
    onFullscreenChange: () => () => {
      // No-op stub.
    },
    isWindowFocused: async () => await Promise.resolve(true),
    onWindowFocusChange: () => () => {
      // No-op stub.
    },
    onShellCommand: () => () => {
      // No-op stub.
    },
    onZoomChange: (listener: (factor: number) => void) => {
      zoomListeners.add(listener);
      return () => {
        zoomListeners.delete(listener);
      };
    },
    onNotificationClick: () => () => {
      // No-op stub.
    },
    onOpenTarget: () => () => {
      // No-op stub.
    },
    showNotification: async () => {
      await Promise.resolve();
    },
    setBadgeCount: async () => {
      await Promise.resolve();
    },
    setProgressBar: async () => {
      await Promise.resolve();
    },
    confirmDialog: async () => await Promise.resolve(false),
    getLoginItemSettings: async () =>
      await Promise.resolve({ supported: true, openAtLogin: false }),
    setLoginItemSettings: async (openAtLogin: boolean) =>
      await Promise.resolve({ supported: true, openAtLogin }),
    setDocumentState: async () => {
      await Promise.resolve();
    },
    reportBeforeQuitStatus: () => {
      // No-op stub.
    },
    getZoomFactor: () => zoom,
    setZoomFactor: (factor: number) => {
      zoom = factor;
      return factor;
    },
  };

  return { bridge, emitZoomChange, getListenerCount: () => zoomListeners.size };
};

describe("desktop zoom reactive store and single-slot toast", () => {
  beforeEach(async () => {
    localStorage.clear();
    document.documentElement.style.removeProperty("--desktop-zoom");
    Reflect.deleteProperty(window, "__MALTOR_DESKTOP__");
    await setAppLanguage("en");
    restoreDesktopZoomFactor();
  });

  afterEach(() => {
    Reflect.deleteProperty(window, "__MALTOR_DESKTOP__");
    restoreDesktopZoomFactor();
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it("restores persisted zoom silently on startup, writes --desktop-zoom, and ignores main echo toast", () => {
    const toastAddSpy = vi.spyOn(toast, "add").mockReturnValue("mock-id");
    localStorage.setItem("maltor.desktop.zoomFactor", "0.9");
    const mock = createMockDesktopBridge(1);
    Reflect.set(window, "__MALTOR_DESKTOP__", mock.bridge);

    restoreDesktopZoomFactor();
    // Simulate Electron main process asynchronously echoing IPC_ZOOM_CHANGE for the restored factor.
    mock.emitZoomChange(0.9);

    expect({
      snapshot: getDesktopZoomSnapshot(),
      cssVar: document.documentElement.style.getPropertyValue("--desktop-zoom"),
      toastCalls: toastAddSpy.mock.calls.length,
      listenerCount: mock.getListenerCount(),
    }).toStrictEqual({
      snapshot: 0.9,
      cssVar: "0.9",
      toastCalls: 0,
      listenerCount: 1,
    });
  });

  it("syncs runtime menu zoom broadcasts to --desktop-zoom, storage, subscribers, and a deduplicated toast", () => {
    const toastAddSpy = vi.spyOn(toast, "add").mockReturnValue("mock-id");
    const onStoreChange = vi.fn<() => void>();
    const mock = createMockDesktopBridge(1);
    Reflect.set(window, "__MALTOR_DESKTOP__", mock.bridge);

    initDesktopZoomSync();
    // Calling a second time must remain idempotent with a single bridge listener.
    initDesktopZoomSync();
    const unsubscribe = subscribeDesktopZoom(onStoreChange);

    mock.emitZoomChange(0.9);
    mock.emitZoomChange(0.8);

    // Calling applyDesktopZoomFactor updates immediately and suppresses duplicate echo toast.
    applyDesktopZoomFactor(1);
    mock.emitZoomChange(1);

    unsubscribe();

    const toastCalls = toastAddSpy.mock.calls.map(([opts]) => ({
      id: opts.id,
      title: opts.title,
      timeout: opts.timeout,
    }));

    expect({
      listenerCount: mock.getListenerCount(),
      snapshot: getDesktopZoomSnapshot(),
      cssVar: document.documentElement.style.getPropertyValue("--desktop-zoom"),
      stored: localStorage.getItem("maltor.desktop.zoomFactor"),
      subscriberNotifications: onStoreChange.mock.calls.length,
      toastCalls,
    }).toStrictEqual({
      listenerCount: 1,
      snapshot: 1,
      cssVar: "1",
      stored: "1",
      subscriberNotifications: 3,
      toastCalls: [
        { id: "maltor-desktop-zoom", title: "Zoom 90%", timeout: 1800 },
        { id: "maltor-desktop-zoom", title: "Zoom 80%", timeout: 1800 },
        { id: "maltor-desktop-zoom", title: "Zoom 100%", timeout: 1800 },
      ],
    });
  });
});
