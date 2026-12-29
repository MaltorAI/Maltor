import { BUILTIN_THEME_PACKS, DEFAULT_PACK } from "./catalog";
import type { CodeThemeId } from "./code-themes";
import { CODE_THEME_PAIRS, normalizeCodeThemeId } from "./code-themes";
import { resolveThemeTokens } from "./contrast";
import { parseThemePack } from "./schema";
import type {
  MaltorThemePack,
  MediaQueryLike,
  RootElementLike,
  StorageLike,
  StorageWindowLike,
  ThemeEnvironment,
  ThemeInitializeOptions,
  ThemePackParseResult,
  ThemePreference,
  ThemeSnapshot,
  ThemeStore,
  TransientThemePatch,
} from "./types";

const THEME_STORAGE_KEY = "maltor.web.theme";
const ACTIVE_PACK_STORAGE_KEY = "maltor.web.theme.pack";
const CUSTOM_PACKS_STORAGE_KEY = "maltor.web.theme.custom";
const CODE_THEME_STORAGE_KEY = "maltor.web.theme.code";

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

const defaultScheduleFrame = (onFrame: () => void): (() => void) => {
  if (
    globalThis.window === undefined ||
    typeof globalThis.window.requestAnimationFrame !== "function"
  ) {
    onFrame();
    return () => {
      // No-op outside browser animation frame environments.
    };
  }
  let innerId: number | null = null;
  const outerId = globalThis.window.requestAnimationFrame(() => {
    innerId = globalThis.window.requestAnimationFrame(() => {
      onFrame();
    });
  });
  return () => {
    globalThis.window.cancelAnimationFrame(outerId);
    if (innerId !== null) {
      globalThis.window.cancelAnimationFrame(innerId);
    }
  };
};

