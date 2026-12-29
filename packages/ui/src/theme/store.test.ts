import { describe, expect, it, vi } from "vitest";

import {
  BUILTIN_THEME_PACKS,
  createThemeStore,
  isValidOklchColor,
  parseThemePack,
  resolveThemeTokens,
} from "./index";

const createMemoryStorage = () => {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
    removeItem: (key: string) => {
      data.delete(key);
    },
    data,
  };
};

const createFakeEnvironment = (initialPrefersDark = false) => {
  let prefersDark = initialPrefersDark;
  const listeners = new Set<() => void>();
  const classSet = new Set<string>();
  const inlineStyles = new Map<string, string>();
  const dataset: Record<string, string | undefined> = {};
  const setThemeSource = vi.fn<
    (source: "system" | "light" | "dark") => Promise<void>
  >(async () => {
    // No-op stub for Electron theme source sync.
  });

  const env = {
    storage: createMemoryStorage(),
    matchMedia: (_query: string) => ({
      get matches() {
        return prefersDark;
      },
      addEventListener: (_type: string, listener: () => void) => {
        listeners.add(listener);
      },
      removeEventListener: (_type: string, listener: () => void) => {
        listeners.delete(listener);
      },
    }),
    rootElement: {
      classList: {
        toggle: (className: string, force?: boolean) => {
          const shouldAdd = force ?? !classSet.has(className);
          if (shouldAdd) {
            classSet.add(className);
          } else {
            classSet.delete(className);
          }
          return shouldAdd;
        },
        contains: (className: string) => classSet.has(className),
      },
      style: {
        setProperty: (name: string, value: string) => {
          inlineStyles.set(name, value);
        },
        removeProperty: (name: string) => {
          inlineStyles.delete(name);
          return "";
        },
        getPropertyValue: (name: string) => inlineStyles.get(name) ?? "",
      },
      dataset,
    },
    syncDesktopThemeSource: setThemeSource,
  };

  return {
    env,
    classSet,
    inlineStyles,
    dataset,
    setThemeSource,
    emitSystemDarkChange: (nextDark: boolean) => {
      prefersDark = nextDark;
      for (const listener of listeners) {
        listener();
      }
    },
  };
};

describe("OKLCH color literal validation", () => {
  it.each([
    "oklch(1 0 0)",
    "oklch(0.9702 0 0)",
    "oklch(0.9249 0 0)",
    "oklch(0.94 0.018 82)",
    "oklch(0 0 0 / 7%)",
    "oklch(1 0 0 / 0.08)",
    "oklch(96.8% 0.01 175 / 80%)",
    "oklch(0.5 0.12 240deg)",
  ])("accepts valid oklch value %s", (value) => {
    expect(isValidOklchColor(value)).toBeTruthy();
  });

  it.each([
    "#ffffff",
    "#000",
    "rgb(255, 255, 255)",
    "rgba(0, 0, 0, 0.5)",
    "hsl(120 50% 50%)",
    "var(--primary)",
    "oklch(0.5 0 0); background-image: url(https://evil.example/x)",
    "oklch(0.5 0 0) /* comment */",
    "oklch(1.5 0 0)",
    "oklch(120% 0 0)",
    "oklch(0.5 -0.1 20)",
    "oklch(0.5 0.1 400)",
    "oklch(0.5 0.1 120 / 150%)",
    "oklch(0.5\n0 0)",
    "oklch(0.5 0 0\r\n/ 50%)",
    "\noklch(0.5 0 0)\n",
    "url(javascript:alert(1))",
    "",
  ])("rejects non-oklch or unsafe color payload %s", (value) => {
    expect(isValidOklchColor(value)).toBeFalsy();
  });
});

