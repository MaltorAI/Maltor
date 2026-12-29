import { DEFAULT_PACK } from "./catalog";
import type { RgbTuple } from "./color-math";
import {
  clampChromaToSrgbGamut,
  compositeOklchEncoded,
  decodeSrgbChannel,
  formatOklch,
  mixOklchInOklab,
  parseOklch,
} from "./color-math";
import type {
  ContrastKind,
  MaltorThemePack,
  ResolvedThemeTokens,
  ThemeContrastViolation,
  ThemeInternalTokenKey,
  ThemeTokenKey,
  ThemeTokenMap,
  WcagCriterion,
} from "./types";
import {
  ALLOWED_THEME_TOKEN_KEYS,
  INTERNAL_THEME_TOKEN_KEYS,
  MAX_THEME_TINT,
  MIN_THEME_TINT,
} from "./types";

export { parseOklch } from "./color-math";

const PURE_WHITE = "oklch(1 0 0)";
const DARK_CHARCOAL = "oklch(0.18 0.006 285)";
const LIGHT_BACKGROUND_FALLBACK = "oklch(1 0 0)";
const DARK_BACKGROUND_FALLBACK = "oklch(0.184 0.005 285)";
const DEFAULT_PRIMARY_SEED = "oklch(0.565 0.176 255.4)";

/** Fixed OKLCH lightness used to normalize `--primary` before reverse-tinting surfaces. */
const TINT_SOURCE_LIGHTNESS = 0.55;
const WCAG_AA_TEXT = 4.5;
const WCAG_AA_TEXT_SAFETY = 4.55;
const DARK_PRIMARY_TEXT_TARGET = 7.05;

interface StatusTokenSet {
  readonly destructive: string;
  readonly "destructive-foreground": string;
  readonly info: string;
  readonly "info-foreground": string;
  readonly success: string;
  readonly "success-foreground": string;
  readonly warning: string;
  readonly "warning-foreground": string;
}

const LIGHT_STATUS_DEFAULTS: StatusTokenSet = {
  destructive: "oklch(0.577 0.245 27.325)",
  "destructive-foreground": "oklch(0.47 0.18 25)",
  info: "oklch(0.58 0.175 255)",
  "info-foreground": "oklch(0.45 0.135 255)",
  success: "oklch(0.59 0.155 150)",
  "success-foreground": "oklch(0.43 0.115 150)",
  warning: "oklch(0.72 0.145 72)",
  "warning-foreground": "oklch(0.46 0.095 68)",
};

const DARK_STATUS_DEFAULTS: StatusTokenSet = {
  destructive: "oklch(0.704 0.191 22.216)",
  "destructive-foreground": "oklch(0.8 0.11 23)",
  info: "oklch(0.68 0.15 255)",
  "info-foreground": "oklch(0.8 0.095 255)",
  success: "oklch(0.7 0.155 150)",
  "success-foreground": "oklch(0.81 0.115 150)",
  warning: "oklch(0.78 0.145 75)",
  "warning-foreground": "oklch(0.85 0.115 75)",
};

interface DerivationMix {
  readonly card: number;
  readonly popover: number;
  readonly sidebar: number;
  readonly muted: number;
  readonly secondary: number;
  readonly accent: number;
  readonly border: number;
  readonly input: number;
  readonly mutedForeground: number;
  readonly sidebarAccent: number;
  readonly sidebarAccentUnfocused: number;
}

const LIGHT_DERIVATION: DerivationMix = {
  card: 0,
  popover: 0,
  sidebar: 5,
  muted: 4,
  secondary: 5,
  accent: 7,
  border: 8,
  input: 11,
  mutedForeground: 64,
  sidebarAccent: 5.5,
  sidebarAccentUnfocused: 4.5,
};

const DARK_DERIVATION: DerivationMix = {
  card: 4.5,
  popover: 6.5,
  sidebar: 5,
  muted: 6,
  secondary: 11,
  accent: 11,
  border: 8,
  input: 12,
  mutedForeground: 70,
  sidebarAccent: 9,
  sidebarAccentUnfocused: 6,
};

const luminance = ([red, green, blue]: RgbTuple) =>
  0.2126 * decodeSrgbChannel(red) +
  0.7152 * decodeSrgbChannel(green) +
  0.0722 * decodeSrgbChannel(blue);

const contrastOfLuminance = (first: number, second: number) =>
  (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);

