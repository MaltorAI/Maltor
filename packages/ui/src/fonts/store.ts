import { loadFontPreset } from "./loader";
import {
  DEFAULT_CODE_FONT_SIZE,
  DEFAULT_CODE_LIGATURES,
  DEFAULT_MONO_PRESET_ID,
  DEFAULT_PROSE_FONT_SIZE,
  DEFAULT_SANS_PRESET_ID,
  normalizeFontPreferences,
  requiresLazyFontLoad,
  resolveCodeFontSize,
  resolveMonoPresetId,
  resolveProseFontSize,
  resolveSansPresetId,
} from "./presets";
import type {
  FontEnvironment,
  FontLoadStatus,
  FontPreferences,
  FontPreferencesSyncAdapter,
  FontRootElementLike,
  FontStorageEventLike,
  FontStorageEventTargetLike,
  FontStorageLike,
  FontStoreSnapshot,
  OfficialFontPresetId,
  ResolvedFontPreferences,
} from "./types";

export const FONT_PREFERENCES_STORAGE_KEY = "maltor.fontPreferences.v1";

const getDefaultStorage = (): FontStorageLike | null => {
  if (globalThis.localStorage === undefined) {
    return null;
  }
  return globalThis.localStorage;
};

const getDefaultStorageEvents = (): FontStorageEventTargetLike | null => {
  if (
    globalThis.window === undefined ||
    typeof globalThis.window.addEventListener !== "function"
  ) {
    return null;
  }
  return {
    addEventListener: (type, listener) => {
      globalThis.window.addEventListener(type, listener);
    },
    removeEventListener: (type, listener) => {
      globalThis.window.removeEventListener(type, listener);
    },
  };
};

const getDefaultRootElement = (): FontRootElementLike | null => {
  if (globalThis.document === undefined) {
    return null;
  }
  return globalThis.document.documentElement;
};

const parseStoredPreferences = (
  raw: string | null
): ResolvedFontPreferences => {
  if (raw === null) {
    return normalizeFontPreferences(null);
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    return normalizeFontPreferences(parsed);
  } catch {
    return normalizeFontPreferences(null);
  }
};

const readStoredPreferences = (
  storage: FontStorageLike | null
): ResolvedFontPreferences => {
  if (storage === null) {
    return normalizeFontPreferences(null);
  }
  try {
    return parseStoredPreferences(
      storage.getItem(FONT_PREFERENCES_STORAGE_KEY)
    );
  } catch {
    return normalizeFontPreferences(null);
  }
};

const writeStoredPreferences = (
  storage: FontStorageLike | null,
  preferences: ResolvedFontPreferences
): void => {
  if (storage === null) {
    return;
  }
  try {
    storage.setItem(FONT_PREFERENCES_STORAGE_KEY, JSON.stringify(preferences));
  } catch {
    // Ignore storage quota or private-mode errors.
  }
};

const applyAttributesToDocument = (
  rootElement: FontRootElementLike | null,
  preferences: ResolvedFontPreferences
): void => {
  if (rootElement === null) {
    return;
  }
  rootElement.dataset.fontSans = preferences.sansPresetId;
  rootElement.dataset.fontMono = preferences.monoPresetId;
  rootElement.dataset.codeLigatures = preferences.codeLigatures ? "on" : "off";
  rootElement.dataset.proseSize = String(preferences.proseFontSize);
  rootElement.dataset.codeSize = String(preferences.codeFontSize);
};

const invokeSyncAdapter = async (
  adapter: FontPreferencesSyncAdapter | null,
  preferences: FontPreferences
): Promise<void> => {
  if (adapter?.save === undefined) {
    return;
  }
  try {
    await adapter.save({ ...preferences });
  } catch {
    // Ignore host sync failures so local typography controls stay responsive.
  }
};

