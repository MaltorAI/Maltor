import type { CodeThemeId, ShikiThemeColorSource } from "./code-themes";
import {
  DEFAULT_CODE_THEME_ID,
  getCachedShikiTheme,
  normalizeCodeThemeId,
  resolveShikiThemeName,
} from "./code-themes";
import type { RgbTuple } from "./color-math";
import { cssColorToHex, parseHexColor } from "./color-math";
import { DEFAULT_DARK_TOKENS, DEFAULT_LIGHT_TOKENS } from "./contrast";

/** Minimal computed-style adapter enabling browser-free Node Vitest coverage. */
export interface StylePropertyReader {
  getPropertyValue: (name: string) => string;
}

/**
 * Complete `@xterm/xterm`-compatible `ITheme` color contract resolved from
 * the active Shiki built-in theme JSON with deterministic UI-token fallbacks,
 * without importing `@xterm/xterm` into `@maltor/ui`.
 */
export interface TerminalThemeColors {
  readonly background: string;
  readonly foreground: string;
  readonly cursor: string;
  readonly cursorAccent: string;
  readonly selectionBackground: string;
  readonly selectionInactiveBackground: string;
  readonly black: string;
  readonly red: string;
  readonly green: string;
  readonly yellow: string;
  readonly blue: string;
  readonly magenta: string;
  readonly cyan: string;
  readonly white: string;
  readonly brightBlack: string;
  readonly brightRed: string;
  readonly brightGreen: string;
  readonly brightYellow: string;
  readonly brightBlue: string;
  readonly brightMagenta: string;
  readonly brightCyan: string;
  readonly brightWhite: string;
}

export interface ResolveTerminalThemeOptions {
  /** Custom computed-style reader (primarily for Node unit tests). */
  readonly styleReader?: StylePropertyReader | null;
  /** Target DOM element to inspect; defaults to `document.documentElement`. */
  readonly rootElement?: Element | null;
  /** Appearance used to pick the light/dark Shiki theme and fallback tokens. */
  readonly appearance?: "light" | "dark";
  /** Code theme ID used to look up the cached Shiki theme when `shikiTheme` is omitted. */
  readonly codeThemeId?: CodeThemeId;
  /**
   * Explicit Shiki theme JSON override.
   * - `undefined`: reads the active theme from the lazy-loaded Shiki cache.
   * - `null`: skips the cache and exercises deterministic UI/ANSI fallbacks.
   */
  readonly shikiTheme?: ShikiThemeColorSource | null;
}

type AnsiPaletteKey =
  | "black"
  | "red"
  | "green"
  | "yellow"
  | "blue"
  | "magenta"
  | "cyan"
  | "white"
  | "brightBlack"
  | "brightRed"
  | "brightGreen"
  | "brightYellow"
  | "brightBlue"
  | "brightMagenta"
  | "brightCyan"
  | "brightWhite";

const ANSI_SHIKI_COLOR_KEYS: Readonly<Record<AnsiPaletteKey, string>> = {
  black: "terminal.ansiBlack",
  red: "terminal.ansiRed",
  green: "terminal.ansiGreen",
  yellow: "terminal.ansiYellow",
  blue: "terminal.ansiBlue",
  magenta: "terminal.ansiMagenta",
  cyan: "terminal.ansiCyan",
  white: "terminal.ansiWhite",
  brightBlack: "terminal.ansiBrightBlack",
  brightRed: "terminal.ansiBrightRed",
  brightGreen: "terminal.ansiBrightGreen",
  brightYellow: "terminal.ansiBrightYellow",
  brightBlue: "terminal.ansiBrightBlue",
  brightMagenta: "terminal.ansiBrightMagenta",
  brightCyan: "terminal.ansiBrightCyan",
  brightWhite: "terminal.ansiBrightWhite",
};

// Deterministic fallback ANSI 16 palette used only before a lazy Shiki theme JSON
// finishes loading or when a Shiki theme omits a specific `terminal.ansi*` key.
const FALLBACK_ANSI_LIGHT: Readonly<Record<AnsiPaletteKey, string>> = {
  black: "#24292e",
  red: "#d73a49",
  green: "#28a745",
  yellow: "#dbab09",
  blue: "#0366d6",
  magenta: "#5a32a3",
  cyan: "#1b7c83",
  white: "#6a737d",
  brightBlack: "#959da5",
  brightRed: "#cb2431",
  brightGreen: "#22863a",
  brightYellow: "#b08800",
  brightBlue: "#005cc5",
  brightMagenta: "#5a32a3",
  brightCyan: "#3192aa",
  brightWhite: "#d1d5da",
};

