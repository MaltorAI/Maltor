const OKLCH_PATTERN =
  /^[ \t]*oklch\([ \t]*(?<lightness>[0-9]+(?:\.[0-9]+)?%?)[ \t]+(?<chroma>[0-9]+(?:\.[0-9]+)?%?)[ \t]+(?<hue>[0-9]+(?:\.[0-9]+)?(?:deg)?)(?:[ \t]*\/[ \t]*(?<alpha>[0-9]+(?:\.[0-9]+)?%?))?[ \t]*\)[ \t]*$/iu;

const HEX_PATTERN =
  /^#(?<hex>[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/iu;

const RGB_COMMA_PATTERN =
  /^rgba?\(\s*(?<r>[0-9]+(?:\.[0-9]+)?)\s*,\s*(?<g>[0-9]+(?:\.[0-9]+)?)\s*,\s*(?<b>[0-9]+(?:\.[0-9]+)?)(?:\s*,\s*(?<a>[0-9]+(?:\.[0-9]+)?%?))?\s*\)$/iu;

const RGB_SPACE_PATTERN =
  /^rgba?\(\s*(?<r>[0-9]+(?:\.[0-9]+)?)\s+(?<g>[0-9]+(?:\.[0-9]+)?)\s+(?<b>[0-9]+(?:\.[0-9]+)?)(?:\s*\/\s*(?<a>[0-9]+(?:\.[0-9]+)?%?))?\s*\)$/iu;

export type RgbTuple = readonly [number, number, number];

export interface ParsedOklch {
  readonly lightness: number;
  readonly chroma: number;
  readonly hue: number;
  readonly alpha: number;
}

export interface HexConversionOptions {
  /** Preserve alpha as 8-digit `#rrggbbaa` instead of compositing over `backdrop`. */
  readonly preserveAlpha?: boolean;
  /** Encoded sRGB `[0..1]` backdrop used when compositing translucent colors into opaque `#rrggbb`. */
  readonly backdrop?: RgbTuple;
}

const WHITE_RGB: RgbTuple = [1, 1, 1];
const GAMUT_SEARCH_ITERATIONS = 24;

const parseUnitNumber = (raw: string, unitMax: number): number | null => {
  if (raw.endsWith("%")) {
    const pct = Number(raw.slice(0, -1));
    if (!Number.isFinite(pct) || pct < 0 || pct > 100) {
      return null;
    }
    return pct / 100;
  }
  const num = Number(raw);
  if (!Number.isFinite(num) || num < 0 || num > unitMax) {
    return null;
  }
  return num;
};

const roundTrim = (value: number, decimals: number): string => {
  const factor = 10 ** decimals;
  const rounded = Math.round(value * factor) / factor;
  const normalized = Object.is(rounded, -0) ? 0 : rounded;
  return String(normalized);
};

/** Formats numeric OKLCH components into a canonical CSS Color 4 `oklch(...)` string. */
export const formatOklch = (
  lightness: number,
  chroma: number,
  hue: number,
  alpha = 1
): string => {
  const clampedL = Math.max(0, Math.min(1, lightness));
  const cleanC = chroma < 1e-6 ? 0 : Math.max(0, chroma);
  let cleanH = 0;
  if (cleanC > 0) {
    const wrapped = ((hue % 360) + 360) % 360;
    cleanH = Math.round(wrapped * 10) / 10 >= 360 ? 0 : wrapped;
  }
  const clampedAlpha = Math.max(0, Math.min(1, alpha));
  const lStr = roundTrim(clampedL, 4);
  const cStr = roundTrim(cleanC, 4);
  const hStr = cleanC === 0 ? "0" : roundTrim(cleanH, 1);
  return clampedAlpha < 1
    ? `oklch(${lStr} ${cStr} ${hStr} / ${roundTrim(clampedAlpha * 100, 1)}%)`
    : `oklch(${lStr} ${cStr} ${hStr})`;
};

/** Parses and validates a strict single-line CSS Color 4 `oklch(...)` string. */
export const parseOklch = (value: string): ParsedOklch | null => {
  const groups = OKLCH_PATTERN.exec(value)?.groups;
  if (
    groups?.lightness === undefined ||
    groups.chroma === undefined ||
    groups.hue === undefined
  ) {
    return null;
  }
  const lightness = parseUnitNumber(groups.lightness, 1);
  const chroma = parseUnitNumber(groups.chroma, 0.5);
  const hue = Number(groups.hue.toLowerCase().replace("deg", ""));
  const alpha =
    groups.alpha === undefined ? 1 : parseUnitNumber(groups.alpha, 1);
  if (lightness === null || chroma === null || hue > 360 || alpha === null) {
    return null;
  }
  // CSS Color 4 maps 100% OKLCH chroma to 0.4.
  return {
    lightness,
    chroma: groups.chroma.endsWith("%") ? chroma * 0.4 : chroma,
    hue,
    alpha,
  };
};

