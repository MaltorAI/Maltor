import type { RgbTuple } from "./color-math";
import {
  compositeOklchEncoded,
  decodeSrgbChannel,
  parseOklch,
} from "./color-math";
import type {
  ContrastKind,
  MaltorThemePack,
  ThemeContrastViolation,
  ThemeTokenMap,
  WcagCriterion,
} from "./types";

export { parseOklch } from "./color-math";

const LIGHT_STATUS_DANGER_FOREGROUND = "oklch(0.47 0.175 24)";
const DARK_STATUS_DANGER_FOREGROUND = "oklch(0.82 0.095 24)";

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
  secondary: "oklch(0.945 0 0)",
  "secondary-foreground": "oklch(0.205 0 0)",
  muted: "oklch(0.945 0 0)",
  "muted-foreground": "oklch(0.46 0 0)",
  accent: "oklch(0.9249 0 0)",
  "accent-foreground": "oklch(0.205 0 0)",
  destructive: LIGHT_STATUS_DANGER_FOREGROUND,
  border: "oklch(0.91 0 0)",
  input: "oklch(0.91 0 0)",
  ring: "oklch(0.58 0 0)",
  hairline: "oklch(0 0 0 / 7%)",
  "hairline-strong": "oklch(0 0 0 / 18%)",
  "status-info": "oklch(0.58 0.16 252)",
  "status-info-subtle": "oklch(0.94 0.026 252)",
  "status-info-border": "oklch(0.83 0.068 252)",
  "status-info-foreground": "oklch(0.44 0.125 252)",
  "status-success": "oklch(0.59 0.16 148)",
  "status-success-subtle": "oklch(0.94 0.032 148)",
  "status-success-border": "oklch(0.83 0.075 148)",
  "status-success-foreground": "oklch(0.44 0.12 148)",
  "status-warning": "oklch(0.62 0.125 75)",
  "status-warning-subtle": "oklch(0.945 0.038 75)",
  "status-warning-border": "oklch(0.84 0.085 75)",
  "status-warning-foreground": "oklch(0.46 0.092 75)",
  "status-danger": "oklch(0.58 0.21 24)",
  "status-danger-subtle": "oklch(0.94 0.026 24)",
  "status-danger-border": "oklch(0.83 0.072 24)",
  "status-danger-foreground": LIGHT_STATUS_DANGER_FOREGROUND,
  sidebar: "oklch(0.9702 0 0)",
  "sidebar-foreground": "oklch(0.145 0 0)",
  "sidebar-primary": "oklch(0.205 0 0)",
  "sidebar-primary-foreground": "oklch(0.985 0 0)",
  "sidebar-accent": "oklch(0.9249 0 0)",
  "sidebar-accent-foreground": "oklch(0.205 0 0)",
  "sidebar-border": "oklch(0.91 0 0)",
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
  muted: "oklch(0.255 0 0)",
  "muted-foreground": "oklch(0.72 0 0)",
  accent: "oklch(0.275 0 0)",
  "accent-foreground": "oklch(0.97 0 0)",
  destructive: DARK_STATUS_DANGER_FOREGROUND,
  border: "oklch(1 0 0 / 10%)",
  input: "oklch(1 0 0 / 15%)",
  ring: "oklch(0.58 0 0)",
  hairline: "oklch(1 0 0 / 8%)",
  "hairline-strong": "oklch(1 0 0 / 20%)",
  "status-info": "oklch(0.73 0.13 252)",
  "status-info-subtle": "oklch(0.28 0.052 252)",
  "status-info-border": "oklch(0.44 0.085 252)",
  "status-info-foreground": "oklch(0.83 0.08 252)",
  "status-success": "oklch(0.74 0.155 148)",
  "status-success-subtle": "oklch(0.28 0.052 148)",
  "status-success-border": "oklch(0.44 0.09 148)",
  "status-success-foreground": "oklch(0.84 0.11 148)",
  "status-warning": "oklch(0.78 0.145 75)",
  "status-warning-subtle": "oklch(0.285 0.048 75)",
  "status-warning-border": "oklch(0.46 0.082 75)",
  "status-warning-foreground": "oklch(0.85 0.115 75)",
  "status-danger": "oklch(0.72 0.155 24)",
  "status-danger-subtle": "oklch(0.28 0.058 24)",
  "status-danger-border": "oklch(0.45 0.105 24)",
  "status-danger-foreground": DARK_STATUS_DANGER_FOREGROUND,
  sidebar: "oklch(0.16 0 0)",
  "sidebar-foreground": "oklch(0.97 0 0)",
  "sidebar-primary": "oklch(0.922 0 0)",
  "sidebar-primary-foreground": "oklch(0.205 0 0)",
  "sidebar-accent": "oklch(0.275 0 0)",
  "sidebar-accent-foreground": "oklch(0.97 0 0)",
  "sidebar-border": "oklch(1 0 0 / 10%)",
  "sidebar-ring": "oklch(0.58 0 0)",
} satisfies ThemeTokenMap;

