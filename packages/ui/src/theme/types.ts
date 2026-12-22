import type { CodeThemeId, CodeThemeMeta } from "./code-themes";

export type ThemePreference = "system" | "light" | "dark";
export type ThemePackColorScheme = "light dark" | "light" | "dark";
export type ThemePackTier = "builtin" | "community" | "sponsor";

/**
 * Whitelisted semantic CSS custom property keys accepted inside a `MaltorThemePack`.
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
  "border",
  "input",
  "ring",
  "hairline",
  "hairline-strong",
  "sidebar",
  "sidebar-foreground",
  "sidebar-primary",
  "sidebar-primary-foreground",
  "sidebar-accent",
  "sidebar-accent-foreground",
  "sidebar-border",
  "sidebar-ring",
  "status-info",
  "status-info-subtle",
  "status-info-border",
  "status-info-foreground",
  "status-success",
  "status-success-subtle",
  "status-success-border",
  "status-success-foreground",
  "status-warning",
  "status-warning-subtle",
  "status-warning-border",
  "status-warning-foreground",
  "status-danger",
  "status-danger-subtle",
  "status-danger-border",
  "status-danger-foreground",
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
export type WcagCriterion = "1.4.3" | "1.4.11";

/** Content class that decides which criterion and minimum applies. */
export type ContrastKind = "text" | "large-text" | "non-text";

/** A measured shortfall that does not block theme activation. */
export interface ThemeContrastViolation {
  appearance: "light" | "dark";
  /** Stable id of the rendered pair, e.g. `destructive-on-destructive-20-over-card`. */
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

export interface ThemeEnvironment {
  storage?: StorageLike | null;
  matchMedia?: ((query: string) => MediaQueryLike) | null;
  rootElement?: RootElementLike | null;
  syncDesktopThemeSource?: (theme: ThemePreference) => Promise<void>;
  /** Optional frame scheduler used to clear `data-theme-switching` after paint (injectable for deterministic unit tests). */
  scheduleFrame?: (onFrame: () => void) => () => void;
}