/** Computes CSS Color 4 `color-mix(in oklab, <color> <weightPct>%, <other|transparent>)`. */
export const mixOklchInOklab = (
  color: string,
  weightPct: number,
  other: string | null
): string => {
  const first = parseOklch(color);
  if (first === null) {
    throw new TypeError(`Invalid OKLCH token: ${color}`);
  }
  const t = Math.max(0, Math.min(1, weightPct / 100));
  if (other === null) {
    return formatOklch(
      first.lightness,
      first.chroma,
      first.hue,
      first.alpha * t
    );
  }
  const second = parseOklch(other);
  if (second === null) {
    throw new TypeError(`Invalid OKLCH token: ${other}`);
  }
  const rad1 = (first.hue * Math.PI) / 180;
  const rad2 = (second.hue * Math.PI) / 180;
  const a1 = first.chroma * Math.cos(rad1);
  const b1 = first.chroma * Math.sin(rad1);
  const a2 = second.chroma * Math.cos(rad2);
  const b2 = second.chroma * Math.sin(rad2);
  const outAlpha = first.alpha * t + second.alpha * (1 - t);
  if (outAlpha <= 0) {
    return "oklch(0 0 0 / 0%)";
  }
  const w1 = (first.alpha * t) / outAlpha;
  const w2 = (second.alpha * (1 - t)) / outAlpha;
  const outL = first.lightness * w1 + second.lightness * w2;
  const outA = a1 * w1 + a2 * w2;
  const outB = b1 * w1 + b2 * w2;
  const outC = Math.hypot(outA, outB);
  const outH = outC < 1e-6 ? 0 : (Math.atan2(outB, outA) * 180) / Math.PI;
  return formatOklch(outL, outC, outH, outAlpha);
};

/** Encodes a linear sRGB channel `[0..1]` using the IEC 61966-2-1 transfer function. */
export const encodeSrgbChannel = (linear: number): number => {
  const channel = Math.max(0, Math.min(1, linear));
  return channel <= 0.0031308
    ? 12.92 * channel
    : 1.055 * channel ** (1 / 2.4) - 0.055;
};

/** Decodes an encoded sRGB channel `[0..1]` into linear light. */
export const decodeSrgbChannel = (encoded: number): number => {
  const channel = Math.max(0, Math.min(1, encoded));
  return channel <= 0.04045
    ? channel / 12.92
    : ((channel + 0.055) / 1.055) ** 2.4;
};

const rawOklchToLinearSrgb = (
  lightness: number,
  chroma: number,
  hue: number
): RgbTuple => {
  const radians = (hue * Math.PI) / 180;
  const a = chroma * Math.cos(radians);
  const b = chroma * Math.sin(radians);
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
};

const isInSrgbGamut = ([r, g, b]: RgbTuple): boolean =>
  r >= 0 && r <= 1 && g >= 0 && g <= 1 && b >= 0 && b <= 1;

/** Returns true when an OKLCH color converts directly into linear sRGB [0, 1] without gamut clipping. */
export const isOklchInSrgbGamut = (
  lightness: number,
  chroma: number,
  hue: number
): boolean => isInSrgbGamut(rawOklchToLinearSrgb(lightness, chroma, hue));

/**
 * Returns the maximum chroma `<= maxChroma` at constant lightness and hue that fits
 * directly inside the sRGB gamut without clipping.
 */
export const clampChromaToSrgbGamut = (
  lightness: number,
  maxChroma: number,
  hue: number
): number => {
  if (lightness <= 0 || lightness >= 1 || maxChroma <= 0) {
    return 0;
  }
  if (isInSrgbGamut(rawOklchToLinearSrgb(lightness, maxChroma, hue))) {
    return maxChroma;
  }
  let low = 0;
  let high = maxChroma;
  for (let i = 0; i < GAMUT_SEARCH_ITERATIONS; i += 1) {
    const mid = (low + high) / 2;
    if (isInSrgbGamut(rawOklchToLinearSrgb(lightness, mid, hue))) {
      low = mid;
    } else {
      high = mid;
    }
  }
  return low;
};

/**
 * Converts OKLCH into in-gamut linear sRGB via constant-lightness/hue chroma
 * binary search (CSS Color 4 gamut reduction), avoiding hue shifts from
 * per-channel RGB clamping.
 */
