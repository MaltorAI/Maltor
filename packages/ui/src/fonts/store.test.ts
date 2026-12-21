import { describe, expect, it, vi } from "vitest";

import { createFontLoader } from "./loader";
import {
  DEFAULT_CODE_LIGATURES,
  DEFAULT_MONO_PRESET_ID,
  DEFAULT_SANS_PRESET_ID,
  normalizeFontPreferences,
  OFFICIAL_FONT_PAIRS,
  OFFICIAL_MONO_PRESETS,
  OFFICIAL_SANS_PRESETS,
  resolveActiveFontPairId,
  resolveMonoPresetId,
  resolveSansPresetId,
} from "./presets";
import { createFontStore, FONT_PREFERENCES_STORAGE_KEY } from "./store";
import type {
  FontPreferences,
  FontPreferencesSyncAdapter,
  FontRootElementLike,
  FontStorageEventLike,
  FontStorageListener,
  OfficialFontPresetId,
} from "./types";

const createMemoryStorage = (initial?: Record<string, string>) => {
  const data = new Map<string, string>(
    initial === undefined ? [] : Object.entries(initial)
  );
  const setItem = vi.fn<(key: string, value: string) => void>((key, value) => {
    data.set(key, value);
  });
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem,
    data,
  };
};

const createFakeStorageEvents = () => {
  const listeners = new Set<FontStorageListener>();
  const addEventListener = vi.fn<
    (type: "storage", listener: FontStorageListener) => void
  >((_type, listener) => {
    listeners.add(listener);
  });
  const removeEventListener = vi.fn<
    (type: "storage", listener: FontStorageListener) => void
  >((_type, listener) => {
    listeners.delete(listener);
  });
  return {
    target: {
      addEventListener,
      removeEventListener,
    },
    addEventListener,
    removeEventListener,
    dispatch: (event: FontStorageEventLike) => {
      for (const listener of listeners) {
        listener(event);
      }
    },
  };
};

const createFakeEnvironment = (options?: {
  initialStorage?: Record<string, string>;
  loadPreset?: (presetId: OfficialFontPresetId) => Promise<void>;
  syncAdapter?: FontPreferencesSyncAdapter | null;
}) => {
  const dataset: FontRootElementLike["dataset"] = {};
  const storage = createMemoryStorage(options?.initialStorage);
  const storageEvents = createFakeStorageEvents();
  const loadPreset = vi.fn<(presetId: OfficialFontPresetId) => Promise<void>>(
    options?.loadPreset ??
      (async () => {
        // Default immediate resolution stub for node unit tests.
      })
  );

  const env = {
    storage,
    storageEvents: storageEvents.target,
    rootElement: { dataset },
    loadPreset,
    syncAdapter: options?.syncAdapter,
  };

  return {
    env,
    dataset,
    storage,
    storageEvents,
    loadPreset,
  };
};

const flushMicrotasks = async (): Promise<void> => {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
};

