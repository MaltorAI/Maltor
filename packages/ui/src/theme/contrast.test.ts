import { describe, expect, it } from "vitest";

import { ACCENT_PRESETS } from "./accents";
import { BUILTIN_THEME_PACKS } from "./catalog";
import { isOklchInSrgbGamut, parseOklch } from "./color-math";
import {
  CONTRAST_REQUIREMENTS,
  contrastRatio,
  DEFAULT_DARK_TOKENS,
  DEFAULT_LIGHT_TOKENS,
  evaluateThemePackContrast,
  parseGlobalsCssTokens,
  RENDERED_CONTRAST_PAIRS,
} from "./contrast";
import { parseThemePack } from "./schema";

const parseOrThrow = (pack: unknown) => {
  const result = parseThemePack(pack);
  if (!result.ok) {
    throw new Error(result.error);
  }
  return result;
};

describe("theme contrast guards", () => {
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

  it("flags low-contrast body, muted, and status text overrides", () => {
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
    "reports zero text contrast shortfalls for builtin pack $id",
    (pack) => {
      expect(evaluateThemePackContrast(pack)).toStrictEqual([]);
    }
  );

  it.each(ACCENT_PRESETS.filter((preset) => preset.tokens !== undefined))(
    "keeps accent preset $id primary-foreground >= 4.5:1 and in sRGB gamut",
    (preset) => {
      for (const appearance of ["light", "dark"] as const) {
        const pair = preset.tokens?.[appearance];
        expect(pair).toBeDefined();
        if (pair === undefined) {
          continue;
        }
        const parsed = parseOklch(pair.primary);
        expect(parsed).toBeTruthy();
        if (parsed === null) {
          continue;
        }
        expect(
          isOklchInSrgbGamut(parsed.lightness, parsed.chroma, parsed.hue)
        ).toBeTruthy();
        expect(
          contrastRatio(pair["primary-foreground"], pair.primary)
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

  it("parses :root and .dark OKLCH tokens and var(--...) aliases from CSS text", () => {
    const parsed = parseGlobalsCssTokens(`
      :root { --hairline: 1px; }
      @media (min-resolution: 2dppx) { :root { --hairline: 0.5px; } }
      :root {
        --background: oklch(1 0 0);
        --primary: oklch(0.205 0 0);
        --sidebar-primary: var(--primary);
      }
      .dark {
        --background: oklch(0.145 0 0);
        --primary: oklch(0.922 0 0);
        --sidebar-primary: var(--primary);
      }
    `);
    expect(parsed).toStrictEqual({
      light: {
        background: "oklch(1 0 0)",
        primary: "oklch(0.205 0 0)",
        "sidebar-primary": "oklch(0.205 0 0)",
      },
      dark: {
        background: "oklch(0.145 0 0)",
        primary: "oklch(0.922 0 0)",
        "sidebar-primary": "oklch(0.922 0 0)",
      },
    });
  });

  it.each([
    { unknown: "oklch(0 0 0)" },
    { "status-info": "oklch(0.58 0.16 252)" },
    { hairline: "oklch(0 0 0 / 7%)" },
    { ring: "white" },
    { ring: "oklch(1 0 0); color: red" },
  ])(
    "rejects invalid or removed overrides before measuring contrast: %o",
    (light) => {
      expect(
        parseThemePack({ id: "invalid", name: "Invalid", tokens: { light } }).ok
      ).toBeFalsy();
    }
  );
});