/** WCAG ratio after compositing both layers in encoded sRGB. */
export const contrastRatio = (
  foreground: string,
  background: string,
  canvas: RgbTuple = [1, 1, 1]
) => {
  const surface = compositeOklchEncoded(background, canvas);
  const first = luminance(compositeOklchEncoded(foreground, surface));
  const second = luminance(surface);
  return contrastOfLuminance(first, second);
};

const minContrastOnSurfaces = (
  foreground: string,
  surfaces: readonly string[],
  canvas: RgbTuple
): number => {
  let lowest = Number.POSITIVE_INFINITY;
  for (const surface of surfaces) {
    const ratio = contrastRatio(foreground, surface, canvas);
    if (ratio < lowest) {
      lowest = ratio;
    }
  }
  return lowest;
};

const deriveAutoForeground = (surfaceOklch: string): string => {
  const parsed = parseOklch(surfaceOklch);
  if (parsed === null) {
    throw new TypeError(`Invalid OKLCH surface token: ${surfaceOklch}`);
  }
  const hue = parsed.chroma === 0 ? 0 : parsed.hue;
  if (parsed.lightness >= 0.5) {
    return formatOklch(0.18, Math.min(parsed.chroma, 0.012), hue);
  }
  return formatOklch(0.955, Math.min(parsed.chroma, 0.008), hue);
};

const derivePrimaryForeground = (primary: string): string => {
  const whiteRatio = contrastRatio(PURE_WHITE, primary);
  if (whiteRatio >= WCAG_AA_TEXT) {
    return PURE_WHITE;
  }
  const charcoalRatio = contrastRatio(DARK_CHARCOAL, primary);
  return whiteRatio >= charcoalRatio ? PURE_WHITE : DARK_CHARCOAL;
};

const deriveMutedForeground = (
  foreground: string,
  background: string,
  baseWeight: number,
  surfaces: readonly string[],
  bgCanvas: RgbTuple
): string => {
  const initial = mixOklchInOklab(foreground, baseWeight, background);
  if (
    minContrastOnSurfaces(initial, surfaces, bgCanvas) >= WCAG_AA_TEXT_SAFETY
  ) {
    return initial;
  }
  let low = baseWeight;
  let high = 100;
  for (let i = 0; i < 16; i += 1) {
    const mid = (low + high) / 2;
    const candidate = mixOklchInOklab(foreground, mid, background);
    if (
      minContrastOnSurfaces(candidate, surfaces, bgCanvas) >=
      WCAG_AA_TEXT_SAFETY
    ) {
      high = mid;
    } else {
      low = mid;
    }
  }
  return mixOklchInOklab(foreground, high, background);
};

const derivePrimaryText = (
  primary: string,
  isDarkSurface: boolean,
  surfaces: {
    readonly background: string;
    readonly card: string;
    readonly sidebar: string;
  },
  bgCanvas: RgbTuple
): string => {
  const parsed = parseOklch(primary);
  if (parsed === null) {
    throw new TypeError(`Invalid OKLCH primary token: ${primary}`);
  }
  if (!isDarkSurface) {
    const lightTargets = [surfaces.background, surfaces.card];
    if (
      minContrastOnSurfaces(primary, lightTargets, bgCanvas) >= WCAG_AA_TEXT
    ) {
      return primary;
    }
    let low = 0.05;
    let high = parsed.lightness;
    for (let i = 0; i < 18; i += 1) {
      const mid = (low + high) / 2;
      const chroma = clampChromaToSrgbGamut(mid, parsed.chroma, parsed.hue);
      const candidate = formatOklch(mid, chroma, parsed.hue);
      if (
        minContrastOnSurfaces(candidate, lightTargets, bgCanvas) >=
        WCAG_AA_TEXT_SAFETY
      ) {
        low = mid;
      } else {
        high = mid;
      }
    }
    const finalL = Math.floor(low * 1000) / 1000;
    return formatOklch(
      finalL,
      clampChromaToSrgbGamut(finalL, parsed.chroma, parsed.hue),
      parsed.hue
    );
  }

  const darkTargets = [surfaces.background, surfaces.card, surfaces.sidebar];
  if (minContrastOnSurfaces(primary, darkTargets, bgCanvas) >= 7) {
    return primary;
  }
  let low = parsed.lightness;
  let high = 0.92;
  for (let i = 0; i < 18; i += 1) {
    const mid = (low + high) / 2;
    const chroma = clampChromaToSrgbGamut(mid, parsed.chroma, parsed.hue);
    const candidate = formatOklch(mid, chroma, parsed.hue);
    if (
      minContrastOnSurfaces(candidate, darkTargets, bgCanvas) >=
      DARK_PRIMARY_TEXT_TARGET
    ) {
      high = mid;
    } else {
      low = mid;
    }
  }
  const finalL = Math.ceil(high * 1000) / 1000;
  return formatOklch(
    finalL,
    clampChromaToSrgbGamut(finalL, parsed.chroma, parsed.hue),
    parsed.hue
  );
};

