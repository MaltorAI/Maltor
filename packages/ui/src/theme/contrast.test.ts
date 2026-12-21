import { describe, expect, it } from "vitest";

import { BUILTIN_THEME_PACKS } from "./catalog";
import { contrastRatio, evaluateThemePackContrast } from "./contrast";
import { parseThemePack } from "./schema";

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
