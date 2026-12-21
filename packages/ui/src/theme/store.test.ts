import { describe, expect, it, vi } from "vitest";

import {
  BUILTIN_THEME_PACKS,
  createThemeStore,
  isValidOklchColor,
  parseThemePack,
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
    },
    syncDesktopThemeSource: setThemeSource,
  };

  return {
    env,
    classSet,
    inlineStyles,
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
  it("accepts a valid declarative theme pack with optional decorations", () => {
    const result = parseThemePack(
      JSON.stringify({
        id: "studio-amber",
        name: "Studio Amber",
        tier: "community",
        colorScheme: "light dark",
        radius: "0.75rem",
        tokens: {
          light: {
            background: "oklch(0.99 0.005 75)",
            primary: "oklch(0.42 0.09 55)",
            "status-warning": "oklch(0.62 0.14 70)",
          },
          dark: {
            background: "oklch(0.2 0.012 70)",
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

    expect(result).toStrictEqual({
      ok: true,
      warnings: [
        expect.objectContaining({
          foregroundToken: "primary-foreground",
          backgroundToken: "status-warning",
        }),
      ],
      pack: {
        id: "studio-amber",
        name: "Studio Amber",
        colorScheme: "light dark",
        tier: "community",
        radius: "0.75rem",
        tokens: {
          light: {
            background: "oklch(0.99 0.005 75)",
            primary: "oklch(0.42 0.09 55)",
            "status-warning": "oklch(0.62 0.14 70)",
          },
          dark: {
            background: "oklch(0.2 0.012 70)",
            primary: "oklch(0.84 0.07 75)",
          },
        },
        decorations: {
          previewTone: "oklch(0.94 0.02 75)",
          emptyStateIllustration: "amber-desk-v1",
          composerCompanion: "amber-cat-idle",
        },
      },
    });
  });

  it('defaults omitted colorScheme to "light dark"', () => {
    const result = parseThemePack(
      JSON.stringify({
        id: "minimal-neutral",
        name: "Minimal Neutral",
        tokens: {
          light: { background: "oklch(0.99 0 0)" },
        },
      })
    );

    expect(result).toStrictEqual({
      ok: true,
      warnings: [],
      pack: {
        id: "minimal-neutral",
        name: "Minimal Neutral",
        colorScheme: "light dark",
        tier: "community",
        tokens: {
          light: { background: "oklch(0.99 0 0)" },
        },
      },
    });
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
    expect(lightSidebar).toBeTruthy();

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

    store.setTheme("light");
    expect({
      resolvedTheme: store.getSnapshot().resolvedTheme,
      hasDarkClass: classSet.has("dark"),
    }).toStrictEqual({
      resolvedTheme: "dark",
      hasDarkClass: true,
    });

    store.setActivePack("default");
    expect({
      resolvedTheme: store.getSnapshot().resolvedTheme,
      hasDarkClass: classSet.has("dark"),
    }).toStrictEqual({
      resolvedTheme: "light",
      hasDarkClass: false,
    });
  });

  it("persists imported custom packs across reloads, exports JSON, and cleans up on removal", () => {
    const { env, inlineStyles } = createFakeEnvironment(false);
    const store = createThemeStore(env);

    const json = JSON.stringify({
      id: "warm-slate",
      name: "Warm Slate",
      colorScheme: "light dark",
      radius: "0.75rem",
      tokens: {
        light: {
          background: "oklch(0.985 0.004 260)",
          primary: "oklch(0.32 0.03 260)",
        },
      },
    });
    expect(store.importCustomPack(json).ok).toBeTruthy();
    store.setActivePack("warm-slate");
    expect(inlineStyles.get("--radius")).toBe("0.75rem");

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
});
