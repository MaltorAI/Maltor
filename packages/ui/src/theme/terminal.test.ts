import { describe, expect, it } from "vitest";

import {
  CODE_THEME_PAIRS,
  loadShikiTheme,
  resolveShikiThemeName,
} from "./code-themes";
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

describe("terminal theme bridge (Shiki theme JSON)", () => {
  it("extracts surface, cursor, selection, and ANSI 16 colors directly from real Shiki theme JSON", async () => {
    const githubLight = await loadShikiTheme("github-light");
    const githubDark = await loadShikiTheme("github-dark");

    const lightTheme = resolveTerminalTheme({
      appearance: "light",
      codeThemeId: "github",
      shikiTheme: githubLight,
      styleReader: null,
    });
    const darkTheme = resolveTerminalTheme({
      appearance: "dark",
      codeThemeId: "github",
      shikiTheme: githubDark,
      styleReader: null,
    });

    expect({
      lightBg: lightTheme.background,
      lightFg: lightTheme.foreground,
      lightCursor: lightTheme.cursor,
      lightRed: lightTheme.red,
      lightSelection: lightTheme.selectionBackground,
      darkBg: darkTheme.background,
      darkFg: darkTheme.foreground,
      darkCursor: darkTheme.cursor,
      darkGreen: darkTheme.green,
      darkSelection: darkTheme.selectionBackground,
    }).toStrictEqual({
      lightBg: "#ffffff",
      lightFg: "#586069",
      lightCursor: "#005cc5",
      lightRed: "#d73a49",
      lightSelection: "#0366d625",
      darkBg: "#24292e",
      darkFg: "#d1d5da",
      darkCursor: "#79b8ff",
      darkGreen: "#34d058",
      darkSelection: "#3392ff44",
    });
  });

  it("resolves valid 22-key xterm themes from cached Shiki JSON across all curated pairs and appearances", async () => {
    const targets = CODE_THEME_PAIRS.flatMap((pair) =>
      (["light", "dark"] as const).map((appearance) => ({
        codeThemeId: pair.id,
        appearance,
        themeName: resolveShikiThemeName(pair.id, appearance),
      }))
    );
    await Promise.all(
      targets.map(async ({ themeName }) => {
        await loadShikiTheme(themeName);
      })
    );

    const failures: string[] = [];
    for (const { codeThemeId, appearance, themeName } of targets) {
      // Omit explicit shikiTheme so resolveTerminalTheme reads directly from the loaded Shiki cache.
      const theme = resolveTerminalTheme({
        styleReader: null,
        appearance,
        codeThemeId,
      });

      const opaqueKeys = [
        "background",
        "foreground",
        "cursor",
        "cursorAccent",
        ...ANSI_KEYS,
      ] as const;
      for (const key of opaqueKeys) {
        if (!HEX_6.test(theme[key])) {
          failures.push(`${themeName}.${key}=${theme[key]}`);
        }
      }
      if (
        !HEX_8.test(theme.selectionBackground) ||
        !HEX_8.test(theme.selectionInactiveBackground)
      ) {
        failures.push(
          `${themeName}.selection=${theme.selectionBackground}/${theme.selectionInactiveBackground}`
        );
      }
    }

    expect(failures).toStrictEqual([]);
  });

  it("falls back deterministically to UI surface tokens and standard ANSI colors when Shiki keys are omitted", () => {
    const reader = createFakeStyleReader({
      "--card": "oklch(0.23 0 0)",
      "--card-foreground": "oklch(0.97 0 0)",
      "--primary": "rgb(140, 180, 255)",
      "--primary-foreground": "#111827",
    });

    const partialTheme = resolveTerminalTheme({
      styleReader: reader,
      appearance: "dark",
      codeThemeId: "vitesse",
      shikiTheme: {
        colors: {
          "terminal.ansiRed": "#ff5566",
        },
      },
    });

    const uncachedFallback = resolveTerminalTheme({
      styleReader: null,
      appearance: "light",
      codeThemeId: "github",
      shikiTheme: null,
    });

    expect({
      partialBgValid: HEX_6.test(partialTheme.background),
      partialFgValid: HEX_6.test(partialTheme.foreground),
      partialCursor: partialTheme.cursor,
      partialCursorAccent: partialTheme.cursorAccent,
      partialRed: partialTheme.red,
      partialGreenValid: HEX_6.test(partialTheme.green),
      partialSelectionAlpha: HEX_8.test(partialTheme.selectionBackground),
      partialInactiveDiffers:
        partialTheme.selectionInactiveBackground !==
        partialTheme.selectionBackground,
      uncachedBgValid: HEX_6.test(uncachedFallback.background),
      uncachedAllAnsiValid: ANSI_KEYS.every((key) =>
        HEX_6.test(uncachedFallback[key])
      ),
    }).toStrictEqual({
      partialBgValid: true,
      partialFgValid: true,
      partialCursor: "#8cb4ff",
      partialCursorAccent: "#111827",
      partialRed: "#ff5566",
      partialGreenValid: true,
      partialSelectionAlpha: true,
      partialInactiveDiffers: true,
      uncachedBgValid: true,
      uncachedAllAnsiValid: true,
    });
  });
});
