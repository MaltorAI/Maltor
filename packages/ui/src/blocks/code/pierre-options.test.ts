import { describe, expect, it } from "vitest";

import { CODE_THEME_PAIRS } from "../../theme/code-themes";
import { buildPierreDiffOptions } from "./pierre-diff";
import { buildPierreFileOptions } from "./pierre-file";

describe("@pierre/diffs theme option builders", () => {
  it("passes explicit curated Shiki light/dark pairs and explicit themeType (never system or pierre-*)", () => {
    for (const pair of CODE_THEME_PAIRS) {
      for (const appearance of ["light", "dark"] as const) {
        const fileOptions = buildPierreFileOptions({
          codeThemeId: pair.id,
          appearance,
        });
        const diffOptions = buildPierreDiffOptions({
          codeThemeId: pair.id,
          appearance,
          diffStyle: "split",
        });

        expect(fileOptions).toMatchObject({
          theme: { light: pair.light, dark: pair.dark },
          themeType: appearance,
        });
        expect(diffOptions).toMatchObject({
          theme: { light: pair.light, dark: pair.dark },
          themeType: appearance,
          diffStyle: "split",
        });
      }
    }
  });
});
