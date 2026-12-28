// @vitest-environment happy-dom

import type { MaltorDesktopBridge } from "@maltor/contract";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  getHostLoginItemSettings,
  getHostShellCapabilities,
  notifyDesktopWindowReady,
  openExternalUrl,
  setHostLoginItemSettings,
  subscribeDesktopShellBindings,
  syncHostDocumentTitle,
} from "./host";

const createFullMockBridge = (overrides?: Partial<MaltorDesktopBridge>) => {
  const notifyReady = vi.fn<() => void>();
  const openExternal = vi
    .fn<(url: string) => Promise<void>>()
    .mockResolvedValue(undefined);
  const setDocumentState = vi
    .fn<MaltorDesktopBridge["setDocumentState"]>()
    .mockResolvedValue(undefined);
  const getLoginItemSettings = vi
    .fn<MaltorDesktopBridge["getLoginItemSettings"]>()
    .mockResolvedValue({ supported: true, openAtLogin: false });
  const setLoginItemSettings = vi
    .fn<MaltorDesktopBridge["setLoginItemSettings"]>()
    .mockImplementation(
      async (openAtLogin) =>
        await Promise.resolve({
          supported: true,
          openAtLogin,
        })
    );
  const reportBeforeQuitStatus =
    vi.fn<MaltorDesktopBridge["reportBeforeQuitStatus"]>();
  const unsubShell = vi.fn<() => void>();
  const unsubNotify = vi.fn<() => void>();
  const unsubOpen = vi.fn<() => void>();

  const bridge: MaltorDesktopBridge = {
    platform: "darwin",
    isPackaged: true,
    titlebarInset: "leading",
    draggableTitlebar: true,
    initialFullscreen: true,
    initialWindowFocused: true,
    menuOwnsWorkspaceShortcuts: true,
    notifyReady,
    getLocalDaemonCredentials: async () =>
      await Promise.resolve({
        baseUrl: "http://127.0.0.1:14310",
        token: "tok",
      }),
    pickDirectory: async () => await Promise.resolve(null),
    openExternal,
    setThemeSource: async () => {
      await Promise.resolve();
    },
    getNativeThemeShouldUseDark: async () => await Promise.resolve(false),
    onNativeThemeChange: () => () => {
      // No-op stub.
    },
    getFullscreenState: async () => await Promise.resolve(true),
    onFullscreenChange: () => () => {
      // No-op stub.
    },
    isWindowFocused: async () => await Promise.resolve(true),
    onWindowFocusChange: () => () => {
      // No-op stub.
    },
    onShellCommand: () => unsubShell,
    onZoomChange: () => () => {
      // No-op stub.
    },
    onNotificationClick: () => unsubNotify,
    onOpenTarget: () => unsubOpen,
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
    getLoginItemSettings,
    setLoginItemSettings,
    setDocumentState,
    reportBeforeQuitStatus,
    getZoomFactor: () => 1,
    setZoomFactor: (factor) => factor,
    ...overrides,
  };

  return {
    bridge,
    notifyReady,
    openExternal,
    setDocumentState,
    getLoginItemSettings,
    setLoginItemSettings,
    reportBeforeQuitStatus,
    unsubShell,
    unsubNotify,
    unsubOpen,
  };
};