type CoreToken = keyof typeof DEFAULT_LIGHT_TOKENS;

/** WCAG 2.2 AA minimum, keyed by the kind of content the pair renders. */
export interface ContrastRequirement {
  readonly sc: WcagCriterion;
  readonly kind: ContrastKind;
  readonly minimum: number;
}

export const CONTRAST_REQUIREMENTS = {
  /** 1.4.3 Contrast (Minimum): normal-size text. */
  text: { sc: "1.4.3", kind: "text", minimum: 4.5 },
  /** 1.4.3 Contrast (Minimum): text at least 24px, or 18.67px bold. */
  "large-text": { sc: "1.4.3", kind: "large-text", minimum: 3 },
  /** 1.4.11 Non-text Contrast: UI boundaries, states, meaningful graphics, focus rings. */
  "non-text": { sc: "1.4.11", kind: "non-text", minimum: 3 },
} as const satisfies Record<ContrastKind, ContrastRequirement>;

export interface ContrastLayer {
  readonly token: CoreToken;
  /** Multiplier over the token's own alpha, for Tailwind opacity modifiers such as `bg-destructive/20`. */
  readonly alpha?: number;
}

/**
 * One pairing as it actually renders in a component, not merely as it exists in
 * the token table: an opaque/normal surface, optional translucent layers, and
 * the single foreground color drawn over them.
 */
export interface RenderedContrastPair {
  readonly id: string;
  readonly requirement: ContrastRequirement;
  /** Surface the pair paints on, composited over the theme background canvas. */
  readonly surface: CoreToken;
  /** Translucent layers between surface and foreground, painted bottom to top. */
  readonly behind?: readonly ContrastLayer[];
  readonly foreground: ContrastLayer;
  /** Appearances where this rendering occurs. Omitted means both. */
  readonly appearances?: readonly ("light" | "dark")[];
}

const pair = (
  id: string,
  requirement: ContrastRequirement,
  surface: CoreToken,
  foreground: ContrastLayer,
  options: Omit<
    RenderedContrastPair,
    "id" | "requirement" | "surface" | "foreground"
  > = {}
): RenderedContrastPair => ({
  id,
  requirement,
  surface,
  foreground,
  ...options,
});

const textPair = (surface: CoreToken, foreground: CoreToken) =>
  pair(`${foreground}-on-${surface}`, CONTRAST_REQUIREMENTS.text, surface, {
    token: foreground,
  });

const STATUS_TOKENS = {
  info: {
    solid: "status-info",
    subtle: "status-info-subtle",
    foreground: "status-info-foreground",
  },
  success: {
    solid: "status-success",
    subtle: "status-success-subtle",
    foreground: "status-success-foreground",
  },
  warning: {
    solid: "status-warning",
    subtle: "status-warning-subtle",
    foreground: "status-warning-foreground",
  },
  danger: {
    solid: "status-danger",
    subtle: "status-danger-subtle",
    foreground: "status-danger-foreground",
  },
} as const satisfies Record<
  string,
  { solid: CoreToken; subtle: CoreToken; foreground: CoreToken }
>;
const STATUS_FAMILIES = ["info", "success", "warning", "danger"] as const;
const STATUS_FOREGROUND_SURFACES = [
  "subtle",
  "background",
  "card",
  "popover",
  "muted",
] as const;
const STATUS_SOLID_SURFACES = [
  "subtle",
  "background",
  "card",
  "popover",
  "muted",
  "sidebar",
] as const;
const STATUS_NEUTRAL_SURFACES: Record<
  Exclude<(typeof STATUS_FOREGROUND_SURFACES)[number], "subtle">,
  CoreToken
> = {
  background: "background",
  card: "card",
  popover: "popover",
  muted: "muted",
};
const MUTED_TEXT_SURFACES = [
  "background",
  "card",
  "popover",
  "muted",
  "sidebar",
  "accent",
  "secondary",
] as const;
const FOCUS_RING_SURFACES = [
  "background",
  "card",
  "popover",
  "muted",
  "accent",
  "sidebar",
] as const;
const FIELD_SURFACES = ["background", "card"] as const;

