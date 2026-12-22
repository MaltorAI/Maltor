import { describe, expect, it } from "vitest";

import { BUILTIN_THEME_PACKS } from "./catalog";
import { compositeOklchEncoded } from "./color-math";
import {
  contrastRatio,
  DEFAULT_DARK_TOKENS,
  DEFAULT_LIGHT_TOKENS,
  evaluateThemePackContrast,
  parseOklch,
} from "./contrast";
import { parseThemePack } from "./schema";

const scaleAlpha = (color: string, factor: number): string => {
  const parsed = parseOklch(color);
  if (parsed === null) {
    throw new Error(`Invalid OKLCH token: ${color}`);
  }
  return `oklch(${parsed.lightness} ${parsed.chroma} ${parsed.hue} / ${Number((parsed.alpha * factor).toFixed(4))})`;
};

describe("theme contrast guards", () => {
  it("accepts low-contrast overrides with warnings for the supported appearance", () => {
    const result = parseThemePack({
      id: "faint",
      name: "Faint",
      colorScheme: "light",
      tokens: {
        light: { ring: "oklch(1 0 0)" },
        dark: { ring: "oklch(0 0 0)" },
      },
    });
    expect(result).toMatchObject({
      ok: true,
    });
    if (!result.ok) {
      throw new Error("Valid pack was rejected");
    }
    expect(result.warnings).toContainEqual({
      appearance: "light",
      foregroundToken: "ring",
      backgroundToken: "background",
      minimum: 3,
      kind: "focus",
      ratio: 1,
    });
    expect(result.ok && result.warnings).toHaveLength(4);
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
    "meets core contrast thresholds in both modes for $id",
    (pack) => {
      expect(evaluateThemePackContrast(pack)).toStrictEqual([]);
    }
  );

  it("meets WCAG AA contrast on base-rhea bg-input/50 surfaces across all built-in packs", () => {
    const failures: string[] = [];

    for (const pack of BUILTIN_THEME_PACKS) {
      for (const appearance of ["light", "dark"] as const) {
        const defaults =
          appearance === "light" ? DEFAULT_LIGHT_TOKENS : DEFAULT_DARK_TOKENS;
        const tokens = { ...defaults, ...pack.tokens[appearance] };
        const baseCanvas = compositeOklchEncoded(
          defaults.background,
          [1, 1, 1]
        );
        const bgCanvas = compositeOklchEncoded(tokens.background, baseCanvas);
        const cardCanvas = compositeOklchEncoded(tokens.card, bgCanvas);
        const inputHalf = scaleAlpha(tokens.input, 0.5);

        for (const [surfaceName, canvas] of [
          ["background", bgCanvas],
          ["card", cardCanvas],
        ] as const) {
          const fgRatio = contrastRatio(tokens.foreground, inputHalf, canvas);
          const mutedRatio = contrastRatio(
            tokens["muted-foreground"],
            inputHalf,
            canvas
          );
          if (fgRatio < 4.5) {
            failures.push(
              `${pack.id}/${appearance}/fg-on-input50(${surfaceName})=${fgRatio.toFixed(2)}`
            );
          }
          if (mutedRatio < 4.5) {
            failures.push(
              `${pack.id}/${appearance}/muted-on-input50(${surfaceName})=${mutedRatio.toFixed(2)}`
            );
          }
        }
      }
    }

    expect(failures).toStrictEqual([]);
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