const FALLBACK_ANSI_DARK: Readonly<Record<AnsiPaletteKey, string>> = {
  black: "#586069",
  red: "#ea4a5a",
  green: "#34d058",
  yellow: "#ffea7f",
  blue: "#2188ff",
  magenta: "#b392f0",
  cyan: "#39c5cf",
  white: "#d1d5da",
  brightBlack: "#959da5",
  brightRed: "#f97583",
  brightGreen: "#85e89d",
  brightYellow: "#ffea7f",
  brightBlue: "#79b8ff",
  brightMagenta: "#b392f0",
  brightCyan: "#56d4dd",
  brightWhite: "#fafbfc",
};

const FALLBACK_SELECTION_LIGHT = "#0366d625";
const FALLBACK_SELECTION_DARK = "#3392ff44";
const OPAQUE_SELECTION_ALPHA = 0.35;
const INACTIVE_SELECTION_ALPHA_SCALE = 0.6;
const WHITE_RGB: RgbTuple = [1, 1, 1];

const readBrowserStyleReader = (
  rootElement?: Element | null
): StylePropertyReader | null => {
  if (globalThis.document === undefined) {
    return null;
  }
  const target = rootElement ?? globalThis.document.documentElement;
  if (target === null) {
    return null;
  }
  return globalThis.getComputedStyle(target);
};

const detectAppearance = (
  options: ResolveTerminalThemeOptions
): "light" | "dark" => {
  if (options.appearance !== undefined) {
    return options.appearance;
  }
  if (globalThis.document !== undefined) {
    const target = options.rootElement ?? globalThis.document.documentElement;
    if (target.classList.contains("dark")) {
      return "dark";
    }
  }
  return "light";
};

const detectCodeThemeId = (
  options: ResolveTerminalThemeOptions
): CodeThemeId => {
  if (options.codeThemeId !== undefined) {
    return normalizeCodeThemeId(options.codeThemeId);
  }
  if (globalThis.document !== undefined) {
    const target = options.rootElement ?? globalThis.document.documentElement;
    const attr: unknown =
      "dataset" in target &&
      typeof target.dataset === "object" &&
      target.dataset !== null
        ? Reflect.get(target.dataset, "codeTheme")
        : undefined;
    if (typeof attr === "string") {
      return normalizeCodeThemeId(attr);
    }
  }
  return DEFAULT_CODE_THEME_ID;
};

const toHexByte = (unit: number): string =>
  Math.round(Math.max(0, Math.min(1, unit)) * 255)
    .toString(16)
    .padStart(2, "0");

const withHexAlpha = (hexColor: string, alpha: number): string => {
  const parsed = parseHexColor(hexColor);
  if (parsed === null) {
    return hexColor;
  }
  const clamped = Math.max(0.05, Math.min(0.95, alpha));
  return `#${toHexByte(parsed.rgb[0])}${toHexByte(parsed.rgb[1])}${toHexByte(parsed.rgb[2])}${toHexByte(clamped)}`;
};

const scaleHexAlpha = (hexWithOptionalAlpha: string, scale: number): string => {
  const parsed = parseHexColor(hexWithOptionalAlpha);
  if (parsed === null) {
    return hexWithOptionalAlpha;
  }
  return withHexAlpha(hexWithOptionalAlpha, parsed.alpha * scale);
};

const resolveUiToken = (
  reader: StylePropertyReader | null,
  cssVarName: string,
  fallbackValue: string,
  backdrop: RgbTuple
): string => {
  const raw = reader?.getPropertyValue(cssVarName).trim() ?? "";
  if (raw.length > 0) {
    const parsed = cssColorToHex(raw, { preserveAlpha: false, backdrop });
    if (parsed !== null) {
      return parsed;
    }
  }
  return (
    cssColorToHex(fallbackValue, { preserveAlpha: false, backdrop }) ??
    "#000000"
  );
};

const pickShikiColor = (
  colors: Readonly<Record<string, string | undefined>> | undefined,
  keys: readonly string[],
  backdrop: RgbTuple,
  preserveAlpha = false
): string | null => {
  if (colors === undefined) {
    return null;
  }
  for (const key of keys) {
    const raw = colors[key];
    if (typeof raw === "string" && raw.trim().length > 0) {
      const converted = cssColorToHex(raw, { preserveAlpha, backdrop });
      if (converted !== null) {
        return converted;
      }
    }
  }
  return null;
};

const ensureTranslucentSelectionHex = (
  colorHex: string,
  opaqueFallbackAlpha: number
): string => {
  const parsed = parseHexColor(colorHex);
  if (parsed === null) {
    return colorHex;
  }
  // `@xterm/xterm` multiplies opaque `#rrggbb` selectionBackground by 0.3 internally,
  // whereas `#rrggbbaa` is rendered verbatim. Always emitting `#rrggbbaa` guarantees
  // predictable opacity across Shiki themes that ship either 6-digit or 8-digit hex.
  return parsed.alpha < 1
    ? colorHex
    : withHexAlpha(colorHex, opaqueFallbackAlpha);
};

