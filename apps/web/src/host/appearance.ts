export type ThemePreference = "system" | "light" | "dark";
export type DensityPreference = "compact" | "comfortable";

export interface AppearanceSnapshot {
  theme: ThemePreference;
  resolvedTheme: "light" | "dark";
  density: DensityPreference;
}

const THEME_STORAGE_KEY = "maltor.web.theme";
const DENSITY_STORAGE_KEY = "maltor.web.density";

const isThemePreference = (value: string): value is ThemePreference =>
  value === "system" || value === "light" || value === "dark";

const isDensityPreference = (value: string): value is DensityPreference =>
  value === "compact" || value === "comfortable";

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

const readStoredDensity = (): DensityPreference => {
  const raw = readStorageValue(DENSITY_STORAGE_KEY);
  return raw !== null && isDensityPreference(raw) ? raw : "comfortable";
};

const resolveTheme = (theme: ThemePreference): "light" | "dark" => {
  if (theme === "system") {
    return readSystemPrefersDark() ? "dark" : "light";
  }
  return theme;
};

const applyToDocument = (snapshot: AppearanceSnapshot): void => {
  if (globalThis.document === undefined) {
    return;
  }
  const root = globalThis.document.documentElement;
  root.classList.toggle("dark", snapshot.resolvedTheme === "dark");
  root.dataset.density = snapshot.density;
};

class AppearanceStore {
  private snapshot: AppearanceSnapshot;
  private readonly listeners = new Set<() => void>();
  private mediaQueryBound = false;

  constructor() {
    const theme = readStoredTheme();
    const density = readStoredDensity();
    this.snapshot = {
      theme,
      resolvedTheme: resolveTheme(theme),
      density,
    };
    applyToDocument(this.snapshot);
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

  private updateSnapshot(next: AppearanceSnapshot): void {
    this.snapshot = next;
    applyToDocument(next);
    for (const listener of this.listeners) {
      listener();
    }
  }

  getSnapshot = (): AppearanceSnapshot => this.snapshot;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  setTheme = (theme: ThemePreference): void => {
    writeStorageValue(THEME_STORAGE_KEY, theme);
    this.updateSnapshot({
      ...this.snapshot,
      theme,
      resolvedTheme: resolveTheme(theme),
    });
  };

  setDensity = (density: DensityPreference): void => {
    writeStorageValue(DENSITY_STORAGE_KEY, density);
    this.updateSnapshot({
      ...this.snapshot,
      density,
    });
  };
}

export const appearanceStore = new AppearanceStore();
