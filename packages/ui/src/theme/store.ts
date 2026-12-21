import { BUILTIN_THEME_PACKS, DEFAULT_PACK } from "./catalog";
import { parseThemePack } from "./schema";
import type {
  MaltorThemePack,
  MediaQueryLike,
  RootElementLike,
  StorageLike,
  ThemeEnvironment,
  ThemePackParseResult,
  ThemePreference,
  ThemeSnapshot,
} from "./types";
import { ALLOWED_THEME_TOKEN_KEYS } from "./types";

const THEME_STORAGE_KEY = "maltor.web.theme";
const ACTIVE_PACK_STORAGE_KEY = "maltor.web.theme.pack";
const CUSTOM_PACKS_STORAGE_KEY = "maltor.web.theme.custom";

const ALLOWED_TOKEN_KEY_SET = new Set<string>(ALLOWED_THEME_TOKEN_KEYS);

const isThemePreference = (value: string): value is ThemePreference =>
  value === "system" || value === "light" || value === "dark";

const getDefaultStorage = (): StorageLike | null => {
  if (globalThis.localStorage === undefined) {
    return null;
  }
  return globalThis.localStorage;
};

const getDefaultMatchMedia = (): ((query: string) => MediaQueryLike) | null => {
  if (
    globalThis.window === undefined ||
    typeof globalThis.window.matchMedia !== "function"
  ) {
    return null;
  }
  return (query: string) => globalThis.window.matchMedia(query);
};

const getDefaultRootElement = (): RootElementLike | null => {
  if (globalThis.document === undefined) {
    return null;
  }
  return globalThis.document.documentElement;
};

// Structural lookup avoids coupling @maltor/ui to @maltor/contract's global Window augmentation.
const defaultSyncDesktopThemeSource = async (
  theme: ThemePreference
): Promise<void> => {
  if (globalThis.window === undefined) {
    return;
  }
  const bridge: unknown = Reflect.get(globalThis.window, "__MALTOR_DESKTOP__");
  if (typeof bridge !== "object" || bridge === null) {
    return;
  }
  const setThemeSource: unknown = Reflect.get(bridge, "setThemeSource");
  if (typeof setThemeSource !== "function") {
    return;
  }
  try {
    await Promise.resolve(Reflect.apply(setThemeSource, bridge, [theme]));
  } catch {
    // Ignore desktop bridge sync errors outside Electron or during shutdown.
  }
};

const readStorageValue = (
  storage: StorageLike | null,
  key: string
): string | null => {
  if (storage === null) {
    return null;
  }
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
};

const writeStorageValue = (
  storage: StorageLike | null,
  key: string,
  value: string
): void => {
  if (storage === null) {
    return;
  }
  try {
    storage.setItem(key, value);
  } catch {
    // Ignore storage quota or private-mode errors.
  }
};

const readStoredCustomPacks = (
  storage: StorageLike | null
): MaltorThemePack[] => {
  const raw = readStorageValue(storage, CUSTOM_PACKS_STORAGE_KEY);
  if (raw === null) {
    return [];
  }
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) {
      return [];
    }
    const deduped = new Map<string, MaltorThemePack>();
    for (const entry of parsed) {
      const checked = parseThemePack(entry);
      if (checked.ok) {
        deduped.set(checked.pack.id, checked.pack);
      }
    }
    return [...deduped.values()];
  } catch {
    return [];
  }
};

const findPackById = (
  id: string,
  customPacks: readonly MaltorThemePack[]
): MaltorThemePack | undefined =>
  BUILTIN_THEME_PACKS.find((pack) => pack.id === id) ??
  customPacks.find((pack) => pack.id === id);

const resolveEffectiveTheme = (
  preference: ThemePreference,
  pack: MaltorThemePack,
  prefersDark: boolean
): "light" | "dark" => {
  const colorScheme = pack.colorScheme ?? "light dark";
  if (colorScheme === "light" || colorScheme === "dark") {
    return colorScheme;
  }
  if (preference === "system") {
    return prefersDark ? "dark" : "light";
  }
  return preference;
};

const resolveDesktopThemeSource = (
  preference: ThemePreference,
  pack: MaltorThemePack
): ThemePreference => {
  const colorScheme = pack.colorScheme ?? "light dark";
  return colorScheme === "light" || colorScheme === "dark"
    ? colorScheme
    : preference;
};