export const oklchToLinearSrgb = (
  lightness: number,
  chroma: number,
  hue: number
): RgbTuple => {
  if (lightness <= 0) {
    return [0, 0, 0];
  }
  if (lightness >= 1) {
    return [1, 1, 1];
  }
  const direct = rawOklchToLinearSrgb(lightness, chroma, hue);
  if (isInSrgbGamut(direct) || chroma <= 0) {
    return [
      Math.max(0, Math.min(1, direct[0])),
      Math.max(0, Math.min(1, direct[1])),
      Math.max(0, Math.min(1, direct[2])),
    ];
  }

  const clampedChroma = clampChromaToSrgbGamut(lightness, chroma, hue);
  const best = rawOklchToLinearSrgb(lightness, clampedChroma, hue);
  return [
    Math.max(0, Math.min(1, best[0])),
    Math.max(0, Math.min(1, best[1])),
    Math.max(0, Math.min(1, best[2])),
  ];
};

/** Composites a validated OKLCH token in encoded sRGB (matches existing WCAG contrast baseline). */
export const compositeOklchEncoded = (
  value: string,
  backdropEncoded: RgbTuple
): RgbTuple => {
  const color = parseOklch(value);
  if (color === null) {
    throw new TypeError("Expected a validated OKLCH token");
  }
  const raw = rawOklchToLinearSrgb(color.lightness, color.chroma, color.hue);
  const mix = (linearChannel: number, base: number) =>
    encodeSrgbChannel(linearChannel) * color.alpha + base * (1 - color.alpha);
  return [
    mix(raw[0], backdropEncoded[0]),
    mix(raw[1], backdropEncoded[1]),
    mix(raw[2], backdropEncoded[2]),
  ];
};

/** Composites an encoded sRGB + alpha color over an encoded sRGB backdrop in linear light. */
const compositeLinearOverEncodedBackdrop = (
  fgLinear: RgbTuple,
  alpha: number,
  backdropEncoded: RgbTuple
): RgbTuple => {
  if (alpha >= 1) {
    return [
      encodeSrgbChannel(fgLinear[0]),
      encodeSrgbChannel(fgLinear[1]),
      encodeSrgbChannel(fgLinear[2]),
    ];
  }
  const bgLinear: RgbTuple = [
    decodeSrgbChannel(backdropEncoded[0]),
    decodeSrgbChannel(backdropEncoded[1]),
    decodeSrgbChannel(backdropEncoded[2]),
  ];
  return [
    encodeSrgbChannel(fgLinear[0] * alpha + bgLinear[0] * (1 - alpha)),
    encodeSrgbChannel(fgLinear[1] * alpha + bgLinear[1] * (1 - alpha)),
    encodeSrgbChannel(fgLinear[2] * alpha + bgLinear[2] * (1 - alpha)),
  ];
};

const toHexByte = (unit: number): string =>
  Math.round(Math.max(0, Math.min(1, unit)) * 255)
    .toString(16)
    .padStart(2, "0");

const formatEncodedRgbToHex = (
  rgb: RgbTuple,
  alpha: number,
  preserveAlpha: boolean
): string => {
  const base = `#${toHexByte(rgb[0])}${toHexByte(rgb[1])}${toHexByte(rgb[2])}`;
  if (preserveAlpha && alpha < 1) {
    return `${base}${toHexByte(alpha)}`;
  }
  return base;
};

/** Parses `#rgb`, `#rgba`, `#rrggbb`, or `#rrggbbaa` into encoded sRGB `[0..1]` + alpha. */
export const parseHexColor = (
  value: string
): { readonly rgb: RgbTuple; readonly alpha: number } | null => {
  const hex = HEX_PATTERN.exec(value.trim())?.groups?.hex;
  if (hex === undefined) {
    return null;
  }
  if (hex.length === 3 || hex.length === 4) {
    const r = Number.parseInt(hex.slice(0, 1).repeat(2), 16) / 255;
    const g = Number.parseInt(hex.slice(1, 2).repeat(2), 16) / 255;
    const b = Number.parseInt(hex.slice(2, 3).repeat(2), 16) / 255;
    const a =
      hex.length === 4
        ? Number.parseInt(hex.slice(3, 4).repeat(2), 16) / 255
        : 1;
    return { rgb: [r, g, b], alpha: a };
  }
  const r = Number.parseInt(hex.slice(0, 2), 16) / 255;
  const g = Number.parseInt(hex.slice(2, 4), 16) / 255;
  const b = Number.parseInt(hex.slice(4, 6), 16) / 255;
  const a = hex.length === 8 ? Number.parseInt(hex.slice(6, 8), 16) / 255 : 1;
  return { rgb: [r, g, b], alpha: a };
};