describe("ThemePack JSON validation", () => {
  it("accepts a valid declarative theme pack with tint and optional decorations", () => {
    const result = parseThemePack(
      JSON.stringify({
        id: "studio-amber",
        name: "Studio Amber",
        tier: "community",
        colorScheme: "light dark",
        tint: 2.5,
        radius: "0.75rem",
        tokens: {
          light: {
            background: "oklch(0.99 0.005 75)",
            primary: "oklch(0.42 0.09 55)",
            "warning-foreground": "oklch(0.9 0.08 85)",
          },
          dark: {
            background: "oklch(0.16 0.012 70)",
            primary: "oklch(0.84 0.07 75)",
          },
        },
        decorations: {
          previewTone: "oklch(0.94 0.02 75)",
          emptyStateIllustration: "amber-desk-v1",
          composerCompanion: "amber-cat-idle",
        },
      })
    );

    expect(result.ok).toBeTruthy();
    if (!result.ok) {
      throw new Error("Expected pack to parse");
    }
    expect(result.pack).toStrictEqual({
      id: "studio-amber",
      name: "Studio Amber",
      colorScheme: "light dark",
      tier: "community",
      tint: 2.5,
      radius: "0.75rem",
      tokens: {
        light: {
          background: "oklch(0.99 0.005 75)",
          primary: "oklch(0.42 0.09 55)",
          "warning-foreground": "oklch(0.9 0.08 85)",
        },
        dark: {
          background: "oklch(0.16 0.012 70)",
          primary: "oklch(0.84 0.07 75)",
        },
      },
      decorations: {
        previewTone: "oklch(0.94 0.02 75)",
        emptyStateIllustration: "amber-desk-v1",
        composerCompanion: "amber-cat-idle",
      },
    });
    expect(
      result.warnings.find(
        (warning) => warning.pairId === "warning-foreground-on-background"
      )
    ).toMatchObject({
      appearance: "light",
      sc: "1.4.3",
      kind: "text",
      minimum: 4.5,
    });
  });

  it('defaults omitted colorScheme to "light dark" and accepts tint boundary values 0 and 4', () => {
    const minimal = parseThemePack(
      JSON.stringify({
        id: "minimal-neutral",
        name: "Minimal Neutral",
        tint: 0,
        tokens: {
          light: { background: "oklch(0.99 0 0)" },
        },
      })
    );
    const maxTint = parseThemePack(
      JSON.stringify({
        id: "max-tint",
        name: "Max Tint",
        tint: 4,
        tokens: {
          light: {
            background: "oklch(1 0 0)",
            primary: "oklch(0.565 0.176 255.4)",
          },
        },
      })
    );

    expect(minimal.ok).toBeTruthy();
    expect(maxTint.ok).toBeTruthy();
    if (!minimal.ok || !maxTint.ok) {
      throw new Error("Expected packs to parse");
    }
    expect(minimal.pack).toStrictEqual({
      id: "minimal-neutral",
      name: "Minimal Neutral",
      colorScheme: "light dark",
      tier: "community",
      tint: 0,
      tokens: {
        light: { background: "oklch(0.99 0 0)" },
      },
    });
    expect(maxTint.pack.tint).toBe(4);
  });

  it.each([
    ["malformed JSON", "{not-json"],
    [
      "builtin id collision",
      JSON.stringify({
        id: "parchment",
        name: "Override",
        colorScheme: "light dark",
        tokens: { light: { background: "oklch(1 0 0)" } },
      }),
    ],
    [
      "unknown CSS variable key",
      JSON.stringify({
        id: "bad-key",
        name: "Bad Key",
        colorScheme: "light dark",
        tokens: { light: { "arbitrary-prop": "oklch(0.5 0 0)" } },
      }),
    ],
    [
      "removed sidebar-primary alias key",
      JSON.stringify({
        id: "removed-sidebar-primary",
        name: "Removed Sidebar Primary",
        tokens: { light: { "sidebar-primary": "oklch(0.565 0.176 255.4)" } },
      }),
    ],
    [
      "removed sidebar-border alias key",
      JSON.stringify({
        id: "removed-sidebar-border",
        name: "Removed Sidebar Border",
        tokens: { light: { "sidebar-border": "oklch(0.2 0 0 / 8%)" } },
      }),
    ],
    [
      "removed sidebar-ring alias key",
      JSON.stringify({
        id: "removed-sidebar-ring",
        name: "Removed Sidebar Ring",
        tokens: { light: { "sidebar-ring": "oklch(0.565 0.176 255.4)" } },
      }),
    ],
    [
      "negative tint",
      JSON.stringify({
        id: "neg-tint",
        name: "Negative Tint",
        tint: -0.5,
        tokens: { light: { background: "oklch(1 0 0)" } },
      }),
    ],
    [
      "tint above maximum 4",
      JSON.stringify({
        id: "high-tint",
        name: "High Tint",
        tint: 4.5,
        tokens: { light: { background: "oklch(1 0 0)" } },
      }),
    ],
    [
      "non-numeric tint",
      JSON.stringify({
        id: "str-tint",
        name: "String Tint",
        tint: "2",
        tokens: { light: { background: "oklch(1 0 0)" } },
      }),
    ],
    [
      "hex color token",
      JSON.stringify({
        id: "hex-pack",
        name: "Hex Pack",
        colorScheme: "light dark",
        tokens: { light: { background: "#F5F5F5" } },
      }),
    ],
    [
      "CSS injection in color value",
      JSON.stringify({
        id: "inject-pack",
        name: "Inject Pack",
        colorScheme: "light dark",
        tokens: {
          light: {
            background: "oklch(0.9 0 0); --primary: oklch(0.2 0.2 25)",
          },
        },
      }),
    ],
    [
      "unsafe radius unit",
      JSON.stringify({
        id: "bad-radius",
        name: "Bad Radius",
        colorScheme: "light dark",
        radius: "calc(100vw + 1px)",
        tokens: { light: { background: "oklch(1 0 0)" } },
      }),
    ],
    [
      "unsafe decoration asset key",
      JSON.stringify({
        id: "bad-decoration",
        name: "Bad Decoration",
        colorScheme: "light dark",
        tokens: { light: { background: "oklch(1 0 0)" } },
        decorations: {
          emptyStateIllustration: "https://evil.example/img.svg",
        },
      }),
    ],
    [
      "empty token map with invalid colorScheme",
      JSON.stringify({
        id: "bad-scheme",
        name: "Bad Scheme",
        colorScheme: "sepia",
        tokens: {},
      }),
    ],
    [
      "light-only colorScheme with empty light tokens",
      JSON.stringify({
        id: "empty-fixed-light",
        name: "Empty Fixed Light",
        colorScheme: "light",
        tokens: {
          dark: { background: "oklch(0.2 0 0)" },
        },
      }),
    ],
    [
      "dark-only colorScheme with empty dark tokens",
      JSON.stringify({
        id: "empty-fixed-dark",
        name: "Empty Fixed Dark",
        colorScheme: "dark",
        tokens: {
          light: { background: "oklch(0.98 0 0)" },
        },
      }),
    ],
  ])("rejects invalid theme pack: %s", (_label, payload) => {
    const result = parseThemePack(payload);
    expect(result.ok).toBeFalsy();
  });
});

