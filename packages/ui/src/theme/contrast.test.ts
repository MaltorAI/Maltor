import { describe, expect, it } from "vitest";

import { BUILTIN_THEME_PACKS } from "./catalog";
import {
  compositeOklchEncoded,
  isOklchInSrgbGamut,
  oklchToHex,
  parseOklch,
} from "./color-math";
import {
  CONTRAST_REQUIREMENTS,
  contrastRatio,
  DEFAULT_DARK_INTERNAL_TOKENS,
  DEFAULT_DARK_TOKENS,
  DEFAULT_LIGHT_INTERNAL_TOKENS,
  DEFAULT_LIGHT_TOKENS,
  evaluateThemePackContrast,
  parseGlobalsCssTokens,
  RENDERED_CONTRAST_PAIRS,
  resolveThemeTokens,
} from "./contrast";
import { parseThemePack } from "./schema";
import { ALLOWED_THEME_TOKEN_KEYS } from "./types";

const parseOrThrow = (pack: unknown) => {
  const result = parseThemePack(pack);
  if (!result.ok) {
    throw new Error(result.error);
  }
  return result;
};

const readGlobalsCssSource = (): string => {
  const fsModule = globalThis.process.getBuiltinModule("node:fs") as {
    readFileSync: (path: URL, encoding: "utf-8") => string;
  };
  return fsModule.readFileSync(
    new URL("../styles/globals.css", import.meta.url),
    "utf-8"
  );
};

