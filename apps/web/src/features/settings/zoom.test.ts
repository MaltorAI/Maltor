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
  const setZoomFactor = vi.fn<(factor: number) => number>((factor: number) => {
    zoom = factor;
    return factor;
  });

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
    onOpenTarget: () => () => {
      // No-op stub.
    },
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
    setZoomFactor,
  };

  return {
    bridge,
    setZoomFactor,
    emitZoomChange,
    getListenerCount: () => zoomListeners.size,
  };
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

  it("reads main-process zoom silently on startup without pushing or reading localStorage", () => {
    const toastAddSpy = vi.spyOn(toast, "add").mockReturnValue("mock-id");
    const mock = createMockDesktopBridge(0.9);
    Reflect.set(window, "__MALTOR_DESKTOP__", mock.bridge);

    restoreDesktopZoomFactor();
    mock.emitZoomChange(0.9);

    expect({
      snapshot: getDesktopZoomSnapshot(),
      cssVar: document.documentElement.style.getPropertyValue("--desktop-zoom"),
      setZoomCalls: mock.setZoomFactor.mock.calls.length,
      toastCalls: toastAddSpy.mock.calls.length,
      listenerCount: mock.getListenerCount(),
    }).toStrictEqual({
      snapshot: 0.9,
      cssVar: "0.9",
      setZoomCalls: 0,
      toastCalls: 0,
      listenerCount: 1,
    });
  });

  it("syncs runtime menu zoom broadcasts to --desktop-zoom, subscribers, and a deduplicated toast", () => {
    const toastAddSpy = vi.spyOn(toast, "add").mockReturnValue("mock-id");
    const onStoreChange = vi.fn<() => void>();
    const mock = createMockDesktopBridge(1);
    Reflect.set(window, "__MALTOR_DESKTOP__", mock.bridge);

    initDesktopZoomSync();
    initDesktopZoomSync();
    const unsubscribe = subscribeDesktopZoom(onStoreChange);

    mock.emitZoomChange(0.9);
    mock.emitZoomChange(0.8);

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
      subscriberNotifications: onStoreChange.mock.calls.length,
      toastCalls,
    }).toStrictEqual({
      listenerCount: 1,
      snapshot: 1,
      cssVar: "1",
      subscriberNotifications: 3,
      toastCalls: [
        { id: "maltor-desktop-zoom", title: "Zoom 90%", timeout: 1800 },
        { id: "maltor-desktop-zoom", title: "Zoom 80%", timeout: 1800 },
        { id: "maltor-desktop-zoom", title: "Zoom 100%", timeout: 1800 },
      ],
    });
  });
});
