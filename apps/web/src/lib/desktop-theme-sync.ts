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

const resolveEffectiveSource = (
  snapshot: ThemeSnapshotLike
): DesktopThemeSource => {
  const colorScheme = snapshot.activePack.colorScheme ?? "light dark";
  return colorScheme === "light" || colorScheme === "dark"
    ? colorScheme
    : snapshot.theme;
};

/**
 * Coordinates renderer `ThemeStore` (sole persisted theme authority) with
 * native desktop window chrome and browser `<meta name="theme-color">`.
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
  let hydratedSystem = !supportsNativeDarkQuery;
  let hydrationSeq = 0;

  const pushTheme = (theme: DesktopThemeSource, bgHex: string): void => {
    if (bridge === undefined) {
      return;
    }
    const key = `${theme}:${bgHex}`;
    if (key === lastSyncedKey) {
      return;
    }
    lastSyncedKey = key;
    void bridge.setThemeSource(theme, bgHex).catch(() => {
      if (lastSyncedKey === key) {
        lastSyncedKey = null;
      }
    });
  };

  const hydrateSystemDark = (): void => {
    const query = bridge?.getNativeThemeShouldUseDark;
    if (query === undefined || hydratedSystem) {
      return;
    }
    hydrationSeq += 1;
    const seq = hydrationSeq;
    const run = async (): Promise<void> => {
      try {
        const shouldUseDark = await query();
        if (
          disposed ||
          seq !== hydrationSeq ||
          resolveEffectiveSource(store.getSnapshot()) !== "system"
        ) {
          return;
        }
        hydratedSystem = true;
        store.setSystemDarkOverride(shouldUseDark);
        sync();
      } catch {
        // Leave hydratedSystem false so the next sync retries.
      }
    };
    void run();
  };

  const sync = (): void => {
    if (disposed) {
      return;
    }
    const snapshot = store.getSnapshot();
    const bgHex = resolveActiveBackgroundHex(snapshot);
    onBackgroundHexChange?.(bgHex);
    if (snapshot.hasTransientOverride || bridge === undefined) {
      return;
    }
    const source = resolveEffectiveSource(snapshot);
    if (source !== "system") {
      hydrationSeq += 1;
      hydratedSystem = !supportsNativeDarkQuery;
      store.setSystemDarkOverride(null);
      pushTheme(source, bgHex);
      return;
    }
    if (!hydratedSystem) {
      hydrateSystemDark();
      return;
    }
    pushTheme("system", bgHex);
  };

  const unsubscribeNative =
    bridge?.onNativeThemeChange?.((shouldUseDark) => {
      if (
        disposed ||
        resolveEffectiveSource(store.getSnapshot()) !== "system"
      ) {
        return;
      }
      hydrationSeq += 1;
      hydratedSystem = true;
      store.setSystemDarkOverride(shouldUseDark);
      sync();
    }) ?? null;

  store.initialize({});
  const unsubscribeStore = store.subscribe(sync);
  sync();

  return {
    dispose: (): void => {
      disposed = true;
      hydrationSeq += 1;
      unsubscribeStore();
      unsubscribeNative?.();
    },
  };
};