describe("theme contrast guards and deterministic derivation", () => {
  it("enforces 1:1 token parity between globals.css and Pure Neutral resolved defaults", () => {
    const parsed = parseGlobalsCssTokens(readGlobalsCssSource());

    expect(Object.keys(parsed.light).toSorted()).toStrictEqual(
      [...ALLOWED_THEME_TOKEN_KEYS].toSorted()
    );
    expect(parsed.light).toStrictEqual(DEFAULT_LIGHT_TOKENS);
    expect(parsed.dark).toStrictEqual(DEFAULT_DARK_TOKENS);
    expect(parsed.internal.light).toStrictEqual(DEFAULT_LIGHT_INTERNAL_TOKENS);
    expect(parsed.internal.dark).toStrictEqual(DEFAULT_DARK_INTERNAL_TOKENS);
  });

  it("keeps scrim tokens WCAG AA legible with a perceptually distinct hover delta", () => {
    const css = readGlobalsCssSource();
    const readToken = (name: string): string => {
      const match = new RegExp(`--${name}:\\s*([^;]+);`, "u").exec(css);
      const value = match?.[1]?.trim();
      if (value === undefined) {
        throw new Error(`Missing --${name} declaration in globals.css`);
      }
      return value;
    };

    const scrim = readToken("scrim");
    const scrimSurface = readToken("scrim-surface");
    const scrimSurfaceHover = readToken("scrim-surface-hover");
    const scrimForeground = readToken("scrim-foreground");
    const scrimBorder = readToken("scrim-border");
    const scrimBorderHover = readToken("scrim-border-hover");

    const parsedBorder = parseOklch(scrimBorder);
    const parsedBorderHover = parseOklch(scrimBorderHover);
    expect({
      borderValid: parsedBorder !== null,
      borderHoverValid: parsedBorderHover !== null,
      borderHoverStronger:
        (parsedBorderHover?.alpha ?? 0) > (parsedBorder?.alpha ?? 1),
    }).toStrictEqual({
      borderValid: true,
      borderHoverValid: true,
      borderHoverStronger: true,
    });

    const scrimComposited = compositeOklchEncoded(scrim, [1, 1, 1]);
    const surfaceComposited = compositeOklchEncoded(
      scrimSurface,
      scrimComposited
    );
    const hoverComposited = compositeOklchEncoded(
      scrimSurfaceHover,
      scrimComposited
    );

    expect(
      contrastRatio(scrimForeground, scrimSurface, scrimComposited)
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      contrastRatio(scrimForeground, scrimSurfaceHover, scrimComposited)
    ).toBeGreaterThanOrEqual(4.5);

    const channelDelta = Math.max(
      Math.abs(hoverComposited[0] - surfaceComposited[0]),
      Math.abs(hoverComposited[1] - surfaceComposited[1]),
      Math.abs(hoverComposited[2] - surfaceComposited[2])
    );
    expect(channelDelta).toBeGreaterThanOrEqual(0.08);
  });

  it("scopes rendered contrast pairs strictly to body, muted, and status text (>= 4.5:1)", () => {
    expect(CONTRAST_REQUIREMENTS).toStrictEqual({
      text: { sc: "1.4.3", kind: "text", minimum: 4.5 },
    });

    const ids = RENDERED_CONTRAST_PAIRS.map((pair) => pair.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const pair of RENDERED_CONTRAST_PAIRS) {
      expect(pair.requirement).toBe(CONTRAST_REQUIREMENTS.text);
      expect(DEFAULT_LIGHT_TOKENS[pair.surface]).toBeDefined();
      expect(DEFAULT_DARK_TOKENS[pair.surface]).toBeDefined();
      expect(DEFAULT_LIGHT_TOKENS[pair.foreground.token]).toBeDefined();
      for (const layer of pair.behind ?? []) {
        expect(DEFAULT_LIGHT_TOKENS[layer.token]).toBeDefined();
      }
    }
  });

  it("keeps Pure Neutral default primary #1874DA on #FFFFFF >= 4.5:1 AA and dark --primary-text >= 7:1", () => {
    const darkPrimaryText = DEFAULT_DARK_INTERNAL_TOKENS["primary-text"];
    const darkParsed = parseOklch(darkPrimaryText);

    expect({
      lightPrimaryHex: oklchToHex(DEFAULT_LIGHT_TOKENS.primary),
      darkPrimaryHex: oklchToHex(DEFAULT_DARK_TOKENS.primary),
      lightPrimaryFg: DEFAULT_LIGHT_TOKENS["primary-foreground"],
      darkPrimaryFg: DEFAULT_DARK_TOKENS["primary-foreground"],
      lightPrimaryTextEqualsPrimary:
        DEFAULT_LIGHT_INTERNAL_TOKENS["primary-text"] ===
        DEFAULT_LIGHT_TOKENS.primary,
      darkPrimaryTextInGamut:
        darkParsed !== null &&
        isOklchInSrgbGamut(
          darkParsed.lightness,
          darkParsed.chroma,
          darkParsed.hue
        ),
    }).toStrictEqual({
      lightPrimaryHex: "#1874da",
      darkPrimaryHex: "#1874da",
      lightPrimaryFg: "oklch(1 0 0)",
      darkPrimaryFg: "oklch(1 0 0)",
      lightPrimaryTextEqualsPrimary: true,
      darkPrimaryTextInGamut: true,
    });

    expect(
      contrastRatio(
        DEFAULT_LIGHT_TOKENS["primary-foreground"],
        DEFAULT_LIGHT_TOKENS.primary
      )
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      Math.min(
        contrastRatio(darkPrimaryText, DEFAULT_DARK_TOKENS.background),
        contrastRatio(darkPrimaryText, DEFAULT_DARK_TOKENS.card),
        contrastRatio(darkPrimaryText, DEFAULT_DARK_TOKENS.sidebar)
      )
    ).toBeGreaterThanOrEqual(7);
  });

  it("auto-derives all 29 tokens + internal vars cleanly from minimal 2-seed packs", () => {
    const blue2Seed = parseOrThrow({
      id: "blue-two-seed",
      name: "Blue Two Seed",
      tokens: {
        light: {
          background: "oklch(1 0 0)",
          primary: "oklch(0.565 0.176 255.4)",
        },
        dark: {
          background: "oklch(0.184 0.005 285)",
          primary: "oklch(0.565 0.176 255.4)",
        },
      },
    });
    const resolvedBlueLight = resolveThemeTokens(blue2Seed.pack, "light");

    // Bright yellow primary must auto-pick dark charcoal primary-foreground AND darken light --primary-text for AA.
    const yellow2Seed = parseOrThrow({
      id: "solar-yellow",
      name: "Solar Yellow",
      tint: 2,
      tokens: {
        light: {
          background: "oklch(1 0 0)",
          primary: "oklch(0.84 0.16 90)",
        },
        dark: {
          background: "oklch(0.17 0.005 285)",
          primary: "oklch(0.84 0.16 90)",
        },
      },
    });
    const yellowLight = resolveThemeTokens(yellow2Seed.pack, "light");

    // Dark canvas inside a light-only pack still auto-derives legible light foreground & dark-surface status tokens.
    const darkCanvasOnly = parseOrThrow({
      id: "dark-canvas-2seed",
      name: "Dark Canvas",
      colorScheme: "light",
      tokens: {
        light: {
          background: "oklch(0.2 0 0)",
          primary: "oklch(0.565 0.176 255.4)",
        },
      },
    });

    expect({
      blueWarnings: blue2Seed.warnings,
      bluePrimaryFg: resolvedBlueLight.tokens["primary-foreground"],
      yellowWarnings: yellow2Seed.warnings,
      yellowPrimaryFg: yellowLight.tokens["primary-foreground"],
      darkCanvasWarnings: darkCanvasOnly.warnings,
    }).toStrictEqual({
      blueWarnings: [],
      bluePrimaryFg: "oklch(1 0 0)",
      yellowWarnings: [],
      yellowPrimaryFg: "oklch(0.18 0.006 285)",
      darkCanvasWarnings: [],
    });
    expect(
      contrastRatio(
        yellowLight.internal["primary-text"],
        yellowLight.tokens.background
      )
    ).toBeGreaterThanOrEqual(4.5);
  });

  it("enforces primary reverse-tinting rules: 0% light background lock, sidebar/card/border tint, and neutral unfocused selection", () => {
    const untinted = resolveThemeTokens(
      {
        id: "neutral-check",
        name: "Neutral Check",
        tint: 0,
        tokens: {
          light: {
            background: "oklch(1 0 0)",
            primary: "oklch(0.565 0.176 255.4)",
          },
          dark: {
            background: "oklch(0.184 0.005 285)",
            primary: "oklch(0.565 0.176 255.4)",
          },
        },
      },
      "light"
    );
    const tintedLight = resolveThemeTokens(
      {
        id: "tinted-check",
        name: "Tinted Check",
        tint: 4,
        tokens: {
          light: {
            background: "oklch(1 0 0)",
            primary: "oklch(0.565 0.176 255.4)",
          },
          dark: {
            background: "oklch(0.184 0.005 285)",
            primary: "oklch(0.565 0.176 255.4)",
          },
        },
      },
      "light"
    );
    const tintedDark = resolveThemeTokens(
      {
        id: "tinted-check",
        name: "Tinted Check",
        tint: 4,
        tokens: {
          dark: {
            background: "oklch(0.184 0.005 285)",
            primary: "oklch(0.565 0.176 255.4)",
          },
        },
      },
      "dark"
    );

    const sidebarParsed = parseOklch(tintedLight.tokens.sidebar);
    const sidebarAccentParsed = parseOklch(
      tintedLight.tokens["sidebar-accent"]
    );
    const unfocusedParsed = parseOklch(
      tintedLight.internal["sidebar-accent-unfocused"]
    );
    const borderParsed = parseOklch(tintedLight.tokens.border);
    const darkCardUntinted = parseOklch(DEFAULT_DARK_TOKENS.card);
    const darkCardTinted = parseOklch(tintedDark.tokens.card);

    expect({
      lightBackgroundLocked: tintedLight.tokens.background,
      lightCardLocked: tintedLight.tokens.card,
      sidebarHasTint: (sidebarParsed?.chroma ?? 0) > 0.005,
      sidebarAccentStrongerThanSidebar:
        (sidebarAccentParsed?.chroma ?? 0) > (sidebarParsed?.chroma ?? 0),
      unfocusedIsNeutralZeroChroma: unfocusedParsed?.chroma === 0,
      unfocusedMatchesUntinted:
        tintedLight.internal["sidebar-accent-unfocused"] ===
        untinted.internal["sidebar-accent-unfocused"],
      borderTintedBeforeAlpha: (borderParsed?.chroma ?? 0) > 0,
      darkCardHasTint:
        (darkCardTinted?.chroma ?? 0) > (darkCardUntinted?.chroma ?? 0),
    }).toStrictEqual({
      lightBackgroundLocked: "oklch(1 0 0)",
      lightCardLocked: "oklch(1 0 0)",
      sidebarHasTint: true,
      sidebarAccentStrongerThanSidebar: true,
      unfocusedIsNeutralZeroChroma: true,
      unfocusedMatchesUntinted: true,
      borderTintedBeforeAlpha: true,
      darkCardHasTint: true,
    });
    expect(borderParsed?.alpha).toBeCloseTo(0.08, 3);
  });

  it("forces unfocused sidebar selection to true 0-chroma neutral gray across tinted packs", () => {
    const pineMist = BUILTIN_THEME_PACKS.find(
      (pack) => pack.id === "pine-mist"
    );
    expect(pineMist).toBeDefined();
    if (pineMist === undefined) {
      return;
    }

    for (const appearance of ["light", "dark"] as const) {
      const unfocused = resolveThemeTokens(pineMist, appearance).internal[
        "sidebar-accent-unfocused"
      ];
      expect(parseOklch(unfocused)?.chroma).toBe(0);
      expect(parseOklch(unfocused)?.hue).toBe(0);
    }

    expect(
      parseOklch(DEFAULT_DARK_INTERNAL_TOKENS["sidebar-accent-unfocused"])
        ?.chroma
    ).toBe(0);
    expect(
      parseOklch(DEFAULT_DARK_INTERNAL_TOKENS["sidebar-accent-unfocused"])?.hue
    ).toBe(0);
  });

  it("does not fail on subtle borders, focus rings, or muted surface fills", () => {
    const result = parseOrThrow({
      id: "subtle-chrome",
      name: "Subtle Chrome",
      colorScheme: "light",
      tokens: {
        light: {
          border: "oklch(0.97 0 0)",
          input: "oklch(0.97 0 0)",
          ring: "oklch(0.95 0 0)",
          muted: "oklch(0.97 0 0)",
        },
      },
    });
    expect(result.warnings).toStrictEqual([]);
  });

  it("flags low-contrast explicit muted and status text overrides", () => {
    const result = parseOrThrow({
      id: "pale-text",
      name: "Pale Text",
      colorScheme: "light",
      tokens: {
        light: {
          "muted-foreground": "oklch(0.85 0 0)",
          "warning-foreground": "oklch(0.88 0.08 75)",
        },
      },
    });
    expect(result.warnings).toContainEqual(
      expect.objectContaining({
        appearance: "light",
        pairId: "muted-foreground-on-background",
        sc: "1.4.3",
        kind: "text",
        minimum: 4.5,
      })
    );
    expect(result.warnings).toContainEqual(
      expect.objectContaining({
        appearance: "light",
        pairId: "warning-foreground-on-warning-10-over-card",
        sc: "1.4.3",
        kind: "text",
        minimum: 4.5,
      })
    );
  });

  it.each([
    ["oklch(0.62 0 0)", "oklch(1 0 0)", 3.64],
    ["oklch(62% 0 0 / 50%)", "oklch(1 0 0)", 1.77],
    ["oklch(0.535 0 0)", "oklch(0.97 0 0)", 4.74],
    ["oklch(62.7955% 64.4208% 29.234deg)", "oklch(0 0 0)", 5.252],
  ] as const)("measures %s against %s", (foreground, background, expected) => {
    expect(contrastRatio(foreground, background)).toBeCloseTo(expected, 2);
  });

  it.each(BUILTIN_THEME_PACKS)(
    "reports zero text contrast shortfalls and AA primary-text for builtin pack $id",
    (pack) => {
      expect(evaluateThemePackContrast(pack)).toStrictEqual([]);
      for (const appearance of ["light", "dark"] as const) {
        const resolved = resolveThemeTokens(pack, appearance);
        expect(
          contrastRatio(
            resolved.internal["primary-text"],
            resolved.tokens.background
          )
        ).toBeGreaterThanOrEqual(4.5);
        expect(
          contrastRatio(resolved.internal["primary-text"], resolved.tokens.card)
        ).toBeGreaterThanOrEqual(4.5);
      }
    }
  );

  it("keeps non-destructive status tokens in sRGB gamut", () => {
    for (const defaults of [DEFAULT_LIGHT_TOKENS, DEFAULT_DARK_TOKENS]) {
      for (const key of [
        "info",
        "info-foreground",
        "success",
        "success-foreground",
        "warning",
        "warning-foreground",
        "destructive-foreground",
      ] as const) {
        const parsed = parseOklch(defaults[key]);
        expect(parsed).toBeTruthy();
        if (parsed === null) {
          continue;
        }
        expect(
          isOklchInSrgbGamut(parsed.lightness, parsed.chroma, parsed.hue)
        ).toBeTruthy();
      }
    }
    expect(isOklchInSrgbGamut(0.58, 0.45, 252)).toBeFalsy();
  });

  it("composites translucent surfaces over overridden pack background", () => {
    const parsed = parseOrThrow({
      id: "dark-bg-translucent-card",
      name: "Dark Background Translucent Card",
      tokens: {
        light: {
          background: "oklch(0.2 0 0)",
          card: "oklch(1 0 0 / 20%)",
          "card-foreground": "oklch(0.145 0 0)",
        },
      },
    });
    expect(
      evaluateThemePackContrast(parsed.pack).some(
        (v) =>
          v.appearance === "light" && v.pairId === "card-foreground-on-card"
      )
    ).toBeTruthy();
  });

  it("derives ring from primary and neutral aliases cleanly in defaults", () => {
    expect({
      lightRing: DEFAULT_LIGHT_TOKENS.ring,
      darkRing: DEFAULT_DARK_TOKENS.ring,
      lightCardFg: DEFAULT_LIGHT_TOKENS["card-foreground"],
      darkCardFg: DEFAULT_DARK_TOKENS["card-foreground"],
      lightSidebarAccentFg: DEFAULT_LIGHT_TOKENS["sidebar-accent-foreground"],
      darkSidebarAccentFg: DEFAULT_DARK_TOKENS["sidebar-accent-foreground"],
    }).toStrictEqual({
      lightRing: DEFAULT_LIGHT_TOKENS.primary,
      darkRing: DEFAULT_DARK_TOKENS.primary,
      lightCardFg: DEFAULT_LIGHT_TOKENS.foreground,
      darkCardFg: DEFAULT_DARK_TOKENS.foreground,
      lightSidebarAccentFg: DEFAULT_LIGHT_TOKENS["sidebar-foreground"],
      darkSidebarAccentFg: DEFAULT_DARK_TOKENS["sidebar-foreground"],
    });
  });

  it("parses :root and .dark OKLCH tokens, chained var(--...) aliases, and color-mix(in oklab, ...)", () => {
    const parsed = parseGlobalsCssTokens(`
      :root { --hairline: 1px; }
      @media (min-resolution: 2dppx) { :root { --hairline: 0.5px; } }
      :root {
        --background: oklch(1 0 0);
        --foreground: oklch(0.18 0 0);
        --primary: oklch(0.565 0.176 255.4);
        --border: color-mix(in oklab, var(--foreground) 8%, transparent);
        --muted: color-mix(in oklab, var(--foreground) 4%, var(--background));
        --ring: var(--primary);
        --primary-text: var(--primary);
      }
      .dark {
        --background: oklch(0.184 0.005 285);
        --foreground: oklch(0.955 0.005 285);
        --primary: oklch(0.565 0.176 255.4);
        --border: color-mix(in oklab, var(--foreground) 8%, transparent);
        --muted: color-mix(in oklab, var(--foreground) 6%, var(--background));
        --ring: var(--primary);
        --primary-text: oklch(0.725 0.1448 255.4);
      }
    `);
    expect(parsed.light).toMatchObject({
      background: "oklch(1 0 0)",
      primary: "oklch(0.565 0.176 255.4)",
      border: "oklch(0.18 0 0 / 8%)",
      ring: "oklch(0.565 0.176 255.4)",
    });
    expect(parsed.internal.light["primary-text"]).toBe(
      "oklch(0.565 0.176 255.4)"
    );
    expect(parseOklch(parsed.light.muted ?? "")?.lightness).toBeCloseTo(
      0.9672,
      3
    );
    expect(parsed.dark).toMatchObject({
      background: "oklch(0.184 0.005 285)",
      primary: "oklch(0.565 0.176 255.4)",
      border: "oklch(0.955 0.005 285 / 8%)",
      ring: "oklch(0.565 0.176 255.4)",
    });
    expect(parsed.internal.dark["primary-text"]).toBe(
      "oklch(0.725 0.1448 255.4)"
    );
  });

  it.each([
    { unknown: "oklch(0 0 0)" },
    { "sidebar-primary": "oklch(0.565 0.176 255.4)" },
    { "sidebar-primary-foreground": "oklch(1 0 0)" },
    { "sidebar-border": "oklch(0.2 0 0 / 8%)" },
    { "sidebar-ring": "oklch(0.565 0.176 255.4)" },
    { "sidebar-hover": "oklch(0.94 0 0)" },
    { "primary-text": "oklch(0.565 0.176 255.4)" },
    { "status-info": "oklch(0.58 0.16 252)" },
    { hairline: "oklch(0 0 0 / 7%)" },
    { ring: "white" },
    { ring: "oklch(1 0 0); color: red" },
  ])(
    "rejects invalid, internal, or removed overrides before measuring contrast: %o",
    (light) => {
      expect(
        parseThemePack({ id: "invalid", name: "Invalid", tokens: { light } }).ok
      ).toBeFalsy();
    }
  );
});
