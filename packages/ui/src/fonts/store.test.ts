import { describe, expect, it, vi } from "vitest";

import { createFontLoader } from "./loader";
import {
  DEFAULT_CODE_FONT_SIZE,
  DEFAULT_CODE_LIGATURES,
  DEFAULT_MONO_PRESET_ID,
  DEFAULT_PROSE_FONT_SIZE,
  DEFAULT_SANS_PRESET_ID,
  normalizeFontPreferences,
  OFFICIAL_MONO_PRESETS,
  OFFICIAL_SANS_PRESETS,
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
  it("exposes strictly the 4 official sans presets and 4 official mono presets", () => {
    expect({
      sans: OFFICIAL_SANS_PRESETS.map((preset) => preset.id),
      mono: OFFICIAL_MONO_PRESETS.map((preset) => preset.id),
      defaults: {
        sans: DEFAULT_SANS_PRESET_ID,
        mono: DEFAULT_MONO_PRESET_ID,
        ligatures: DEFAULT_CODE_LIGATURES,
        proseSize: DEFAULT_PROSE_FONT_SIZE,
        codeSize: DEFAULT_CODE_FONT_SIZE,
      },
    }).toStrictEqual({
      sans: ["system", "inter", "geist", "ibm-plex-sans"],
      mono: ["system", "jetbrains-mono", "geist-mono", "ibm-plex-mono"],
      defaults: {
        sans: "system",
        mono: "system",
        ligatures: false,
        proseSize: 14,
        codeSize: 13,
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
      unknownSans: "system",
      unknownMono: "system",
      futureLocalSans: "geist",
      futureLocalMono: "ibm-plex-mono",
      futureInvalidFallback: "system",
      normalized: {
        sansPresetId: "system",
        monoPresetId: "geist-mono",
        codeLigatures: true,
        proseFontSize: 14,
        codeFontSize: 13,
      },
    });
  });
});

