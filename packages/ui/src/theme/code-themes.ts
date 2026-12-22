export const CODE_THEME_IDS = [
  "github",
  "vitesse",
  "catppuccin",
  "rose-pine",
] as const;

export type CodeThemeId = (typeof CODE_THEME_IDS)[number];

export const DEFAULT_CODE_THEME_ID: CodeThemeId = "github";

/** Built-in Shiki theme names referenced by Maltor's curated light/dark code theme pairs. */
export type ShikiBundledThemeName =
  | "github-light"
  | "github-dark"
  | "vitesse-light"
  | "vitesse-dark"
  | "catppuccin-latte"
  | "catppuccin-mocha"
  | "rose-pine-dawn"
  | "rose-pine";

/** Curated Shiki built-in theme pair automatically following light/dark appearance. */
export interface CodeThemePair {
  readonly id: CodeThemeId;
  readonly name: string;
  readonly light: ShikiBundledThemeName;
  readonly dark: ShikiBundledThemeName;
}

/** Alias preserving UI selector metadata naming while exposing resolved light/dark Shiki theme IDs. */
export type CodeThemeMeta = CodeThemePair;

/** Minimal structural shape of a resolved Shiki theme JSON object used across code, diff, and terminal renderers. */
export interface ShikiThemeColorSource {
  readonly name?: string | undefined;
  readonly type?: string | undefined;
  readonly colors?: Readonly<Record<string, string | undefined>> | undefined;
}

/** Curated Shiki built-in theme pairs shared across code blocks, `@pierre/diffs`, and `@xterm/xterm`. */
export const CODE_THEME_PAIRS: readonly CodeThemePair[] = [
  {
    id: "github",
    name: "GitHub",
    light: "github-light",
    dark: "github-dark",
  },
  {
    id: "vitesse",
    name: "Vitesse",
    light: "vitesse-light",
    dark: "vitesse-dark",
  },
  {
    id: "catppuccin",
    name: "Catppuccin",
    light: "catppuccin-latte",
    dark: "catppuccin-mocha",
  },
  {
    id: "rose-pine",
    name: "Rosé Pine",
    light: "rose-pine-dawn",
    dark: "rose-pine",
  },
];

const CODE_THEME_ID_SET = new Set<string>(CODE_THEME_IDS);

/** Returns true when `value` is a supported curated `CodeThemeId`. */
export const isCodeThemeId = (value: string): value is CodeThemeId =>
  CODE_THEME_ID_SET.has(value);

/**
 * Normalizes any persisted or unknown code theme identifier to a valid `CodeThemeId`.
 * Legacy `"default"` values migrate transparently to `"github"` without throwing.
 */
export const normalizeCodeThemeId = (
  value: string | null | undefined
): CodeThemeId =>
  value !== null && value !== undefined && isCodeThemeId(value)
    ? value
    : DEFAULT_CODE_THEME_ID;

/** Resolves the curated Shiki light/dark pair metadata for a `CodeThemeId`. */
export const resolveShikiThemePair = (id: CodeThemeId): CodeThemePair => {
  const matched = CODE_THEME_PAIRS.find((pair) => pair.id === id);
  if (matched !== undefined) {
    return matched;
  }
  const [fallback] = CODE_THEME_PAIRS;
  if (fallback === undefined) {
    throw new Error("CODE_THEME_PAIRS must define at least one pair.");
  }
  return fallback;
};

/** Resolves the exact Shiki theme name for a `(codeThemeId, appearance)` combination. */
export const resolveShikiThemeName = (
  id: CodeThemeId,
  appearance: "light" | "dark"
): ShikiBundledThemeName => resolveShikiThemePair(id)[appearance];

// Explicit per-theme dynamic imports keep every Shiki theme JSON in its own lazy chunk
// instead of pulling all bundled themes into the first-paint entry bundle.
const SHIKI_THEME_LOADERS: Record<
  ShikiBundledThemeName,
  () => Promise<{ default: ShikiThemeColorSource }>
> = {
  "github-light": async () => await import("shiki/themes/github-light.mjs"),
  "github-dark": async () => await import("shiki/themes/github-dark.mjs"),
  "vitesse-light": async () => await import("shiki/themes/vitesse-light.mjs"),
  "vitesse-dark": async () => await import("shiki/themes/vitesse-dark.mjs"),
  "catppuccin-latte": async () =>
    await import("shiki/themes/catppuccin-latte.mjs"),
  "catppuccin-mocha": async () =>
    await import("shiki/themes/catppuccin-mocha.mjs"),
  "rose-pine-dawn": async () => await import("shiki/themes/rose-pine-dawn.mjs"),
  "rose-pine": async () => await import("shiki/themes/rose-pine.mjs"),
};

const shikiThemeCache = new Map<ShikiBundledThemeName, ShikiThemeColorSource>();
const shikiThemeInflight = new Map<
  ShikiBundledThemeName,
  Promise<ShikiThemeColorSource>
>();
const shikiThemeListeners = new Set<() => void>();

/** Synchronously reads a previously lazy-loaded Shiki theme JSON from the in-memory cache. */
export const getCachedShikiTheme = (
  themeName: ShikiBundledThemeName
): ShikiThemeColorSource | null => shikiThemeCache.get(themeName) ?? null;

/** Subscribes to cache updates emitted when any lazy Shiki theme JSON finishes loading. */
export const subscribeShikiThemeCache = (
  listener: () => void
): (() => void) => {
  shikiThemeListeners.add(listener);
  return () => {
    shikiThemeListeners.delete(listener);
  };
};

/**
 * Lazily imports and caches a curated Shiki built-in theme JSON on demand.
 * Deduplicates concurrent loads and notifies cache subscribers once resolved.
 */
export const loadShikiTheme = async (
  themeName: ShikiBundledThemeName
): Promise<ShikiThemeColorSource> => {
  const cached = shikiThemeCache.get(themeName);
  if (cached !== undefined) {
    return cached;
  }
  const inflight = shikiThemeInflight.get(themeName);
  if (inflight !== undefined) {
    return await inflight;
  }

  const loadAndCache = async (): Promise<ShikiThemeColorSource> => {
    try {
      const module = await SHIKI_THEME_LOADERS[themeName]();
      const theme = module.default;
      shikiThemeCache.set(themeName, theme);
      shikiThemeInflight.delete(themeName);
      for (const listener of shikiThemeListeners) {
        listener();
      }
      return theme;
    } catch (error: unknown) {
      shikiThemeInflight.delete(themeName);
      throw error;
    }
  };

  const request = loadAndCache();
  shikiThemeInflight.set(themeName, request);
  return await request;
};
