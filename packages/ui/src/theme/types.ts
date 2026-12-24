import type { CodeThemeId, CodeThemeMeta } from "./code-themes";

export type ThemePreference = "system" | "light" | "dark";
export type ThemePackColorScheme = "light dark" | "light" | "dark";
export type ThemePackTier = "builtin" | "community" | "sponsor";

/** Curated accent layer ID; `"theme"` defers to the active ThemePack's `--primary`. */
export type AccentId =
  | "theme"
  | "neutral"
  | "blue"
  | "violet"
  | "emerald"
  | "amber";

export interface AccentPreset {
  readonly id: AccentId;
  readonly name: string;
  readonly swatch?: {
    readonly light: string;
    readonly dark: string;
  };
  readonly tokens?: {
    readonly light: {
      readonly primary: string;
      readonly "primary-foreground": string;
    };
    readonly dark: {
      readonly primary: string;
      readonly "primary-foreground": string;
    };
  };
}

/**
 * Whitelisted semantic CSS custom property keys accepted inside a `MaltorThemePack`.
 * Covers the 29 core semantic tokens plus 4 optional contrasting-sidebar overrides
 * (`sidebar-primary`, `sidebar-primary-foreground`, `sidebar-border`, `sidebar-ring`).
 * Restricting overrides to this list prevents arbitrary style or variable injection.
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
  "sidebar-primary",
  "sidebar-primary-foreground",
  "sidebar-accent",
  "sidebar-accent-foreground",
  "sidebar-border",
  "sidebar-ring",
] as const;

export type ThemeTokenKey = (typeof ALLOWED_THEME_TOKEN_KEYS)[number];
export type ThemeTokenMap = Partial<Record<ThemeTokenKey, string>>;

/** Optional decorative asset slots reserved for future themed illustrations or companions. */
export interface ThemePackDecorations {
  previewTone?: string;
  emptyStateIllustration?: string;
  composerCompanion?: string;
}

/** Declarative theme pack definition using pure `oklch(...)` semantic tokens. */
export interface MaltorThemePack {
  id: string;
  name: string;
  colorScheme?: ThemePackColorScheme;
  tier?: ThemePackTier;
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
  accentId: AccentId;
  accents: readonly AccentPreset[];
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
  accentId?: AccentId;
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

export interface ThemeEnvironment {
  storage?: StorageLike | null;
  matchMedia?: ((query: string) => MediaQueryLike) | null;
  rootElement?: RootElementLike | null;
  syncDesktopThemeSource?: (theme: ThemePreference) => Promise<void>;
  /** Optional frame scheduler used to clear `data-theme-switching` after paint (injectable for deterministic unit tests). */
  scheduleFrame?: (onFrame: () => void) => () => void;
}