describe("Font presets catalog and normalization", () => {
  it("exposes strictly the 4 official pairs, 4 sans presets, and 4 mono presets", () => {
    expect({
      pairs: OFFICIAL_FONT_PAIRS.map((pair) => pair.id),
      sans: OFFICIAL_SANS_PRESETS.map((preset) => preset.id),
      mono: OFFICIAL_MONO_PRESETS.map((preset) => preset.id),
      defaults: {
        sans: DEFAULT_SANS_PRESET_ID,
        mono: DEFAULT_MONO_PRESET_ID,
        ligatures: DEFAULT_CODE_LIGATURES,
      },
    }).toStrictEqual({
      pairs: ["inter", "geist", "ibm-plex", "system"],
      sans: ["inter", "geist", "ibm-plex-sans", "system"],
      mono: ["jetbrains-mono", "geist-mono", "ibm-plex-mono", "system"],
      defaults: {
        sans: "inter",
        mono: "jetbrains-mono",
        ligatures: false,
      },
    });
  });

  it("falls back unknown preset IDs silently while preserving valid sibling fields and future local fallback descriptors", () => {
    expect({
      unknownSans: resolveSansPresetId("unknown-sans"),
      unknownMono: resolveMonoPresetId("unknown-mono"),
      futureLocalSans: resolveSansPresetId({
        kind: "local",
        family: "SF Pro",
        fallbackPresetId: "geist",
      }),
      futureLocalMono: resolveMonoPresetId({
        kind: "local",
        family: "Fira Code",
        fallbackPresetId: "ibm-plex-mono",
      }),
      futureInvalidFallback: resolveSansPresetId({
        kind: "local",
        family: "SF Pro",
        fallbackPresetId: "non-existent",
      }),
      normalized: normalizeFontPreferences({
        sansPresetId: "not-a-preset",
        monoPresetId: "geist-mono",
        codeLigatures: true,
      }),
    }).toStrictEqual({
      unknownSans: "inter",
      unknownMono: "jetbrains-mono",
      futureLocalSans: "geist",
      futureLocalMono: "ibm-plex-mono",
      futureInvalidFallback: "inter",
      normalized: {
        sansPresetId: "inter",
        monoPresetId: "geist-mono",
        codeLigatures: true,
      },
    });
  });

  it("resolves activePairId for aligned pairs and returns null for mixed presets", () => {
    expect({
      inter: resolveActiveFontPairId("inter", "jetbrains-mono"),
      geist: resolveActiveFontPairId("geist", "geist-mono"),
      ibmPlex: resolveActiveFontPairId("ibm-plex-sans", "ibm-plex-mono"),
      system: resolveActiveFontPairId("system", "system"),
      mixed: resolveActiveFontPairId("geist", "jetbrains-mono"),
    }).toStrictEqual({
      inter: "inter",
      geist: "geist",
      ibmPlex: "ibm-plex",
      system: "system",
      mixed: null,
    });
  });
});

