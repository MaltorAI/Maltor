import { describe, expect, it } from "vitest";

import { BUILTIN_THEME_PACKS } from "./catalog";
import {
  CODE_THEME_IDS,
  CODE_THEME_PRESETS,
  CODE_THEME_TOKEN_KEYS,
  MALTOR_CODEMIRROR_SYNTAX_VARS,
  MALTOR_SHIKI_CSS_VARS,
  normalizeCodeThemeId,
} from "./code-themes";
import { compositeOklchEncoded } from "./color-math";
import {
  contrastRatio,
  DEFAULT_DARK_TOKENS,
  DEFAULT_LIGHT_TOKENS,
} from "./contrast";
import { isValidOklchColor } from "./schema";
import { ALLOWED_THEME_TOKEN_KEYS } from "./types";

const CORE_SYNTAX_KEYS = [
  "code-comment",
  "code-keyword",
  "code-string",
  "code-number",
  "code-function",
  "code-type",
  "code-variable",
  "code-property",
  "code-operator",
  "code-punctuation",
  "code-tag",
  "code-constant",
] as const;

const CHROMATIC_ANSI_KEYS = [
  "terminal-ansi-red",
  "terminal-ansi-green",
  "terminal-ansi-yellow",
  "terminal-ansi-blue",
  "terminal-ansi-magenta",
  "terminal-ansi-cyan",
  "terminal-ansi-bright-red",
  "terminal-ansi-bright-green",
  "terminal-ansi-bright-yellow",
  "terminal-ansi-bright-blue",
  "terminal-ansi-bright-magenta",
  "terminal-ansi-bright-cyan",
] as const;

const OFFICIAL_SHIKI_CSS_VARIABLE_NAMES = [
  "--shiki-foreground",
  "--shiki-background",
  "--shiki-token-constant",
  "--shiki-token-string",
  "--shiki-token-comment",
  "--shiki-token-keyword",
  "--shiki-token-parameter",
  "--shiki-token-function",
  "--shiki-token-string-expression",
  "--shiki-token-punctuation",
  "--shiki-token-link",
  "--shiki-token-inserted",
  "--shiki-token-deleted",
  "--shiki-token-changed",
] as const;

describe("code and terminal theme presets", () => {
  it("normalizes unknown code theme IDs back to default", () => {
    expect([
      normalizeCodeThemeId("github"),
      normalizeCodeThemeId("catppuccin"),
      normalizeCodeThemeId("vitesse"),
      normalizeCodeThemeId("unknown"),
      normalizeCodeThemeId(null),
      normalizeCodeThemeId(undefined),
    ]).toStrictEqual([
      "github",
      "catppuccin",
      "vitesse",
      "default",
      "default",
      "default",
    ]);
  });

  it("defines valid pure oklch(...) literals for every token in all 4 presets", () => {
    expect(CODE_THEME_PRESETS.map((preset) => preset.id)).toStrictEqual([
      ...CODE_THEME_IDS,
    ]);
    const invalidTokens: string[] = [];
    for (const preset of CODE_THEME_PRESETS) {
      for (const appearance of ["light", "dark"] as const) {
        for (const key of CODE_THEME_TOKEN_KEYS) {
          const value = preset[appearance][key];
          if (!isValidOklchColor(value)) {
            invalidTokens.push(`${preset.id}.${appearance}.${key}=${value}`);
          }
        }
      }
    }
    expect(invalidTokens).toStrictEqual([]);
  });

  it("maps every official Shiki v4 createCssVariablesTheme variable and CodeMirror role to declared tokens", () => {
    const declaredTokens = new Set<string>([
      ...ALLOWED_THEME_TOKEN_KEYS,
      ...CODE_THEME_TOKEN_KEYS,
    ]);

    expect(Object.keys(MALTOR_SHIKI_CSS_VARS).toSorted()).toStrictEqual(
      [...OFFICIAL_SHIKI_CSS_VARIABLE_NAMES].toSorted()
    );

    const unresolvedShiki: string[] = [];
    for (const [shikiVar, targetExpr] of Object.entries(
      MALTOR_SHIKI_CSS_VARS
    )) {
      const token = /^var\(--(?<token>[a-z0-9-]+)\)$/u.exec(targetExpr)?.groups
        ?.token;
      if (token === undefined || !declaredTokens.has(token)) {
        unresolvedShiki.push(`${shikiVar}->${targetExpr}`);
      }
    }
    expect(unresolvedShiki).toStrictEqual([]);

    const unresolvedCm: string[] = [];
    for (const [role, cssVar] of Object.entries(
      MALTOR_CODEMIRROR_SYNTAX_VARS
    )) {
      const token = cssVar.replace(/^--/u, "");
      if (!declaredTokens.has(token)) {
        unresolvedCm.push(`${role}->${cssVar}`);
      }
    }
    expect(unresolvedCm).toStrictEqual([]);
  });

  it("meets WCAG 4.5:1 thresholds across every built-in UI ThemePack x CodeTheme x appearance", () => {
    const failures: string[] = [];
    for (const pack of BUILTIN_THEME_PACKS) {
      for (const codePreset of CODE_THEME_PRESETS) {
        for (const appearance of ["light", "dark"] as const) {
          const uiDefaults =
            appearance === "light" ? DEFAULT_LIGHT_TOKENS : DEFAULT_DARK_TOKENS;
          const uiTokens = { ...uiDefaults, ...pack.tokens[appearance] };
          const base = compositeOklchEncoded(uiDefaults.background, [1, 1, 1]);
          const canvas = compositeOklchEncoded(uiTokens.background, base);
          const cardToken = uiTokens.card;
          const codeTokens = codePreset[appearance];

          for (const syntaxKey of CORE_SYNTAX_KEYS) {
            const ratio = contrastRatio(
              codeTokens[syntaxKey],
              cardToken,
              canvas
            );
            if (ratio < 4.5) {
              failures.push(
                `${pack.id}/${codePreset.id}/${appearance} ${syntaxKey}=${ratio.toFixed(2)}`
              );
            }
          }

          const addRatio = contrastRatio(
            codeTokens["diff-add-fg"],
            codeTokens["diff-add-bg"],
            canvas
          );
          if (addRatio < 4.5) {
            failures.push(
              `${pack.id}/${codePreset.id}/${appearance} diff-add=${addRatio.toFixed(2)}`
            );
          }

          const delRatio = contrastRatio(
            codeTokens["diff-del-fg"],
            codeTokens["diff-del-bg"],
            canvas
          );
          if (delRatio < 4.5) {
            failures.push(
              `${pack.id}/${codePreset.id}/${appearance} diff-del=${delRatio.toFixed(2)}`
            );
          }

          for (const ansiKey of CHROMATIC_ANSI_KEYS) {
            const ratio = contrastRatio(codeTokens[ansiKey], cardToken, canvas);
            if (ratio < 4.5) {
              failures.push(
                `${pack.id}/${codePreset.id}/${appearance} ${ansiKey}=${ratio.toFixed(2)}`
              );
            }
          }
        }
      }
    }
    expect(failures).toStrictEqual([]);
  });
});
