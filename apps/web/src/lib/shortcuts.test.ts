// @vitest-environment happy-dom

import type { HotkeyPlatform } from "@tanstack/react-hotkeys";
import { HotkeyManager, HotkeysProvider } from "@tanstack/react-hotkeys";
import type { ReactElement } from "react";
import { act, createElement, StrictMode } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { focusScopeManager } from "@/lib/focus-scope";
import type { AnyDesktopPlatform } from "@/lib/platform";
import type { AppShortcutId } from "@/lib/shortcuts";
import {
  formatAppShortcut,
  resolveHotkeyPlatform,
  useAppShortcut,
} from "@/lib/shortcuts";

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);

const setDesktopPlatform = (platform: AnyDesktopPlatform | undefined): void => {
  if (platform === undefined) {
    Reflect.deleteProperty(window, "__MALTOR_DESKTOP__");
    return;
  }
  Reflect.set(window, "__MALTOR_DESKTOP__", { platform });
};

const dispatchKeydown = (
  target: EventTarget,
  init: KeyboardEventInit
): KeyboardEvent => {
  const event = new KeyboardEvent("keydown", {
    bubbles: true,
    cancelable: true,
    ...init,
  });
  act(() => {
    target.dispatchEvent(event);
  });
  return event;
};

interface TestHotkeysRootProps {
  readonly platform: HotkeyPlatform;
  readonly content: ReactElement;
}

const TestHotkeysRoot = ({ platform, content }: TestHotkeysRootProps) =>
  HotkeysProvider({
    children: content,
    defaultOptions: {
      platform,
      hotkey: {
        conflictBehavior: "error",
        ignoreInputs: "auto",
      },
    },
  });

const DuplicateRegistration = ({ id }: { readonly id: AppShortcutId }) => {
  useAppShortcut(id, () => {
    // First registration.
  });
  useAppShortcut(id, () => {
    // Duplicate registration on the same target must throw.
  });
  return null;
};

