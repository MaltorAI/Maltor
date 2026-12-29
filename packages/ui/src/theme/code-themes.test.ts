import { describe, expect, it } from "vitest";

import {
  CODE_THEME_IDS,
  CODE_THEME_PAIRS,
  DEFAULT_CODE_THEME_ID,
  getCachedShikiTheme,
  isCodeThemeId,
  loadShikiTheme,
  normalizeCodeThemeId,
  resolveShikiThemeName,
  resolveShikiThemePair,
} from "./code-themes";

describe("Shiki built-in code theme pairs", () => {
  it("uses github (github-light / github-dark) as the default curated Shiki pair", () => {
    expect({
      defaultId: DEFAULT_CODE_THEME_ID,
      firstId: CODE_THEME_IDS[0],
      pairIds: CODE_THEME_PAIRS.map((pair) => pair.id),
      githubPair: resolveShikiThemePair("github"),
      resolvedGithubNames: [
        resolveShikiThemeName("github", "light"),
        resolveShikiThemeName("github", "dark"),
      ],
    }).toStrictEqual({
      defaultId: "github",
      firstId: "github",
      pairIds: [...CODE_THEME_IDS],
      githubPair: {
        id: "github",
        name: "GitHub",
        light: "github-light",
        dark: "github-dark",
      },
      resolvedGithubNames: ["github-light", "github-dark"],
    });
  });

  it.each([
    ["github", "github", true],
    ["vitesse", "vitesse", true],
    ["catppuccin", "catppuccin", true],
    ["rose-pine", "rose-pine", true],
    ["default", "github", false],
    ["unknown", "github", false],
    ["", "github", false],
    [null, "github", false],
    [undefined, "github", false],
  ] as const)(
    "normalizes %s to valid Shiki code theme ID %s",
    (input, expected, expectedValid) => {
      expect({
        normalized: normalizeCodeThemeId(input),
        isValid: isCodeThemeId(input ?? ""),
      }).toStrictEqual({
        normalized: expected,
        isValid: expectedValid,
      });
    }
  );

  it("lazy-loads every curated Shiki built-in theme JSON and caches the resolved theme", async () => {
    const themeNames = CODE_THEME_PAIRS.flatMap((pair) => [
      pair.light,
      pair.dark,
    ]);
    const loadedThemes = await Promise.all(
      themeNames.map(async (themeName) => ({
        themeName,
        loaded: await loadShikiTheme(themeName),
      }))
    );

    const failures: string[] = [];
    for (const { themeName, loaded } of loadedThemes) {
      const cached = getCachedShikiTheme(themeName);
      if (cached !== loaded) {
        failures.push(`${themeName}: cache mismatch`);
      }
      const colors = loaded.colors ?? {};
      if (
        typeof colors["editor.background"] !== "string" ||
        typeof colors["terminal.ansiRed"] !== "string" ||
        typeof colors["terminal.ansiGreen"] !== "string"
      ) {
        failures.push(`${themeName}: missing editor/terminal colors`);
      }
    }

    expect(failures).toStrictEqual([]);
  });
});
