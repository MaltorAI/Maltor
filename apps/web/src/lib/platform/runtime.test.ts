// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AnyDesktopPlatform, DesktopShellGuardBridge } from "./index";
import {
  guardUnhandledFileDrop,
  installDesktopShellGuards,
  isLinuxPlatform,
  isMacPlatform,
  isWindowsPlatform,
  normalizeHostPlatform,
  resolveHostTitlebarInset,
} from "./index";

const createDragEvent = (types: readonly string[]): DragEvent => {
  const event = new DragEvent("drop", { cancelable: true });
  Object.defineProperty(event, "dataTransfer", {
    value: { types: [...types] },
  });
  return event;
};

const createWheelEvent = (init: {
  ctrlKey?: boolean;
  metaKey?: boolean;
}): WheelEvent => {
  const event = new WheelEvent("wheel", { cancelable: true });
  // happy-dom's WheelEvent constructor drops modifier flags; define them explicitly.
  Object.defineProperties(event, {
    ctrlKey: { value: init.ctrlKey === true },
    metaKey: { value: init.metaKey === true },
  });
  return event;
};

const dispatchKey = (init: KeyboardEventInit): boolean => {
  const event = new KeyboardEvent("keydown", { cancelable: true, ...init });
  window.dispatchEvent(event);
  return event.defaultPrevented;
};

const dispatchContextMenu = (target: Element): boolean => {
  const event = new MouseEvent("contextmenu", {
    bubbles: true,
    cancelable: true,
  });
  target.dispatchEvent(event);
  return event.defaultPrevented;
};

const dispatchClick = (el: HTMLElement, button = 0): boolean => {
  const event = new MouseEvent("click", {
    bubbles: true,
    cancelable: true,
    button,
  });
  el.dispatchEvent(event);
  return event.defaultPrevented;
};

const createMockBridge = (
  overrides: Partial<DesktopShellGuardBridge> & {
    readonly platform: AnyDesktopPlatform;
  }
) => {
  const focusListeners = new Set<(focused: boolean) => void>();
  const fullscreenListeners = new Set<(fs: boolean) => void>();
  const unsubscribeFocus = vi.fn<() => void>(() => {
    focusListeners.clear();
  });
  const unsubscribeFullscreen = vi.fn<() => void>(() => {
    fullscreenListeners.clear();
  });
  const openExternal = vi
    .fn<(url: string) => Promise<void>>()
    .mockResolvedValue(undefined);

  const bridge: DesktopShellGuardBridge = {
    isPackaged: false,
    openExternal,
    isWindowFocused: vi.fn<() => Promise<boolean>>().mockResolvedValue(true),
    onWindowFocusChange: vi.fn<
      (listener: (focused: boolean) => void) => () => void
    >((listener) => {
      focusListeners.add(listener);
      return unsubscribeFocus;
    }),
    onFullscreenChange: vi.fn<(listener: (fs: boolean) => void) => () => void>(
      (listener) => {
        fullscreenListeners.add(listener);
        return unsubscribeFullscreen;
      }
    ),
    ...overrides,
  };
  return {
    bridge,
    openExternal,
    emitFocus: (focused: boolean) => {
      for (const listener of focusListeners) {
        listener(focused);
      }
    },
    emitFullscreen: (fs: boolean) => {
      for (const listener of fullscreenListeners) {
        listener(fs);
      }
    },
    unsubscribeFocus,
    unsubscribeFullscreen,
  };
};