describe("Font store lifecycle, independence, persistence, and lazy loading", () => {
  it("defaults to inter + jetbrains-mono with ligatures off and ready status without invoking lazy loader", () => {
    const { env, dataset, loadPreset } = createFakeEnvironment();
    const store = createFontStore(env);
    store.initialize();

    expect(store.getSnapshot()).toStrictEqual({
      preferences: {
        sansPresetId: "inter",
        monoPresetId: "jetbrains-mono",
        codeLigatures: false,
      },
      activePairId: "inter",
      sansStatus: "ready",
      monoStatus: "ready",
    });
    expect(dataset).toStrictEqual({
      fontSans: "inter",
      fontMono: "jetbrains-mono",
      codeLigatures: "off",
    });
    expect(loadPreset).not.toHaveBeenCalled();
  });

  it.each([
    {
      pairId: "inter" as const,
      sans: "inter",
      mono: "jetbrains-mono",
      expectedLoads: [],
    },
    {
      pairId: "geist" as const,
      sans: "geist",
      mono: "geist-mono",
      expectedLoads: ["geist", "geist-mono"],
    },
    {
      pairId: "ibm-plex" as const,
      sans: "ibm-plex-sans",
      mono: "ibm-plex-mono",
      expectedLoads: ["ibm-plex-sans", "ibm-plex-mono"],
    },
    {
      pairId: "system" as const,
      sans: "system",
      mono: "system",
      expectedLoads: [],
    },
  ])(
    "switches to pair $pairId, updates DOM attributes, and triggers only required lazy loads",
    async ({ pairId, sans, mono, expectedLoads }) => {
      const { env, dataset, loadPreset } = createFakeEnvironment();
      const store = createFontStore(env);
      store.initialize();

      store.setFontPair(pairId);
      await flushMicrotasks();

      expect(store.getSnapshot()).toStrictEqual({
        preferences: {
          sansPresetId: sans,
          monoPresetId: mono,
          codeLigatures: false,
        },
        activePairId: pairId,
        sansStatus: "ready",
        monoStatus: "ready",
      });
      expect(dataset).toStrictEqual({
        fontSans: sans,
        fontMono: mono,
        codeLigatures: "off",
      });
      expect(loadPreset.mock.calls.map(([id]) => id)).toStrictEqual(
        expectedLoads
      );
    }
  );

  it("keeps sans and mono presets strictly independent and updates activePairId when mixed or re-aligned", () => {
    const { env, dataset } = createFakeEnvironment();
    const store = createFontStore(env);
    store.initialize();

    store.setSansPreset("geist");
    expect({
      preferences: store.getSnapshot().preferences,
      activePairId: store.getSnapshot().activePairId,
      fontSans: dataset.fontSans,
      fontMono: dataset.fontMono,
    }).toStrictEqual({
      preferences: {
        sansPresetId: "geist",
        monoPresetId: "jetbrains-mono",
        codeLigatures: false,
      },
      activePairId: null,
      fontSans: "geist",
      fontMono: "jetbrains-mono",
    });

    store.setMonoPreset("geist-mono");
    expect({
      preferences: store.getSnapshot().preferences,
      activePairId: store.getSnapshot().activePairId,
      fontSans: dataset.fontSans,
      fontMono: dataset.fontMono,
    }).toStrictEqual({
      preferences: {
        sansPresetId: "geist",
        monoPresetId: "geist-mono",
        codeLigatures: false,
      },
      activePairId: "geist",
      fontSans: "geist",
      fontMono: "geist-mono",
    });

    store.setMonoPreset("ibm-plex-mono");
    expect({
      sansPresetId: store.getSnapshot().preferences.sansPresetId,
      monoPresetId: store.getSnapshot().preferences.monoPresetId,
      activePairId: store.getSnapshot().activePairId,
    }).toStrictEqual({
      sansPresetId: "geist",
      monoPresetId: "ibm-plex-mono",
      activePairId: null,
    });
  });

  it("silently falls back unknown saved or passed preset IDs while preserving the other valid field and codeLigatures", () => {
    const { env } = createFakeEnvironment({
      initialStorage: {
        [FONT_PREFERENCES_STORAGE_KEY]: JSON.stringify({
          sansPresetId: "open-mono-invalid",
          monoPresetId: "ibm-plex-mono",
          codeLigatures: true,
        }),
      },
    });
    const store = createFontStore(env);
    store.initialize();

    expect(store.getSnapshot().preferences).toStrictEqual({
      sansPresetId: "inter",
      monoPresetId: "ibm-plex-mono",
      codeLigatures: true,
    });

    store.setMonoPreset("non-existent-mono");
    expect({
      preferences: store.getSnapshot().preferences,
      activePairId: store.getSnapshot().activePairId,
    }).toStrictEqual({
      preferences: {
        sansPresetId: "inter",
        monoPresetId: "jetbrains-mono",
        codeLigatures: true,
      },
      activePairId: "inter",
    });
  });

  it("handles corrupted localStorage JSON safely without throwing", () => {
    const { env, dataset } = createFakeEnvironment({
      initialStorage: {
        [FONT_PREFERENCES_STORAGE_KEY]: "{broken-json",
      },
    });

    const store = createFontStore(env);
    expect(() => {
      store.initialize();
    }).not.toThrow();
    expect({
      preferences: store.getSnapshot().preferences,
      dataset,
    }).toStrictEqual({
      preferences: {
        sansPresetId: "inter",
        monoPresetId: "jetbrains-mono",
        codeLigatures: false,
      },
      dataset: {
        fontSans: "inter",
        fontMono: "jetbrains-mono",
        codeLigatures: "off",
      },
    });
  });

  it("persists changes, toggles code ligatures, resets to defaults, and invokes sync adapter on mutations", () => {
    const savedPayloads: FontPreferences[] = [];
    const syncAdapter: FontPreferencesSyncAdapter = {
      save: vi.fn<(prefs: FontPreferences) => void>((prefs) => {
        savedPayloads.push(prefs);
      }),
    };
    const { env, dataset, storage } = createFakeEnvironment();
    const store = createFontStore(env);
    store.setSyncAdapter(syncAdapter);
    store.initialize();

    const syncCountAfterInit = savedPayloads.length;
    store.setFontPair("ibm-plex");
    store.setCodeLigatures(true);
    const ligatureAttrAfterEnable = dataset.codeLigatures;

    const reloaded = createFontStore({
      storage,
      rootElement: env.rootElement,
      loadPreset: env.loadPreset,
    });
    const reloadedPreferences = reloaded.getSnapshot().preferences;

    store.resetFonts();

    expect({
      syncCountAfterInit,
      ligatureAttrAfterEnable,
      reloadedPreferences,
      snapshotAfterReset: store.getSnapshot(),
      datasetAfterReset: dataset,
      savedPayloads,
    }).toStrictEqual({
      syncCountAfterInit: 0,
      ligatureAttrAfterEnable: "on",
      reloadedPreferences: {
        sansPresetId: "ibm-plex-sans",
        monoPresetId: "ibm-plex-mono",
        codeLigatures: true,
      },
      snapshotAfterReset: {
        preferences: {
          sansPresetId: "inter",
          monoPresetId: "jetbrains-mono",
          codeLigatures: false,
        },
        activePairId: "inter",
        sansStatus: "ready",
        monoStatus: "ready",
      },
      datasetAfterReset: {
        fontSans: "inter",
        fontMono: "jetbrains-mono",
        codeLigatures: "off",
      },
      savedPayloads: [
        {
          sansPresetId: "ibm-plex-sans",
          monoPresetId: "ibm-plex-mono",
          codeLigatures: false,
        },
        {
          sansPresetId: "ibm-plex-sans",
          monoPresetId: "ibm-plex-mono",
          codeLigatures: true,
        },
        {
          sansPresetId: "inter",
          monoPresetId: "jetbrains-mono",
          codeLigatures: false,
        },
      ],
    });
  });

  it("deduplicates lazy loads per preset while in flight and after resolution", async () => {
    const geistDeferred = Promise.withResolvers<undefined>();
    const { env, loadPreset } = createFakeEnvironment({
      loadPreset: async (presetId) => {
        if (presetId === "geist") {
          await geistDeferred.promise;
        }
      },
    });
    const store = createFontStore(env);
    store.initialize();

    store.setSansPreset("geist");
    const statusWhileLoading = store.getSnapshot().sansStatus;

    // Switching away and back while still in flight deduplicates the load call.
    store.setSansPreset("system");
    const statusOnSystem = store.getSnapshot().sansStatus;
    store.setSansPreset("geist");

    geistDeferred.resolve(undefined);
    await flushMicrotasks();
    const statusAfterResolve = store.getSnapshot().sansStatus;

    // Re-selecting an already-loaded preset reuses cached state without re-invoking loadPreset.
    store.setSansPreset("inter");
    store.setSansPreset("geist");

    expect({
      statusWhileLoading,
      statusOnSystem,
      statusAfterResolve,
      statusOnReselect: store.getSnapshot().sansStatus,
    }).toStrictEqual({
      statusWhileLoading: "loading",
      statusOnSystem: "ready",
      statusAfterResolve: "ready",
      statusOnReselect: "ready",
    });
    expect(loadPreset).toHaveBeenCalledOnce();
  });

  it("surfaces error status when a lazy preset fails to load and notifies subscribers", async () => {
    const ibmMonoDeferred = Promise.withResolvers<undefined>();
    const { env } = createFakeEnvironment({
      loadPreset: async (presetId) => {
        if (presetId === "ibm-plex-mono") {
          await ibmMonoDeferred.promise;
        }
      },
    });
    const store = createFontStore(env);
    const listener = vi.fn<() => void>();
    const unsubscribe = store.subscribe(listener);
    store.initialize();

    store.setMonoPreset("ibm-plex-mono");
    const statusWhileLoading = store.getSnapshot().monoStatus;

    ibmMonoDeferred.reject(new Error("chunk failed"));
    await flushMicrotasks();

    expect({
      statusWhileLoading,
      statusAfterReject: store.getSnapshot().monoStatus,
    }).toStrictEqual({
      statusWhileLoading: "loading",
      statusAfterReject: "error",
    });
    expect(listener).toHaveBeenCalledWith();
    unsubscribe();
  });

  it("createFontLoader resolves default/system presets immediately and deduplicates non-default imports", async () => {
    const geistImporter = vi.fn<() => Promise<void>>(async () => {
      // Simulated CSS chunk import.
    });
    const geistMonoImporter = vi.fn<() => Promise<void>>(async () => {
      // Simulated CSS chunk import.
    });
    const ibmSansImporter = vi.fn<() => Promise<void>>(async () => {
      // Simulated CSS chunk import.
    });
    const ibmMonoImporter = vi.fn<() => Promise<void>>(async () => {
      // Simulated CSS chunk import.
    });

    const loader = createFontLoader({
      geist: geistImporter,
      "geist-mono": geistMonoImporter,
      "ibm-plex-sans": ibmSansImporter,
      "ibm-plex-mono": ibmMonoImporter,
    });

    await loader("inter");
    await loader("jetbrains-mono");
    await loader("system");
    const callsAfterBuiltin = {
      geist: geistImporter.mock.calls.length,
      geistMono: geistMonoImporter.mock.calls.length,
      ibmSans: ibmSansImporter.mock.calls.length,
      ibmMono: ibmMonoImporter.mock.calls.length,
    };

    await Promise.all([loader("geist"), loader("geist")]);
    await loader("geist");
    await loader("geist-mono");
    await loader("ibm-plex-sans");
    await loader("ibm-plex-mono");

    expect({
      callsAfterBuiltin,
      callsAfterLazy: {
        geist: geistImporter.mock.calls.length,
        geistMono: geistMonoImporter.mock.calls.length,
        ibmSans: ibmSansImporter.mock.calls.length,
        ibmMono: ibmMonoImporter.mock.calls.length,
      },
    }).toStrictEqual({
      callsAfterBuiltin: {
        geist: 0,
        geistMono: 0,
        ibmSans: 0,
        ibmMono: 0,
      },
      callsAfterLazy: {
        geist: 1,
        geistMono: 1,
        ibmSans: 1,
        ibmMono: 1,
      },
    });
  });

  it("refreshes snapshot, DOM attributes, and lazy loads on cross-tab storage events without re-writing storage or invoking syncAdapter", async () => {
    const save = vi.fn<(prefs: FontPreferences) => void>();
    const { env, dataset, storage, storageEvents, loadPreset } =
      createFakeEnvironment({
        syncAdapter: { save },
      });
    const store = createFontStore(env);
    const subscriber = vi.fn<() => void>();
    const unsubscribe = store.subscribe(subscriber);

    store.initialize();
    store.initialize();
    subscriber.mockClear();

    // Unrelated keys must be ignored completely.
    storageEvents.dispatch({ key: "maltor.web.theme", newValue: "dark" });
    expect(subscriber).not.toHaveBeenCalled();

    // Cross-tab update via FONT_PREFERENCES_STORAGE_KEY.
    const externalPayload = JSON.stringify({
      sansPresetId: "geist",
      monoPresetId: "ibm-plex-mono",
      codeLigatures: true,
    });
    storage.data.set(FONT_PREFERENCES_STORAGE_KEY, externalPayload);
    storageEvents.dispatch({
      key: FONT_PREFERENCES_STORAGE_KEY,
      newValue: externalPayload,
    });
    await flushMicrotasks();

    const snapshotAfterExternal = store.getSnapshot();
    const datasetAfterExternal = { ...dataset };

    // Cross-tab localStorage.clear() emits key: null.
    storage.data.clear();
    storageEvents.dispatch({ key: null, newValue: null });
    await flushMicrotasks();

    expect({
      addListenerCalls: storageEvents.addEventListener.mock.calls.length,
      snapshotAfterExternal,
      datasetAfterExternal,
      snapshotAfterClear: store.getSnapshot(),
      datasetAfterClear: { ...dataset },
      loadedIds: loadPreset.mock.calls.map(([id]) => id),
      storageWriteCount: storage.setItem.mock.calls.length,
      syncAdapterCalls: save.mock.calls.length,
    }).toStrictEqual({
      addListenerCalls: 1,
      snapshotAfterExternal: {
        preferences: {
          sansPresetId: "geist",
          monoPresetId: "ibm-plex-mono",
          codeLigatures: true,
        },
        activePairId: null,
        sansStatus: "ready",
        monoStatus: "ready",
      },
      datasetAfterExternal: {
        fontSans: "geist",
        fontMono: "ibm-plex-mono",
        codeLigatures: "on",
      },
      snapshotAfterClear: {
        preferences: {
          sansPresetId: "inter",
          monoPresetId: "jetbrains-mono",
          codeLigatures: false,
        },
        activePairId: "inter",
        sansStatus: "ready",
        monoStatus: "ready",
      },
      datasetAfterClear: {
        fontSans: "inter",
        fontMono: "jetbrains-mono",
        codeLigatures: "off",
      },
      loadedIds: ["geist", "ibm-plex-mono"],
      storageWriteCount: 0,
      syncAdapterCalls: 0,
    });
    unsubscribe();
  });

  it("applies transient preview preferences to snapshot, DOM, and lazy loader without persisting to storage or syncAdapter", async () => {
    const save = vi.fn<(prefs: FontPreferences) => void>();
    const { env, dataset, storage, loadPreset } = createFakeEnvironment({
      initialStorage: {
        [FONT_PREFERENCES_STORAGE_KEY]: JSON.stringify({
          sansPresetId: "ibm-plex-sans",
          monoPresetId: "ibm-plex-mono",
          codeLigatures: false,
        }),
      },
      syncAdapter: { save },
    });
    const store = createFontStore(env);
    store.initialize();
    await flushMicrotasks();
    loadPreset.mockClear();

    store.applyTransientPreferences({
      sansPresetId: "geist",
      monoPresetId: "geist-mono",
      codeLigatures: true,
    });
    await flushMicrotasks();

    expect({
      snapshot: store.getSnapshot(),
      dataset: { ...dataset },
      loadedIds: loadPreset.mock.calls.map(([id]) => id),
      storageWriteCount: storage.setItem.mock.calls.length,
      persistedRaw: storage.getItem(FONT_PREFERENCES_STORAGE_KEY),
      syncAdapterCalls: save.mock.calls.length,
    }).toStrictEqual({
      snapshot: {
        preferences: {
          sansPresetId: "geist",
          monoPresetId: "geist-mono",
          codeLigatures: true,
        },
        activePairId: "geist",
        sansStatus: "ready",
        monoStatus: "ready",
      },
      dataset: {
        fontSans: "geist",
        fontMono: "geist-mono",
        codeLigatures: "on",
      },
      loadedIds: ["geist", "geist-mono"],
      storageWriteCount: 0,
      persistedRaw: JSON.stringify({
        sansPresetId: "ibm-plex-sans",
        monoPresetId: "ibm-plex-mono",
        codeLigatures: false,
      }),
      syncAdapterCalls: 0,
    });
  });
});
