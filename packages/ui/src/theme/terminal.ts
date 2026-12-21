import type { CodeThemeId } from "./code-themes";
import {
  DEFAULT_CODE_THEME_ID,
  findCodeThemePreset,
  normalizeCodeThemeId,
} from "./code-themes";
import type { RgbTuple } from "./color-math";
import { cssColorToHex, parseHexColor, parseOklch } from "./color-math";
import { DEFAULT_DARK_TOKENS, DEFAULT_LIGHT_TOKENS } from "./contrast";

/** Minimal computed-style adapter enabling browser-free Node Vitest coverage. */
export interface StylePropertyReader {
  getPropertyValue: (name: string) => string;
}

/**
 * Complete `@xterm/xterm`-compatible `ITheme` color contract resolved from
 * `@maltor/ui` CSS tokens without importing `@xterm/xterm` into `@maltor/ui`.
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
  /** Fallback appearance used when DOM styles are unavailable or missing. */
  readonly appearance?: "light" | "dark";
  /** Fallback code theme ID used when DOM styles are unavailable or missing. */
  readonly codeThemeId?: CodeThemeId;
}

const WHITE_RGB: RgbTuple = [1, 1, 1];
const INACTIVE_SELECTION_ALPHA_SCALE = 0.6;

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
    return options.codeThemeId;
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

const resolveToken = (
  reader: StylePropertyReader | null,
  cssVarName: string,
  fallbackValue: string,
  backdrop: RgbTuple,
  preserveAlpha = false
): string => {
  const raw = reader?.getPropertyValue(cssVarName).trim() ?? "";
  if (raw.length > 0) {
    const parsed = cssColorToHex(raw, { preserveAlpha, backdrop });
    if (parsed !== null) {
      return parsed;
    }
  }
  const fallback = cssColorToHex(fallbackValue, { preserveAlpha, backdrop });
  return fallback ?? "#000000";
};

const toHexByte = (unit: number): string =>
  Math.round(Math.max(0, Math.min(1, unit)) * 255)
    .toString(16)
    .padStart(2, "0");

const scaleHexAlpha = (hexWithOptionalAlpha: string, scale: number): string => {
  const parsed = parseHexColor(hexWithOptionalAlpha);
  if (parsed === null) {
    return hexWithOptionalAlpha;
  }
  const nextAlpha = Math.max(0.05, Math.min(1, parsed.alpha * scale));
  return `#${toHexByte(parsed.rgb[0])}${toHexByte(parsed.rgb[1])}${toHexByte(parsed.rgb[2])}${toHexByte(nextAlpha)}`;
};

/**
 * Resolves a full `@xterm/xterm` theme from active `@maltor/ui` CSS custom
 * properties (surface tokens from the active `MaltorThemePack` + ANSI 16 &
 * selection tokens from the active `CodeThemeId`).
 *
 * `@xterm/xterm`'s `ThemeService` multiplies an opaque `#rrggbb`
 * `selectionBackground` by `0.3` internally, whereas an alpha-bearing color
 * (`#rrggbbaa`) is used verbatim. Preserving alpha on selection colors avoids
 * double-opacity attenuation while keeping base & ANSI colors opaque `#rrggbb`.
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
  const codePalette = findCodeThemePreset(codeThemeId)[appearance];

  const background = resolveToken(
    reader,
    "--card",
    surfaceDefaults.card,
    WHITE_RGB,
    false
  );
  const backdrop = parseHexColor(background)?.rgb ?? WHITE_RGB;

  const foreground = resolveToken(
    reader,
    "--card-foreground",
    surfaceDefaults["card-foreground"],
    backdrop,
    false
  );
  const cursor = resolveToken(
    reader,
    "--primary",
    surfaceDefaults.primary,
    backdrop,
    false
  );
  const cursorAccent = resolveToken(
    reader,
    "--primary-foreground",
    surfaceDefaults["primary-foreground"],
    backdrop,
    false
  );

  // Preserve alpha in `#rrggbbaa` so xterm renders exact opacity without multiplying by 0.3.
  const rawSelection = reader
    ?.getPropertyValue("--terminal-selection-bg")
    .trim();
  const selectionFallback = codePalette["terminal-selection-bg"];
  const selectionSource =
    rawSelection !== undefined && rawSelection.length > 0
      ? rawSelection
      : selectionFallback;
  const parsedSelectionOklch = parseOklch(selectionSource);
  const selectionBackground = resolveToken(
    reader,
    "--terminal-selection-bg",
    selectionFallback,
    backdrop,
    true
  );
  const selectionInactiveBackground =
    parsedSelectionOklch !== null && parsedSelectionOklch.alpha < 1
      ? scaleHexAlpha(selectionBackground, INACTIVE_SELECTION_ALPHA_SCALE)
      : scaleHexAlpha(selectionBackground, 0.18);

  return {
    background,
    foreground,
    cursor,
    cursorAccent,
    selectionBackground,
    selectionInactiveBackground,
    black: resolveToken(
      reader,
      "--terminal-ansi-black",
      codePalette["terminal-ansi-black"],
      backdrop
    ),
    red: resolveToken(
      reader,
      "--terminal-ansi-red",
      codePalette["terminal-ansi-red"],
      backdrop
    ),
    green: resolveToken(
      reader,
      "--terminal-ansi-green",
      codePalette["terminal-ansi-green"],
      backdrop
    ),
    yellow: resolveToken(
      reader,
      "--terminal-ansi-yellow",
      codePalette["terminal-ansi-yellow"],
      backdrop
    ),
    blue: resolveToken(
      reader,
      "--terminal-ansi-blue",
      codePalette["terminal-ansi-blue"],
      backdrop
    ),
    magenta: resolveToken(
      reader,
      "--terminal-ansi-magenta",
      codePalette["terminal-ansi-magenta"],
      backdrop
    ),
    cyan: resolveToken(
      reader,
      "--terminal-ansi-cyan",
      codePalette["terminal-ansi-cyan"],
      backdrop
    ),
    white: resolveToken(
      reader,
      "--terminal-ansi-white",
      codePalette["terminal-ansi-white"],
      backdrop
    ),
    brightBlack: resolveToken(
      reader,
      "--terminal-ansi-bright-black",
      codePalette["terminal-ansi-bright-black"],
      backdrop
    ),
    brightRed: resolveToken(
      reader,
      "--terminal-ansi-bright-red",
      codePalette["terminal-ansi-bright-red"],
      backdrop
    ),
    brightGreen: resolveToken(
      reader,
      "--terminal-ansi-bright-green",
      codePalette["terminal-ansi-bright-green"],
      backdrop
    ),
    brightYellow: resolveToken(
      reader,
      "--terminal-ansi-bright-yellow",
      codePalette["terminal-ansi-bright-yellow"],
      backdrop
    ),
    brightBlue: resolveToken(
      reader,
      "--terminal-ansi-bright-blue",
      codePalette["terminal-ansi-bright-blue"],
      backdrop
    ),
    brightMagenta: resolveToken(
      reader,
      "--terminal-ansi-bright-magenta",
      codePalette["terminal-ansi-bright-magenta"],
      backdrop
    ),
    brightCyan: resolveToken(
      reader,
      "--terminal-ansi-bright-cyan",
      codePalette["terminal-ansi-bright-cyan"],
      backdrop
    ),
    brightWhite: resolveToken(
      reader,
      "--terminal-ansi-bright-white",
      codePalette["terminal-ansi-bright-white"],
      backdrop
    ),
  };
};