const noopSyncDesktopThemeSource = async (
  _theme: ThemePreference
): Promise<void> => {
  // Desktop bridge sync is injected by the consuming shell via `initialize()`.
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

const validateCustomPackList = (
  entries: readonly unknown[]
): MaltorThemePack[] => {
  const deduped = new Map<string, MaltorThemePack>();
  for (const entry of entries) {
    const checked = parseThemePack(entry);
    if (checked.ok) {
      deduped.set(checked.pack.id, checked.pack);
    }
  }
  return [...deduped.values()];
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
    return validateCustomPackList(parsed);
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

interface ResolvedTransientState {
  theme?: ThemePreference;
  activePackId?: string;
  customPacks?: MaltorThemePack[];
  previewPack?: MaltorThemePack;
  codeThemeId?: CodeThemeId;
}

const isTransientEmpty = (state: ResolvedTransientState | null): boolean =>
  state === null ||
  (state.theme === undefined &&
    state.activePackId === undefined &&
    state.customPacks === undefined &&
    state.previewPack === undefined &&
    state.codeThemeId === undefined);

const THEME_STORAGE_KEYS = new Set<string>([
  THEME_STORAGE_KEY,
  ACTIVE_PACK_STORAGE_KEY,
  CUSTOM_PACKS_STORAGE_KEY,
  CODE_THEME_STORAGE_KEY,
]);

const getDefaultStorageWindow = (): StorageWindowLike | null => {
  if (
    globalThis.window === undefined ||
    typeof globalThis.window.addEventListener !== "function"
  ) {
    return null;
  }
  return {
    addEventListener: (_type, listener) => {
      globalThis.window.addEventListener("storage", (event) => {
        listener({ key: event.key });
      });
    },
  };
};

const resolveStorageWindow = (
  environment: ThemeEnvironment
): StorageWindowLike | null => {
  if (environment.window !== undefined) {
    return environment.window;
  }
  return environment.storage === undefined ? getDefaultStorageWindow() : null;
};

/**
 * Creates an isolated theme store managing persisted appearance, declarative ThemePacks,
 * and Shiki code/terminal themes alongside a non-persistent transient override layer
 * (for live customizer drafts and isolated iframe previews).
 */
export const createThemeStore = (
  environment: ThemeEnvironment = {}
): ThemeStore => {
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
  const storageWindow = resolveStorageWindow(environment);
  let syncDesktop =
    environment.syncDesktopThemeSource ?? noopSyncDesktopThemeSource;
  const scheduleFrame = environment.scheduleFrame ?? defaultScheduleFrame;

  const listeners = new Set<() => void>();
  const appliedCustomProps = new Set<string>();
  let cancelTransitionRestore: (() => void) | null = null;
  let systemDarkOverride: boolean | null = null;

  const suppressTransitionsForSwitch = (): void => {
    if (rootElement?.dataset === undefined) {
      return;
    }
    if (cancelTransitionRestore !== null) {
      cancelTransitionRestore();
      cancelTransitionRestore = null;
    }
    rootElement.dataset.themeSwitching = "true";
    cancelTransitionRestore = scheduleFrame(() => {
      cancelTransitionRestore = null;
      if (rootElement.dataset !== undefined) {
        delete rootElement.dataset.themeSwitching;
      }
    });
  };

  const readSystemPrefersDark = (): boolean => {
    if (systemDarkOverride !== null) {
      return systemDarkOverride;
    }
    return matchMedia === null
      ? false
      : matchMedia("(prefers-color-scheme: dark)").matches;
  };

  const readPersistedState = () => {
    const rawTheme = readStorageValue(storage, THEME_STORAGE_KEY);
    const nextTheme: ThemePreference =
      rawTheme !== null && isThemePreference(rawTheme) ? rawTheme : "system";
    const nextCustomPacks = readStoredCustomPacks(storage);
    const storedPackId = readStorageValue(storage, ACTIVE_PACK_STORAGE_KEY);
    const nextActivePack =
      (storedPackId === null
        ? undefined
        : findPackById(storedPackId, nextCustomPacks)) ?? DEFAULT_PACK;
    const nextCodeThemeId = normalizeCodeThemeId(
      readStorageValue(storage, CODE_THEME_STORAGE_KEY)
    );

    return {
      theme: nextTheme,
      customPacks: nextCustomPacks,
      activePack: nextActivePack,
      codeThemeId: nextCodeThemeId,
    };
  };

  let persisted = readPersistedState();
  let transient: ResolvedTransientState | null = null;

  const applyToDocument = (
    resolvedTheme: "light" | "dark",
    pack: MaltorThemePack,
    codeThemeId: CodeThemeId
  ): void => {
    if (rootElement === null) {
      return;
    }
    rootElement.classList.toggle("dark", resolvedTheme === "dark");
    if (rootElement.dataset !== undefined) {
      rootElement.dataset.codeTheme = codeThemeId;
    }

    // Clear every previously applied inline token before writing the next pack
    // so switching back to Pure Neutral leaves zero stale inline overrides.
    for (const propName of appliedCustomProps) {
      rootElement.style.removeProperty(propName);
    }
    appliedCustomProps.clear();

    const nextOverrides = new Map<string, string>();
    if (pack.colorScheme === "light" || pack.colorScheme === "dark") {
      nextOverrides.set("color-scheme", pack.colorScheme);
    }
    if (pack.radius !== undefined) {
      nextOverrides.set("--radius", pack.radius);
    }

    // Pure Neutral (`DEFAULT_PACK`) is mirrored 1:1 in `styles/globals.css`, so it
    // needs zero inline style overrides on `<html>`. All other packs apply their
    // fully resolved semantic + internal derived tokens deterministically.
    if (pack.id !== DEFAULT_PACK.id) {
      const resolved = resolveThemeTokens(pack, resolvedTheme);
      for (const [key, value] of Object.entries(resolved.tokens)) {
        nextOverrides.set(`--${key}`, value);
      }
      for (const [key, value] of Object.entries(resolved.internal)) {
        nextOverrides.set(`--${key}`, value);
      }
    }

    for (const [propName, value] of nextOverrides) {
      rootElement.style.setProperty(propName, value);
      appliedCustomProps.add(propName);
    }
  };

  const buildSnapshot = (): ThemeSnapshot => {
    const effectiveTheme = transient?.theme ?? persisted.theme;
    const effectiveCustomPacks =
      transient?.customPacks ?? persisted.customPacks;
    const effectiveCodeThemeId =
      transient?.codeThemeId ?? persisted.codeThemeId;

    const fallbackPack =
      transient?.activePackId === undefined
        ? (findPackById(persisted.activePack.id, effectiveCustomPacks) ??
          persisted.activePack)
        : (findPackById(transient.activePackId, effectiveCustomPacks) ??
          DEFAULT_PACK);
    const effectivePack = transient?.previewPack ?? fallbackPack;

    return {
      theme: effectiveTheme,
      resolvedTheme: resolveEffectiveTheme(
        effectiveTheme,
        effectivePack,
        readSystemPrefersDark()
      ),
      activePackId: effectivePack.id,
      activePack: effectivePack,
      builtinPacks: BUILTIN_THEME_PACKS,
      customPacks: effectiveCustomPacks,
      codeThemeId: effectiveCodeThemeId,
      codeThemes: CODE_THEME_PAIRS,
      hasTransientOverride: !isTransientEmpty(transient),
    };
  };

  let snapshot: ThemeSnapshot = buildSnapshot();
  applyToDocument(
    snapshot.resolvedTheme,
    snapshot.activePack,
    snapshot.codeThemeId
  );
  void syncDesktop(
    resolveDesktopThemeSource(persisted.theme, persisted.activePack)
  );

  if (matchMedia !== null) {
    const media = matchMedia("(prefers-color-scheme: dark)");
    media.addEventListener("change", () => {
      const activeSnap = buildSnapshot();
      const colorScheme = activeSnap.activePack.colorScheme ?? "light dark";
      if (
        activeSnap.theme === "system" &&
        colorScheme === "light dark" &&
        activeSnap.resolvedTheme !== snapshot.resolvedTheme
      ) {
        snapshot = activeSnap;
        applyToDocument(
          snapshot.resolvedTheme,
          snapshot.activePack,
          snapshot.codeThemeId
        );
        for (const listener of listeners) {
          listener();
        }
      }
    });
  }

  const commit = (syncDesktopSource: boolean): void => {
    suppressTransitionsForSwitch();
    snapshot = buildSnapshot();
    applyToDocument(
      snapshot.resolvedTheme,
      snapshot.activePack,
      snapshot.codeThemeId
    );
    if (
      globalThis.window !== undefined &&
      typeof globalThis.window.getComputedStyle === "function" &&
      rootElement instanceof globalThis.HTMLElement
    ) {
      // Force one style flush while `data-theme-switching="true"` is active so existing CSS transitions abort cleanly.
      globalThis.window
        .getComputedStyle(rootElement)
        .getPropertyValue("opacity");
    }
    if (syncDesktopSource) {
      void syncDesktop(
        resolveDesktopThemeSource(persisted.theme, persisted.activePack)
      );
    }
    for (const listener of listeners) {
      listener();
    }
  };

  const reloadFromStorage = (): void => {
    persisted = readPersistedState();
    commit(false);
  };

  if (storageWindow !== null) {
    storageWindow.addEventListener("storage", (event) => {
      if (event.key === null || THEME_STORAGE_KEYS.has(event.key)) {
        reloadFromStorage();
      }
    });
  }

  return {
    /**
     * Configures optional host shell hooks (such as Electron native theme sync)
     * and synchronizes the active document and desktop theme source immediately.
     */
    initialize: (options: ThemeInitializeOptions = {}): void => {
      if (options.syncDesktopThemeSource !== undefined) {
        syncDesktop = options.syncDesktopThemeSource;
      }
      applyToDocument(
        snapshot.resolvedTheme,
        snapshot.activePack,
        snapshot.codeThemeId
      );
      void syncDesktop(
        resolveDesktopThemeSource(persisted.theme, persisted.activePack)
      );
    },
    getSnapshot: (): ThemeSnapshot => snapshot,
    subscribe: (listener: () => void): (() => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    setTheme: (nextTheme: ThemePreference): void => {
      persisted = { ...persisted, theme: nextTheme };
      if (transient?.theme !== undefined) {
        delete transient.theme;
        if (isTransientEmpty(transient)) {
          transient = null;
        }
      }
      writeStorageValue(storage, THEME_STORAGE_KEY, nextTheme);
      commit(true);
    },
    setSystemDarkOverride: (shouldUseDark: boolean | null): void => {
      if (systemDarkOverride === shouldUseDark) {
        return;
      }
      systemDarkOverride = shouldUseDark;
      if (buildSnapshot().resolvedTheme === snapshot.resolvedTheme) {
        return;
      }
      commit(false);
    },
    setActivePack: (packId: string): void => {
      const target = findPackById(packId, persisted.customPacks);
      if (target === undefined) {
        return;
      }
      persisted = { ...persisted, activePack: target };
      if (transient !== null) {
        delete transient.activePackId;
        delete transient.previewPack;
        if (isTransientEmpty(transient)) {
          transient = null;
        }
      }
      writeStorageValue(storage, ACTIVE_PACK_STORAGE_KEY, target.id);
      commit(true);
    },
    setCodeTheme: (nextCodeThemeId: string): void => {
      const normalized = normalizeCodeThemeId(nextCodeThemeId);
      persisted = { ...persisted, codeThemeId: normalized };
      if (transient?.codeThemeId !== undefined) {
        delete transient.codeThemeId;
        if (isTransientEmpty(transient)) {
          transient = null;
        }
      }
      writeStorageValue(storage, CODE_THEME_STORAGE_KEY, normalized);
      commit(false);
    },
    importCustomPack: (jsonText: string): ThemePackParseResult => {
      const parsed = parseThemePack(jsonText);
      if (!parsed.ok) {
        return parsed;
      }
      const nextList = [
        ...persisted.customPacks.filter((pack) => pack.id !== parsed.pack.id),
        parsed.pack,
      ];
      const updatesActive = persisted.activePack.id === parsed.pack.id;
      persisted = {
        ...persisted,
        customPacks: nextList,
        activePack: updatesActive ? parsed.pack : persisted.activePack,
      };
      writeStorageValue(
        storage,
        CUSTOM_PACKS_STORAGE_KEY,
        JSON.stringify(persisted.customPacks)
      );
      commit(updatesActive);
      return parsed;
    },
    removeCustomPack: (packId: string): boolean => {
      if (!persisted.customPacks.some((pack) => pack.id === packId)) {
        return false;
      }
      const nextCustomPacks = persisted.customPacks.filter(
        (pack) => pack.id !== packId
      );
      const resetActive = persisted.activePack.id === packId;
      persisted = {
        ...persisted,
        customPacks: nextCustomPacks,
        activePack: resetActive ? DEFAULT_PACK : persisted.activePack,
      };
      writeStorageValue(
        storage,
        CUSTOM_PACKS_STORAGE_KEY,
        JSON.stringify(persisted.customPacks)
      );
      if (resetActive) {
        writeStorageValue(storage, ACTIVE_PACK_STORAGE_KEY, DEFAULT_PACK.id);
      }
      commit(resetActive);
      return true;
    },
    exportPackJson: (packId?: string): string => {
      const target =
        packId === undefined
          ? snapshot.activePack
          : (findPackById(packId, snapshot.customPacks) ?? snapshot.activePack);
      return JSON.stringify(target, null, 2);
    },
    resetToDefault: (): void => {
      persisted = { ...persisted, activePack: DEFAULT_PACK };
      if (transient !== null) {
        delete transient.activePackId;
        delete transient.previewPack;
        if (isTransientEmpty(transient)) {
          transient = null;
        }
      }
      writeStorageValue(storage, ACTIVE_PACK_STORAGE_KEY, DEFAULT_PACK.id);
      commit(true);
    },
    /**
     * Applies an in-memory transient override without writing `localStorage`
     * or calling Electron desktop bridges. Used for customizer live drafts and
     * embedded iframe `postMessage` synchronization.
     */
    applyTransientThemeState: (patch: TransientThemePatch): void => {
      const next: ResolvedTransientState =
        transient === null ? {} : { ...transient };
      if (patch.theme !== undefined && isThemePreference(patch.theme)) {
        next.theme = patch.theme;
      }
      if (patch.customPacks !== undefined) {
        next.customPacks = validateCustomPackList(patch.customPacks);
      }
      if (patch.activePackId !== undefined) {
        next.activePackId = patch.activePackId;
      }
      if (patch.previewPack === null) {
        delete next.previewPack;
      } else if (patch.previewPack !== undefined) {
        const checked = parseThemePack(patch.previewPack);
        if (checked.ok) {
          next.previewPack = checked.pack;
        }
      }
      if (patch.codeThemeId !== undefined) {
        next.codeThemeId = normalizeCodeThemeId(patch.codeThemeId);
      }
      transient = isTransientEmpty(next) ? null : next;
      commit(false);
    },
    /** Clears all transient overrides and restores the persisted baseline with zero stale DOM tokens. */
    clearTransientThemeState: (): void => {
      if (transient === null) {
        return;
      }
      transient = null;
      commit(false);
    },
    /** Reloads persisted keys from storage (e.g., cross-tab `storage` event) without writing back. */
    reloadFromStorage,
  };
};

export const themeStore = createThemeStore();
