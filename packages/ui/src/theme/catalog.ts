import type { MaltorThemePack } from "./types";

/**
 * Default neutral baseline pack (`#1874DA` primary + pure `#FFFFFF` primary foreground, `0%` tint).
 * All remaining semantic tokens and internal derived variables resolve deterministically
 * and are mirrored 1:1 in `packages/ui/src/styles/globals.css`.
 */
export const DEFAULT_PACK: MaltorThemePack = {
  id: "default",
  name: "Pure Neutral · 纯净灰",
  tier: "builtin",
  colorScheme: "light dark",
  tint: 0,
  tokens: {
    light: {
      background: "oklch(1 0 0)",
      primary: "oklch(0.565 0.176 255.4)",
      "primary-foreground": "oklch(1 0 0)",
    },
    dark: {
      background: "oklch(0.184 0.005 285)",
      primary: "oklch(0.565 0.176 255.4)",
      "primary-foreground": "oklch(1 0 0)",
    },
  },
  decorations: {
    previewTone: "oklch(0.958 0.003 286)",
  },
};

const PARCHMENT_PACK: MaltorThemePack = {
  id: "parchment",
  name: "Warm Parchment · 案头暖纸",
  tier: "builtin",
  colorScheme: "light dark",
  tint: 2,
  tokens: {
    light: {
      background: "oklch(0.988 0.008 85)",
      foreground: "oklch(0.2 0.022 62)",
      primary: "oklch(0.45 0.095 62)",
    },
    dark: {
      background: "oklch(0.18 0.012 68)",
      foreground: "oklch(0.96 0.01 82)",
      primary: "oklch(0.76 0.09 75)",
    },
  },
  decorations: {
    previewTone: "oklch(0.955 0.014 82)",
  },
};

const PINE_MIST_PACK: MaltorThemePack = {
  id: "pine-mist",
  name: "Pine & Mist · 松烟墨",
  tier: "builtin",
  colorScheme: "light dark",
  tint: 2.5,
  tokens: {
    light: {
      background: "oklch(0.991 0.004 175)",
      foreground: "oklch(0.19 0.018 180)",
      primary: "oklch(0.44 0.095 172)",
    },
    dark: {
      background: "oklch(0.175 0.012 186)",
      foreground: "oklch(0.96 0.008 176)",
      primary: "oklch(0.74 0.1 172)",
    },
  },
  decorations: {
    previewTone: "oklch(0.958 0.009 175)",
  },
};

export const BUILTIN_THEME_PACKS: readonly MaltorThemePack[] = [
  DEFAULT_PACK,
  PARCHMENT_PACK,
  PINE_MIST_PACK,
];