export interface ContrastBaseline {
  readonly light: ThemeTokenMap;
  readonly dark: ThemeTokenMap;
}

const clampTint = (tint: number | undefined): number => {
  if (tint === undefined || !Number.isFinite(tint)) {
    return 0;
  }
  return Math.max(MIN_THEME_TINT, Math.min(MAX_THEME_TINT, tint));
};

const resolveTintMix = (
  base: string,
  tintSource: string,
  tintWeightPct: number
): string =>
  tintWeightPct > 0 ? mixOklchInOklab(tintSource, tintWeightPct, base) : base;

const resolveSidebarBundle = (params: {
  readonly overrides: ThemeTokenMap;
  readonly background: string;
  readonly foreground: string;
  readonly isDarkSurface: boolean;
  readonly mix: DerivationMix;
  readonly tint: number;
  readonly tintSource: string;
}) => {
  const {
    overrides,
    background,
    foreground,
    isDarkSurface,
    mix,
    tint,
    tintSource,
  } = params;
  const sidebarBase = mixOklchInOklab(foreground, mix.sidebar, background);
  const sidebar =
    overrides.sidebar ?? resolveTintMix(sidebarBase, tintSource, tint);
  const sidebarParsed = parseOklch(sidebar);
  if (sidebarParsed === null) {
    throw new TypeError(`Invalid OKLCH sidebar token: ${sidebar}`);
  }
  const sidebarIsDark = sidebarParsed.lightness < 0.5;
  const sidebarMix = sidebarIsDark ? DARK_DERIVATION : LIGHT_DERIVATION;
  const sidebarForeground =
    overrides["sidebar-foreground"] ??
    (sidebarIsDark === isDarkSurface
      ? foreground
      : deriveAutoForeground(sidebar));

  const sidebarAccentNeutral = mixOklchInOklab(
    sidebarForeground,
    sidebarMix.sidebarAccent,
    sidebar
  );
  const sidebarAccent =
    overrides["sidebar-accent"] ??
    resolveTintMix(sidebarAccentNeutral, tintSource, 2 * tint);
  const sidebarAccentForeground =
    overrides["sidebar-accent-foreground"] ?? sidebarForeground;

  // Unfocused sidebar selection strips all chroma back to neutral gray so inactive windows never bleed theme tint.
  const unfocusedSidebarBase = overrides.sidebar ?? sidebarBase;
  const unfocusedMixed = mixOklchInOklab(
    sidebarForeground,
    sidebarMix.sidebarAccentUnfocused,
    unfocusedSidebarBase
  );
  const unfocusedParsed = parseOklch(unfocusedMixed);
  if (unfocusedParsed === null) {
    throw new TypeError(
      `Invalid OKLCH unfocused sidebar accent token: ${unfocusedMixed}`
    );
  }
  const sidebarAccentUnfocused = formatOklch(unfocusedParsed.lightness, 0, 0);
  const sidebarHover = mixOklchInOklab(sidebarAccent, 50, sidebar);

  return {
    sidebar,
    sidebarForeground,
    sidebarAccent,
    sidebarAccentForeground,
    sidebarAccentUnfocused,
    sidebarHover,
  };
};

const resolveStatusBundle = (
  overrides: ThemeTokenMap,
  baselineBranch: ThemeTokenMap | undefined,
  isDarkSurface: boolean
): StatusTokenSet => {
  const defaults = isDarkSurface ? DARK_STATUS_DEFAULTS : LIGHT_STATUS_DEFAULTS;
  const pick = (key: keyof StatusTokenSet): string =>
    overrides[key] ?? baselineBranch?.[key] ?? defaults[key];
  return {
    destructive: pick("destructive"),
    "destructive-foreground": pick("destructive-foreground"),
    info: pick("info"),
    "info-foreground": pick("info-foreground"),
    success: pick("success"),
    "success-foreground": pick("success-foreground"),
    warning: pick("warning"),
    "warning-foreground": pick("warning-foreground"),
  };
};

