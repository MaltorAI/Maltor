import type { DesktopThemeSource } from "@maltor/contract";
import { DESKTOP_WINDOW_BACKGROUND } from "@maltor/contract";
import type { createThemeStore } from "@maltor/ui/theme";
import { oklchToHex, resolveThemeTokens } from "@maltor/ui/theme";

type ThemeStoreLike = ReturnType<typeof createThemeStore>;
type ThemeSnapshotLike = ReturnType<ThemeStoreLike["getSnapshot"]>;

export interface DesktopThemeSyncBridge {
  setThemeSource: (
    theme: DesktopThemeSource,
    backgroundColor?: string
  ) => Promise<void>;
  getNativeThemeShouldUseDark?: () => Promise<boolean>;
  onNativeThemeChange?: (
    listener: (shouldUseDarkColors: boolean) => void
  ) => () => void;
}

export interface DesktopThemeSyncOptions {
  readonly store: ThemeStoreLike;
  readonly bridge: DesktopThemeSyncBridge | undefined;
  readonly onBackgroundHexChange?: (backgroundHex: string) => void;
}

export interface DesktopThemeSyncHandle {
  readonly dispose: () => void;
}

const resolveActiveBackgroundHex = (snapshot: ThemeSnapshotLike): string => {
  const { activePack, resolvedTheme } = snapshot;
  const { background } = resolveThemeTokens(activePack, resolvedTheme).tokens;
  return oklchToHex(background) ?? DESKTOP_WINDOW_BACKGROUND[resolvedTheme];
};

const resolveEffectiveDesktopThemeSource = (
  snapshot: ThemeSnapshotLike
): DesktopThemeSource => {
  const colorScheme = snapshot.activePack.colorScheme ?? "light dark";
  return colorScheme === "light" || colorScheme === "dark"
    ? colorScheme
    : snapshot.theme;
};

/**
 * Coordinates renderer `ThemeStore` state with Electron `nativeTheme` and
 * browser `<meta name="theme-color">` chrome without white boot flashes (WQ-13)
 * or forced-theme echo poisoning.
 */
