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

const createMockBridge = (
  overrides: Partial<DesktopShellGuardBridge> & {
    readonly platform: AnyDesktopPlatform;
  }
) => {
  const focusListeners = new Set<(focused: boolean) => void>();
  const unsubscribeFocus = vi.fn<() => void>(() => {
    focusListeners.clear();
  });
  const bridge: DesktopShellGuardBridge = {
    isPackaged: false,
    isWindowFocused: vi.fn<() => Promise<boolean>>().mockResolvedValue(true),
    onWindowFocusChange: vi.fn<
      (listener: (focused: boolean) => void) => () => void
    >((listener) => {
      focusListeners.add(listener);
      return unsubscribeFocus;
    }),
    ...overrides,
  };
  return {
    bridge,
    emitFocus: (focused: boolean) => {
      for (const listener of focusListeners) {
        listener(focused);
      }
    },
    unsubscribeFocus,
  };
};

describe("platform runtime helpers", () => {
  beforeEach(() => {
    delete document.documentElement.dataset.platform;
    delete document.documentElement.dataset.windowFocused;
  });

  afterEach(() => {
    delete document.documentElement.dataset.platform;
    delete document.documentElement.dataset.windowFocused;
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
    "classifies dual Electron and Tauri platform identifiers ($input)",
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

  it("stamps normalized platform, tracks focus in browser mode, blocks Ctrl/Cmd wheel zoom, and cleans up on dispose", () => {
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
      hasPlatform: true,
      focusedAfterBlur: "false",
      focusedAfterFocus: "true",
      ctrlWheelPrevented: true,
      metaWheelPrevented: true,
      plainWheelPrevented: false,
      focusedAfterDispose: "true",
    });
  });

  it("hydrates bridge focus safely and guards packaged reload/print/view-source shortcuts for dual platform names", async () => {
    const mac = createMockBridge({
      platform: "macos",
      isPackaged: true,
      isWindowFocused: vi.fn<() => Promise<boolean>>().mockResolvedValue(false),
    });
    const disposeMac = installDesktopShellGuards({
      bridge: mac.bridge,
      document,
      window,
    });
    await Promise.resolve();
    await Promise.resolve();

    const macDatasetPlatform = document.documentElement.dataset.platform;
    const macInitialFocus = document.documentElement.dataset.windowFocused;
    mac.emitFocus(true);
    const macChangedFocus = document.documentElement.dataset.windowFocused;

    const macShortcutResults = {
      f5: dispatchKey({ key: "F5" }),
      cmdR: dispatchKey({ key: "r", metaKey: true }),
      cmdP: dispatchKey({ key: "P", metaKey: true }),
      cmdU: dispatchKey({ key: "u", metaKey: true }),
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

    const winDatasetPlatform = document.documentElement.dataset.platform;
    const winShortcutResults = {
      ctrlR: dispatchKey({ key: "r", ctrlKey: true }),
      cmdR: dispatchKey({ key: "r", metaKey: true }),
    };
    disposeWin();

    // Unpackaged builds leave browser reload shortcuts intact.
    const devLinux = createMockBridge({ platform: "linux", isPackaged: false });
    const disposeDev = installDesktopShellGuards({
      bridge: devLinux.bridge,
      document,
      window,
    });
    const devCtrlR = dispatchKey({ key: "r", ctrlKey: true });
    disposeDev();

    expect({
      macDatasetPlatform,
      macInitialFocus,
      macChangedFocus,
      macUnsubscribed: mac.unsubscribeFocus.mock.calls.length,
      macShortcutResults,
      winDatasetPlatform,
      winShortcutResults,
      devCtrlR,
    }).toStrictEqual({
      macDatasetPlatform: "darwin",
      macInitialFocus: "false",
      macChangedFocus: "true",
      macUnsubscribed: 1,
      macShortcutResults: {
        f5: true,
        cmdR: true,
        cmdP: true,
        cmdU: true,
        ctrlR: false,
        cmdAltR: false,
      },
      winDatasetPlatform: "win32",
      winShortcutResults: {
        ctrlR: true,
        cmdR: false,
      },
      devCtrlR: false,
    });
  });
});