describe("Font store lifecycle, independence, persistence, and lazy loading", () => {
  it("defaults to system + system with ligatures off and ready status without invoking lazy loader", () => {
    const { env, dataset, loadPreset } = createFakeEnvironment();
    const store = createFontStore(env);
    store.initialize();

    expect(store.getSnapshot()).toStrictEqual({
      preferences: {
        sansPresetId: "system",
        monoPresetId: "system",
        codeLigatures: false,
        proseFontSize: 14,
        codeFontSize: 13,
      },
      sansStatus: "ready",
      monoStatus: "ready",
    });
    expect(dataset).toStrictEqual({
      fontSans: "system",
      fontMono: "system",
      codeLigatures: "off",
      proseSize: "14",
      codeSize: "13",
    });
    expect(loadPreset).not.toHaveBeenCalled();
  });

  it.each([
    {
      sans: "inter" as const,
      mono: "jetbrains-mono" as const,
      expectedLoads: ["inter", "jetbrains-mono"],
    },
    {
      sans: "geist" as const,
      mono: "geist-mono" as const,
      expectedLoads: ["geist", "geist-mono"],
    },
    {
      sans: "ibm-plex-sans" as const,
      mono: "ibm-plex-mono" as const,
      expectedLoads: ["ibm-plex-sans", "ibm-plex-mono"],
    },
    {
      sans: "system" as const,
      mono: "system" as const,
      expectedLoads: [],
    },
  ])(
    "switches sans=$sans and mono=$mono independently and triggers only required lazy loads",
    async ({ sans, mono, expectedLoads }) => {
      const { env, dataset, loadPreset } = createFakeEnvironment();
      const store = createFontStore(env);
      store.initialize();

      store.setSansPreset(sans);
      store.setMonoPreset(mono);
      await flushMicrotasks();

      expect(store.getSnapshot()).toStrictEqual({
        preferences: {
          sansPresetId: sans,
          monoPresetId: mono,
          codeLigatures: false,
          proseFontSize: 14,
          codeFontSize: 13,
        },
        sansStatus: "ready",
        monoStatus: "ready",
      });
      expect(dataset).toStrictEqual({
        fontSans: sans,
        fontMono: mono,
        codeLigatures: "off",
        proseSize: "14",
        codeSize: "13",
      });
      expect(loadPreset.mock.calls.map(([id]) => id)).toStrictEqual(
        expectedLoads
      );
    }
  );

  it("keeps sans and mono presets strictly independent across mutations", () => {
    const { env, dataset } = createFakeEnvironment();
    const store = createFontStore(env);
    store.initialize();

    store.setSansPreset("geist");
    expect({
      preferences: store.getSnapshot().preferences,
      fontSans: dataset.fontSans,
      fontMono: dataset.fontMono,
    }).toStrictEqual({
      preferences: {
        sansPresetId: "geist",
        monoPresetId: "system",
        codeLigatures: false,
        proseFontSize: 14,
        codeFontSize: 13,
      },
      fontSans: "geist",
      fontMono: "system",
    });

    store.setMonoPreset("ibm-plex-mono");
    expect({
      preferences: store.getSnapshot().preferences,
      fontSans: dataset.fontSans,
      fontMono: dataset.fontMono,
    }).toStrictEqual({
      preferences: {
        sansPresetId: "geist",
        monoPresetId: "ibm-plex-mono",
        codeLigatures: false,
        proseFontSize: 14,
        codeFontSize: 13,
      },
      fontSans: "geist",
      fontMono: "ibm-plex-mono",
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
      sansPresetId: "system",
      monoPresetId: "ibm-plex-mono",
      codeLigatures: true,
      proseFontSize: 14,
      codeFontSize: 13,
    });

    store.setMonoPreset("non-existent-mono");
    expect(store.getSnapshot().preferences).toStrictEqual({
      sansPresetId: "system",
      monoPresetId: "system",
      codeLigatures: true,
      proseFontSize: 14,
      codeFontSize: 13,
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
        sansPresetId: "system",
        monoPresetId: "system",
        codeLigatures: false,
        proseFontSize: 14,
        codeFontSize: 13,
      },
      dataset: {
        fontSans: "system",
        fontMono: "system",
        codeLigatures: "off",
        proseSize: "14",
        codeSize: "13",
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
    store.setSansPreset("ibm-plex-sans");
    store.setMonoPreset("ibm-plex-mono");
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
        proseFontSize: 14,
        codeFontSize: 13,
      },
      snapshotAfterReset: {
        preferences: {
          sansPresetId: "system",
          monoPresetId: "system",
          codeLigatures: false,
          proseFontSize: 14,
          codeFontSize: 13,
        },
        sansStatus: "ready",
        monoStatus: "ready",
      },
      datasetAfterReset: {
        fontSans: "system",
        fontMono: "system",
        codeLigatures: "off",
        proseSize: "14",
        codeSize: "13",
      },
      savedPayloads: [
        {
          sansPresetId: "ibm-plex-sans",
          monoPresetId: "system",
          codeLigatures: false,
          proseFontSize: 14,
          codeFontSize: 13,
        },
        {
          sansPresetId: "ibm-plex-sans",
          monoPresetId: "ibm-plex-mono",
          codeLigatures: false,
          proseFontSize: 14,
          codeFontSize: 13,
        },
        {
          sansPresetId: "ibm-plex-sans",
          monoPresetId: "ibm-plex-mono",
          codeLigatures: true,
          proseFontSize: 14,
          codeFontSize: 13,
        },
        {
          sansPresetId: "system",
          monoPresetId: "system",
          codeLigatures: false,
          proseFontSize: 14,
          codeFontSize: 13,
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
    store.setSansPreset("system");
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

  it("createFontLoader resolves system preset immediately and deduplicates non-system imports", async () => {
    const interImporter = vi.fn<() => Promise<void>>(async () => {
      // Simulated CSS chunk import.
    });
    const jetbrainsImporter = vi.fn<() => Promise<void>>(async () => {
      // Simulated CSS chunk import.
    });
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
      inter: interImporter,
      "jetbrains-mono": jetbrainsImporter,
      geist: geistImporter,
      "geist-mono": geistMonoImporter,
      "ibm-plex-sans": ibmSansImporter,
      "ibm-plex-mono": ibmMonoImporter,
    });

    await loader("system");
    const callsAfterBuiltin = {
      inter: interImporter.mock.calls.length,
      jetbrains: jetbrainsImporter.mock.calls.length,
      geist: geistImporter.mock.calls.length,
      geistMono: geistMonoImporter.mock.calls.length,
      ibmSans: ibmSansImporter.mock.calls.length,
      ibmMono: ibmMonoImporter.mock.calls.length,
    };

    await Promise.all([loader("inter"), loader("inter")]);
    await loader("jetbrains-mono");
    await Promise.all([loader("geist"), loader("geist")]);
    await loader("geist");
    await loader("geist-mono");
    await loader("ibm-plex-sans");
    await loader("ibm-plex-mono");

    expect({
      callsAfterBuiltin,
      callsAfterLazy: {
        inter: interImporter.mock.calls.length,
        jetbrains: jetbrainsImporter.mock.calls.length,
        geist: geistImporter.mock.calls.length,
        geistMono: geistMonoImporter.mock.calls.length,
        ibmSans: ibmSansImporter.mock.calls.length,
        ibmMono: ibmMonoImporter.mock.calls.length,
      },
    }).toStrictEqual({
      callsAfterBuiltin: {
        inter: 0,
        jetbrains: 0,
        geist: 0,
        geistMono: 0,
        ibmSans: 0,
        ibmMono: 0,
      },
      callsAfterLazy: {
        inter: 1,
        jetbrains: 1,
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
      proseFontSize: 16,
      codeFontSize: 15,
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
          proseFontSize: 16,
          codeFontSize: 15,
        },
        sansStatus: "ready",
        monoStatus: "ready",
      },
      datasetAfterExternal: {
        fontSans: "geist",
        fontMono: "ibm-plex-mono",
        codeLigatures: "on",
        proseSize: "16",
        codeSize: "15",
      },
      snapshotAfterClear: {
        preferences: {
          sansPresetId: "system",
          monoPresetId: "system",
          codeLigatures: false,
          proseFontSize: 14,
          codeFontSize: 13,
        },
        sansStatus: "ready",
        monoStatus: "ready",
      },
      datasetAfterClear: {
        fontSans: "system",
        fontMono: "system",
        codeLigatures: "off",
        proseSize: "14",
        codeSize: "13",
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
      proseFontSize: 15,
      codeFontSize: 14,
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
          proseFontSize: 15,
          codeFontSize: 14,
        },
        sansStatus: "ready",
        monoStatus: "ready",
      },
      dataset: {
        fontSans: "geist",
        fontMono: "geist-mono",
        codeLigatures: "on",
        proseSize: "15",
        codeSize: "14",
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

  it("preserves proseFontSize and codeFontSize across font/ligature mutations and falls back invalid sizes", () => {
    const { env, dataset } = createFakeEnvironment();
    const store = createFontStore(env);
    store.initialize();

    store.setProseFontSize(16);
    store.setCodeFontSize(15);
    store.setSansPreset("geist");
    store.setMonoPreset("geist-mono");
    store.setCodeLigatures(true);
    const afterSiblingMutations = {
      preferences: store.getSnapshot().preferences,
      proseSize: dataset.proseSize,
      codeSize: dataset.codeSize,
    };

    // Invalid size steps silently fall back to defaults without wiping sibling settings.
    store.setProseFontSize(99);
    store.setCodeFontSize(4);

    expect({
      afterSiblingMutations,
      afterInvalidSizes: store.getSnapshot().preferences,
    }).toStrictEqual({
      afterSiblingMutations: {
        preferences: {
          sansPresetId: "geist",
          monoPresetId: "geist-mono",
          codeLigatures: true,
          proseFontSize: 16,
          codeFontSize: 15,
        },
        proseSize: "16",
        codeSize: "15",
      },
      afterInvalidSizes: {
        sansPresetId: "geist",
        monoPresetId: "geist-mono",
        codeLigatures: true,
        proseFontSize: 14,
        codeFontSize: 13,
      },
    });
  });
});