const parseRgbColor = (
  value: string
): { readonly rgb: RgbTuple; readonly alpha: number } | null => {
  const trimmed = value.trim();
  const match =
    RGB_COMMA_PATTERN.exec(trimmed) ?? RGB_SPACE_PATTERN.exec(trimmed);
  const groups = match?.groups;
  if (
    groups?.r === undefined ||
    groups.g === undefined ||
    groups.b === undefined
  ) {
    return null;
  }
  const r = Number(groups.r);
  const g = Number(groups.g);
  const b = Number(groups.b);
  const alpha = groups.a === undefined ? 1 : parseUnitNumber(groups.a, 1);
  if (
    !Number.isFinite(r) ||
    !Number.isFinite(g) ||
    !Number.isFinite(b) ||
    r < 0 ||
    r > 255 ||
    g < 0 ||
    g > 255 ||
    b < 0 ||
    b > 255 ||
    alpha === null
  ) {
    return null;
  }
  return { rgb: [r / 255, g / 255, b / 255], alpha };
};

/**
 * Converts a validated CSS `oklch(...)` string to `#rrggbb` (or `#rrggbbaa`
 * when `preserveAlpha: true` and `alpha < 1`) using CSS Color 4 gamut reduction
 * and linear-light alpha compositing.
 */
export const oklchToHex = (
  value: string,
  options: HexConversionOptions = {}
): string | null => {
  const parsed = parseOklch(value);
  if (parsed === null) {
    return null;
  }
  const linear = oklchToLinearSrgb(parsed.lightness, parsed.chroma, parsed.hue);
  if (options.preserveAlpha === true) {
    return formatEncodedRgbToHex(
      [
        encodeSrgbChannel(linear[0]),
        encodeSrgbChannel(linear[1]),
        encodeSrgbChannel(linear[2]),
      ],
      parsed.alpha,
      true
    );
  }
  const composited = compositeLinearOverEncodedBackdrop(
    linear,
    parsed.alpha,
    options.backdrop ?? WHITE_RGB
  );
  return formatEncodedRgbToHex(composited, 1, false);
};

/**
 * Converts a CSS color string (`oklch(...)`, `#hex`, `rgb(...)`, `rgba(...)`)
 * into `#rrggbb` (or `#rrggbbaa` when `preserveAlpha: true`).
 */
export const cssColorToHex = (
  raw: string,
  options: HexConversionOptions = {}
): string | null => {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return null;
  }
  const fromOklch = oklchToHex(trimmed, options);
  if (fromOklch !== null) {
    return fromOklch;
  }
  const parsed = parseHexColor(trimmed) ?? parseRgbColor(trimmed);
  if (parsed === null) {
    return null;
  }
  if (options.preserveAlpha === true) {
    return formatEncodedRgbToHex(parsed.rgb, parsed.alpha, true);
  }
  const fgLinear: RgbTuple = [
    decodeSrgbChannel(parsed.rgb[0]),
    decodeSrgbChannel(parsed.rgb[1]),
    decodeSrgbChannel(parsed.rgb[2]),
  ];
  const composited = compositeLinearOverEncodedBackdrop(
    fgLinear,
    parsed.alpha,
    options.backdrop ?? WHITE_RGB
  );
  return formatEncodedRgbToHex(composited, 1, false);
};

/**
 * Converts a hex color (`#rgb`, `#rrggbb`, `#rgba`, `#rrggbbaa`) into a
 * canonical CSS Color 4 `oklch(...)` literal. When `alphaOverride` is provided,
 * it replaces the alpha parsed from the hex string (preserving existing token
 * alpha when editing through an opaque `<input type="color">`).
 */
export const hexToOklch = (
  hex: string,
  alphaOverride?: number
): string | null => {
  const parsed = parseHexColor(hex);
  if (parsed === null) {
    return null;
  }
  const alpha = alphaOverride ?? parsed.alpha;
  if (!Number.isFinite(alpha) || alpha < 0 || alpha > 1) {
    return null;
  }

  const r = decodeSrgbChannel(parsed.rgb[0]);
  const g = decodeSrgbChannel(parsed.rgb[1]);
  const b = decodeSrgbChannel(parsed.rgb[2]);

  // Exact CSS Color 4 linear sRGB -> LMS -> OKLab -> OKLCH matrices.
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);

  const lightness = Math.max(
    0,
    Math.min(1, 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s)
  );
  const aAxis = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const bAxis = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;

  const rawChroma = Math.hypot(aAxis, bAxis);
  const chroma = rawChroma < 0.0002 ? 0 : rawChroma;
  const hue = chroma > 0 ? (Math.atan2(bAxis, aAxis) * 180) / Math.PI : 0;

  return formatOklch(lightness, chroma, hue, alpha);
};
