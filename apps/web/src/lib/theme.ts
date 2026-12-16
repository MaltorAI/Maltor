export type ThemePreference = "system" | "light" | "dark";

export interface ThemeSnapshot {
  theme: ThemePreference;
  resolvedTheme: "light" | "dark";
}

const THEME_STORAGE_KEY = "maltor.web.theme";

const isThemePreference = (value: string): value is ThemePreference =>
  value === "system" || value === "light" || value === "dark";

const readSystemPrefersDark = (): boolean => {
  if (
    globalThis.window === undefined ||
    typeof globalThis.window.matchMedia !== "function"
  ) {
    return false;
  }
  return globalThis.window.matchMedia("(prefers-color-scheme: dark)").matches;
};

const readStorageValue = (key: string): string | null => {
  if (globalThis.localStorage === undefined) {
    return null;
  }
  try {
    return globalThis.localStorage.getItem(key);
  } catch {
    return null;
  }
};

const writeStorageValue = (key: string, value: string): void => {
  if (globalThis.localStorage === undefined) {
    return;
  }
  try {
    globalThis.localStorage.setItem(key, value);
  } catch {
    // Ignore storage errors.
  }
};

const readStoredTheme = (): ThemePreference => {
  const raw = readStorageValue(THEME_STORAGE_KEY);
  return raw !== null && isThemePreference(raw) ? raw : "system";
};

const resolveTheme = (theme: ThemePreference): "light" | "dark" => {
  if (theme === "system") {
    return readSystemPrefersDark() ? "dark" : "light";
  }
  return theme;
};

const applyToDocument = (snapshot: ThemeSnapshot): void => {
  if (globalThis.document === undefined) {
    return;
  }
  globalThis.document.documentElement.classList.toggle(
    "dark",
    snapshot.resolvedTheme === "dark"
  );
};

const syncDesktopThemeSource = async (
  theme: ThemePreference
): Promise<void> => {
  const bridge = globalThis.window?.__MALTOR_DESKTOP__;
  if (bridge === undefined) {
    return;
  }
  try {
    await bridge.setThemeSource(theme);
  } catch {
    // Ignore desktop bridge sync errors outside Electron or during shutdown.
  }
};

class ThemeStore {
  private snapshot: ThemeSnapshot;
  private readonly listeners = new Set<() => void>();
  private mediaQueryBound = false;

  constructor() {
    const theme = readStoredTheme();
    this.snapshot = {
      theme,
      resolvedTheme: resolveTheme(theme),
    };
    applyToDocument(this.snapshot);
    void syncDesktopThemeSource(theme);
    this.bindMediaQuery();
  }

  private bindMediaQuery(): void {
    if (
      this.mediaQueryBound ||
      globalThis.window === undefined ||
      typeof globalThis.window.matchMedia !== "function"
    ) {
      return;
    }
    this.mediaQueryBound = true;
    const media = globalThis.window.matchMedia("(prefers-color-scheme: dark)");
    media.addEventListener("change", () => {
      if (this.snapshot.theme === "system") {
        this.updateSnapshot({
          ...this.snapshot,
          resolvedTheme: resolveTheme("system"),
        });
      }
    });
  }

  private updateSnapshot(next: ThemeSnapshot): void {
    this.snapshot = next;
    applyToDocument(next);
    for (const listener of this.listeners) {
      listener();
    }
  }

  getSnapshot = (): ThemeSnapshot => this.snapshot;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  setTheme = (theme: ThemePreference): void => {
    writeStorageValue(THEME_STORAGE_KEY, theme);
    this.updateSnapshot({
      theme,
      resolvedTheme: resolveTheme(theme),
    });
    void syncDesktopThemeSource(theme);
  };
}

export const themeStore = new ThemeStore();