/**
 * Only pairings that a component actually paints are gated. Decorative
 * framing (hairlines, status card borders) is excluded, and so is every
 * token combination with no rendering site.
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
  // base-nova dark field fills: `dark:bg-input/30` resting and `dark:hover:bg-input/50` hover over background/card.
  // Light fields render `bg-transparent` and are covered by the surface text pairs above.
  ...FIELD_SURFACES.flatMap((surface) => [
    pair(
      `foreground-on-input-30-over-${surface}`,
      CONTRAST_REQUIREMENTS.text,
      surface,
      { token: "foreground" },
      { behind: [{ token: "input", alpha: 0.3 }], appearances: ["dark"] }
    ),
    pair(
      `muted-foreground-on-input-30-over-${surface}`,
      CONTRAST_REQUIREMENTS.text,
      surface,
      { token: "muted-foreground" },
      { behind: [{ token: "input", alpha: 0.3 }], appearances: ["dark"] }
    ),
    pair(
      `foreground-on-input-50-over-${surface}`,
      CONTRAST_REQUIREMENTS.text,
      surface,
      { token: "foreground" },
      { behind: [{ token: "input", alpha: 0.5 }], appearances: ["dark"] }
    ),
    pair(
      `muted-foreground-on-input-50-over-${surface}`,
      CONTRAST_REQUIREMENTS.text,
      surface,
      { token: "muted-foreground" },
      { behind: [{ token: "input", alpha: 0.5 }], appearances: ["dark"] }
    ),
  ]),
  // `--destructive` is a text color on translucent fills (Button/Badge), not a fill under white text.
  textPair("background", "destructive"),
  textPair("card", "destructive"),
  pair(
    "destructive-on-destructive-10-over-card",
    CONTRAST_REQUIREMENTS.text,
    "card",
    { token: "destructive" },
    { behind: [{ token: "destructive", alpha: 0.1 }], appearances: ["light"] }
  ),
  pair(
    "destructive-on-destructive-20-over-card",
    CONTRAST_REQUIREMENTS.text,
    "card",
    { token: "destructive" },
    { behind: [{ token: "destructive", alpha: 0.2 }] }
  ),
  pair(
    "destructive-on-destructive-30-over-card",
    CONTRAST_REQUIREMENTS.text,
    "card",
    { token: "destructive" },
    { behind: [{ token: "destructive", alpha: 0.3 }], appearances: ["dark"] }
  ),
  // `aria-invalid` control boundary: solid in light, 50% alpha in dark.
  ...FIELD_SURFACES.flatMap((surface) => [
    pair(
      `destructive-border-on-${surface}`,
      CONTRAST_REQUIREMENTS["non-text"],
      surface,
      { token: "destructive" },
      { appearances: ["light"] }
    ),
    pair(
      `destructive-50-border-on-${surface}`,
      CONTRAST_REQUIREMENTS["non-text"],
      surface,
      { token: "destructive", alpha: 0.5 },
      { appearances: ["dark"] }
    ),
  ]),
  // Status foreground text/icons render on subtle cards, neutral surfaces, toasts (popover) and the composer tray (muted).
  ...STATUS_FAMILIES.flatMap((family) =>
    STATUS_FOREGROUND_SURFACES.map((surface) => {
      const surfaceToken =
        surface === "subtle"
          ? STATUS_TOKENS[family].subtle
          : STATUS_NEUTRAL_SURFACES[surface];
      return textPair(surfaceToken, STATUS_TOKENS[family].foreground);
    })
  ),
  // Status solid is a non-text mark (dot/icon/fill edge) against neutral surfaces.
  ...STATUS_FAMILIES.flatMap((family) =>
    STATUS_SOLID_SURFACES.map((surface) => {
      const surfaceToken =
        surface === "subtle" ? STATUS_TOKENS[family].subtle : surface;
      return pair(
        `status-${family}-on-${surfaceToken}`,
        CONTRAST_REQUIREMENTS["non-text"],
        surfaceToken,
        { token: STATUS_TOKENS[family].solid }
      );
    })
  ),
  ...FOCUS_RING_SURFACES.map((surface) =>
    pair(`ring-on-${surface}`, CONTRAST_REQUIREMENTS["non-text"], surface, {
      token: "ring",
    })
  ),
];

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
    const overrides = pack.tokens?.[appearance] ?? {};
    const tokens: ThemeTokenMap = {
      ...defaults,
      ...overrides,
      ...(overrides?.destructive === undefined &&
      overrides?.["status-danger-foreground"] !== undefined
        ? { destructive: overrides["status-danger-foreground"] }
        : {}),
    };
    const base = compositeOklchEncoded(defaults.background, [1, 1, 1]);
    const canvas = compositeOklchEncoded(
      paintToken(tokens, { token: "background" }),
      base
    );
    for (const rendered of RENDERED_CONTRAST_PAIRS) {
      if (
        rendered.appearances !== undefined &&
        !rendered.appearances.includes(appearance)
      ) {
        continue;
      }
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