/** Creates an isolated theme store instance managing appearance preferences and theme packs. */
export const createThemeStore = (environment: ThemeEnvironment = {}) => {
  const storage =
    environment.storage === undefined
      ? getDefaultStorage()
      : environment.storage;
  const matchMedia =
    environment.matchMedia === undefined
      ? getDefaultMatchMedia()
      : environment.matchMedia;
  const rootElement =
    environment.rootElement === undefined
      ? getDefaultRootElement()
      : environment.rootElement;
  const syncDesktop =
    environment.syncDesktopThemeSource ?? defaultSyncDesktopThemeSource;

  const listeners = new Set<() => void>();
  const appliedCustomProps = new Set<string>();

  const readSystemPrefersDark = (): boolean =>
    matchMedia === null
      ? false
      : matchMedia("(prefers-color-scheme: dark)").matches;

  const rawTheme = readStorageValue(storage, THEME_STORAGE_KEY);
  let themePreference: ThemePreference =
    rawTheme !== null && isThemePreference(rawTheme) ? rawTheme : "system";
  let customPacks: MaltorThemePack[] = readStoredCustomPacks(storage);
  const storedPackId = readStorageValue(storage, ACTIVE_PACK_STORAGE_KEY);
  let activePack: MaltorThemePack =
    (storedPackId === null
      ? undefined
      : findPackById(storedPackId, customPacks)) ?? DEFAULT_PACK;

  const applyToDocument = (
    resolvedTheme: "light" | "dark",
    pack: MaltorThemePack
  ): void => {
    if (rootElement === null) {
      return;
    }
    rootElement.classList.toggle("dark", resolvedTheme === "dark");

    // Clear every previously applied inline token before writing the next pack
    // so switching back to Pure Neutral leaves zero stale overrides behind.
    for (const propName of appliedCustomProps) {
      rootElement.style.removeProperty(propName);
    }
    appliedCustomProps.clear();

    const nextOverrides: [string, string][] = [];
    if (pack.radius !== undefined) {
      nextOverrides.push(["--radius", pack.radius]);
    }
    const branchTokens =
      resolvedTheme === "dark" ? pack.tokens.dark : pack.tokens.light;
    if (branchTokens !== undefined) {
      for (const [key, value] of Object.entries(branchTokens)) {
        if (value !== undefined && ALLOWED_TOKEN_KEY_SET.has(key)) {
          nextOverrides.push([`--${key}`, value]);
        }
      }
    }
    for (const [propName, value] of nextOverrides) {
      rootElement.style.setProperty(propName, value);
      appliedCustomProps.add(propName);
    }
  };

  const buildSnapshot = (): ThemeSnapshot => ({
    theme: themePreference,
    resolvedTheme: resolveEffectiveTheme(
      themePreference,
      activePack,
      readSystemPrefersDark()
    ),
    activePackId: activePack.id,
    activePack,
    builtinPacks: BUILTIN_THEME_PACKS,
    customPacks,
  });

  let snapshot: ThemeSnapshot = buildSnapshot();
  applyToDocument(snapshot.resolvedTheme, snapshot.activePack);
  void syncDesktop(resolveDesktopThemeSource(themePreference, activePack));

  if (matchMedia !== null) {
    const media = matchMedia("(prefers-color-scheme: dark)");
    media.addEventListener("change", () => {
      const colorScheme = activePack.colorScheme ?? "light dark";
      if (themePreference === "system" && colorScheme === "light dark") {
        snapshot = buildSnapshot();
        applyToDocument(snapshot.resolvedTheme, snapshot.activePack);
        for (const listener of listeners) {
          listener();
        }
      }
    });
  }

  const commit = (syncDesktopSource: boolean): void => {
    snapshot = buildSnapshot();
    applyToDocument(snapshot.resolvedTheme, snapshot.activePack);
    if (syncDesktopSource) {
      void syncDesktop(resolveDesktopThemeSource(themePreference, activePack));
    }
    for (const listener of listeners) {
      listener();
    }
  };

  return {
    getSnapshot: (): ThemeSnapshot => snapshot,
    subscribe: (listener: () => void): (() => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    setTheme: (nextTheme: ThemePreference): void => {
      themePreference = nextTheme;
      writeStorageValue(storage, THEME_STORAGE_KEY, nextTheme);
      commit(true);
    },
    setActivePack: (packId: string): void => {
      const target = findPackById(packId, customPacks);
      if (target === undefined) {
        return;
      }
      activePack = target;
      writeStorageValue(storage, ACTIVE_PACK_STORAGE_KEY, target.id);
      commit(true);
    },
    importCustomPack: (jsonText: string): ThemePackParseResult => {
      const parsed = parseThemePack(jsonText);
      if (!parsed.ok) {
        return parsed;
      }
      const nextList = [
        ...customPacks.filter((pack) => pack.id !== parsed.pack.id),
        parsed.pack,
      ];
      customPacks = nextList;
      writeStorageValue(
        storage,
        CUSTOM_PACKS_STORAGE_KEY,
        JSON.stringify(customPacks)
      );
      if (activePack.id === parsed.pack.id) {
        activePack = parsed.pack;
      }
      commit(activePack.id === parsed.pack.id);
      return parsed;
    },
    removeCustomPack: (packId: string): boolean => {
      if (!customPacks.some((pack) => pack.id === packId)) {
        return false;
      }
      customPacks = customPacks.filter((pack) => pack.id !== packId);
      writeStorageValue(
        storage,
        CUSTOM_PACKS_STORAGE_KEY,
        JSON.stringify(customPacks)
      );
      const resetActive = activePack.id === packId;
      if (resetActive) {
        activePack = DEFAULT_PACK;
        writeStorageValue(storage, ACTIVE_PACK_STORAGE_KEY, DEFAULT_PACK.id);
      }
      commit(resetActive);
      return true;
    },
    exportPackJson: (packId?: string): string => {
      const target =
        packId === undefined
          ? activePack
          : (findPackById(packId, customPacks) ?? activePack);
      return JSON.stringify(target, null, 2);
    },
    resetToDefault: (): void => {
      activePack = DEFAULT_PACK;
      writeStorageValue(storage, ACTIVE_PACK_STORAGE_KEY, DEFAULT_PACK.id);
      commit(true);
    },
  };
};

export const themeStore = createThemeStore();