describe("Theme store lifecycle and persistence", () => {
  it("ships at least three built-in packs and defaults to pure neutral with zero inline overrides", () => {
    expect(BUILTIN_THEME_PACKS.map((pack) => pack.id)).toStrictEqual([
      "default",
      "parchment",
      "pine-mist",
    ]);

    const { env, inlineStyles } = createFakeEnvironment(false);
    const store = createThemeStore(env);
    const snapshot = store.getSnapshot();

    expect({
      activePackId: snapshot.activePackId,
      resolvedTheme: snapshot.resolvedTheme,
      inlineCount: inlineStyles.size,
    }).toStrictEqual({
      activePackId: "default",
      resolvedTheme: "light",
      inlineCount: 0,
    });
  });

  it("tracks system appearance changes for light-dark packs and clears inline overrides when resetting", () => {
    const { env, classSet, inlineStyles, emitSystemDarkChange } =
      createFakeEnvironment(false);
    const store = createThemeStore(env);

    store.setActivePack("parchment");
    const lightSidebar = inlineStyles.get("--sidebar");
    expect({
      hasSidebar: Boolean(lightSidebar),
      hasSidebarHover: Boolean(inlineStyles.get("--sidebar-hover")),
      hasPrimaryText: Boolean(inlineStyles.get("--primary-text")),
      hasUnfocused: Boolean(inlineStyles.get("--sidebar-accent-unfocused")),
    }).toStrictEqual({
      hasSidebar: true,
      hasSidebarHover: true,
      hasPrimaryText: true,
      hasUnfocused: true,
    });

    emitSystemDarkChange(true);
    expect({
      hasDarkClass: classSet.has("dark"),
      resolvedTheme: store.getSnapshot().resolvedTheme,
      sidebarChanged: inlineStyles.get("--sidebar") !== lightSidebar,
    }).toStrictEqual({
      hasDarkClass: true,
      resolvedTheme: "dark",
      sidebarChanged: true,
    });

    store.resetToDefault();
    expect({
      activePackId: store.getSnapshot().activePackId,
      inlineCount: inlineStyles.size,
    }).toStrictEqual({
      activePackId: "default",
      inlineCount: 0,
    });
  });

  it("locks resolvedTheme and desktop theme source for single-appearance packs", () => {
    const { env, classSet, setThemeSource } = createFakeEnvironment(false);
    const store = createThemeStore(env);

    const imported = store.importCustomPack(
      JSON.stringify({
        id: "midnight-ink",
        name: "Midnight Ink",
        tier: "sponsor",
        colorScheme: "dark",
        tokens: {
          dark: {
            background: "oklch(0.16 0.02 250)",
            primary: "oklch(0.82 0.09 220)",
          },
        },
      })
    );
    expect(imported.ok).toBeTruthy();

    store.setActivePack("midnight-ink");
    expect(setThemeSource).toHaveBeenLastCalledWith("dark");
    expect(env.rootElement.style.getPropertyValue("color-scheme")).toBe("dark");

    store.setTheme("light");
    expect({
      resolvedTheme: store.getSnapshot().resolvedTheme,
      hasDarkClass: classSet.has("dark"),
      colorScheme: env.rootElement.style.getPropertyValue("color-scheme"),
    }).toStrictEqual({
      resolvedTheme: "dark",
      hasDarkClass: true,
      colorScheme: "dark",
    });

    store.setActivePack("default");
    expect({
      resolvedTheme: store.getSnapshot().resolvedTheme,
      hasDarkClass: classSet.has("dark"),
      colorScheme: env.rootElement.style.getPropertyValue("color-scheme"),
    }).toStrictEqual({
      resolvedTheme: "light",
      hasDarkClass: false,
      colorScheme: "",
    });
  });

  it("persists imported 2-seed packs with tint across reloads, applies resolved tokens, and cleans up on removal", () => {
    const { env, inlineStyles } = createFakeEnvironment(false);
    const store = createThemeStore(env);

    const packDef = {
      id: "warm-slate",
      name: "Warm Slate",
      colorScheme: "light dark" as const,
      tint: 2,
      radius: "0.75rem",
      tokens: {
        light: {
          background: "oklch(0.985 0.004 260)",
          primary: "oklch(0.45 0.12 260)",
        },
      },
    };
    expect(store.importCustomPack(JSON.stringify(packDef)).ok).toBeTruthy();
    store.setActivePack("warm-slate");
    const expectedResolved = resolveThemeTokens(packDef, "light");
    expect({
      radius: inlineStyles.get("--radius"),
      sidebar: inlineStyles.get("--sidebar"),
      sidebarAccent: inlineStyles.get("--sidebar-accent"),
      sidebarHover: inlineStyles.get("--sidebar-hover"),
      primaryText: inlineStyles.get("--primary-text"),
      unfocused: inlineStyles.get("--sidebar-accent-unfocused"),
    }).toStrictEqual({
      radius: "0.75rem",
      sidebar: expectedResolved.tokens.sidebar,
      sidebarAccent: expectedResolved.tokens["sidebar-accent"],
      sidebarHover: expectedResolved.internal["sidebar-hover"],
      primaryText: expectedResolved.internal["primary-text"],
      unfocused: expectedResolved.internal["sidebar-accent-unfocused"],
    });

    const exported = store.exportPackJson("warm-slate");
    expect(parseThemePack(exported).ok).toBeTruthy();

    const reloaded = createThemeStore(env);
    expect({
      activePackId: reloaded.getSnapshot().activePackId,
      customCount: reloaded.getSnapshot().customPacks.length,
    }).toStrictEqual({
      activePackId: "warm-slate",
      customCount: 1,
    });

    expect({
      removed: reloaded.removeCustomPack("warm-slate"),
      activePackId: reloaded.getSnapshot().activePackId,
      customCount: reloaded.getSnapshot().customPacks.length,
      inlineCount: inlineStyles.size,
    }).toStrictEqual({
      removed: true,
      activePackId: "default",
      customCount: 0,
      inlineCount: 0,
    });
  });

  it("ignores legacy persisted accent storage and extra accentId fields without crashing or writing data-accent", () => {
    const { env, dataset, inlineStyles } = createFakeEnvironment(false);
    env.storage.setItem("maltor.web.theme.accent", "emerald");
    env.storage.setItem(
      "maltor.web.theme.custom",
      JSON.stringify([
        {
          id: "legacy-accent-pack",
          name: "Legacy Accent Pack",
          accentId: "blue",
          tokens: {
            light: {
              background: "oklch(1 0 0)",
              primary: "oklch(0.565 0.176 255.4)",
            },
          },
        },
      ])
    );

    const store = createThemeStore(env);
    expect({
      activePackId: store.getSnapshot().activePackId,
      customIds: store.getSnapshot().customPacks.map((pack) => pack.id),
      accentAttr: dataset.accent,
      inlineCount: inlineStyles.size,
    }).toStrictEqual({
      activePackId: "default",
      customIds: ["legacy-accent-pack"],
      accentAttr: undefined,
      inlineCount: 0,
    });
  });

  it("deduplicates stored custom packs with duplicate ids when hydrating from storage", () => {
    const { env } = createFakeEnvironment(false);
    env.storage.setItem(
      "maltor.web.theme.custom",
      JSON.stringify([
        {
          id: "dup-pack",
          name: "Duplicate First",
          colorScheme: "light dark",
          tokens: { light: { background: "oklch(0.98 0 0)" } },
        },
        {
          id: "dup-pack",
          name: "Duplicate Latest",
          colorScheme: "light dark",
          tokens: { light: { background: "oklch(0.96 0 0)" } },
        },
      ])
    );

    const store = createThemeStore(env);
    expect(
      store
        .getSnapshot()
        .customPacks.map((pack) => ({ id: pack.id, name: pack.name }))
    ).toStrictEqual([{ id: "dup-pack", name: "Duplicate Latest" }]);
  });

  it("persists codeThemeId, migrates legacy default and unknown values to github, and preserves other persisted settings", () => {
    const { env, dataset } = createFakeEnvironment(false);
    env.storage.setItem("maltor.web.theme", "dark");
    env.storage.setItem("maltor.web.theme.pack", "parchment");
    env.storage.setItem("maltor.web.theme.code", "default");

    const migratedFromLegacy = createThemeStore(env);
    expect({
      theme: migratedFromLegacy.getSnapshot().theme,
      activePackId: migratedFromLegacy.getSnapshot().activePackId,
      codeThemeId: migratedFromLegacy.getSnapshot().codeThemeId,
      attr: dataset.codeTheme,
    }).toStrictEqual({
      theme: "dark",
      activePackId: "parchment",
      codeThemeId: "github",
      attr: "github",
    });

    env.storage.setItem("maltor.web.theme.code", "not-a-theme");
    const store = createThemeStore(env);
    expect({
      codeThemeId: store.getSnapshot().codeThemeId,
      attr: dataset.codeTheme,
    }).toStrictEqual({
      codeThemeId: "github",
      attr: "github",
    });

    store.setCodeTheme("catppuccin");
    const reloaded = createThemeStore(env);
    expect({
      active: store.getSnapshot().codeThemeId,
      attr: dataset.codeTheme,
      stored: env.storage.getItem("maltor.web.theme.code"),
      reloaded: reloaded.getSnapshot().codeThemeId,
    }).toStrictEqual({
      active: "catppuccin",
      attr: "catppuccin",
      stored: "catppuccin",
      reloaded: "catppuccin",
    });
  });

  it("applies transient preview state without writing storage and cleanly restores persisted baseline", () => {
    const { env, classSet, inlineStyles, dataset, setThemeSource } =
      createFakeEnvironment(false);
    const store = createThemeStore(env);
    setThemeSource.mockClear();

    const setItemSpy = vi.spyOn(env.storage, "setItem");

    const draftPack = {
      id: "draft-preview",
      name: "Draft Preview",
      colorScheme: "light dark" as const,
      radius: "0.875rem",
      tokens: {
        light: {
          background: "oklch(0.98 0.01 120)",
          primary: "oklch(0.35 0.08 140)",
        },
        dark: {
          background: "oklch(0.18 0.01 120)",
          primary: "oklch(0.84 0.08 140)",
        },
      },
    };

    store.applyTransientThemeState({
      theme: "dark",
      codeThemeId: "github",
      previewPack: draftPack,
    });

    expect({
      storageWrites: setItemSpy.mock.calls.length,
      desktopSyncs: setThemeSource.mock.calls.length,
      transient: store.getSnapshot().hasTransientOverride,
      resolvedTheme: store.getSnapshot().resolvedTheme,
      activePackId: store.getSnapshot().activePackId,
      codeThemeId: store.getSnapshot().codeThemeId,
      darkClass: classSet.has("dark"),
      codeThemeAttr: dataset.codeTheme,
      radius: inlineStyles.get("--radius"),
      primary: inlineStyles.get("--primary"),
    }).toStrictEqual({
      storageWrites: 0,
      desktopSyncs: 0,
      transient: true,
      resolvedTheme: "dark",
      activePackId: "draft-preview",
      codeThemeId: "github",
      darkClass: true,
      codeThemeAttr: "github",
      radius: "0.875rem",
      primary: "oklch(0.84 0.08 140)",
    });

    // Updating the same custom pack ID transiently replaces the pack cleanly.
    store.applyTransientThemeState({
      previewPack: null,
      customPacks: [
        {
          id: "synced-custom",
          name: "Synced v1",
          colorScheme: "light dark",
          tokens: { dark: { primary: "oklch(0.8 0.06 200)" } },
        },
      ],
      activePackId: "synced-custom",
    });
    const firstSyncedPrimary = inlineStyles.get("--primary");

    store.applyTransientThemeState({
      customPacks: [
        {
          id: "synced-custom",
          name: "Synced v2",
          colorScheme: "light dark",
          tokens: { dark: { primary: "oklch(0.85 0.09 280)" } },
        },
      ],
      activePackId: "synced-custom",
    });
    expect({
      firstSyncedPrimary,
      secondSyncedPrimary: inlineStyles.get("--primary"),
      storageWrites: setItemSpy.mock.calls.length,
    }).toStrictEqual({
      firstSyncedPrimary: "oklch(0.8 0.06 200)",
      secondSyncedPrimary: "oklch(0.85 0.09 280)",
      storageWrites: 0,
    });

    // Clearing transient state restores the exact persisted baseline with zero leaked inline vars.
    store.clearTransientThemeState();
    expect({
      transient: store.getSnapshot().hasTransientOverride,
      theme: store.getSnapshot().theme,
      activePackId: store.getSnapshot().activePackId,
      codeThemeId: store.getSnapshot().codeThemeId,
      darkClass: classSet.has("dark"),
      codeThemeAttr: dataset.codeTheme,
      inlineCount: inlineStyles.size,
      storageWrites: setItemSpy.mock.calls.length,
    }).toStrictEqual({
      transient: false,
      theme: "system",
      activePackId: "default",
      codeThemeId: "github",
      darkClass: false,
      codeThemeAttr: "github",
      inlineCount: 0,
      storageWrites: 0,
    });
  });

  it("reloads persisted storage changes on cross-tab sync without writing back and respects transient precedence", () => {
    const { env, classSet, dataset } = createFakeEnvironment(false);
    const store = createThemeStore(env);
    const setItemSpy = vi.spyOn(env.storage, "setItem");

    env.storage.data.set("maltor.web.theme", "dark");
    env.storage.data.set("maltor.web.theme.code", "vitesse");
    store.reloadFromStorage();

    expect({
      storageWrites: setItemSpy.mock.calls.length,
      resolvedTheme: store.getSnapshot().resolvedTheme,
      codeThemeId: store.getSnapshot().codeThemeId,
      darkClass: classSet.has("dark"),
      codeThemeAttr: dataset.codeTheme,
    }).toStrictEqual({
      storageWrites: 0,
      resolvedTheme: "dark",
      codeThemeId: "vitesse",
      darkClass: true,
      codeThemeAttr: "vitesse",
    });

    // Active transient override keeps precedence over reloaded storage until cleared.
    store.applyTransientThemeState({ codeThemeId: "github" });
    env.storage.data.set("maltor.web.theme.code", "catppuccin");
    store.reloadFromStorage();
    const whileTransient = store.getSnapshot().codeThemeId;

    store.clearTransientThemeState();
    expect({
      whileTransient,
      afterClear: store.getSnapshot().codeThemeId,
    }).toStrictEqual({
      whileTransient: "github",
      afterClear: "catppuccin",
    });
  });

  it("sets data-theme-switching during theme switches, cancels stale frames, and clears on paint", () => {
    const { env, dataset } = createFakeEnvironment(false);
    const pendingFrames: { run: () => void; canceled: boolean }[] = [];
    const store = createThemeStore({
      ...env,
      scheduleFrame: (onFrame) => {
        const entry = { run: onFrame, canceled: false };
        pendingFrames.push(entry);
        return () => {
          entry.canceled = true;
        };
      },
    });

    const initialFlag = dataset.themeSwitching;
    store.setTheme("dark");
    const duringFirstSwitch = dataset.themeSwitching;

    store.setActivePack("parchment");
    const firstCanceled = pendingFrames[0]?.canceled ?? false;
    const duringSecondSwitch = dataset.themeSwitching;

    // Firing the active scheduled frame restores transitions cleanly.
    const latestFrame = pendingFrames.at(-1);
    if (latestFrame !== undefined && !latestFrame.canceled) {
      latestFrame.run();
    }

    expect({
      initialFlag,
      duringFirstSwitch,
      firstCanceled,
      duringSecondSwitch,
      afterFrame: dataset.themeSwitching,
    }).toStrictEqual({
      initialFlag: undefined,
      duringFirstSwitch: "true",
      firstCanceled: true,
      duringSecondSwitch: "true",
      afterFrame: undefined,
    });
  });

  it("injects desktop theme sync callback cleanly via initialize() without inspecting window globals", () => {
    const { env } = createFakeEnvironment(false);
    const { syncDesktopThemeSource: _omit, ...envWithoutSync } = env;
    const store = createThemeStore(envWithoutSync);
    const syncSpy = vi.fn<
      (theme: "system" | "light" | "dark") => Promise<void>
    >(async () => {
      // Simulated desktop bridge call.
    });

    store.initialize({ syncDesktopThemeSource: syncSpy });
    store.setTheme("dark");
    store.setTheme("light");

    expect(syncSpy.mock.calls).toStrictEqual([["system"], ["dark"], ["light"]]);
  });

  it("prioritizes authoritative native dark override over stale matchMedia and falls back on null", () => {
    const { env, classSet, emitSystemDarkChange } =
      createFakeEnvironment(false);
    const store = createThemeStore(env);
    const listener = vi.fn<() => void>();
    store.subscribe(listener);

    // Simulate Linux Chromium where matchMedia stays false while OS nativeTheme flips dark.
    store.setSystemDarkOverride(true);
    expect({
      resolvedTheme: store.getSnapshot().resolvedTheme,
      hasDarkClass: classSet.has("dark"),
      listenerCalls: listener.mock.calls.length,
    }).toStrictEqual({
      resolvedTheme: "dark",
      hasDarkClass: true,
      listenerCalls: 1,
    });

    // Redundant override or stale matchMedia flips do not emit duplicate notifications.
    store.setSystemDarkOverride(true);
    emitSystemDarkChange(false);
    expect({
      resolvedTheme: store.getSnapshot().resolvedTheme,
      hasDarkClass: classSet.has("dark"),
      listenerCalls: listener.mock.calls.length,
    }).toStrictEqual({
      resolvedTheme: "dark",
      hasDarkClass: true,
      listenerCalls: 1,
    });

    // Clearing override falls back to matchMedia immediately.
    store.setSystemDarkOverride(null);
    expect({
      resolvedTheme: store.getSnapshot().resolvedTheme,
      hasDarkClass: classSet.has("dark"),
      listenerCalls: listener.mock.calls.length,
    }).toStrictEqual({
      resolvedTheme: "light",
      hasDarkClass: false,
      listenerCalls: 2,
    });

    // Once cleared, matchMedia changes drive system theme again.
    emitSystemDarkChange(true);
    expect({
      resolvedTheme: store.getSnapshot().resolvedTheme,
      hasDarkClass: classSet.has("dark"),
      listenerCalls: listener.mock.calls.length,
    }).toStrictEqual({
      resolvedTheme: "dark",
      hasDarkClass: true,
      listenerCalls: 3,
    });
  });

  it("synchronizes persisted theme changes across browser tabs via storage events", () => {
    const backing = new Map<string, string>();
    const storage = {
      getItem: (key: string) => backing.get(key) ?? null,
      setItem: (key: string, value: string) => {
        backing.set(key, value);
      },
    };
    const storageListeners: ((event: {
      readonly key: string | null;
    }) => void)[] = [];
    const store = createThemeStore({
      storage,
      matchMedia: null,
      rootElement: null,
      window: {
        addEventListener: (_type, listener) => {
          storageListeners.push(listener);
        },
      },
    });

    expect(store.getSnapshot().theme).toBe("system");

    backing.set("maltor.web.theme", "dark");
    for (const listener of storageListeners) {
      listener({ key: "maltor.web.theme" });
    }
    expect(store.getSnapshot().theme).toBe("dark");
    expect(store.getSnapshot().resolvedTheme).toBe("dark");
  });
});
