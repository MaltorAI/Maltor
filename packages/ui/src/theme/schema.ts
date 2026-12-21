import { BUILTIN_THEME_PACKS } from "./catalog";
import type {
  MaltorThemePack,
  ThemePackColorScheme,
  ThemePackDecorations,
  ThemePackParseResult,
  ThemePackTier,
  ThemeTokenKey,
  ThemeTokenMap,
} from "./types";
import { ALLOWED_THEME_TOKEN_KEYS } from "./types";

const ALLOWED_TOKEN_KEY_MAP = new Map<string, ThemeTokenKey>(
  ALLOWED_THEME_TOKEN_KEYS.map((key) => [key, key])
);
const BUILTIN_PACK_IDS = new Set(BUILTIN_THEME_PACKS.map((pack) => pack.id));
const PACK_ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,47}$/u;
const DECORATION_KEY_PATTERN = /^[a-z0-9][a-z0-9._-]{0,63}$/iu;
const RADIUS_PATTERN = /^(?:0|[0-9]+(?:\.[0-9]+)?(?:rem|px))$/u;
const OKLCH_PATTERN =
  /^[ \t]*oklch\([ \t]*(?<lightness>[0-9]+(?:\.[0-9]+)?%?)[ \t]+(?<chroma>[0-9]+(?:\.[0-9]+)?%?)[ \t]+(?<hue>[0-9]+(?:\.[0-9]+)?(?:deg)?)(?:[ \t]*\/[ \t]*(?<alpha>[0-9]+(?:\.[0-9]+)?%?))?[ \t]*\)[ \t]*$/iu;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isThemePackColorScheme = (
  value: unknown
): value is ThemePackColorScheme =>
  value === "light dark" || value === "light" || value === "dark";

const isThemePackTier = (value: unknown): value is ThemePackTier =>
  value === "builtin" || value === "community" || value === "sponsor";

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

/** Validates that a CSS color string is a strict, single-line, bounded `oklch(...)` literal. */
export const isValidOklchColor = (value: string): boolean => {
  const match = OKLCH_PATTERN.exec(value);
  const groups = match?.groups;
  if (groups === undefined) {
    return false;
  }
  const { lightness, chroma, hue: rawHue, alpha } = groups;
  if (lightness === undefined || chroma === undefined || rawHue === undefined) {
    return false;
  }
  if (parseUnitNumber(lightness, 1) === null) {
    return false;
  }
  if (parseUnitNumber(chroma, 0.5) === null) {
    return false;
  }
  const hueStr = rawHue.toLowerCase().endsWith("deg")
    ? rawHue.slice(0, -3)
    : rawHue;
  const hue = Number(hueStr);
  if (!Number.isFinite(hue) || hue < 0 || hue > 360) {
    return false;
  }
  if (alpha !== undefined && parseUnitNumber(alpha, 1) === null) {
    return false;
  }
  return true;
};

const validateTokenMap = (
  input: unknown,
  branch: "light" | "dark"
): { ok: true; tokens: ThemeTokenMap } | { ok: false; error: string } => {
  if (input === undefined) {
    return { ok: true, tokens: {} };
  }
  if (!isRecord(input)) {
    return { ok: false, error: `tokens.${branch} must be an object.` };
  }
  const result: ThemeTokenMap = {};
  for (const [key, value] of Object.entries(input)) {
    const allowedKey = ALLOWED_TOKEN_KEY_MAP.get(key);
    if (allowedKey === undefined) {
      return {
        ok: false,
        error: `Unsupported theme token "${key}" in tokens.${branch}.`,
      };
    }
    if (typeof value !== "string" || !isValidOklchColor(value)) {
      return {
        ok: false,
        error: `Token "${key}" in tokens.${branch} must be a valid oklch(...) color.`,
      };
    }
    result[allowedKey] = value.trim();
  }
  return { ok: true, tokens: result };
};

const validateDecorations = (
  input: unknown
):
  | { ok: true; decorations: ThemePackDecorations | undefined }
  | { ok: false; error: string } => {
  if (input === undefined) {
    return { ok: true, decorations: undefined };
  }
  if (!isRecord(input)) {
    return { ok: false, error: "decorations must be an object." };
  }
  const decorations: ThemePackDecorations = {};
  if (input.previewTone !== undefined) {
    if (
      typeof input.previewTone !== "string" ||
      !isValidOklchColor(input.previewTone)
    ) {
      return {
        ok: false,
        error: "decorations.previewTone must be a valid oklch(...) color.",
      };
    }
    decorations.previewTone = input.previewTone.trim();
  }
  if (input.emptyStateIllustration !== undefined) {
    if (
      typeof input.emptyStateIllustration !== "string" ||
      !DECORATION_KEY_PATTERN.test(input.emptyStateIllustration)
    ) {
      return {
        ok: false,
        error:
          "decorations.emptyStateIllustration must be a safe asset identifier.",
      };
    }
    decorations.emptyStateIllustration = input.emptyStateIllustration;
  }
  if (input.composerCompanion !== undefined) {
    if (
      typeof input.composerCompanion !== "string" ||
      !DECORATION_KEY_PATTERN.test(input.composerCompanion)
    ) {
      return {
        ok: false,
        error: "decorations.composerCompanion must be a safe asset identifier.",
      };
    }
    decorations.composerCompanion = input.composerCompanion;
  }
  return { ok: true, decorations };
};

