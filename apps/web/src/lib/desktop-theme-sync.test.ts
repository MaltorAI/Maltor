import type { DesktopThemeSource } from "@maltor/contract";
import { DESKTOP_WINDOW_BACKGROUND } from "@maltor/contract";
import { createThemeStore } from "@maltor/ui/theme";
import { describe, expect, it, vi } from "vitest";

import type { DesktopThemeSyncBridge } from "@/lib/desktop-theme-sync";
import { createDesktopThemeSync } from "@/lib/desktop-theme-sync";

type ThemeEnvironmentArg = NonNullable<Parameters<typeof createThemeStore>[0]>;
type ThemeStorage = NonNullable<ThemeEnvironmentArg["storage"]>;
type ThemeMatchMedia = NonNullable<ThemeEnvironmentArg["matchMedia"]>;

const flushMicrotasks = async (remaining = 10): Promise<void> => {
  if (remaining <= 0) {
    return;
  }
  await Promise.resolve();
  await flushMicrotasks(remaining - 1);
};

const createMemoryStorage = (
  initial: Record<string, string> = {}
): ThemeStorage => {
  const entries = new Map<string, string>(Object.entries(initial));
  return {
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => {
      entries.set(key, value);
    },
  };
};

const createStaticMatchMedia =
  (matches: boolean): ThemeMatchMedia =>
  () => ({
    matches,
    addEventListener: () => {
      // No-op in deterministic unit harness.
    },
  });

const runFrameImmediately = (onFrame: () => void): (() => void) => {
  onFrame();
  return () => {
    // No-op in deterministic unit harness.
  };
};

interface MockDesktopThemeHarness {
  readonly bridge: DesktopThemeSyncBridge;
  readonly setThemeSource: ReturnType<
    typeof vi.fn<
      (theme: DesktopThemeSource, backgroundColor?: string) => Promise<void>
    >
  >;
  readonly emitNativeThemeChange: (shouldUseDark: boolean) => void;
}

const createMockBridge = (
  getNativeThemeShouldUseDark: () => Promise<boolean>
): MockDesktopThemeHarness => {
  const listeners = new Set<(shouldUseDark: boolean) => void>();
  const setThemeSource = vi.fn<
    (theme: DesktopThemeSource, backgroundColor?: string) => Promise<void>
  >(async () => {
    await Promise.resolve();
  });

  const bridge: DesktopThemeSyncBridge = {
    setThemeSource,
    getNativeThemeShouldUseDark,
    onNativeThemeChange: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };

  return {
    bridge,
    setThemeSource,
    emitNativeThemeChange: (shouldUseDark: boolean) => {
      for (const listener of listeners) {
        listener(shouldUseDark);
      }
    },
  };
};