describe("platform host facade", () => {
  beforeEach(() => {
    Reflect.deleteProperty(window, "__MALTOR_DESKTOP__");
    document.title = "";
  });

  afterEach(() => {
    Reflect.deleteProperty(window, "__MALTOR_DESKTOP__");
    vi.restoreAllMocks();
  });

  it("reports web capabilities without a desktop bridge and desktop capabilities with bridge flags", () => {
    const webCaps = getHostShellCapabilities();
    const mock = createFullMockBridge({
      platform: "win32",
      titlebarInset: "trailing",
      draggableTitlebar: false,
      initialFullscreen: false,
      menuOwnsWorkspaceShortcuts: false,
    });
    Reflect.set(window, "__MALTOR_DESKTOP__", mock.bridge);
    const desktopCaps = getHostShellCapabilities();

    expect({ webCaps, desktopCaps }).toStrictEqual({
      webCaps: {
        isDesktop: false,
        allowCompact: true,
        titlebarInset: "none",
        draggableTitlebar: false,
        initialFullscreen: false,
        menuOwnsWorkspaceShortcuts: false,
        supportsZoom: false,
        supportsLoginItem: false,
      },
      desktopCaps: {
        isDesktop: true,
        allowCompact: false,
        titlebarInset: "trailing",
        draggableTitlebar: false,
        initialFullscreen: false,
        menuOwnsWorkspaceShortcuts: false,
        supportsZoom: true,
        supportsLoginItem: true,
      },
    });
  });

  it.each<{
    platform: "darwin" | "win32" | "linux";
    titlebarInset: "leading" | "trailing";
    menuOwnsWorkspaceShortcuts: boolean;
  }>([
    {
      platform: "darwin",
      titlebarInset: "leading",
      menuOwnsWorkspaceShortcuts: true,
    },
    {
      platform: "win32",
      titlebarInset: "trailing",
      menuOwnsWorkspaceShortcuts: false,
    },
    {
      platform: "linux",
      titlebarInset: "trailing",
      menuOwnsWorkspaceShortcuts: false,
    },
  ])(
    "defaults draggable titlebar and unified inset for $platform bridge without explicit flags",
    ({ platform, titlebarInset, menuOwnsWorkspaceShortcuts }) => {
      const mock = createFullMockBridge({ platform });
      Reflect.deleteProperty(mock.bridge, "titlebarInset");
      Reflect.deleteProperty(mock.bridge, "draggableTitlebar");
      Reflect.deleteProperty(mock.bridge, "menuOwnsWorkspaceShortcuts");
      Reflect.set(window, "__MALTOR_DESKTOP__", mock.bridge);

      expect(getHostShellCapabilities()).toStrictEqual({
        isDesktop: true,
        allowCompact: false,
        titlebarInset,
        draggableTitlebar: true,
        initialFullscreen: true,
        menuOwnsWorkspaceShortcuts,
        supportsZoom: true,
        supportsLoginItem: true,
      });
    }
  );

  it("notifies desktop window ready after double requestAnimationFrame without double-firing on timer (DN-13)", () => {
    vi.useFakeTimers();
    try {
      const mock = createFullMockBridge();
      Reflect.set(window, "__MALTOR_DESKTOP__", mock.bridge);

      const rafQueue: FrameRequestCallback[] = [];
      vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation(
        (frame) => {
          rafQueue.push(frame);
          return rafQueue.length;
        }
      );

      notifyDesktopWindowReady();
      const callsBeforeFirstRaf = mock.notifyReady.mock.calls.length;
      rafQueue.shift()?.(0);
      const callsAfterFirstRaf = mock.notifyReady.mock.calls.length;
      rafQueue.shift()?.(16);
      const callsAfterSecondRaf = mock.notifyReady.mock.calls.length;
      vi.advanceTimersByTime(200);
      const callsAfterTimer = mock.notifyReady.mock.calls.length;

      expect({
        callsBeforeFirstRaf,
        callsAfterFirstRaf,
        callsAfterSecondRaf,
        callsAfterTimer,
      }).toStrictEqual({
        callsBeforeFirstRaf: 0,
        callsAfterFirstRaf: 0,
        callsAfterSecondRaf: 1,
        callsAfterTimer: 1,
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it("falls back to short timer reveal when requestAnimationFrame pauses on hidden windows (DN-13)", () => {
    vi.useFakeTimers();
    try {
      const mock = createFullMockBridge();
      Reflect.set(window, "__MALTOR_DESKTOP__", mock.bridge);

      vi.spyOn(globalThis, "requestAnimationFrame").mockReturnValue(1);
      const cancelSpy = vi
        .spyOn(globalThis, "cancelAnimationFrame")
        .mockImplementation(() => {
          // No-op spy.
        });

      notifyDesktopWindowReady();
      expect(mock.notifyReady).toHaveBeenCalledTimes(0);
      vi.advanceTimersByTime(80);
      expect(mock.notifyReady).toHaveBeenCalledOnce();
      expect(cancelSpy).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });

  it("routes openExternalUrl to bridge on desktop and window.open on web", async () => {
    const openSpy = vi.spyOn(window, "open").mockReturnValue(null);
    await openExternalUrl("https://maltor.dev");

    const mock = createFullMockBridge();
    Reflect.set(window, "__MALTOR_DESKTOP__", mock.bridge);
    await openExternalUrl("https://docs.maltor.dev");

    expect({
      webCalls: openSpy.mock.calls,
      desktopCalls: mock.openExternal.mock.calls,
    }).toStrictEqual({
      webCalls: [["https://maltor.dev", "_blank", "noopener,noreferrer"]],
      desktopCalls: [["https://docs.maltor.dev"]],
    });
  });

  it("dedupes syncHostDocumentTitle calls and differentiates macOS proxy path from non-Mac title", () => {
    const mac = createFullMockBridge({ platform: "darwin" });
    Reflect.set(window, "__MALTOR_DESKTOP__", mac.bridge);

    syncHostDocumentTitle({
      hostLabel: "Local Daemon",
      representedFilename: "",
      documentEdited: false,
    });
    syncHostDocumentTitle({
      hostLabel: "Local Daemon",
      representedFilename: "",
      documentEdited: false,
    });

    const macTitle = document.title;
    const macCalls = mac.setDocumentState.mock.calls;

    const win = createFullMockBridge({ platform: "win32" });
    Reflect.set(window, "__MALTOR_DESKTOP__", win.bridge);
    syncHostDocumentTitle({
      hostLabel: "Local Daemon",
      representedFilename: "",
      documentEdited: false,
    });
    const winCalls = win.setDocumentState.mock.calls;

    expect({ macTitle, macCalls, winCalls }).toStrictEqual({
      macTitle: "Local Daemon - Maltor",
      macCalls: [[{ representedFilename: "", documentEdited: false }]],
      winCalls: [
        [{ representedFilename: "Local Daemon", documentEdited: false }],
      ],
    });
  });

  it("wraps login item settings and shell bindings cleanly", async () => {
    await expect(getHostLoginItemSettings()).resolves.toBeNull();
    await expect(setHostLoginItemSettings(true)).resolves.toBeNull();

    const mock = createFullMockBridge();
    Reflect.set(window, "__MALTOR_DESKTOP__", mock.bridge);
    const loaded = await getHostLoginItemSettings();
    const updated = await setHostLoginItemSettings(true);

    const dispose = subscribeDesktopShellBindings({
      hasBlockingWork: true,
      onShellCommand: () => {
        // Handler stub.
      },
      onNotificationClick: () => {
        // Handler stub.
      },
      onOpenTarget: () => {
        // Handler stub.
      },
    });
    dispose();

    expect({
      loaded,
      updated,
      quitReports: mock.reportBeforeQuitStatus.mock.calls,
      unsubCalls: [
        mock.unsubShell.mock.calls.length,
        mock.unsubNotify.mock.calls.length,
        mock.unsubOpen.mock.calls.length,
      ],
    }).toStrictEqual({
      loaded: { supported: true, openAtLogin: false },
      updated: { supported: true, openAtLogin: true },
      quitReports: [[{ hasBlockingWork: true }], [{ hasBlockingWork: false }]],
      unsubCalls: [1, 1, 1],
    });
  });
});