describe("platform shortcuts (@tanstack/react-hotkeys)", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    HotkeyManager.resetInstance();
    focusScopeManager.reset();
    setDesktopPlatform(undefined);
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    focusScopeManager.reset();
    HotkeyManager.resetInstance();
    setDesktopPlatform(undefined);
    vi.restoreAllMocks();
  });

  it("formats macOS symbols and Windows/Linux Ctrl labels respecting window.__MALTOR_DESKTOP__.platform", () => {
    setDesktopPlatform("darwin");
    const macResult = {
      platform: resolveHotkeyPlatform(),
      openSettings: formatAppShortcut("openSettings"),
      toggleSidebar: formatAppShortcut("toggleSidebar"),
      toggleTerminal: formatAppShortcut("toggleTerminal"),
      toggleInspect: formatAppShortcut("toggleInspect"),
      swapPanes: formatAppShortcut("swapPanes"),
    };

    setDesktopPlatform("win32");
    const winResult = {
      platform: resolveHotkeyPlatform(),
      openSettings: formatAppShortcut("openSettings"),
      toggleSidebar: formatAppShortcut("toggleSidebar"),
      toggleInspect: formatAppShortcut("toggleInspect"),
      swapPanes: formatAppShortcut("swapPanes"),
    };

    setDesktopPlatform("macos");
    const macosAliasPlatform = resolveHotkeyPlatform();

    setDesktopPlatform("windows");
    const windowsAliasPlatform = resolveHotkeyPlatform();

    setDesktopPlatform("linux");
    const linuxResult = {
      platform: resolveHotkeyPlatform(),
      toggleTerminal: formatAppShortcut("toggleTerminal"),
    };

    expect({
      macResult,
      macosAliasPlatform,
      winResult,
      windowsAliasPlatform,
      linuxResult,
    }).toStrictEqual({
      macResult: {
        platform: "mac",
        openSettings: "⌘,",
        toggleSidebar: "⌘B",
        toggleTerminal: "⌘J",
        toggleInspect: "⌥⌘B",
        swapPanes: "⇧⌘S",
      },
      macosAliasPlatform: "mac",
      winResult: {
        platform: "windows",
        openSettings: "Ctrl+,",
        toggleSidebar: "Ctrl+B",
        toggleInspect: "Ctrl+Alt+B",
        swapPanes: "Ctrl+Shift+S",
      },
      windowsAliasPlatform: "windows",
      linuxResult: {
        platform: "linux",
        toggleTerminal: "Ctrl+J",
      },
    });
  });

  it("fires Mod shortcuts via metaKey on macOS and ctrlKey on Windows/Linux, including when a textarea is focused", () => {
    const onToggleSidebar = vi.fn<() => void>();
    const onOpenSettings = vi.fn<() => void>();
    const onToggleInspect = vi.fn<() => void>();

    const Harness = () => {
      useAppShortcut("toggleSidebar", onToggleSidebar);
      useAppShortcut("openSettings", onOpenSettings);
      useAppShortcut("toggleInspect", onToggleInspect);
      return createElement("textarea", { "data-testid": "composer" });
    };

    const mountWithPlatform = (platform: HotkeyPlatform) => {
      act(() => {
        root.render(
          createElement(
            StrictMode,
            null,
            createElement(TestHotkeysRoot, {
              platform,
              content: createElement(Harness),
            })
          )
        );
      });
    };

    mountWithPlatform("mac");
    const macTextarea = container.querySelector("textarea");
    if (!(macTextarea instanceof HTMLTextAreaElement)) {
      throw new TypeError("Expected textarea element");
    }
    macTextarea.focus();

    // Wrong modifier on macOS (Ctrl+B) does not fire; Meta+B, Meta+,, Meta+Alt+B do fire inside textarea.
    dispatchKeydown(macTextarea, { key: "b", ctrlKey: true });
    dispatchKeydown(macTextarea, { key: "b", metaKey: true });
    dispatchKeydown(macTextarea, { key: ",", metaKey: true });
    dispatchKeydown(macTextarea, { key: "b", metaKey: true, altKey: true });

    const macCounts = {
      sidebar: onToggleSidebar.mock.calls.length,
      settings: onOpenSettings.mock.calls.length,
      inspect: onToggleInspect.mock.calls.length,
    };

    act(() => {
      root.unmount();
    });
    HotkeyManager.resetInstance();
    root = createRoot(container);

    mountWithPlatform("windows");
    const winTextarea = container.querySelector("textarea");
    if (!(winTextarea instanceof HTMLTextAreaElement)) {
      throw new TypeError("Expected textarea element");
    }
    winTextarea.focus();

    // Wrong modifier on Windows (Meta+B) does not fire; Ctrl+B, Ctrl+,, Ctrl+Alt+B fire inside textarea.
    dispatchKeydown(winTextarea, { key: "b", metaKey: true });
    dispatchKeydown(winTextarea, { key: "b", ctrlKey: true });
    dispatchKeydown(winTextarea, { key: ",", ctrlKey: true });
    dispatchKeydown(winTextarea, { key: "b", ctrlKey: true, altKey: true });

    expect({
      macCounts,
      winCounts: {
        sidebar: onToggleSidebar.mock.calls.length,
        settings: onOpenSettings.mock.calls.length,
        inspect: onToggleInspect.mock.calls.length,
      },
    }).toStrictEqual({
      macCounts: { sidebar: 1, settings: 1, inspect: 1 },
      winCounts: { sidebar: 2, settings: 2, inspect: 2 },
    });
  });

  it("yields Ctrl shortcuts to terminal PTY on non-macOS, preserves Cmd shortcuts on macOS, and allows openSettings in dialogs", () => {
    const onToggleSidebar = vi.fn<() => void>();
    const onToggleTerminal = vi.fn<() => void>();
    const onOpenSettings = vi.fn<() => void>();

    const Harness = () => {
      useAppShortcut("toggleSidebar", onToggleSidebar);
      useAppShortcut("toggleTerminal", onToggleTerminal);
      useAppShortcut("openSettings", onOpenSettings);
      return null;
    };

    const mount = (platform: HotkeyPlatform) => {
      act(() => {
        root.render(
          createElement(TestHotkeysRoot, {
            platform,
            content: createElement(Harness),
          })
        );
      });
    };

    // Linux + terminal scope: Ctrl+B and Ctrl+J must yield without preventDefault.
    mount("linux");
    const terminalToken = focusScopeManager.pushScope("terminal");
    const linuxSidebarEvent = dispatchKeydown(document, {
      key: "b",
      ctrlKey: true,
    });
    const linuxTerminalEvent = dispatchKeydown(document, {
      key: "j",
      ctrlKey: true,
    });
    focusScopeManager.popScope(terminalToken);

    // Dialog scope: openSettings (Mod+,) still works, while background toggleSidebar yields.
    const dialogToken = focusScopeManager.pushScope("dialog-drawer");
    dispatchKeydown(document, { key: "b", ctrlKey: true });
    dispatchKeydown(document, { key: ",", ctrlKey: true });
    focusScopeManager.popScope(dialogToken);

    const linuxSnapshot = {
      sidebarCalls: onToggleSidebar.mock.calls.length,
      terminalCalls: onToggleTerminal.mock.calls.length,
      settingsCalls: onOpenSettings.mock.calls.length,
      sidebarPrevented: linuxSidebarEvent.defaultPrevented,
      terminalPrevented: linuxTerminalEvent.defaultPrevented,
    };

    act(() => {
      root.unmount();
    });
    HotkeyManager.resetInstance();
    root = createRoot(container);

    // macOS + terminal scope: Cmd+B and Cmd+J do not collide with PTY Ctrl+* and still fire.
    mount("mac");
    focusScopeManager.pushScope("terminal");
    dispatchKeydown(document, { key: "b", metaKey: true });
    dispatchKeydown(document, { key: "j", metaKey: true });

    expect({
      linuxSnapshot,
      macTerminalSnapshot: {
        sidebarCalls: onToggleSidebar.mock.calls.length,
        terminalCalls: onToggleTerminal.mock.calls.length,
      },
    }).toStrictEqual({
      linuxSnapshot: {
        sidebarCalls: 0,
        terminalCalls: 0,
        settingsCalls: 1,
        sidebarPrevented: false,
        terminalPrevented: false,
      },
      macTerminalSnapshot: {
        sidebarCalls: 1,
        terminalCalls: 1,
      },
    });
  });

  it("throws when duplicate registrations violate conflictBehavior: 'error'", () => {
    const consoleErrorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => {
        // Suppress expected React error boundary console output in unit test.
      });

    expect(() => {
      act(() => {
        root.render(
          createElement(TestHotkeysRoot, {
            platform: "mac",
            content: createElement(DuplicateRegistration, {
              id: "toggleSidebar",
            }),
          })
        );
      });
    }).toThrow(/already registered|conflict/iu);

    consoleErrorSpy.mockRestore();
  });
});