export const createDesktopThemeSync = ({
  store,
  bridge,
  onBackgroundHexChange,
}: DesktopThemeSyncOptions): DesktopThemeSyncHandle => {
  const supportsNativeDarkQuery =
    typeof bridge?.getNativeThemeShouldUseDark === "function";

  let disposed = false;
  let lastSyncedKey: string | null = null;
  let inFlightKey: string | null = null;
  let syncRequestSeq = 0;

  let activePersistedSource = resolveEffectiveDesktopThemeSource(
    store.getSnapshot()
  );
  let isNativeSystemDarkHydrated = !supportsNativeDarkQuery;
  let isSystemHydrationInFlight = false;
  // Ignore onNativeThemeChange echoes while a forced -> "system" reset IPC is still in flight.
  let isAwaitingSystemSourceAck = false;
  let needsBareSystemSourceReset = activePersistedSource !== "system";
  let systemHydrationSeq = 0;

  const syncDesktopTheme = async (
    theme: DesktopThemeSource,
    backgroundHex?: string
  ): Promise<boolean> => {
    if (bridge === undefined) {
      return true;
    }
    const nextKey =
      backgroundHex === undefined ? theme : `${theme}:${backgroundHex}`;
    if (nextKey === lastSyncedKey || nextKey === inFlightKey) {
      return true;
    }
    lastSyncedKey = null;
    inFlightKey = nextKey;
    syncRequestSeq += 1;
    const requestSeq = syncRequestSeq;
    try {
      await (backgroundHex === undefined
        ? bridge.setThemeSource(theme)
        : bridge.setThemeSource(theme, backgroundHex));
      if (requestSeq === syncRequestSeq) {
        lastSyncedKey = nextKey;
        inFlightKey = null;
      }
      return true;
    } catch {
      if (requestSeq === syncRequestSeq) {
        inFlightKey = null;
      }
      return false;
    }
  };

  const hydrateSystemDarkState = async (): Promise<void> => {
    if (
      bridge === undefined ||
      typeof bridge.getNativeThemeShouldUseDark !== "function" ||
      isSystemHydrationInFlight ||
      isNativeSystemDarkHydrated
    ) {
      return;
    }
    isSystemHydrationInFlight = true;
    systemHydrationSeq += 1;
    const hydrationSeq = systemHydrationSeq;

    try {
      if (needsBareSystemSourceReset) {
        // Reset main nativeTheme.themeSource to "system" without a stale backgroundColor first
        // so Electron reports true OS polarity before shell-prefs.json writes the background hex.
        isAwaitingSystemSourceAck = true;
        const acked = await syncDesktopTheme("system");
        if (
          disposed ||
          hydrationSeq !== systemHydrationSeq ||
          activePersistedSource !== "system"
        ) {
          return;
        }
        isAwaitingSystemSourceAck = false;
        if (!acked) {
          isSystemHydrationInFlight = false;
          return;
        }
        needsBareSystemSourceReset = false;
      }

      const shouldUseDark = await bridge.getNativeThemeShouldUseDark();
      if (
        disposed ||
        hydrationSeq !== systemHydrationSeq ||
        activePersistedSource !== "system"
      ) {
        return;
      }
      isSystemHydrationInFlight = false;
      isNativeSystemDarkHydrated = true;
      store.setSystemDarkOverride(shouldUseDark);
      syncThemeChrome();
    } catch {
      if (hydrationSeq === systemHydrationSeq) {
        isAwaitingSystemSourceAck = false;
        isSystemHydrationInFlight = false;
      }
    }
  };

  const syncThemeChrome = (): void => {
    if (disposed) {
      return;
    }
    const snapshot = store.getSnapshot();
    const backgroundHex = resolveActiveBackgroundHex(snapshot);
    onBackgroundHexChange?.(backgroundHex);

    // Transient customizer previews must never mutate native Electron window chrome.
    if (snapshot.hasTransientOverride) {
      return;
    }

    const effectiveSource = resolveEffectiveDesktopThemeSource(snapshot);
    activePersistedSource = effectiveSource;

    if (bridge === undefined) {
      return;
    }

    if (effectiveSource !== "system") {
      // Leaving "system": invalidate pending hydration and clear any OS override so forced
      // nativeTheme echoes never poison transient "system" previews or subsequent returns.
      if (
        isNativeSystemDarkHydrated ||
        isSystemHydrationInFlight ||
        !needsBareSystemSourceReset
      ) {
        systemHydrationSeq += 1;
        isSystemHydrationInFlight = false;
        isAwaitingSystemSourceAck = false;
        isNativeSystemDarkHydrated = !supportsNativeDarkQuery;
        needsBareSystemSourceReset = true;
      }
      store.setSystemDarkOverride(null);
      void syncDesktopTheme(effectiveSource, backgroundHex);
      return;
    }

    if (!isNativeSystemDarkHydrated) {
      void hydrateSystemDarkState();
      return;
    }

    void syncDesktopTheme("system", backgroundHex);
  };

  // Subscribe before initialize() so a live OS flip never loses to a slower boot query (WQ-13).
  const unsubscribeNativeTheme =
    bridge !== undefined && typeof bridge.onNativeThemeChange === "function"
      ? bridge.onNativeThemeChange((shouldUseDarkColors) => {
          if (
            disposed ||
            isAwaitingSystemSourceAck ||
            activePersistedSource !== "system"
          ) {
            return;
          }
          systemHydrationSeq += 1;
          isSystemHydrationInFlight = false;
          isNativeSystemDarkHydrated = true;
          store.setSystemDarkOverride(shouldUseDarkColors);
          syncThemeChrome();
        })
      : null;

  store.initialize({});
  const unsubscribeStore = store.subscribe(syncThemeChrome);
  syncThemeChrome();

  return {
    dispose: (): void => {
      disposed = true;
      systemHydrationSeq += 1;
      unsubscribeStore();
      unsubscribeNativeTheme?.();
    },
  };
};