describe("desktop-theme-sync", () => {
  it("defers system background sync until nativeTheme hydrates on Linux dark cold boot", async () => {
    const nativeDarkQuery = Promise.withResolvers<boolean>();
    const harness = createMockBridge(async () => await nativeDarkQuery.promise);
    const store = createThemeStore({
      storage: createMemoryStorage({ "maltor.web.theme": "system" }),
      matchMedia: createStaticMatchMedia(false),
      rootElement: null,
      scheduleFrame: runFrameImmediately,
    });

    const handle = createDesktopThemeSync({
      store,
      bridge: harness.bridge,
    });

    // Before nativeTheme resolves, must never send #ffffff under "system" polarity.
    expect(harness.setThemeSource).not.toHaveBeenCalled();

    nativeDarkQuery.resolve(true);
    await flushMicrotasks();

    expect(store.getSnapshot().resolvedTheme).toBe("dark");
    expect(harness.setThemeSource).toHaveBeenCalledExactlyOnceWith(
      "system",
      DESKTOP_WINDOW_BACKGROUND.dark
    );

    handle.dispose();
  });

  it("lets a live onNativeThemeChange event win over a slower initial getNativeThemeShouldUseDark reply", async () => {
    const staleInitialQuery = Promise.withResolvers<boolean>();
    const harness = createMockBridge(
      async () => await staleInitialQuery.promise
    );
    const store = createThemeStore({
      storage: createMemoryStorage({ "maltor.web.theme": "system" }),
      matchMedia: createStaticMatchMedia(false),
      rootElement: null,
      scheduleFrame: runFrameImmediately,
    });

    const handle = createDesktopThemeSync({
      store,
      bridge: harness.bridge,
    });

    // Live OS flip arrives before slow initial query resolves.
    harness.emitNativeThemeChange(false);
    await flushMicrotasks();

    expect(store.getSnapshot().resolvedTheme).toBe("light");
    expect(harness.setThemeSource).toHaveBeenCalledOnce();
    expect(harness.setThemeSource).toHaveBeenLastCalledWith(
      "system",
      DESKTOP_WINDOW_BACKGROUND.light
    );

    // Stale initial query resolves with outdated dark polarity and must be ignored.
    staleInitialQuery.resolve(true);
    await flushMicrotasks();

    expect(store.getSnapshot().resolvedTheme).toBe("light");
    expect(harness.setThemeSource).toHaveBeenCalledOnce();

    handle.dispose();
  });

  it("ignores forced-theme nativeTheme echoes and rehydrates true Light OS polarity when returning to system", async () => {
    let mainThemeSource: DesktopThemeSource = "system";
    const osIsDark = false;
    const listeners = new Set<(shouldUseDark: boolean) => void>();

    const computeNativeShouldUseDark = (): boolean => {
      if (mainThemeSource === "dark") {
        return true;
      }
      if (mainThemeSource === "light") {
        return false;
      }
      return osIsDark;
    };

    const setThemeSource = vi.fn<
      (theme: DesktopThemeSource, backgroundColor?: string) => Promise<void>
    >(async (theme) => {
      const previousDark = computeNativeShouldUseDark();
      mainThemeSource = theme;
      const nextDark = computeNativeShouldUseDark();
      await Promise.resolve();
      if (nextDark !== previousDark) {
        for (const listener of listeners) {
          listener(nextDark);
        }
      }
    });

    const bridge: DesktopThemeSyncBridge = {
      setThemeSource,
      getNativeThemeShouldUseDark: async () =>
        await Promise.resolve(computeNativeShouldUseDark()),
      onNativeThemeChange: (listener) => {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      },
    };

    const store = createThemeStore({
      storage: createMemoryStorage({ "maltor.web.theme": "system" }),
      matchMedia: createStaticMatchMedia(osIsDark),
      rootElement: null,
      scheduleFrame: runFrameImmediately,
    });

    const handle = createDesktopThemeSync({ store, bridge });
    await flushMicrotasks();

    // Switch to forced dark on a Light OS -> Electron echoes onNativeThemeChange(true).
    store.setTheme("dark");
    await flushMicrotasks();

    expect(store.getSnapshot().resolvedTheme).toBe("dark");

    // Transient preview of "system" while persisted is "dark" must not be poisoned to dark.
    store.applyTransientThemeState({ theme: "system" });
    expect(store.getSnapshot().resolvedTheme).toBe("light");
    store.clearTransientThemeState();

    setThemeSource.mockClear();

    // Return to "system": must first reset main themeSource without a stale backgroundColor,
    // then sync Light OS background (#ffffff) and never write #121215 under "system".
    store.setTheme("system");
    await flushMicrotasks();

    expect(store.getSnapshot().resolvedTheme).toBe("light");
    expect(setThemeSource.mock.calls).toStrictEqual([
      ["system"],
      ["system", DESKTOP_WINDOW_BACKGROUND.light],
    ]);

    handle.dispose();
  });

  it("clears the dedupe latch on setThemeSource IPC rejection so a retry succeeds", async () => {
    const store = createThemeStore({
      storage: createMemoryStorage({ "maltor.web.theme": "light" }),
      matchMedia: createStaticMatchMedia(false),
      rootElement: null,
      scheduleFrame: runFrameImmediately,
    });

    const setThemeSource = vi
      .fn<
        (theme: DesktopThemeSource, backgroundColor?: string) => Promise<void>
      >()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error("IPC channel temporarily unavailable"))
      .mockResolvedValueOnce(undefined);

    const bridge: DesktopThemeSyncBridge = {
      setThemeSource,
      getNativeThemeShouldUseDark: async () => await Promise.resolve(false),
      onNativeThemeChange: () => () => {
        // No-op.
      },
    };

    const handle = createDesktopThemeSync({ store, bridge });
    await flushMicrotasks();

    // First dark sync rejects.
    store.setTheme("dark");
    await flushMicrotasks();

    // Retrying dark must not be suppressed by a stale dedupe key.
    store.setTheme("dark");
    await flushMicrotasks();

    expect(setThemeSource).toHaveBeenCalledTimes(3);
    expect(setThemeSource).toHaveBeenNthCalledWith(
      2,
      "dark",
      DESKTOP_WINDOW_BACKGROUND.dark
    );
    expect(setThemeSource).toHaveBeenNthCalledWith(
      3,
      "dark",
      DESKTOP_WINDOW_BACKGROUND.dark
    );

    handle.dispose();
  });
});