/**
 * Resolves a complete 22-key `@xterm/xterm` `ITheme` directly from the active
 * Shiki built-in theme JSON (`terminal.*` and `editor.*` color keys), falling
 * back deterministically to active UI surface tokens (`--card`, `--card-foreground`,
 * `--primary`, `--primary-foreground`) and standard ANSI 16 colors when keys
 * are omitted or before a lazy Shiki theme chunk finishes loading.
 */
export const resolveTerminalTheme = (
  options: ResolveTerminalThemeOptions = {}
): TerminalThemeColors => {
  const reader =
    options.styleReader === undefined
      ? readBrowserStyleReader(options.rootElement)
      : options.styleReader;
  const appearance = detectAppearance(options);
  const codeThemeId = detectCodeThemeId(options);
  const surfaceDefaults =
    appearance === "dark" ? DEFAULT_DARK_TOKENS : DEFAULT_LIGHT_TOKENS;
  const ansiFallbacks =
    appearance === "dark" ? FALLBACK_ANSI_DARK : FALLBACK_ANSI_LIGHT;

  const shikiTheme =
    options.shikiTheme === undefined
      ? getCachedShikiTheme(resolveShikiThemeName(codeThemeId, appearance))
      : options.shikiTheme;
  const colors = shikiTheme?.colors;

  const background =
    pickShikiColor(
      colors,
      ["terminal.background", "editor.background"],
      WHITE_RGB
    ) ?? resolveUiToken(reader, "--card", surfaceDefaults.card, WHITE_RGB);
  const backdrop = parseHexColor(background)?.rgb ?? WHITE_RGB;

  const foreground =
    pickShikiColor(
      colors,
      ["terminal.foreground", "editor.foreground"],
      backdrop
    ) ??
    resolveUiToken(
      reader,
      "--card-foreground",
      surfaceDefaults["card-foreground"],
      backdrop
    );

  const cursor =
    pickShikiColor(
      colors,
      ["terminalCursor.foreground", "editorCursor.foreground"],
      backdrop
    ) ?? resolveUiToken(reader, "--primary", surfaceDefaults.primary, backdrop);

  const cursorAccent =
    pickShikiColor(colors, ["terminalCursor.background"], backdrop) ??
    resolveUiToken(
      reader,
      "--primary-foreground",
      surfaceDefaults["primary-foreground"],
      backdrop
    );

  const defaultSelection =
    appearance === "dark" ? FALLBACK_SELECTION_DARK : FALLBACK_SELECTION_LIGHT;
  const rawSelection =
    pickShikiColor(
      colors,
      ["terminal.selectionBackground", "editor.selectionBackground"],
      backdrop,
      true
    ) ?? defaultSelection;
  const selectionBackground = ensureTranslucentSelectionHex(
    rawSelection,
    OPAQUE_SELECTION_ALPHA
  );

  const rawInactiveSelection = pickShikiColor(
    colors,
    [
      "terminal.inactiveSelectionBackground",
      "editor.inactiveSelectionBackground",
    ],
    backdrop,
    true
  );
  let selectionInactiveBackground =
    rawInactiveSelection === null
      ? scaleHexAlpha(selectionBackground, INACTIVE_SELECTION_ALPHA_SCALE)
      : ensureTranslucentSelectionHex(
          rawInactiveSelection,
          OPAQUE_SELECTION_ALPHA * INACTIVE_SELECTION_ALPHA_SCALE
        );
  if (selectionInactiveBackground === selectionBackground) {
    selectionInactiveBackground = scaleHexAlpha(
      selectionBackground,
      INACTIVE_SELECTION_ALPHA_SCALE
    );
  }

  const resolveAnsi = (key: AnsiPaletteKey): string =>
    pickShikiColor(colors, [ANSI_SHIKI_COLOR_KEYS[key]], backdrop) ??
    ansiFallbacks[key];

  return {
    background,
    foreground,
    cursor,
    cursorAccent,
    selectionBackground,
    selectionInactiveBackground,
    black: resolveAnsi("black"),
    red: resolveAnsi("red"),
    green: resolveAnsi("green"),
    yellow: resolveAnsi("yellow"),
    blue: resolveAnsi("blue"),
    magenta: resolveAnsi("magenta"),
    cyan: resolveAnsi("cyan"),
    white: resolveAnsi("white"),
    brightBlack: resolveAnsi("brightBlack"),
    brightRed: resolveAnsi("brightRed"),
    brightGreen: resolveAnsi("brightGreen"),
    brightYellow: resolveAnsi("brightYellow"),
    brightBlue: resolveAnsi("brightBlue"),
    brightMagenta: resolveAnsi("brightMagenta"),
    brightCyan: resolveAnsi("brightCyan"),
    brightWhite: resolveAnsi("brightWhite"),
  };
};
