import { describe, expect, it } from "vitest";

import { BUILTIN_THEME_PACKS } from "./catalog";
import { isOklchInSrgbGamut, parseOklch } from "./color-math";
import {
  CONTRAST_REQUIREMENTS,
  contrastRatio,
  DEFAULT_DARK_TOKENS,
  DEFAULT_LIGHT_TOKENS,
  evaluateThemePackContrast,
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
  it("tags each registered pair with its WCAG criterion and minimum by content kind", () => {
    expect(CONTRAST_REQUIREMENTS).toStrictEqual({
      text: { sc: "1.4.3", kind: "text", minimum: 4.5 },
      "large-text": { sc: "1.4.3", kind: "large-text", minimum: 3 },
      "non-text": { sc: "1.4.11", kind: "non-text", minimum: 3 },
    });

    const ids = RENDERED_CONTRAST_PAIRS.map((pair) => pair.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const pair of RENDERED_CONTRAST_PAIRS) {
      expect(pair.requirement).toBe(
        CONTRAST_REQUIREMENTS[pair.requirement.kind]
      );
      expect(DEFAULT_LIGHT_TOKENS[pair.surface]).toBeDefined();
      expect(DEFAULT_DARK_TOKENS[pair.surface]).toBeDefined();
      expect(DEFAULT_LIGHT_TOKENS[pair.foreground.token]).toBeDefined();
      for (const layer of pair.behind ?? []) {
        expect(DEFAULT_LIGHT_TOKENS[layer.token]).toBeDefined();
      }
    }
  });

  it("gates only rendered pairs, including translucent fill and border stacks", () => {
    const ids = new Set(RENDERED_CONTRAST_PAIRS.map((pair) => pair.id));

    expect(
      [
        // The unrendered white-text-on-status-solid and unused sidebar-ring pairs are gone.
        "primary-foreground-on-status-warning",
        "primary-foreground-on-destructive",
        "sidebar-ring-on-sidebar",
        "sidebar-ring-on-sidebar-accent",
        // Upstream shadcn destructive translucent tints and dark /50 invalid border are accepted deviations.
        "destructive-on-destructive-10-over-card",
        "destructive-on-destructive-20-over-card",
        "destructive-on-destructive-30-over-card",
        "destructive-50-border-on-background",
        "destructive-50-border-on-card",
        // Retained destructive, status, dark field fill, and 6-surface focus-ring pairs.
        "destructive-on-background",
        "destructive-on-card",
        "destructive-border-on-background",
        "destructive-border-on-card",
        "status-success-foreground-on-popover",
        "status-success-on-popover",
        "status-success-on-status-success-subtle",
        "foreground-on-input-30-over-card",
        "muted-foreground-on-input-30-over-card",
        "foreground-on-input-50-over-card",
        "ring-on-popover",
        "ring-on-sidebar",
      ].map((id) => ids.has(id))
    ).toStrictEqual([
      false,
      false,
      false,
      false,
      false,
      false,
      false,
      false,
      false,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
    ]);

    const inputFillPairs = RENDERED_CONTRAST_PAIRS.filter((pair) =>
      pair.id.includes("-on-input-")
    );
    expect(
      inputFillPairs.every(
        (pair) =>
          pair.appearances?.length === 1 && pair.appearances[0] === "dark"
      )
    ).toBeTruthy();

    // Only the real primary button pairs `primary-foreground` with `primary`.
    expect(
      RENDERED_CONTRAST_PAIRS.filter(
        (pair) => pair.foreground.token === "primary-foreground"
      ).map((pair) => pair.surface)
    ).toStrictEqual(["primary"]);
  });

  it("accepts low-contrast ring overrides with 1.4.11 warnings per rendered ring surface", () => {
    const result = parseOrThrow({
      id: "faint",
      name: "Faint",
      colorScheme: "light",
      tokens: {
        light: { ring: "oklch(1 0 0)" },
      },
    });
    expect(result.warnings).toContainEqual({
      appearance: "light",
      pairId: "ring-on-background",
      sc: "1.4.11",
      kind: "non-text",
      minimum: 3,
      ratio: 1,
    });
    expect(
      result.warnings
        .filter((warning) => warning.pairId.startsWith("ring-on-"))
        .map((warning) => warning.pairId)
        .toSorted()
    ).toStrictEqual([
      "ring-on-accent",
      "ring-on-background",
      "ring-on-card",
      "ring-on-muted",
      "ring-on-popover",
      "ring-on-sidebar",
    ]);
  });

  it("gates status solid as a 1.4.11 non-text graphic instead of white text on a fill", () => {
    const result = parseOrThrow({
      id: "pale-status",
      name: "Pale Status",
      colorScheme: "light",
      tokens: {
        light: { "status-warning": "oklch(0.97 0.05 80)" },
      },
    });
    expect(
      result.warnings.filter((warning) =>
        warning.pairId.startsWith("status-warning-on-")
      )
    ).toHaveLength(6);
  });

  it.each([
    ["oklch(0.62 0 0)", "oklch(1 0 0)", 3.64],
    ["oklch(62% 0 0 / 50%)", "oklch(1 0 0)", 1.77],
    ["oklch(0.46 0 0)", "oklch(0.9249 0 0)", 5.71],
    ["oklch(62.7955% 64.4208% 29.234deg)", "oklch(0 0 0)", 5.252],
  ] as const)("measures %s against %s", (foreground, background, expected) => {
    expect(contrastRatio(foreground, background)).toBeCloseTo(expected, 2);
  });

  it.each(BUILTIN_THEME_PACKS)(
    "reports zero contrast shortfalls for $id",
    (pack) => {
      expect(evaluateThemePackContrast(pack)).toStrictEqual([]);
    }
  );

  it("keeps destructive independent from status-danger-foreground overrides", () => {
    const dangerOnly = parseOrThrow({
      id: "danger",
      name: "Danger",
      tokens: { light: { "status-danger-foreground": "oklch(1 0 0)" } },
    });
    expect(
      evaluateThemePackContrast(dangerOnly.pack).some((v) =>
        v.pairId.includes("destructive")
      )
    ).toBeFalsy();
    const explicitDestructive = parseOrThrow({
      id: "danger-explicit",
      name: "Danger Explicit",
      tokens: {
        light: {
          "status-danger-foreground": "oklch(0.47 0.175 24)",
          destructive: "oklch(1 0 0)",
        },
      },
    });
    expect(
      evaluateThemePackContrast(explicitDestructive.pack).some(
        (v) => v.pairId === "destructive-on-background"
      )
    ).toBeTruthy();
  });

  it("keeps status family hues uniform and colors in sRGB gamut", () => {
    for (const defaults of [DEFAULT_LIGHT_TOKENS, DEFAULT_DARK_TOKENS]) {
      for (const family of ["info", "success", "warning", "danger"] as const) {
        const colors = ["solid", "subtle", "border", "foreground"] as const;
        const tokenFor = (slot: (typeof colors)[number]) =>
          defaults[
            (
              {
                solid: `status-${family}`,
                subtle: `status-${family}-subtle`,
                border: `status-${family}-border`,
                foreground: `status-${family}-foreground`,
              } as const
            )[slot] as keyof typeof defaults
          ];
        const hues = colors.map((slot) => parseOklch(tokenFor(slot))?.hue);
        expect(new Set(hues).size).toBe(1);
        for (const slot of colors) {
          const parsed = parseOklch(tokenFor(slot));
          expect(parsed).toBeTruthy();
          if (parsed === null) {
            continue;
          }
          expect(
            isOklchInSrgbGamut(parsed.lightness, parsed.chroma, parsed.hue)
          ).toBeTruthy();
        }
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

  it.each([
    { unknown: "oklch(0 0 0)" },
    { ring: "white" },
    { ring: "oklch(1 0 0); color: red" },
  ])("rejects invalid overrides before measuring contrast: %o", (light) => {
    expect(
      parseThemePack({ id: "invalid", name: "Invalid", tokens: { light } }).ok
    ).toBeFalsy();
  });
});
