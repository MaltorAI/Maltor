import type {
  MaltorThemePack,
  ThemeContrastViolation,
  ThemeTokenMap,
} from "./types";

const OKLCH_PATTERN =
  /^[ \t]*oklch\([ \t]*(?<lightness>[0-9]+(?:\.[0-9]+)?%?)[ \t]+(?<chroma>[0-9]+(?:\.[0-9]+)?%?)[ \t]+(?<hue>[0-9]+(?:\.[0-9]+)?(?:deg)?)(?:[ \t]*\/[ \t]*(?<alpha>[0-9]+(?:\.[0-9]+)?%?))?[ \t]*\)[ \t]*$/iu;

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

/** Light defaults mirrored from globals.css for DOM-free evaluation. */
export const DEFAULT_LIGHT_TOKENS = {
  background: "oklch(1 0 0)",
  foreground: "oklch(0.145 0 0)",
  card: "oklch(1 0 0)",
  "card-foreground": "oklch(0.145 0 0)",
  popover: "oklch(1 0 0)",
  "popover-foreground": "oklch(0.145 0 0)",
  primary: "oklch(0.205 0 0)",
  "primary-foreground": "oklch(0.985 0 0)",
  secondary: "oklch(0.9702 0 0)",
  "secondary-foreground": "oklch(0.205 0 0)",
  muted: "oklch(0.9702 0 0)",
  "muted-foreground": "oklch(0.46 0 0)",
  accent: "oklch(0.9249 0 0)",
  "accent-foreground": "oklch(0.205 0 0)",
  destructive: "oklch(0.52 0.18 25)",
  ring: "oklch(0.58 0 0)",
  "status-info": "oklch(0.5 0.14 252)",
  "status-info-subtle": "oklch(0.96 0.016 252)",
  "status-info-foreground": "oklch(0.4 0.115 252)",
  "status-success": "oklch(0.48 0.12 152)",
  "status-success-subtle": "oklch(0.96 0.02 152)",
  "status-success-foreground": "oklch(0.36 0.09 152)",
  "status-warning": "oklch(0.5 0.105 68)",
  "status-warning-subtle": "oklch(0.965 0.026 84)",
  "status-warning-foreground": "oklch(0.42 0.09 68)",
  "status-danger": "oklch(0.52 0.18 25)",
  "status-danger-subtle": "oklch(0.96 0.018 22)",
  "status-danger-foreground": "oklch(0.43 0.16 25)",
  sidebar: "oklch(0.9702 0 0)",
  "sidebar-foreground": "oklch(0.145 0 0)",
  "sidebar-accent": "oklch(0.9249 0 0)",
  "sidebar-accent-foreground": "oklch(0.205 0 0)",
  "sidebar-ring": "oklch(0.58 0 0)",
} satisfies ThemeTokenMap;

/** Dark defaults mirrored from globals.css for DOM-free evaluation. */
export const DEFAULT_DARK_TOKENS = {
  background: "oklch(0.195 0 0)",
  foreground: "oklch(0.97 0 0)",
  card: "oklch(0.23 0 0)",
  "card-foreground": "oklch(0.97 0 0)",
  popover: "oklch(0.235 0 0)",
  "popover-foreground": "oklch(0.97 0 0)",
  primary: "oklch(0.922 0 0)",
  "primary-foreground": "oklch(0.205 0 0)",
  secondary: "oklch(0.275 0 0)",
  "secondary-foreground": "oklch(0.97 0 0)",
  muted: "oklch(0.16 0 0)",
  "muted-foreground": "oklch(0.72 0 0)",
  accent: "oklch(0.275 0 0)",
  "accent-foreground": "oklch(0.97 0 0)",
  destructive: "oklch(0.73 0.145 22)",
  ring: "oklch(0.58 0 0)",
  "status-info": "oklch(0.74 0.11 250)",
  "status-info-subtle": "oklch(0.255 0.035 250)",
  "status-info-foreground": "oklch(0.82 0.09 248)",
  "status-success": "oklch(0.75 0.115 160)",
  "status-success-subtle": "oklch(0.25 0.035 152)",
  "status-success-foreground": "oklch(0.83 0.11 152)",
  "status-warning": "oklch(0.78 0.13 78)",
  "status-warning-subtle": "oklch(0.265 0.038 72)",
  "status-warning-foreground": "oklch(0.86 0.11 82)",
  "status-danger": "oklch(0.73 0.145 22)",
  "status-danger-subtle": "oklch(0.26 0.045 22)",
  "status-danger-foreground": "oklch(0.82 0.095 22)",
  sidebar: "oklch(0.16 0 0)",
  "sidebar-foreground": "oklch(0.97 0 0)",
  "sidebar-accent": "oklch(0.275 0 0)",
  "sidebar-accent-foreground": "oklch(0.97 0 0)",
  "sidebar-ring": "oklch(0.58 0 0)",
} satisfies ThemeTokenMap;

