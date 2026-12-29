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
  it("hydrates system polarity from nativeTheme before syncing background hex", async () => {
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

  it("lets a live onNativeThemeChange event win over a slower initial query", async () => {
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

    harness.emitNativeThemeChange(false);
    await flushMicrotasks();

    expect(store.getSnapshot().resolvedTheme).toBe("light");
    expect(harness.setThemeSource).toHaveBeenCalledOnce();
    expect(harness.setThemeSource).toHaveBeenLastCalledWith(
      "system",
      DESKTOP_WINDOW_BACKGROUND.light
    );

    staleInitialQuery.resolve(true);
    await flushMicrotasks();

    expect(store.getSnapshot().resolvedTheme).toBe("light");
    expect(harness.setThemeSource).toHaveBeenCalledOnce();

    handle.dispose();
  });

  it("ignores OS flips when forced light/dark and skips native chrome mutation during transient previews", async () => {
    const harness = createMockBridge(async () => await Promise.resolve(false));
    const store = createThemeStore({
      storage: createMemoryStorage({ "maltor.web.theme": "dark" }),
      matchMedia: createStaticMatchMedia(false),
      rootElement: null,
      scheduleFrame: runFrameImmediately,
    });

    const handle = createDesktopThemeSync({
      store,
      bridge: harness.bridge,
    });
    await flushMicrotasks();

    expect(harness.setThemeSource).toHaveBeenCalledExactlyOnceWith(
      "dark",
      DESKTOP_WINDOW_BACKGROUND.dark
    );

    harness.setThemeSource.mockClear();
    harness.emitNativeThemeChange(false);
    await flushMicrotasks();
    const afterOsFlip = store.getSnapshot().resolvedTheme;

    store.applyTransientThemeState({ theme: "light" });
    await flushMicrotasks();
    const duringPreview = store.getSnapshot().resolvedTheme;

    store.clearTransientThemeState();
    await flushMicrotasks();
    const afterPreview = store.getSnapshot().resolvedTheme;

    expect({
      afterOsFlip,
      duringPreview,
      afterPreview,
      callsAfterInitial: harness.setThemeSource.mock.calls.length,
    }).toStrictEqual({
      afterOsFlip: "dark",
      duringPreview: "light",
      afterPreview: "dark",
      callsAfterInitial: 0,
    });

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

    store.setTheme("dark");
    await flushMicrotasks();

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