const resolveElevatedSurface = (
  override: string | undefined,
  foreground: string,
  background: string,
  weight: number,
  isDarkSurface: boolean,
  tint: number,
  tintSource: string
): string => {
  if (override !== undefined) {
    return override;
  }
  if (!isDarkSurface) {
    return background;
  }
  const base = mixOklchInOklab(foreground, weight, background);
  return resolveTintMix(base, tintSource, 0.5 * tint);
};

const resolveCoreSeeds = (
  overrides: ThemeTokenMap,
  appearance: "light" | "dark",
  baselineBranch: ThemeTokenMap | undefined
) => {
  const fallbackBg =
    baselineBranch?.background ??
    (appearance === "dark"
      ? DARK_BACKGROUND_FALLBACK
      : LIGHT_BACKGROUND_FALLBACK);
  const fallbackPrimary = baselineBranch?.primary ?? DEFAULT_PRIMARY_SEED;

  // Light background stays locked at 0% tint so long-form prose canvas never turns muddy.
  const background = overrides.background ?? fallbackBg;
  const bgParsed = parseOklch(background);
  if (bgParsed === null) {
    throw new TypeError(`Invalid OKLCH background token: ${background}`);
  }
  const isDarkSurface = bgParsed.lightness < 0.5;
  const foreground = overrides.foreground ?? deriveAutoForeground(background);
  const primary = overrides.primary ?? fallbackPrimary;
  const primaryParsed = parseOklch(primary);
  if (primaryParsed === null) {
    throw new TypeError(`Invalid OKLCH primary token: ${primary}`);
  }
  const primaryForeground =
    overrides["primary-foreground"] ?? derivePrimaryForeground(primary);
  // Normalize primary lightness to L=0.55 before mixing so very bright/dark primaries
  // contribute hue atmosphere without distorting neutral surface lightness steps.
  const tintSource = formatOklch(
    TINT_SOURCE_LIGHTNESS,
    primaryParsed.chroma,
    primaryParsed.hue
  );

  return {
    background,
    foreground,
    primary,
    primaryForeground,
    isDarkSurface,
    tintSource,
  };
};

const resolveChromeAndNeutralTokens = (params: {
  readonly overrides: ThemeTokenMap;
  readonly background: string;
  readonly foreground: string;
  readonly primary: string;
  readonly isDarkSurface: boolean;
  readonly mix: DerivationMix;
  readonly tint: number;
  readonly tintSource: string;
}) => {
  const {
    overrides,
    background,
    foreground,
    primary,
    isDarkSurface,
    mix,
    tint,
    tintSource,
  } = params;
  const card = resolveElevatedSurface(
    overrides.card,
    foreground,
    background,
    mix.card,
    isDarkSurface,
    tint,
    tintSource
  );
  const popover = resolveElevatedSurface(
    overrides.popover,
    foreground,
    background,
    mix.popover,
    isDarkSurface,
    tint,
    tintSource
  );
  const secondary =
    overrides.secondary ??
    mixOklchInOklab(foreground, mix.secondary, background);
  const muted =
    overrides.muted ?? mixOklchInOklab(foreground, mix.muted, background);
  const accent =
    overrides.accent ?? mixOklchInOklab(foreground, mix.accent, background);

  // Apply 0.5 * tint% to opaque border ink BEFORE translucent alpha so hairline opacity stays exact.
  const borderInk = resolveTintMix(foreground, tintSource, 0.5 * tint);
  const border =
    overrides.border ?? mixOklchInOklab(borderInk, mix.border, null);
  const input = overrides.input ?? mixOklchInOklab(borderInk, mix.input, null);
  const ring = overrides.ring ?? primary;

  return {
    card,
    "card-foreground": overrides["card-foreground"] ?? foreground,
    popover,
    "popover-foreground": overrides["popover-foreground"] ?? foreground,
    secondary,
    "secondary-foreground": overrides["secondary-foreground"] ?? foreground,
    muted,
    accent,
    "accent-foreground": overrides["accent-foreground"] ?? foreground,
    border,
    input,
    ring,
  };
};

/**
 * Deterministically resolves all 29 public semantic tokens plus internal derived
 * CSS variables (`--sidebar-hover`, `--primary-text`, `--sidebar-accent-unfocused`)
 * from a minimal 2–5 seed `MaltorThemePack` + `tint` (`0`–`4`) and any explicit
 * escape-hatch overrides.
 */