describe("platform runtime helpers", () => {
  beforeEach(() => {
    delete document.documentElement.dataset.host;
    delete document.documentElement.dataset.platform;
    delete document.documentElement.dataset.fullscreen;
    delete document.documentElement.dataset.titlebarInset;
    delete document.documentElement.dataset.windowFocused;
  });

  afterEach(() => {
    delete document.documentElement.dataset.host;
    delete document.documentElement.dataset.platform;
    delete document.documentElement.dataset.fullscreen;
    delete document.documentElement.dataset.titlebarInset;
    delete document.documentElement.dataset.windowFocused;
    document.body.innerHTML = "";
    vi.restoreAllMocks();
  });

  it.each<{
    input: string | null | undefined;
    isMac: boolean;
    isWindows: boolean;
    isLinux: boolean;
  }>([
    { input: "darwin", isMac: true, isWindows: false, isLinux: false },
    { input: "macos", isMac: true, isWindows: false, isLinux: false },
    { input: "win32", isMac: false, isWindows: true, isLinux: false },
    { input: "windows", isMac: false, isWindows: true, isLinux: false },
    { input: "linux", isMac: false, isWindows: false, isLinux: true },
    { input: undefined, isMac: false, isWindows: false, isLinux: false },
    { input: null, isMac: false, isWindows: false, isLinux: false },
    { input: "freebsd", isMac: false, isWindows: false, isLinux: false },
  ])(
    "classifies dual platform identifiers ($input)",
    ({ input, isMac, isWindows, isLinux }) => {
      expect({
        isMac: isMacPlatform(input),
        isWindows: isWindowsPlatform(input),
        isLinux: isLinuxPlatform(input),
      }).toStrictEqual({ isMac, isWindows, isLinux });
    }
  );

  it.each<{
    platform: string | null | undefined;
    userAgent: string;
    expected: string;
  }>([
    { platform: "darwin", userAgent: "Windows NT", expected: "darwin" },
    { platform: "macos", userAgent: "Linux", expected: "darwin" },
    { platform: "win32", userAgent: "Macintosh", expected: "win32" },
    { platform: "windows", userAgent: "Macintosh", expected: "win32" },
    { platform: "linux", userAgent: "Macintosh", expected: "linux" },
    {
      platform: undefined,
      userAgent: "Mozilla/5.0 (Windows NT 10.0)",
      expected: "win32",
    },
    {
      platform: null,
      userAgent: "Mozilla/5.0 (X11; Linux x86_64)",
      expected: "linux",
    },
    {
      platform: undefined,
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X)",
      expected: "darwin",
    },
    { platform: "unknown", userAgent: "", expected: "darwin" },
  ])(
    "normalizes platform ($platform) with userAgent fallback ($userAgent)",
    ({ platform, userAgent, expected }) => {
      expect(normalizeHostPlatform(platform, userAgent)).toBe(expected);
    }
  );

  it("resolves titlebar inset from explicit bridge field or platform fallback", () => {
    expect({
      web: resolveHostTitlebarInset(undefined),
      macFallback: resolveHostTitlebarInset({ platform: "macos" }),
      darwinFallback: resolveHostTitlebarInset({ platform: "darwin" }),
      winFallback: resolveHostTitlebarInset({ platform: "windows" }),
      win32Fallback: resolveHostTitlebarInset({ platform: "win32" }),
      linuxFallback: resolveHostTitlebarInset({ platform: "linux" }),
      explicitLeading: resolveHostTitlebarInset({
        platform: "win32",
        titlebarInset: "leading",
      }),
      explicitTrailing: resolveHostTitlebarInset({
        platform: "win32",
        titlebarInset: "trailing",
      }),
      explicitNoneOnMac: resolveHostTitlebarInset({
        platform: "darwin",
        titlebarInset: "none",
      }),
    }).toStrictEqual({
      web: "none",
      macFallback: "leading",
      darwinFallback: "leading",
      winFallback: "trailing",
      win32Fallback: "trailing",
      linuxFallback: "trailing",
      explicitLeading: "leading",
      explicitTrailing: "trailing",
      explicitNoneOnMac: "none",
    });
  });

  it("prevents unhandled external file drops while ignoring non-file or already-handled drags", () => {
    const fileDrop = createDragEvent(["Files"]);
    guardUnhandledFileDrop(fileDrop);

    const textDrop = createDragEvent(["text/plain"]);
    guardUnhandledFileDrop(textDrop);

    const handledFileDrop = createDragEvent(["Files"]);
    handledFileDrop.preventDefault();
    const preventSpy = vi.spyOn(handledFileDrop, "preventDefault");
    guardUnhandledFileDrop(handledFileDrop);

    expect({
      fileDropPrevented: fileDrop.defaultPrevented,
      textDropPrevented: textDrop.defaultPrevented,
      handledPreventCalls: preventSpy.mock.calls.length,
    }).toStrictEqual({
      fileDropPrevented: true,
      textDropPrevented: false,
      handledPreventCalls: 0,
    });
  });

  it("stamps web host attributes, tracks focus in browser mode, blocks Ctrl/Cmd wheel zoom, and cleans up on dispose", () => {
    const dispose = installDesktopShellGuards({
      bridge: undefined,
      document,
      window,
    });

    window.dispatchEvent(new Event("blur"));
    const focusedAfterBlur = document.documentElement.dataset.windowFocused;
    window.dispatchEvent(new Event("focus"));
    const focusedAfterFocus = document.documentElement.dataset.windowFocused;

    const ctrlWheel = createWheelEvent({ ctrlKey: true });
    const metaWheel = createWheelEvent({ metaKey: true });
    const plainWheel = createWheelEvent({});
    window.dispatchEvent(ctrlWheel);
    window.dispatchEvent(metaWheel);
    window.dispatchEvent(plainWheel);

    dispose();
    window.dispatchEvent(new Event("blur"));
    const focusedAfterDispose = document.documentElement.dataset.windowFocused;

    expect({
      host: document.documentElement.dataset.host,
      fullscreen: document.documentElement.dataset.fullscreen,
      titlebarInset: document.documentElement.dataset.titlebarInset,
      hasPlatform:
        document.documentElement.dataset.platform === "darwin" ||
        document.documentElement.dataset.platform === "win32" ||
        document.documentElement.dataset.platform === "linux",
      focusedAfterBlur,
      focusedAfterFocus,
      ctrlWheelPrevented: ctrlWheel.defaultPrevented,
      metaWheelPrevented: metaWheel.defaultPrevented,
      plainWheelPrevented: plainWheel.defaultPrevented,
      focusedAfterDispose,
    }).toStrictEqual({
      host: "web",
      fullscreen: "false",
      titlebarInset: "none",
      hasPlatform: true,
      focusedAfterBlur: "false",
      focusedAfterFocus: "true",
      ctrlWheelPrevented: true,
      metaWheelPrevented: true,
      plainWheelPrevented: false,
      focusedAfterDispose: "true",
    });
  });

  it("stamps desktop attributes, syncs fullscreen titlebar inset, and guards packaged DN-08 shortcuts", async () => {
    const mac = createMockBridge({
      platform: "macos",
      isPackaged: true,
      titlebarInset: "leading",
      initialFullscreen: false,
      initialWindowFocused: false,
      isWindowFocused: vi.fn<() => Promise<boolean>>().mockResolvedValue(false),
    });
    const disposeMac = installDesktopShellGuards({
      bridge: mac.bridge,
      document,
      window,
    });
    const syncInitialFocus = document.documentElement.dataset.windowFocused;
    await Promise.resolve();
    await Promise.resolve();

    mac.emitFullscreen(true);
    const fsActiveState = {
      fullscreen: document.documentElement.dataset.fullscreen,
      titlebarInset: document.documentElement.dataset.titlebarInset,
    };
    mac.emitFullscreen(false);
    const fsExitedState = {
      fullscreen: document.documentElement.dataset.fullscreen,
      titlebarInset: document.documentElement.dataset.titlebarInset,
    };

    mac.emitFocus(true);
    const macChangedFocus = document.documentElement.dataset.windowFocused;

    // Pre-handled Cmd+F must not be re-prevented or blocked by DN-08 listener.
    let preHandledSeen = false;
    const appFindListener = (event: KeyboardEvent): void => {
      if (event.metaKey && event.key === "f") {
        preHandledSeen = true;
        event.preventDefault();
      }
    };
    window.addEventListener("keydown", appFindListener, true);
    const preHandledCmdF = dispatchKey({ key: "f", metaKey: true });
    window.removeEventListener("keydown", appFindListener, true);

    const macShortcutResults = {
      f5: dispatchKey({ key: "F5" }),
      cmdR: dispatchKey({ key: "r", metaKey: true }),
      cmdP: dispatchKey({ key: "P", metaKey: true }),
      cmdU: dispatchKey({ key: "u", metaKey: true }),
      cmdF: dispatchKey({ key: "f", metaKey: true }),
      cmdG: dispatchKey({ key: "g", metaKey: true }),
      ctrlR: dispatchKey({ key: "r", ctrlKey: true }),
      cmdAltR: dispatchKey({ key: "r", metaKey: true, altKey: true }),
    };
    disposeMac();

    const win = createMockBridge({
      platform: "windows",
      isPackaged: true,
      isWindowFocused: vi
        .fn<() => Promise<boolean>>()
        .mockRejectedValue(new Error("bridge shutting down")),
    });
    const disposeWin = installDesktopShellGuards({
      bridge: win.bridge,
      document,
      window,
    });
    await Promise.resolve();

    const winShortcutResults = {
      ctrlR: dispatchKey({ key: "r", ctrlKey: true }),
      ctrlF: dispatchKey({ key: "f", ctrlKey: true }),
      ctrlG: dispatchKey({ key: "g", ctrlKey: true }),
      cmdR: dispatchKey({ key: "r", metaKey: true }),
    };
    disposeWin();

    const devLinux = createMockBridge({ platform: "linux", isPackaged: false });
    const disposeDev = installDesktopShellGuards({
      bridge: devLinux.bridge,
      document,
      window,
    });
    const devCtrlR = dispatchKey({ key: "r", ctrlKey: true });
    const devCtrlF = dispatchKey({ key: "f", ctrlKey: true });
    disposeDev();

    expect({
      host: document.documentElement.dataset.host,
      syncInitialFocus,
      fsActiveState,
      fsExitedState,
      macChangedFocus,
      macUnsubscribed: mac.unsubscribeFocus.mock.calls.length,
      macFsUnsubscribed: mac.unsubscribeFullscreen.mock.calls.length,
      preHandledSeen,
      preHandledCmdF,
      macShortcutResults,
      winShortcutResults,
      devCtrlR,
      devCtrlF,
    }).toStrictEqual({
      host: "desktop",
      syncInitialFocus: "false",
      fsActiveState: { fullscreen: "true", titlebarInset: "none" },
      fsExitedState: { fullscreen: "false", titlebarInset: "leading" },
      macChangedFocus: "true",
      macUnsubscribed: 1,
      macFsUnsubscribed: 1,
      preHandledSeen: true,
      preHandledCmdF: true,
      macShortcutResults: {
        f5: true,
        cmdR: true,
        cmdP: true,
        cmdU: true,
        cmdF: true,
        cmdG: true,
        ctrlR: false,
        cmdAltR: false,
      },
      winShortcutResults: {
        ctrlR: true,
        ctrlF: true,
        ctrlG: true,
        cmdR: false,
      },
      devCtrlR: false,
      devCtrlF: false,
    });
  });

  it("enforces DN-06 context menu guard in packaged builds only while allowing editable controls and text selection", () => {
    const plain = document.createElement("div");
    plain.textContent = "Blank chrome";
    const input = document.createElement("input");
    const textarea = document.createElement("textarea");
    const editable = document.createElement("div");
    editable.setAttribute("contenteditable", "true");
    document.body.append(plain, input, textarea, editable);

    const packaged = createMockBridge({ platform: "macos", isPackaged: true });
    const disposePackaged = installDesktopShellGuards({
      bridge: packaged.bridge,
      document,
      window,
    });

    const selection = window.getSelection();
    selection?.removeAllRanges();
    const blankBlocked = dispatchContextMenu(plain);
    const inputBlocked = dispatchContextMenu(input);
    const textareaBlocked = dispatchContextMenu(textarea);
    const editableBlocked = dispatchContextMenu(editable);

    const range = document.createRange();
    range.selectNodeContents(plain);
    selection?.addRange(range);
    const selectedTextBlocked = dispatchContextMenu(plain);
    selection?.removeAllRanges();
    disposePackaged();

    const unpackaged = createMockBridge({
      platform: "macos",
      isPackaged: false,
    });
    const disposeUnpackaged = installDesktopShellGuards({
      bridge: unpackaged.bridge,
      document,
      window,
    });
    const unpackagedBlankBlocked = dispatchContextMenu(plain);
    disposeUnpackaged();

    expect({
      blankBlocked,
      inputBlocked,
      textareaBlocked,
      editableBlocked,
      selectedTextBlocked,
      unpackagedBlankBlocked,
    }).toStrictEqual({
      blankBlocked: true,
      inputBlocked: false,
      textareaBlocked: false,
      editableBlocked: false,
      selectedTextBlocked: false,
      unpackagedBlankBlocked: false,
    });
  });

  it("routes external http(s) and mailto anchor clicks via bridge.openExternal without intercepting tel: or leaking rejections (DN-14)", async () => {
    const mock = createMockBridge({
      platform: "macos",
      isPackaged: false,
    });
    mock.openExternal.mockRejectedValueOnce(new Error("blocked by validator"));
    const dispose = installDesktopShellGuards({
      bridge: mock.bridge,
      document,
      window,
    });

    const externalLink = document.createElement("a");
    externalLink.href = "https://example.org/docs";
    const mailLink = document.createElement("a");
    mailLink.href = "mailto:hello@maltor.dev";
    const telLink = document.createElement("a");
    telLink.href = "tel:+15551234567";
    const sameOriginLink = document.createElement("a");
    sameOriginLink.href = `${window.location.origin}/settings`;
    const downloadLink = document.createElement("a");
    downloadLink.href = "https://example.org/report.pdf";
    downloadLink.setAttribute("download", "report.pdf");
    document.body.append(
      externalLink,
      mailLink,
      telLink,
      sameOriginLink,
      downloadLink
    );

    const externalPrevented = dispatchClick(externalLink);
    const mailPrevented = dispatchClick(mailLink);
    const sameOriginPrevented = dispatchClick(sameOriginLink);
    const downloadPrevented = dispatchClick(downloadLink);
    const rightClickPrevented = dispatchClick(externalLink, 2);
    // Keep non-prevented tel: click last so happy-dom doesn't mutate window.location before same-origin check.
    const telPrevented = dispatchClick(telLink);

    await Promise.resolve();
    dispose();

    expect({
      externalPrevented,
      mailPrevented,
      telPrevented,
      sameOriginPrevented,
      downloadPrevented,
      rightClickPrevented,
      openedUrls: mock.openExternal.mock.calls.map(([url]) => url),
    }).toStrictEqual({
      externalPrevented: true,
      mailPrevented: true,
      telPrevented: false,
      sameOriginPrevented: false,
      downloadPrevented: false,
      rightClickPrevented: false,
      openedUrls: ["https://example.org/docs", "mailto:hello@maltor.dev"],
    });
  });

  it("reconciles restored fullscreen via getFullscreenState and ignores stale initial focus/fullscreen queries after live events", async () => {
    const focusDeferred = Promise.withResolvers<boolean>();
    const fullscreenDeferred = Promise.withResolvers<boolean>();
    const mock = createMockBridge({
      platform: "macos",
      isPackaged: true,
      titlebarInset: "leading",
      initialFullscreen: false,
      initialWindowFocused: true,
      isWindowFocused: async () => await focusDeferred.promise,
      getFullscreenState: async () => await fullscreenDeferred.promise,
    });

    const dispose = installDesktopShellGuards({
      bridge: mock.bridge,
      document,
      window,
    });

    // Live focus=true arrives before hidden-window isWindowFocused() resolves false.
    mock.emitFocus(true);
    focusDeferred.resolve(false);
    // Restored fullscreen resolves true with no live fullscreen event yet.
    fullscreenDeferred.resolve(true);
    await Promise.resolve();
    await Promise.resolve();

    const afterRestoredFullscreen = {
      focused: document.documentElement.dataset.windowFocused,
      fullscreen: document.documentElement.dataset.fullscreen,
      titlebarInset: document.documentElement.dataset.titlebarInset,
    };

    dispose();

    expect(afterRestoredFullscreen).toStrictEqual({
      focused: "true",
      fullscreen: "true",
      titlebarInset: "none",
    });
  });
});
