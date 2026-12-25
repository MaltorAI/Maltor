import { describe, expect, it } from "vitest";

import {
  clampChromaToSrgbGamut,
  cssColorToHex,
  formatOklch,
  hexToOklch,
  isOklchInSrgbGamut,
  mixOklchInOklab,
  oklchToHex,
  parseOklch,
} from "./color-math";
import { isValidOklchColor } from "./schema";

describe("OKLCH color math and conversions", () => {
  it("converts achromatic extremes accurately", () => {
    expect({
      blackHex: oklchToHex("oklch(0 0 0)"),
      whiteHex: oklchToHex("oklch(1 0 0)"),
      blackOklch: hexToOklch("#000000"),
      whiteOklch: hexToOklch("#ffffff"),
    }).toStrictEqual({
      blackHex: "#000000",
      whiteHex: "#ffffff",
      blackOklch: "oklch(0 0 0)",
      whiteOklch: "oklch(1 0 0)",
    });
  });

  it("round-trips the default Pure Neutral primary #1874DA cleanly", () => {
    expect({
      toHex: oklchToHex("oklch(0.565 0.176 255.4)"),
      inGamut: isOklchInSrgbGamut(0.565, 0.176, 255.4),
      fromHexRoundTrip: oklchToHex(hexToOklch("#1874da") ?? ""),
    }).toStrictEqual({
      toHex: "#1874da",
      inGamut: true,
      fromHexRoundTrip: "#1874da",
    });
  });

  it("handles out-of-gamut chroma via constant-L/H gamut reduction without hue flip", () => {
    const mapped = oklchToHex("oklch(0.65 0.45 250)");
    const parsed = parseOklch(hexToOklch(mapped ?? "#000000") ?? "");
    const clamped = clampChromaToSrgbGamut(0.73, 0.25, 255.4);

    expect(mapped).toMatch(/^#[0-9a-f]{6}$/u);
    expect(parsed?.lightness).toBeCloseTo(0.65, 1);
    expect({
      hueInRange: (parsed?.hue ?? 0) > 220 && (parsed?.hue ?? 0) < 275,
      clampedReduced: clamped > 0.1 && clamped < 0.25,
      clampedInGamut: isOklchInSrgbGamut(0.73, clamped, 255.4),
    }).toStrictEqual({
      hueInRange: true,
      clampedReduced: true,
      clampedInGamut: true,
    });
  });

  it("formats canonical OKLCH strings and computes oklab mixes cleanly", () => {
    expect({
      opaque: formatOklch(0.565, 0.176, 255.4),
      achromatic: formatOklch(0.5, 0, 240),
      translucent: formatOklch(0.18, 0, 0, 0.08),
      alphaMix: mixOklchInOklab("oklch(0.18 0 0)", 8, null),
      surfaceMix: mixOklchInOklab("oklch(0.18 0 0)", 5, "oklch(1 0 0)"),
    }).toStrictEqual({
      opaque: "oklch(0.565 0.176 255.4)",
      achromatic: "oklch(0.5 0 0)",
      translucent: "oklch(0.18 0 0 / 8%)",
      alphaMix: "oklch(0.18 0 0 / 8%)",
      surfaceMix: "oklch(0.959 0 0)",
    });
  });

  it("preserves alpha when requested and composites in linear light otherwise", () => {
    expect([
      oklchToHex("oklch(0.5 0.14 252 / 0%)", { preserveAlpha: true }),
      oklchToHex("oklch(0.5 0.14 252 / 50%)", { preserveAlpha: true }),
      oklchToHex("oklch(0.5 0.14 252 / 100%)", { preserveAlpha: true }),
    ]).toStrictEqual([
      expect.stringMatching(/^#[0-9a-f]{6}00$/u),
      expect.stringMatching(/^#[0-9a-f]{6}80$/u),
      expect.stringMatching(/^#[0-9a-f]{6}$/u),
    ]);

    expect({
      alpha0: oklchToHex("oklch(0 0 0 / 0%)", { backdrop: [1, 1, 1] }),
      alpha50: oklchToHex("oklch(0 0 0 / 50%)", { backdrop: [1, 1, 1] }),
      alpha100: oklchToHex("oklch(0 0 0 / 100%)", { backdrop: [1, 1, 1] }),
    }).toStrictEqual({
      alpha0: "#ffffff",
      alpha50: "#bcbcbc",
      alpha100: "#000000",
    });
  });

  it("round-trips hex <-> OKLCH across hues, hue wrapping, and alpha preservation", () => {
    let maxChannelDelta = 0;
    for (const hex of [
      "#1874da",
      "#1d4ed8",
      "#dc2626",
      "#15803d",
      "#ca8a04",
      "#7e22ce",
      "#0f766e",
    ]) {
      const oklch = hexToOklch(hex) ?? "";
      const back = oklchToHex(oklch) ?? "#000000";
      if (!isValidOklchColor(oklch)) {
        maxChannelDelta = Number.POSITIVE_INFINITY;
        continue;
      }
      for (const offset of [1, 3, 5]) {
        const expectedByte = Number.parseInt(hex.slice(offset, offset + 2), 16);
        const actualByte = Number.parseInt(back.slice(offset, offset + 2), 16);
        maxChannelDelta = Math.max(
          maxChannelDelta,
          Math.abs(actualByte - expectedByte)
        );
      }
    }

    expect(maxChannelDelta).toBeLessThanOrEqual(1);

    const withAlpha = hexToOklch("#1d4ed8", 0.35);
    expect(withAlpha).toMatch(/\/ 35%\)$/u);
    expect(isValidOklchColor(withAlpha ?? "")).toBeTruthy();

    expect(oklchToHex("oklch(0.6 0.12 0)")).toBe(
      oklchToHex("oklch(0.6 0.12 360)")
    );
  });

  it("parses cssColorToHex across oklch, hex, and rgb/rgba syntax", () => {
    expect({
      oklch: cssColorToHex("oklch(1 0 0)"),
      shortHex: cssColorToHex("#abc"),
      alphaHex: cssColorToHex("#11223380", { preserveAlpha: true }),
      rgb: cssColorToHex("rgb(255, 128, 0)"),
      rgbaComma: cssColorToHex("rgba(16, 32, 48, 0.5)", {
        preserveAlpha: true,
      }),
      rgbSpace: cssColorToHex("rgb(16 32 48 / 50%)", { preserveAlpha: true }),
      invalid: cssColorToHex("not-a-color"),
      empty: cssColorToHex(""),
    }).toStrictEqual({
      oklch: "#ffffff",
      shortHex: "#aabbcc",
      alphaHex: "#11223380",
      rgb: "#ff8000",
      rgbaComma: "#10203080",
      rgbSpace: "#10203080",
      invalid: null,
      empty: null,
    });
  });
});