export const resolveThemeTokens = (
  pack: MaltorThemePack,
  appearance: "light" | "dark",
  baseline?: ContrastBaseline
): ResolvedThemeTokens => {
  const overrides = pack.tokens[appearance] ?? {};
  const tint = clampTint(pack.tint);
  const seeds = resolveCoreSeeds(overrides, appearance, baseline?.[appearance]);
  const mix = seeds.isDarkSurface ? DARK_DERIVATION : LIGHT_DERIVATION;

  const chrome = resolveChromeAndNeutralTokens({
    overrides,
    background: seeds.background,
    foreground: seeds.foreground,
    primary: seeds.primary,
    isDarkSurface: seeds.isDarkSurface,
    mix,
    tint,
    tintSource: seeds.tintSource,
  });

  const sidebarBundle = resolveSidebarBundle({
    overrides,
    background: seeds.background,
    foreground: seeds.foreground,
    isDarkSurface: seeds.isDarkSurface,
    mix,
    tint,
    tintSource: seeds.tintSource,
  });

  const bgCanvas = compositeOklchEncoded(seeds.background, [1, 1, 1]);
  const mutedForeground =
    overrides["muted-foreground"] ??
    deriveMutedForeground(
      seeds.foreground,
      seeds.background,
      mix.mutedForeground,
      [
        seeds.background,
        chrome.card,
        chrome.popover,
        chrome.muted,
        sidebarBundle.sidebar,
        chrome.accent,
        chrome.secondary,
      ],
      bgCanvas
    );

  const primaryText = derivePrimaryText(
    seeds.primary,
    seeds.isDarkSurface,
    {
      background: seeds.background,
      card: chrome.card,
      sidebar: sidebarBundle.sidebar,
    },
    bgCanvas
  );

  const statusTokens = resolveStatusBundle(
    overrides,
    seeds.isDarkSurface ? baseline?.dark : baseline?.light,
    seeds.isDarkSurface
  );

  return {
    tokens: {
      background: seeds.background,
      foreground: seeds.foreground,
      primary: seeds.primary,
      "primary-foreground": seeds.primaryForeground,
      "muted-foreground": mutedForeground,
      ...chrome,
      ...statusTokens,
      sidebar: sidebarBundle.sidebar,
      "sidebar-foreground": sidebarBundle.sidebarForeground,
      "sidebar-accent": sidebarBundle.sidebarAccent,
      "sidebar-accent-foreground": sidebarBundle.sidebarAccentForeground,
    },
    internal: {
      "sidebar-hover": sidebarBundle.sidebarHover,
      "primary-text": primaryText,
      "sidebar-accent-unfocused": sidebarBundle.sidebarAccentUnfocused,
    },
  };
};

const DEFAULT_LIGHT_RESOLVED = resolveThemeTokens(DEFAULT_PACK, "light");
const DEFAULT_DARK_RESOLVED = resolveThemeTokens(DEFAULT_PACK, "dark");

/** Default light baseline tokens resolved from `Pure Neutral` (mirrored 1:1 in `styles/globals.css`). */
export const DEFAULT_LIGHT_TOKENS: Readonly<Record<ThemeTokenKey, string>> =
  DEFAULT_LIGHT_RESOLVED.tokens;

/** Default dark baseline tokens resolved from `Pure Neutral` (mirrored 1:1 in `styles/globals.css`). */
export const DEFAULT_DARK_TOKENS: Readonly<Record<ThemeTokenKey, string>> =
  DEFAULT_DARK_RESOLVED.tokens;

/** Default light internal derived CSS variables (mirrored 1:1 in `styles/globals.css`). */
export const DEFAULT_LIGHT_INTERNAL_TOKENS: Readonly<
  Record<ThemeInternalTokenKey, string>
> = DEFAULT_LIGHT_RESOLVED.internal;

/** Default dark internal derived CSS variables (mirrored 1:1 in `styles/globals.css`). */
export const DEFAULT_DARK_INTERNAL_TOKENS: Readonly<
  Record<ThemeInternalTokenKey, string>
> = DEFAULT_DARK_RESOLVED.internal;

type ParsableTokenKey = ThemeTokenKey | ThemeInternalTokenKey;

const ALLOWED_TOKEN_KEY_MAP = new Map<string, ThemeTokenKey>(
  ALLOWED_THEME_TOKEN_KEYS.map((key) => [key, key])
);
const INTERNAL_TOKEN_KEY_MAP = new Map<string, ThemeInternalTokenKey>(
  INTERNAL_THEME_TOKEN_KEYS.map((key) => [key, key])
);
const PARSABLE_TOKEN_KEY_MAP = new Map<string, ParsableTokenKey>([
  ...ALLOWED_TOKEN_KEY_MAP,
  ...INTERNAL_TOKEN_KEY_MAP,
]);

