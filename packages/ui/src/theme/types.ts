import type { CodeThemeId, CodeThemeMeta } from "./code-themes";

export type ThemePreference = "system" | "light" | "dark";
export type ThemePackColorScheme = "light dark" | "light" | "dark";
export type ThemePackTier = "builtin" | "community" | "sponsor";

/** Inclusive bounds for `MaltorThemePack.tint` (percentage of normalized primary mixed into surfaces). */
export const MIN_THEME_TINT = 0;
export const MAX_THEME_TINT = 4;

/**
 * Whitelisted public semantic CSS custom property keys accepted inside a `MaltorThemePack`.
 * Covers the 13 `surface + foreground` pairs plus 3 structural chrome tokens (`border`, `input`, `ring`),
 * restricting overrides to prevent arbitrary style or variable injection.
 */
export const ALLOWED_THEME_TOKEN_KEYS = [
  "background",
  "foreground",
  "card",
  "card-foreground",
  "popover",
  "popover-foreground",
  "primary",
  "primary-foreground",
  "secondary",
  "secondary-foreground",
  "muted",
  "muted-foreground",
  "accent",
  "accent-foreground",
  "destructive",
  "destructive-foreground",
  "info",
  "info-foreground",
  "success",
  "success-foreground",
  "warning",
  "warning-foreground",
  "border",
  "input",
  "ring",
  "sidebar",
  "sidebar-foreground",
  "sidebar-accent",
  "sidebar-accent-foreground",
] as const;

export type ThemeTokenKey = (typeof ALLOWED_THEME_TOKEN_KEYS)[number];
export type ThemeTokenMap = Partial<Record<ThemeTokenKey, string>>;

/**
 * Internal derived CSS custom properties always synthesized by `resolveThemeTokens()`
 * and `globals.css`, intentionally excluded from the ThemePack override whitelist.
 */
export const INTERNAL_THEME_TOKEN_KEYS = [
  "sidebar-hover",
  "primary-text",
  "sidebar-accent-unfocused",
] as const;

export type ThemeInternalTokenKey = (typeof INTERNAL_THEME_TOKEN_KEYS)[number];

/** Complete resolved token set for a single appearance (`light` or `dark`). */
export interface ResolvedThemeTokens {
  readonly tokens: Record<ThemeTokenKey, string>;
  readonly internal: Record<ThemeInternalTokenKey, string>;
}

/** Optional decorative asset slots reserved for future themed illustrations or companions. */
export interface ThemePackDecorations {
  previewTone?: string;
  emptyStateIllustration?: string;
  composerCompanion?: string;
}

/**
 * Declarative theme pack definition using pure `oklch(...)` semantic tokens.
 * Normal packs only need 2–5 seed tokens (`background`, `primary`, plus optional
 * `foreground`, `sidebar`, `primary-foreground`) and optional `tint` (`0`–`4`);
 * any whitelisted `ThemeTokenKey` may still be supplied as an explicit override.
 */
export interface MaltorThemePack {
  id: string;
  name: string;
  colorScheme?: ThemePackColorScheme;
  tier?: ThemePackTier;
  /** Primary reverse-tinting coefficient in `[0, 4]` (representing `0%`–`4%`, default `0`). */
  tint?: number;
  radius?: string;
  tokens: {
    light?: ThemeTokenMap;
    dark?: ThemeTokenMap;
  };
  decorations?: ThemePackDecorations;
}

export interface ThemeSnapshot {
  theme: ThemePreference;
  resolvedTheme: "light" | "dark";
  activePackId: string;
  activePack: MaltorThemePack;
  builtinPacks: readonly MaltorThemePack[];
  customPacks: readonly MaltorThemePack[];
  codeThemeId: CodeThemeId;
  codeThemes: readonly CodeThemeMeta[];
  hasTransientOverride: boolean;
}

/**
 * In-memory override patch for live customizer drafts and embedded iframe sync.
 * Applying a transient patch never writes to `localStorage` or Electron bridges.
 */
export interface TransientThemePatch {
  theme?: ThemePreference;
  activePackId?: string;
  customPacks?: readonly MaltorThemePack[];
  /** Ephemeral live draft pack; pass `null` to clear an active draft preview. */
  previewPack?: MaltorThemePack | null;
  codeThemeId?: CodeThemeId;
}

/** WCAG 2.2 success criterion a measured pair is evaluated against. */
export type WcagCriterion = "1.4.3";

/** Content class that decides which criterion and minimum applies. */
export type ContrastKind = "text";

/** A measured text contrast shortfall that does not block theme activation. */
export interface ThemeContrastViolation {
  appearance: "light" | "dark";
  /** Stable id of the rendered text pair, e.g. `muted-foreground-on-card`. */
  pairId: string;
  sc: WcagCriterion;
  kind: ContrastKind;
  ratio: number;
  minimum: number;
}

export type ThemePackParseResult =
  | { ok: true; pack: MaltorThemePack; warnings: ThemeContrastViolation[] }
  | { ok: false; error: string };

export interface StorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
}

export interface MediaQueryLike {
  readonly matches: boolean;
  addEventListener: (type: "change", listener: () => void) => void;
}

export interface RootElementLike {
  classList: {
    toggle: (className: string, force?: boolean) => boolean;
  };
  style: {
    setProperty: (name: string, value: string) => void;
    removeProperty: (name: string) => string;
  };
  dataset?: Record<string, string | undefined>;
}

export interface ThemeInitializeOptions {
  syncDesktopThemeSource?: (theme: ThemePreference) => Promise<void>;
}

export interface StorageEventLike {
  readonly key: string | null;
}

export interface StorageWindowLike {
  addEventListener: (
    type: "storage",
    listener: (event: StorageEventLike) => void
  ) => void;
}

export interface ThemeEnvironment {
  storage?: StorageLike | null;
  matchMedia?: ((query: string) => MediaQueryLike) | null;
  rootElement?: RootElementLike | null;
  window?: StorageWindowLike | null;
  syncDesktopThemeSource?: (theme: ThemePreference) => Promise<void>;
  /** Optional frame scheduler used to clear `data-theme-switching` after paint (injectable for deterministic unit tests). */
  scheduleFrame?: (onFrame: () => void) => () => void;
}

/** Public reactive theme store contract returned by `createThemeStore()`. */
export interface ThemeStore {
  initialize: (options?: ThemeInitializeOptions) => void;
  getSnapshot: () => ThemeSnapshot;
  subscribe: (listener: () => void) => () => void;
  setTheme: (nextTheme: ThemePreference) => void;
  /** Overrides `matchMedia` when host shells provide an authoritative OS dark signal (e.g. Linux Electron `nativeTheme`). */
  setSystemDarkOverride: (shouldUseDark: boolean | null) => void;
  setActivePack: (packId: string) => void;
  setCodeTheme: (nextCodeThemeId: string) => void;
  importCustomPack: (jsonText: string) => ThemePackParseResult;
  removeCustomPack: (packId: string) => boolean;
  exportPackJson: (packId?: string) => string;
  resetToDefault: () => void;
  applyTransientThemeState: (patch: TransientThemePatch) => void;
  clearTransientThemeState: () => void;
  reloadFromStorage: () => void;
}
