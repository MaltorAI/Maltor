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
  ThemeTokenKey,
  ThemeTokenMap,
  WcagCriterion,
} from "./types";
import { ALLOWED_THEME_TOKEN_KEYS } from "./types";

export { parseOklch } from "./color-math";

/**
 * Default light baseline tokens (verified 1:1 against `styles/globals.css` in CI).
 * Sidebar alias keys (`sidebar-primary`, `sidebar-border`, `sidebar-ring`) inherit dynamically in CSS.
 */
export const DEFAULT_LIGHT_TOKENS = {
  background: "oklch(1 0 0)",
  foreground: "oklch(0.145 0 0)",
  card: "oklch(1 0 0)",
  "card-foreground": "oklch(0.145 0 0)",
  popover: "oklch(1 0 0)",
  "popover-foreground": "oklch(0.145 0 0)",
  primary: "oklch(0.205 0 0)",
  "primary-foreground": "oklch(0.985 0 0)",
  secondary: "oklch(0.97 0 0)",
  "secondary-foreground": "oklch(0.205 0 0)",
  muted: "oklch(0.97 0 0)",
  "muted-foreground": "oklch(0.525 0 0)",
  accent: "oklch(0.943 0 0)",
  "accent-foreground": "oklch(0.205 0 0)",
  destructive: "oklch(0.577 0.245 27.325)",
  "destructive-foreground": "oklch(0.47 0.18 25)",
  info: "oklch(0.58 0.175 255)",
  "info-foreground": "oklch(0.45 0.135 255)",
  success: "oklch(0.59 0.155 150)",
  "success-foreground": "oklch(0.43 0.115 150)",
  warning: "oklch(0.72 0.145 72)",
  "warning-foreground": "oklch(0.46 0.095 68)",
  border: "oklch(0.922 0 0)",
  input: "oklch(0.922 0 0)",
  ring: "oklch(0.708 0 0)",
  sidebar: "oklch(0.985 0 0)",
  "sidebar-foreground": "oklch(0.145 0 0)",
  "sidebar-accent": "oklch(0.943 0 0)",
  "sidebar-accent-foreground": "oklch(0.205 0 0)",
} as const satisfies ThemeTokenMap;

/**
 * Default dark baseline tokens (verified 1:1 against `styles/globals.css` in CI).
 */
export const DEFAULT_DARK_TOKENS = {
  background: "oklch(0.145 0 0)",
  foreground: "oklch(0.985 0 0)",
  card: "oklch(0.205 0 0)",
  "card-foreground": "oklch(0.985 0 0)",
  popover: "oklch(0.205 0 0)",
  "popover-foreground": "oklch(0.985 0 0)",
  primary: "oklch(0.922 0 0)",
  "primary-foreground": "oklch(0.205 0 0)",
  secondary: "oklch(0.269 0 0)",
  "secondary-foreground": "oklch(0.985 0 0)",
  muted: "oklch(0.269 0 0)",
  "muted-foreground": "oklch(0.708 0 0)",
  accent: "oklch(0.285 0 0)",
  "accent-foreground": "oklch(0.985 0 0)",
  destructive: "oklch(0.704 0.191 22.216)",
  "destructive-foreground": "oklch(0.8 0.11 23)",
  info: "oklch(0.68 0.15 255)",
  "info-foreground": "oklch(0.8 0.095 255)",
  success: "oklch(0.7 0.155 150)",
  "success-foreground": "oklch(0.81 0.115 150)",
  warning: "oklch(0.78 0.145 75)",
  "warning-foreground": "oklch(0.85 0.115 75)",
  border: "oklch(1 0 0 / 10%)",
  input: "oklch(1 0 0 / 15%)",
  ring: "oklch(0.556 0 0)",
  sidebar: "oklch(0.175 0 0)",
  "sidebar-foreground": "oklch(0.985 0 0)",
  "sidebar-accent": "oklch(0.285 0 0)",
  "sidebar-accent-foreground": "oklch(0.985 0 0)",
} as const satisfies ThemeTokenMap;