const validatePackMetadata = (
  raw: Record<string, unknown>
):
  | {
      ok: true;
      meta: {
        id: string;
        name: string;
        colorScheme: ThemePackColorScheme;
        tier: ThemePackTier;
        radius: string | undefined;
      };
    }
  | { ok: false; error: string } => {
  const {
    id,
    name,
    colorScheme: rawColorScheme,
    tier: rawTier,
    radius: rawRadius,
  } = raw;
  if (typeof id !== "string" || !PACK_ID_PATTERN.test(id)) {
    return {
      ok: false,
      error: "id must be lowercase alphanumeric/hyphens (1-48 chars).",
    };
  }
  if (BUILTIN_PACK_IDS.has(id)) {
    return {
      ok: false,
      error: `Pack id "${id}" conflicts with a built-in theme.`,
    };
  }
  if (
    typeof name !== "string" ||
    name.trim().length === 0 ||
    name.trim().length > 64
  ) {
    return {
      ok: false,
      error: "name must be a non-empty string (1-64 chars).",
    };
  }
  let colorScheme: ThemePackColorScheme = "light dark";
  if (rawColorScheme !== undefined) {
    if (!isThemePackColorScheme(rawColorScheme)) {
      return {
        ok: false,
        error: 'colorScheme must be "light dark", "light", or "dark".',
      };
    }
    colorScheme = rawColorScheme;
  }
  let tier: ThemePackTier = "community";
  if (rawTier !== undefined) {
    if (!isThemePackTier(rawTier) || rawTier === "builtin") {
      return {
        ok: false,
        error: 'Custom pack tier must be "community" or "sponsor".',
      };
    }
    tier = rawTier;
  }
  let radius: string | undefined;
  if (rawRadius !== undefined) {
    if (typeof rawRadius !== "string" || !RADIUS_PATTERN.test(rawRadius)) {
      return {
        ok: false,
        error: "radius must be 0 or a numeric rem/px length.",
      };
    }
    radius = rawRadius;
  }
  return {
    ok: true,
    meta: { id, name: name.trim(), colorScheme, tier, radius },
  };
};

/**
 * Parses and strictly validates an untrusted `MaltorThemePack` payload.
 * Rejects builtin ID shadowing, unknown CSS custom properties, non-`oklch` colors,
 * unsafe radius units, and non-identifier decoration asset keys.
 */
export const parseThemePack = (input: unknown): ThemePackParseResult => {
  let raw: unknown = input;
  if (typeof input === "string") {
    try {
      raw = JSON.parse(input) as unknown;
    } catch {
      return { ok: false, error: "Invalid JSON syntax." };
    }
  }
  if (!isRecord(raw)) {
    return { ok: false, error: "Theme pack must be a JSON object." };
  }
  const metaResult = validatePackMetadata(raw);
  if (!metaResult.ok) {
    return metaResult;
  }
  if (!isRecord(raw.tokens)) {
    return { ok: false, error: "tokens must be an object." };
  }
  const lightResult = validateTokenMap(raw.tokens.light, "light");
  if (!lightResult.ok) {
    return lightResult;
  }
  const darkResult = validateTokenMap(raw.tokens.dark, "dark");
  if (!darkResult.ok) {
    return darkResult;
  }
  const decorationsResult = validateDecorations(raw.decorations);
  if (!decorationsResult.ok) {
    return decorationsResult;
  }

  const tokens: MaltorThemePack["tokens"] = {};
  if (Object.keys(lightResult.tokens).length > 0) {
    tokens.light = lightResult.tokens;
  }
  if (Object.keys(darkResult.tokens).length > 0) {
    tokens.dark = darkResult.tokens;
  }

  const { id, name, tier, colorScheme, radius } = metaResult.meta;
  if (colorScheme === "light" && tokens.light === undefined) {
    return {
      ok: false,
      error:
        'Light-only theme packs (colorScheme: "light") must define at least one token in tokens.light.',
    };
  }
  if (colorScheme === "dark" && tokens.dark === undefined) {
    return {
      ok: false,
      error:
        'Dark-only theme packs (colorScheme: "dark") must define at least one token in tokens.dark.',
    };
  }

  const pack: MaltorThemePack = {
    id,
    name,
    colorScheme,
    tier,
    tokens,
    ...(radius === undefined ? {} : { radius }),
    ...(decorationsResult.decorations === undefined
      ? {}
      : { decorations: decorationsResult.decorations }),
  };

  return { ok: true, pack };
};