/** Creates an isolated font preferences store managing preset selection, DOM attributes, and on-demand loading. */
export const createFontStore = (environment: FontEnvironment = {}) => {
  const storage =
    environment.storage === undefined
      ? getDefaultStorage()
      : environment.storage;
  const storageEvents =
    environment.storageEvents === undefined
      ? getDefaultStorageEvents()
      : environment.storageEvents;
  const rootElement =
    environment.rootElement === undefined
      ? getDefaultRootElement()
      : environment.rootElement;
  const loadPreset = environment.loadPreset ?? loadFontPreset;
  let syncAdapter: FontPreferencesSyncAdapter | null =
    environment.syncAdapter ?? null;
  let storageListenerAttached = false;

  const listeners = new Set<() => void>();
  const loadedPresets = new Set<OfficialFontPresetId>();
  const inFlightLoads = new Map<OfficialFontPresetId, Promise<void>>();

  let preferences: ResolvedFontPreferences = readStoredPreferences(storage);
  let sansStatus: FontLoadStatus = requiresLazyFontLoad(
    preferences.sansPresetId
  )
    ? "loading"
    : "ready";
  let monoStatus: FontLoadStatus = requiresLazyFontLoad(
    preferences.monoPresetId
  )
    ? "loading"
    : "ready";

  // Monotonic per-channel tokens prevent stale async resolutions from overwriting newer selections.
  let sansLoadToken = 0;
  let monoLoadToken = 0;

  const buildSnapshot = (): FontStoreSnapshot => ({
    preferences: { ...preferences },
    sansStatus,
    monoStatus,
  });

  let snapshot: FontStoreSnapshot = buildSnapshot();

  const emitSnapshot = (): void => {
    snapshot = buildSnapshot();
    for (const listener of listeners) {
      listener();
    }
  };

  const getOrStartLoad = async (
    presetId: OfficialFontPresetId
  ): Promise<void> => {
    const existing = inFlightLoads.get(presetId);
    if (existing !== undefined) {
      await existing;
      return;
    }

    const tracked = (async (): Promise<void> => {
      try {
        await loadPreset(presetId);
        loadedPresets.add(presetId);
      } finally {
        inFlightLoads.delete(presetId);
      }
    })();

    inFlightLoads.set(presetId, tracked);
    await tracked;
  };

  const settleChannelLoad = async (
    channel: "sans" | "mono",
    presetId: OfficialFontPresetId,
    token: number,
    loadPromise: Promise<void>
  ): Promise<void> => {
    try {
      await loadPromise;
      const isCurrent =
        channel === "sans"
          ? token === sansLoadToken && preferences.sansPresetId === presetId
          : token === monoLoadToken && preferences.monoPresetId === presetId;
      if (!isCurrent) {
        return;
      }
      if (channel === "sans") {
        sansStatus = "ready";
      } else {
        monoStatus = "ready";
      }
      emitSnapshot();
    } catch {
      const isCurrent =
        channel === "sans"
          ? token === sansLoadToken && preferences.sansPresetId === presetId
          : token === monoLoadToken && preferences.monoPresetId === presetId;
      if (!isCurrent) {
        return;
      }
      if (channel === "sans") {
        sansStatus = "error";
      } else {
        monoStatus = "error";
      }
      emitSnapshot();
    }
  };

  const ensureChannelLoaded = (
    channel: "sans" | "mono",
    presetId: OfficialFontPresetId
  ): void => {
    const nextToken =
      channel === "sans" ? (sansLoadToken += 1) : (monoLoadToken += 1);

    if (!requiresLazyFontLoad(presetId) || loadedPresets.has(presetId)) {
      if (channel === "sans") {
        sansStatus = "ready";
      } else {
        monoStatus = "ready";
      }
      return;
    }

    if (channel === "sans") {
      sansStatus = "loading";
    } else {
      monoStatus = "loading";
    }

    const loadPromise = getOrStartLoad(presetId);
    void settleChannelLoad(channel, presetId, nextToken, loadPromise);
  };

  // Non-persisting update path for cross-tab storage events and iframe preview sync
  // so stale tabs or preview frames never overwrite another tab's saved preferences.
  const applyExternalPreferences = (
    nextPreferences: ResolvedFontPreferences
  ): void => {
    const sansChanged =
      nextPreferences.sansPresetId !== preferences.sansPresetId;
    const monoChanged =
      nextPreferences.monoPresetId !== preferences.monoPresetId;
    const ligaturesChanged =
      nextPreferences.codeLigatures !== preferences.codeLigatures;
    const proseSizeChanged =
      nextPreferences.proseFontSize !== preferences.proseFontSize;
    const codeSizeChanged =
      nextPreferences.codeFontSize !== preferences.codeFontSize;

    preferences = nextPreferences;
    applyAttributesToDocument(rootElement, preferences);
    if (sansChanged) {
      ensureChannelLoaded("sans", preferences.sansPresetId);
    }
    if (monoChanged) {
      ensureChannelLoaded("mono", preferences.monoPresetId);
    }
    if (
      sansChanged ||
      monoChanged ||
      ligaturesChanged ||
      proseSizeChanged ||
      codeSizeChanged
    ) {
      emitSnapshot();
    }
  };

  const handleStorageEvent = (event: FontStorageEventLike): void => {
    if (event.key !== FONT_PREFERENCES_STORAGE_KEY && event.key !== null) {
      return;
    }
    const nextPreferences =
      event.key === FONT_PREFERENCES_STORAGE_KEY && event.newValue !== undefined
        ? parseStoredPreferences(event.newValue)
        : readStoredPreferences(storage);
    applyExternalPreferences(nextPreferences);
  };

  const commitMutation = (
    nextPreferences: ResolvedFontPreferences,
    reloadSans: boolean,
    reloadMono: boolean
  ): void => {
    preferences = nextPreferences;
    writeStoredPreferences(storage, preferences);
    applyAttributesToDocument(rootElement, preferences);
    if (reloadSans) {
      ensureChannelLoaded("sans", preferences.sansPresetId);
    }
    if (reloadMono) {
      ensureChannelLoaded("mono", preferences.monoPresetId);
    }
    emitSnapshot();
    void invokeSyncAdapter(syncAdapter, preferences);
  };

  return {
    /** Synchronously applies DOM font attributes, listens for cross-tab storage updates, and triggers non-blocking loads for active non-default presets. */
    initialize: (): void => {
      if (storageEvents !== null && !storageListenerAttached) {
        storageEvents.addEventListener("storage", handleStorageEvent);
        storageListenerAttached = true;
      }
      applyAttributesToDocument(rootElement, preferences);
      ensureChannelLoaded("sans", preferences.sansPresetId);
      ensureChannelLoaded("mono", preferences.monoPresetId);
      emitSnapshot();
    },
    /** Applies font preferences to in-memory state, DOM attributes, and lazy loader without persisting to localStorage or invoking syncAdapter. */
    applyTransientPreferences: (next: FontPreferences): void => {
      applyExternalPreferences(normalizeFontPreferences(next));
    },
    getSnapshot: (): FontStoreSnapshot => snapshot,
    subscribe: (listener: () => void): (() => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    setSyncAdapter: (adapter: FontPreferencesSyncAdapter | null): void => {
      syncAdapter = adapter;
    },
    setSansPreset: (presetId: string): void => {
      const nextSans = resolveSansPresetId(presetId);
      commitMutation(
        {
          ...preferences,
          sansPresetId: nextSans,
        },
        true,
        false
      );
    },
    setMonoPreset: (presetId: string): void => {
      const nextMono = resolveMonoPresetId(presetId);
      commitMutation(
        {
          ...preferences,
          monoPresetId: nextMono,
        },
        false,
        true
      );
    },
    setCodeLigatures: (enabled: boolean): void => {
      commitMutation(
        {
          ...preferences,
          codeLigatures: enabled,
        },
        false,
        false
      );
    },
    setProseFontSize: (size: number): void => {
      commitMutation(
        {
          ...preferences,
          proseFontSize: resolveProseFontSize(size),
        },
        false,
        false
      );
    },
    setCodeFontSize: (size: number): void => {
      commitMutation(
        {
          ...preferences,
          codeFontSize: resolveCodeFontSize(size),
        },
        false,
        false
      );
    },
    resetFonts: (): void => {
      commitMutation(
        {
          sansPresetId: DEFAULT_SANS_PRESET_ID,
          monoPresetId: DEFAULT_MONO_PRESET_ID,
          codeLigatures: DEFAULT_CODE_LIGATURES,
          proseFontSize: DEFAULT_PROSE_FONT_SIZE,
          codeFontSize: DEFAULT_CODE_FONT_SIZE,
        },
        true,
        true
      );
    },
  };
};

export const fontStore = createFontStore();