type CoreToken = keyof typeof DEFAULT_LIGHT_TOKENS;

const ALLOWED_TOKEN_KEY_MAP = new Map<string, ThemeTokenKey>(
  ALLOWED_THEME_TOKEN_KEYS.map((key) => [key, key])
);

const CSS_VAR_DECL = /--(?<name>[a-z0-9-]+)\s*:\s*(?<value>[^;]+);/gu;
const CSS_VAR_REF = /^var\(--(?<ref>[a-z0-9-]+)\)$/u;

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

const parseTokenBlock = (blocks: readonly string[]): ThemeTokenMap => {
  const raw = new Map<ThemeTokenKey, string>();
  for (const block of blocks) {
    for (const match of block.matchAll(CSS_VAR_DECL)) {
      const name = match.groups?.name;
      const value = match.groups?.value?.trim();
      if (name === undefined || value === undefined) {
        continue;
      }
      const key = ALLOWED_TOKEN_KEY_MAP.get(name);
      if (key !== undefined) {
        raw.set(key, value);
      }
    }
  }
  const resolved: ThemeTokenMap = {};
  for (const [key, value] of raw) {
    const refMatch = CSS_VAR_REF.exec(value);
    if (refMatch?.groups?.ref !== undefined) {
      const refKey = ALLOWED_TOKEN_KEY_MAP.get(refMatch.groups.ref);
      const target = refKey === undefined ? undefined : raw.get(refKey);
      if (target !== undefined && parseOklch(target) !== null) {
        resolved[key] = target;
      }
    } else if (parseOklch(value) !== null) {
      resolved[key] = value;
    }
  }
  return resolved;
};

/**
 * Extracts top-level `:root` (light) and `.dark` (dark) semantic OKLCH tokens
 * directly from `globals.css` source text, resolving `var(--...)` aliases.
 */
export const parseGlobalsCssTokens = (
  cssText: string
): { readonly light: ThemeTokenMap; readonly dark: ThemeTokenMap } => ({
  light: parseTokenBlock(extractTopLevelSelectorBlocks(cssText, ":root")),
  dark: parseTokenBlock(extractTopLevelSelectorBlocks(cssText, ".dark")),
});

/** WCAG 2.2 AA text contrast requirement (1.4.3, >= 4.5:1). */
export interface ContrastRequirement {
  readonly sc: WcagCriterion;
  readonly kind: ContrastKind;
  readonly minimum: number;
}

export const CONTRAST_REQUIREMENTS = {
  /** 1.4.3 Contrast (Minimum): body, muted, and status text. */
  text: { sc: "1.4.3", kind: "text", minimum: 4.5 },
} as const satisfies Record<ContrastKind, ContrastRequirement>;

export interface ContrastLayer {
  readonly token: CoreToken;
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
  readonly surface: CoreToken;
  /** Optional translucent tint layers between surface and text, painted bottom to top. */
  readonly behind?: readonly ContrastLayer[];
  readonly foreground: ContrastLayer;
}

const textPair = (
  surface: CoreToken,
  foreground: CoreToken,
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

export interface ContrastBaseline {
  readonly light: ThemeTokenMap;
  readonly dark: ThemeTokenMap;
}

const DEFAULT_CONTRAST_BASELINE: ContrastBaseline = {
  light: DEFAULT_LIGHT_TOKENS,
  dark: DEFAULT_DARK_TOKENS,
};

/**
 * Evaluates body, muted, and status text contrast (>= 4.5:1) for a ThemePack
 * against the default (or caller-provided `globals.css`) token baseline.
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
    const defaults =
      appearance === "light"
        ? { ...DEFAULT_LIGHT_TOKENS, ...baseline.light }
        : { ...DEFAULT_DARK_TOKENS, ...baseline.dark };
    const overrides = pack.tokens?.[appearance] ?? {};
    const tokens: ThemeTokenMap = {
      ...defaults,
      ...overrides,
    };
    const base = compositeOklchEncoded(defaults.background, [1, 1, 1]);
    const canvas = compositeOklchEncoded(
      paintToken(tokens, { token: "background" }),
      base
    );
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