const CSS_VAR_DECL = /--(?<name>[a-z0-9-]+)\s*:\s*(?<value>[^;]+);/gu;
const CSS_VAR_REF = /^var\(--(?<ref>[a-z0-9-]+)\)$/u;
const CSS_COLOR_MIX =
  /^color-mix\(\s*in\s+oklab\s*,\s*var\(--(?<first>[a-z0-9-]+)\)\s+(?<weight>[0-9]+(?:\.[0-9]+)?)%\s*,\s*(?:var\(--(?<second>[a-z0-9-]+)\)|(?<transparent>transparent))\s*\)$/iu;

const extractTopLevelSelectorBlocks = (
  cssText: string,
  selector: string
): string[] => {
  const blocks: string[] = [];
  let index = 0;
  while (index < cssText.length) {
    const start = cssText.indexOf(selector, index);
    if (start === -1) {
      break;
    }
    const afterSelector = cssText.slice(start + selector.length);
    const braceMatch = /^\s*\{/u.exec(afterSelector);
    if (braceMatch === null) {
      index = start + selector.length;
      continue;
    }
    const openBrace = start + selector.length + braceMatch[0].length - 1;
    // Skip blocks nested inside `@media` (e.g., `:root { --hairline: ... }`).
    let depthBefore = 0;
    for (let cursor = 0; cursor < start; cursor += 1) {
      const ch = cssText[cursor];
      if (ch === "{") {
        depthBefore += 1;
      } else if (ch === "}") {
        depthBefore -= 1;
      }
    }
    let depth = 1;
    let cursor = openBrace + 1;
    while (cursor < cssText.length && depth > 0) {
      const ch = cssText[cursor];
      if (ch === "{") {
        depth += 1;
      } else if (ch === "}") {
        depth -= 1;
      }
      cursor += 1;
    }
    if (depthBefore === 0 && depth === 0) {
      blocks.push(cssText.slice(openBrace + 1, cursor - 1));
    }
    index = cursor;
  }
  return blocks;
};

const extractRawTokenMap = (
  blocks: readonly string[]
): Map<ParsableTokenKey, string> => {
  const raw = new Map<ParsableTokenKey, string>();
  for (const block of blocks) {
    for (const match of block.matchAll(CSS_VAR_DECL)) {
      const name = match.groups?.name;
      const value = match.groups?.value?.trim();
      if (name === undefined || value === undefined) {
        continue;
      }
      const key = PARSABLE_TOKEN_KEY_MAP.get(name);
      if (key !== undefined) {
        raw.set(key, value);
      }
    }
  }
  return raw;
};

const resolveRawCssToken = (
  key: ParsableTokenKey,
  raw: Map<ParsableTokenKey, string>,
  visiting: Set<ParsableTokenKey>
): string | null => {
  const value = raw.get(key);
  if (value === undefined || visiting.has(key)) {
    return null;
  }
  if (parseOklch(value) !== null) {
    return value;
  }
  visiting.add(key);
  try {
    const refName = CSS_VAR_REF.exec(value)?.groups?.ref;
    if (refName !== undefined) {
      const refKey = PARSABLE_TOKEN_KEY_MAP.get(refName);
      return refKey === undefined
        ? null
        : resolveRawCssToken(refKey, raw, visiting);
    }
    const mixGroups = CSS_COLOR_MIX.exec(value)?.groups;
    if (mixGroups?.first === undefined || mixGroups.weight === undefined) {
      return null;
    }
    const firstKey = PARSABLE_TOKEN_KEY_MAP.get(mixGroups.first);
    const firstColor =
      firstKey === undefined
        ? null
        : resolveRawCssToken(firstKey, raw, visiting);
    if (firstColor === null) {
      return null;
    }
    const weight = Number(mixGroups.weight);
    if (mixGroups.transparent !== undefined) {
      return mixOklchInOklab(firstColor, weight, null);
    }
    const secondKey =
      mixGroups.second === undefined
        ? undefined
        : PARSABLE_TOKEN_KEY_MAP.get(mixGroups.second);
    const secondColor =
      secondKey === undefined
        ? null
        : resolveRawCssToken(secondKey, raw, visiting);
    if (secondColor === null) {
      return null;
    }
    return mixOklchInOklab(firstColor, weight, secondColor);
  } finally {
    visiting.delete(key);
  }
};

const splitResolvedTokens = (
  raw: Map<ParsableTokenKey, string>
): {
  readonly tokens: ThemeTokenMap;
  readonly internal: Partial<Record<ThemeInternalTokenKey, string>>;
} => {
  const tokens: ThemeTokenMap = {};
  const internal: Partial<Record<ThemeInternalTokenKey, string>> = {};
  for (const key of raw.keys()) {
    const value = resolveRawCssToken(key, raw, new Set());
    if (value === null) {
      continue;
    }
    const publicKey = ALLOWED_TOKEN_KEY_MAP.get(key);
    if (publicKey !== undefined) {
      tokens[publicKey] = value;
      continue;
    }
    const internalKey = INTERNAL_TOKEN_KEY_MAP.get(key);
    if (internalKey !== undefined) {
      internal[internalKey] = value;
    }
  }
  return { tokens, internal };
};

/**
 * Extracts top-level `:root` (light) and `.dark` (dark) semantic OKLCH tokens
 * and internal derived CSS variables directly from `globals.css` source text,
 * resolving chained `var(--...)` aliases and `color-mix(in oklab, ...)` expressions.
 */
export const parseGlobalsCssTokens = (
  cssText: string
): {
  readonly light: ThemeTokenMap;
  readonly dark: ThemeTokenMap;
  readonly internal: {
    readonly light: Partial<Record<ThemeInternalTokenKey, string>>;
    readonly dark: Partial<Record<ThemeInternalTokenKey, string>>;
  };
} => {
  const lightRaw = extractRawTokenMap(
    extractTopLevelSelectorBlocks(cssText, ":root")
  );
  const darkRaw = new Map<ParsableTokenKey, string>([
    ...lightRaw,
    ...extractRawTokenMap(extractTopLevelSelectorBlocks(cssText, ".dark")),
  ]);
  const lightResolved = splitResolvedTokens(lightRaw);
  const darkResolved = splitResolvedTokens(darkRaw);
  return {
    light: lightResolved.tokens,
    dark: darkResolved.tokens,
    internal: {
      light: lightResolved.internal,
      dark: darkResolved.internal,
    },
  };
};

/** WCAG 2.2 AA text contrast requirement (1.4.3, >= 4.5:1). */
export interface ContrastRequirement {
  readonly sc: WcagCriterion;
  readonly kind: ContrastKind;
  readonly minimum: number;
}

export const CONTRAST_REQUIREMENTS = {
  /** 1.4.3 Contrast (Minimum): body, muted, and status text. */
  text: { sc: "1.4.3", kind: "text", minimum: WCAG_AA_TEXT },
} as const satisfies Record<ContrastKind, ContrastRequirement>;

export interface ContrastLayer {
  readonly token: ThemeTokenKey;
  /** Multiplier over the token's own alpha, for Tailwind opacity modifiers such as `bg-info/10`. */
  readonly alpha?: number;
}

/**
 * A rendered text pairing evaluated by the contrast guardrail.
 * Subtle borders, focus rings, and muted surface fills are intentionally excluded.
 */
export interface RenderedContrastPair {
  readonly id: string;
  readonly requirement: ContrastRequirement;
  /** Surface the text paints on, composited over the theme background canvas. */
  readonly surface: ThemeTokenKey;
  /** Optional translucent tint layers between surface and text, painted bottom to top. */
  readonly behind?: readonly ContrastLayer[];
  readonly foreground: ContrastLayer;
}

const textPair = (
  surface: ThemeTokenKey,
  foreground: ThemeTokenKey,
  options: {
    readonly id?: string;
    readonly behind?: readonly ContrastLayer[];
  } = {}
): RenderedContrastPair => ({
  id: options.id ?? `${foreground}-on-${surface}`,
  requirement: CONTRAST_REQUIREMENTS.text,
  surface,
  foreground: { token: foreground },
  ...(options.behind === undefined ? {} : { behind: options.behind }),
});

const MUTED_TEXT_SURFACES = [
  "background",
  "card",
  "popover",
  "muted",
  "sidebar",
  "accent",
  "secondary",
] as const;

const STATUS_FAMILIES = [
  { base: "info", foreground: "info-foreground" },
  { base: "success", foreground: "success-foreground" },
  { base: "warning", foreground: "warning-foreground" },
  { base: "destructive", foreground: "destructive-foreground" },
] as const;

const STATUS_TEXT_SURFACES = [
  "background",
  "card",
  "popover",
  "muted",
] as const;

/**
 * Scoped strictly to body text, muted text, and status text (>= 4.5:1).
 * Subtle borders, focus rings, and surface-to-surface elevation steps are never gated here.
 */
export const RENDERED_CONTRAST_PAIRS: readonly RenderedContrastPair[] = [
  textPair("background", "foreground"),
  textPair("card", "card-foreground"),
  textPair("popover", "popover-foreground"),
  textPair("primary", "primary-foreground"),
  textPair("secondary", "secondary-foreground"),
  textPair("accent", "accent-foreground"),
  textPair("sidebar", "sidebar-foreground"),
  textPair("sidebar-accent", "sidebar-accent-foreground"),
  ...MUTED_TEXT_SURFACES.map((surface) =>
    textPair(surface, "muted-foreground")
  ),
  // Upstream shadcn destructive text directly on neutral canvas/card.
  textPair("background", "destructive"),
  textPair("card", "destructive"),
  // Status foreground text on neutral surfaces and on `/10` tinted cards/badges.
  ...STATUS_FAMILIES.flatMap(({ base, foreground }) => [
    ...STATUS_TEXT_SURFACES.map((surface) => textPair(surface, foreground)),
    textPair("background", foreground, {
      id: `${foreground}-on-${base}-10-over-background`,
      behind: [{ token: base, alpha: 0.1 }],
    }),
    textPair("card", foreground, {
      id: `${foreground}-on-${base}-10-over-card`,
      behind: [{ token: base, alpha: 0.1 }],
    }),
  ]),
];

const scaleAlpha = (value: string, multiplier: number): string => {
  const parsed = parseOklch(value);
  if (parsed === null) {
    throw new TypeError(`Invalid OKLCH token: ${value}`);
  }
  return `oklch(${parsed.lightness} ${parsed.chroma} ${parsed.hue} / ${parsed.alpha * multiplier})`;
};

const paintToken = (tokens: ThemeTokenMap, layer: ContrastLayer): string => {
  const value = tokens[layer.token];
  if (value === undefined) {
    throw new TypeError(`Missing theme token: ${layer.token}`);
  }
  return layer.alpha === undefined ? value : scaleAlpha(value, layer.alpha);
};

const measureRenderedPair = (
  tokens: ThemeTokenMap,
  baseCanvas: RgbTuple,
  rendered: RenderedContrastPair
): number => {
  let background = compositeOklchEncoded(
    paintToken(tokens, { token: rendered.surface }),
    baseCanvas
  );
  for (const layer of rendered.behind ?? []) {
    background = compositeOklchEncoded(paintToken(tokens, layer), background);
  }
  const foreground = compositeOklchEncoded(
    paintToken(tokens, rendered.foreground),
    background
  );
  return contrastOfLuminance(luminance(foreground), luminance(background));
};

const DEFAULT_CONTRAST_BASELINE: ContrastBaseline = {
  light: DEFAULT_LIGHT_TOKENS,
  dark: DEFAULT_DARK_TOKENS,
};

/**
 * Evaluates body, muted, and status text contrast (>= 4.5:1) for a ThemePack
 * against the default (or caller-provided `globals.css`) token baseline using
 * `resolveThemeTokens()` deterministic derivation.
 */
export const evaluateThemePackContrast = (
  pack: MaltorThemePack,
  baseline: ContrastBaseline = DEFAULT_CONTRAST_BASELINE
): ThemeContrastViolation[] => {
  const warnings: ThemeContrastViolation[] = [];
  for (const appearance of ["light", "dark"] as const) {
    if (
      pack.colorScheme &&
      pack.colorScheme !== "light dark" &&
      pack.colorScheme !== appearance
    ) {
      continue;
    }
    const { tokens } = resolveThemeTokens(pack, appearance, baseline);
    const defaultBg =
      baseline[appearance].background ??
      (appearance === "light"
        ? DEFAULT_LIGHT_TOKENS.background
        : DEFAULT_DARK_TOKENS.background);
    const base = compositeOklchEncoded(defaultBg, [1, 1, 1]);
    const canvas = compositeOklchEncoded(tokens.background, base);
    for (const rendered of RENDERED_CONTRAST_PAIRS) {
      const ratio = measureRenderedPair(
        tokens,
        rendered.surface === "background" ? base : canvas,
        rendered
      );
      if (ratio < rendered.requirement.minimum) {
        warnings.push({
          appearance,
          pairId: rendered.id,
          sc: rendered.requirement.sc,
          kind: rendered.requirement.kind,
          ratio,
          minimum: rendered.requirement.minimum,
        });
      }
    }
  }
  return warnings;
};
