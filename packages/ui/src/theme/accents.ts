import type { AccentId, AccentPreset } from "./types";

export const DEFAULT_ACCENT_ID: AccentId = "theme";

/** Curated accent color presets layered after the active ThemePack (`--primary` + `--primary-foreground`). */
export const ACCENT_PRESETS: readonly AccentPreset[] = [
  {
    id: "theme",
    name: "Theme",
  },
  {
    id: "neutral",
    name: "Neutral",
    swatch: {
      light: "oklch(0.205 0 0)",
      dark: "oklch(0.922 0 0)",
    },
    tokens: {
      light: {
        primary: "oklch(0.205 0 0)",
        "primary-foreground": "oklch(0.985 0 0)",
      },
      dark: {
        primary: "oklch(0.922 0 0)",
        "primary-foreground": "oklch(0.205 0 0)",
      },
    },
  },
  {
    id: "blue",
    name: "Blue",
    swatch: {
      light: "oklch(0.52 0.175 256)",
      dark: "oklch(0.68 0.155 255)",
    },
    tokens: {
      light: {
        primary: "oklch(0.52 0.175 256)",
        "primary-foreground": "oklch(0.985 0 0)",
      },
      dark: {
        primary: "oklch(0.68 0.155 255)",
        "primary-foreground": "oklch(0.145 0 0)",
      },
    },
  },
  {
    id: "violet",
    name: "Violet",
    swatch: {
      light: "oklch(0.5 0.21 292)",
      dark: "oklch(0.71 0.165 292)",
    },
    tokens: {
      light: {
        primary: "oklch(0.5 0.21 292)",
        "primary-foreground": "oklch(0.985 0 0)",
      },
      dark: {
        primary: "oklch(0.71 0.165 292)",
        "primary-foreground": "oklch(0.145 0 0)",
      },
    },
  },
  {
    id: "emerald",
    name: "Emerald",
    swatch: {
      light: "oklch(0.5 0.115 158)",
      dark: "oklch(0.71 0.15 158)",
    },
    tokens: {
      light: {
        primary: "oklch(0.5 0.115 158)",
        "primary-foreground": "oklch(0.985 0 0)",
      },
      dark: {
        primary: "oklch(0.71 0.15 158)",
        "primary-foreground": "oklch(0.145 0 0)",
      },
    },
  },
  {
    id: "amber",
    name: "Amber",
    swatch: {
      light: "oklch(0.54 0.11 65)",
      dark: "oklch(0.78 0.145 74)",
    },
    tokens: {
      light: {
        primary: "oklch(0.54 0.11 65)",
        "primary-foreground": "oklch(0.985 0 0)",
      },
      dark: {
        primary: "oklch(0.78 0.145 74)",
        "primary-foreground": "oklch(0.145 0 0)",
      },
    },
  },
];

const ACCENT_MAP = new Map<string, AccentPreset>(
  ACCENT_PRESETS.map((preset) => [preset.id, preset])
);

/** Type guard checking whether an untrusted value is a supported `AccentId`. */
export const isAccentId = (value: unknown): value is AccentId =>
  typeof value === "string" && ACCENT_MAP.has(value);

/** Normalizes any stored or external accent value, falling back to `"theme"`. */
export const normalizeAccentId = (value: unknown): AccentId =>
  isAccentId(value) ? value : DEFAULT_ACCENT_ID;

/** Resolves the `--primary` and `--primary-foreground` overrides for a given accent and appearance. */
export const resolveAccentTokens = (
  accentId: AccentId,
  appearance: "light" | "dark"
): {
  readonly primary: string;
  readonly "primary-foreground": string;
} | null => {
  const preset = ACCENT_MAP.get(accentId);
  if (preset?.tokens === undefined) {
    return null;
  }
  return appearance === "dark" ? preset.tokens.dark : preset.tokens.light;
};
