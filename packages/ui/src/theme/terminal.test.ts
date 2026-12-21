import { describe, expect, it } from "vitest";

import { CODE_THEME_IDS } from "./code-themes";
import type { StylePropertyReader } from "./terminal";
import { resolveTerminalTheme } from "./terminal";

const HEX_6 = /^#[0-9a-f]{6}$/u;
const HEX_8 = /^#[0-9a-f]{8}$/u;

const ANSI_KEYS = [
  "black",
  "red",
  "green",
  "yellow",
  "blue",
  "magenta",
  "cyan",
  "white",
  "brightBlack",
  "brightRed",
  "brightGreen",
  "brightYellow",
  "brightBlue",
  "brightMagenta",
  "brightCyan",
  "brightWhite",
] as const;

const createFakeStyleReader = (
  vars: Record<string, string>
): StylePropertyReader => ({
  getPropertyValue: (name: string) => vars[name] ?? "",
});

describe("terminal theme bridge", () => {
  it("resolves all 22 terminal theme keys from computed CSS variables in Node via StylePropertyReader", () => {
    const reader = createFakeStyleReader({
      "--card": "oklch(0.23 0 0)",
      "--card-foreground": "oklch(0.97 0 0)",
      "--primary": "rgb(140, 180, 255)",
      "--primary-foreground": "#111827",
      "--terminal-selection-bg": "oklch(0.72 0.12 250 / 32%)",
      "--terminal-ansi-red": "oklch(0.76 0.16 20)",
      "--terminal-ansi-green": "oklch(0.8 0.14 146)",
    });

    const theme = resolveTerminalTheme({
      styleReader: reader,
      appearance: "dark",
      codeThemeId: "github",
    });

    expect({
      background: HEX_6.test(theme.background),
      foreground: HEX_6.test(theme.foreground),
      cursor: theme.cursor,
      cursorAccent: theme.cursorAccent,
      selectionPreservesAlpha: HEX_8.test(theme.selectionBackground),
      inactivePreservesAlpha: HEX_8.test(theme.selectionInactiveBackground),
      inactiveDiffers:
        theme.selectionInactiveBackground !== theme.selectionBackground,
    }).toStrictEqual({
      background: true,
      foreground: true,
      cursor: "#8cb4ff",
      cursorAccent: "#111827",
      selectionPreservesAlpha: true,
      inactivePreservesAlpha: true,
      inactiveDiffers: true,
    });

    const invalidAnsi = ANSI_KEYS.filter((key) => !HEX_6.test(theme[key]));
    expect(invalidAnsi).toStrictEqual([]);
  });

  it("falls back cleanly across all 4 built-in code themes and both appearances without DOM", () => {
    const failures: string[] = [];
    for (const codeThemeId of CODE_THEME_IDS) {
      for (const appearance of ["light", "dark"] as const) {
        const theme = resolveTerminalTheme({
          styleReader: null,
          appearance,
          codeThemeId,
        });
        const baseKeys = [
          "background",
          "foreground",
          "cursor",
          "cursorAccent",
          ...ANSI_KEYS,
        ] as const;
        for (const key of baseKeys) {
          if (!HEX_6.test(theme[key])) {
            failures.push(`${codeThemeId}.${appearance}.${key}=${theme[key]}`);
          }
        }
        if (
          !HEX_8.test(theme.selectionBackground) ||
          !HEX_8.test(theme.selectionInactiveBackground)
        ) {
          failures.push(`${codeThemeId}.${appearance}.selection`);
        }
      }
    }
    expect(failures).toStrictEqual([]);
  });
});