type CoreToken = keyof typeof DEFAULT_LIGHT_TOKENS;

const pairs = (foregroundToken: CoreToken, ...backgrounds: CoreToken[]) => {
  const focus =
    foregroundToken === "ring" || foregroundToken === "sidebar-ring";
  return backgrounds.map((backgroundToken) => ({
    foregroundToken,
    backgroundToken,
    minimum: focus ? 3 : 4.5,
    kind: focus ? ("focus" as const) : ("text" as const),
  }));
};

/** Only text and focus indicators are gated. Static framing is decorative. */
export const CORE_CONTRAST_PAIRS = [
  ...pairs("foreground", "background"),
  ...pairs("card-foreground", "card"),
  ...pairs("popover-foreground", "popover"),
  ...pairs(
    "primary-foreground",
    "primary",
    "status-info",
    "status-success",
    "status-warning",
    "status-danger",
    "destructive"
  ),
  ...pairs("secondary-foreground", "secondary"),
  ...pairs("accent-foreground", "accent"),
  ...pairs("sidebar-foreground", "sidebar"),
  ...pairs("sidebar-accent-foreground", "sidebar-accent"),
  ...pairs(
    "muted-foreground",
    "background",
    "card",
    "muted",
    "sidebar",
    "accent",
    "secondary"
  ),
  ...pairs(
    "status-info-foreground",
    "status-info-subtle",
    "background",
    "card"
  ),
  ...pairs(
    "status-success-foreground",
    "status-success-subtle",
    "background",
    "card"
  ),
  ...pairs(
    "status-warning-foreground",
    "status-warning-subtle",
    "background",
    "card"
  ),
  ...pairs(
    "status-danger-foreground",
    "status-danger-subtle",
    "background",
    "card"
  ),
  ...pairs("ring", "background", "card", "muted", "accent"),
  ...pairs("sidebar-ring", "sidebar", "sidebar-accent"),
];

/** Share the strict grammar between import validation and contrast measurement. */
export const parseOklch = (value: string) => {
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

type RGB = readonly [number, number, number];
const encode = (linear: number) => {
  const channel = Math.max(0, Math.min(1, linear));
  return channel <= 0.0031308
    ? 12.92 * channel
    : 1.055 * channel ** (1 / 2.4) - 0.055;
};

// CSS Color 4 inverse OKLab transform through cubed LMS to linear sRGB.
const composite = (value: string, backdrop: RGB): RGB => {
  const color = parseOklch(value);
  if (!color) {
    throw new TypeError("Expected a validated OKLCH token");
  }
  const { lightness, chroma, hue, alpha } = color;
  const radians = (hue * Math.PI) / 180;
  const a = chroma * Math.cos(radians);
  const b = chroma * Math.sin(radians);
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const mix = (channel: number, base: number) =>
    encode(channel) * alpha + base * (1 - alpha);
  return [
    mix(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, backdrop[0]),
    mix(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, backdrop[1]),
    mix(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s, backdrop[2]),
  ];
};

const linearize = (channel: number) =>
  channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
const luminance = ([red, green, blue]: RGB) =>
  0.2126 * linearize(red) +
  0.7152 * linearize(green) +
  0.0722 * linearize(blue);

/** WCAG ratio after compositing both layers in encoded sRGB. */
export const contrastRatio = (
  foreground: string,
  background: string,
  canvas: RGB = [1, 1, 1]
) => {
  const surface = composite(background, canvas);
  const first = luminance(composite(foreground, surface));
  const second = luminance(surface);
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
};

/** Evaluate validated overrides against the defaults for each supported appearance. */
export const evaluateThemePackContrast = (
  pack: MaltorThemePack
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
    const defaults =
      appearance === "light" ? DEFAULT_LIGHT_TOKENS : DEFAULT_DARK_TOKENS;
    const tokens = { ...defaults, ...pack.tokens[appearance] };
    const base = composite(defaults.background, [1, 1, 1]);
    const canvas = composite(tokens.background, base);
    for (const pair of CORE_CONTRAST_PAIRS) {
      const ratio = contrastRatio(
        tokens[pair.foregroundToken],
        tokens[pair.backgroundToken],
        pair.backgroundToken === "background" ? base : canvas
      );
      if (ratio < pair.minimum) {
        warnings.push({ appearance, ...pair, ratio });
      }
    }
  }
  return warnings;
};
