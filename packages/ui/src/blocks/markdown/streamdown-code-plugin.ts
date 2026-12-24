import type { CodeHighlighterPlugin as UpstreamStreamdownCodePlugin } from "@streamdown/code";
import type { GrammarState, HighlighterCore, ThemedToken } from "shiki/core";
import type {
  BundledLanguage,
  CodeHighlighterPlugin,
  HighlightOptions,
  HighlightResult,
  ThemeInput,
} from "streamdown";

import type { ShikiBundledThemeName } from "../../theme/code-themes";
import type { CuratedCodeLanguage } from "../code/shiki-highlighter";
import {
  CURATED_SHIKI_LANGUAGES,
  ensureShikiLanguageLoaded,
  ensureShikiThemeLoaded,
  getSharedShikiHighlighterCore,
  resolveCuratedLanguage,
} from "../code/shiki-highlighter";

// Keep a compile-time compatibility assertion against `@streamdown/code` while importing
// zero runtime code from `@streamdown/code` (whose bundle pulls all 200+ Shiki languages).
type StreamdownCodePluginCompat = UpstreamStreamdownCodePlugin["type"];
const CODE_PLUGIN_TYPE: StreamdownCodePluginCompat = "code-highlighter";

const CURATED_THEME_NAME_SET = new Set<string>([
  "github-light",
  "github-dark",
  "vitesse-light",
  "vitesse-dark",
  "catppuccin-latte",
  "catppuccin-mocha",
  "rose-pine-dawn",
  "rose-pine",
]);

const isCuratedThemeName = (value: string): value is ShikiBundledThemeName =>
  CURATED_THEME_NAME_SET.has(value);

const resolveThemeName = (theme: ThemeInput): string => {
  if (typeof theme === "string") {
    return theme;
  }
  return theme.name ?? "github-light";
};

const toPlainHighlightResult = (code: string): HighlightResult => ({
  bg: "transparent",
  fg: "inherit",
  tokens: code.split("\n").map((line) => [
    {
      content: line,
      color: "inherit",
      bgColor: "transparent",
      htmlStyle: {},
      offset: 0,
    },
  ]),
});

const shiftTokenOffsets = (tokens: ThemedToken[][], offset: number): void => {
  if (offset === 0) {
    return;
  }
  for (const line of tokens) {
    for (const token of line) {
      token.offset += offset;
    }
  }
};

interface PrefixCacheEntry {
  readonly prefix: string;
  readonly rows: ThemedToken[][];
  readonly grammarState: GrammarState | undefined;
}

interface TokenCacheEntry {
  readonly cost: number;
  readonly result: HighlightResult;
}

const MAX_CACHE_COST = 300_000;
const MAX_CACHE_ENTRIES = 5000;
const CHARS_PER_COST_UNIT = 64;
const MAX_PREFIX_ENTRIES_PER_KEY = 4;

const tokenCache = new Map<string, TokenCacheEntry>();
let totalCacheCost = 0;

const estimateResultCost = (code: string, result: HighlightResult): number => {
  let cost =
    result.tokens.length + Math.ceil(code.length / CHARS_PER_COST_UNIT);
  for (const line of result.tokens) {
    cost += line.length;
  }
  return cost;
};

const getCachedResult = (key: string): HighlightResult | undefined => {
  const entry = tokenCache.get(key);
  if (entry === undefined) {
    return undefined;
  }
  tokenCache.delete(key);
  tokenCache.set(key, entry);
  return entry.result;
};

const deleteCachedResult = (key: string): void => {
  const entry = tokenCache.get(key);
  if (entry !== undefined) {
    tokenCache.delete(key);
    totalCacheCost -= entry.cost;
  }
};

const setCachedResult = (
  key: string,
  code: string,
  result: HighlightResult
) => {
  deleteCachedResult(key);
  const cost = estimateResultCost(code, result);
  tokenCache.set(key, { cost, result });
  totalCacheCost += cost;

  while (
    (totalCacheCost > MAX_CACHE_COST || tokenCache.size > MAX_CACHE_ENTRIES) &&
    tokenCache.size > 1
  ) {
    const oldestKey = tokenCache.keys().next().value;
    if (oldestKey === undefined) {
      break;
    }
    const evicted = tokenCache.get(oldestKey);
    tokenCache.delete(oldestKey);
    if (evicted !== undefined) {
      totalCacheCost -= evicted.cost;
    }
  }
};

const prefixCache = new Map<string, PrefixCacheEntry[]>();

const takeMatchingPrefix = (
  key: string,
  code: string
): PrefixCacheEntry | undefined => {
  const entries = prefixCache.get(key);
  if (entries === undefined) {
    return undefined;
  }
  const matchIndex = entries.findIndex((entry) =>
    code.startsWith(entry.prefix)
  );
  if (matchIndex === -1) {
    return undefined;
  }
  const [matched] = entries.splice(matchIndex, 1);
  return matched;
};

const savePrefix = (key: string, entry: PrefixCacheEntry): void => {
  let entries = prefixCache.get(key);
  if (entries === undefined) {
    entries = [];
    prefixCache.set(key, entries);
  }
  entries.unshift(entry);
  if (entries.length > MAX_PREFIX_ENTRIES_PER_KEY) {
    entries.pop();
  }
};

let resolvedHighlighterCore: HighlighterCore | null = null;

const tokenizeIncremental = (
  shiki: HighlighterCore,
  code: string,
  prefixKey: string,
  lang: CuratedCodeLanguage,
  themes: { readonly light: string; readonly dark: string }
): HighlightResult => {
  if (lang === "ansi") {
    return shiki.codeToTokens(code, { lang, themes });
  }

  const matched = takeMatchingPrefix(prefixKey, code);
  let prefix = matched?.prefix ?? "";
  let rows = matched?.rows ?? [];
  let grammarState = matched?.grammarState;

  const lastNewlineEnd = code.lastIndexOf("\n") + 1;
  if (lastNewlineEnd > prefix.length) {
    const delta = shiki.codeToTokens(
      code.slice(prefix.length, lastNewlineEnd),
      {
        lang,
        themes,
        grammarState,
      }
    );
    const { grammarState: nextGrammarState, tokens: completedRows } = delta;
    completedRows.pop();
    shiftTokenOffsets(completedRows, prefix.length);
    rows = [...rows, ...completedRows];
    grammarState = nextGrammarState;
    prefix = code.slice(0, lastNewlineEnd);
    savePrefix(prefixKey, { grammarState, prefix, rows });
  } else if (matched !== undefined) {
    savePrefix(prefixKey, matched);
  }

  const tail = shiki.codeToTokens(code.slice(lastNewlineEnd), {
    lang,
    themes,
    grammarState,
  });
  shiftTokenOffsets(tail.tokens, lastNewlineEnd);
  return {
    ...tail,
    tokens: [...rows, ...tail.tokens],
  };
};

const isReadySynchronously = (
  shiki: HighlighterCore | null,
  lang: CuratedCodeLanguage,
  lightTheme: string,
  darkTheme: string
): shiki is HighlighterCore => {
  if (shiki === null) {
    return false;
  }
  const loadedThemes = shiki.getLoadedThemes();
  if (!loadedThemes.includes(lightTheme) || !loadedThemes.includes(darkTheme)) {
    return false;
  }
  return lang === "ansi" || shiki.getLoadedLanguages().includes(lang);
};

const ensureResourcesLoaded = async (
  lang: CuratedCodeLanguage,
  lightTheme: ShikiBundledThemeName,
  darkTheme: ShikiBundledThemeName
): Promise<HighlighterCore> => {
  const shiki = await getSharedShikiHighlighterCore();
  resolvedHighlighterCore = shiki;
  const tasks: Promise<void>[] = [
    ensureShikiThemeLoaded(shiki, lightTheme),
    ensureShikiThemeLoaded(shiki, darkTheme),
  ];
  if (lang !== "ansi") {
    tasks.push(ensureShikiLanguageLoaded(shiki, lang));
  }
  await Promise.all(tasks);
  return shiki;
};

export interface CuratedStreamdownCodePluginOptions {
  readonly themes?: [ShikiBundledThemeName, ShikiBundledThemeName] | undefined;
}

const DEFAULT_THEMES: [ShikiBundledThemeName, ShikiBundledThemeName] = [
  "github-light",
  "github-dark",
];

/**
 * Streamdown `CodeHighlighterPlugin` powered exclusively by Maltor's curated
 * 28-language / 4-theme-pair Shiki core singleton.
 *
 * Eliminates `@streamdown/code`'s eager full-Shiki import (`bundledLanguages`,
 * `bundledLanguagesInfo`, `bundledThemes`) while preserving incremental streaming
 * line tokenization, LRU token caching, and synchronous zero-flicker hits once warm.
 */
export const createCuratedStreamdownCodePlugin = (
  options: CuratedStreamdownCodePluginOptions = {}
): CodeHighlighterPlugin => {
  const configuredThemes = options.themes ?? DEFAULT_THEMES;

  return {
    name: "shiki",
    type: CODE_PLUGIN_TYPE,

    supportsLanguage(language: BundledLanguage): boolean {
      return resolveCuratedLanguage(language) !== null;
    },

    getSupportedLanguages(): BundledLanguage[] {
      return [...CURATED_SHIKI_LANGUAGES];
    },

    getThemes(): [ThemeInput, ThemeInput] {
      return configuredThemes;
    },

    highlight(
      { code, language, themes, isIncomplete = false }: HighlightOptions,
      onResult?: (result: HighlightResult) => void
    ): HighlightResult | null {
      const resolvedLang = resolveCuratedLanguage(language);
      if (resolvedLang === null) {
        return toPlainHighlightResult(code);
      }

      const rawLight = resolveThemeName(themes[0]);
      const rawDark = resolveThemeName(themes[1]);
      const lightTheme: ShikiBundledThemeName = isCuratedThemeName(rawLight)
        ? rawLight
        : configuredThemes[0];
      const darkTheme: ShikiBundledThemeName = isCuratedThemeName(rawDark)
        ? rawDark
        : configuredThemes[1];

      const cacheKey = `${resolvedLang}:${lightTheme}:${darkTheme}\n${code}`;
      const cached = getCachedResult(cacheKey);
      if (cached !== undefined) {
        return cached;
      }

      const prefixKey = `${resolvedLang}-${lightTheme}-${darkTheme}`;
      if (
        isReadySynchronously(
          resolvedHighlighterCore,
          resolvedLang,
          lightTheme,
          darkTheme
        )
      ) {
        const result = tokenizeIncremental(
          resolvedHighlighterCore,
          code,
          prefixKey,
          resolvedLang,
          { light: lightTheme, dark: darkTheme }
        );
        if (!isIncomplete) {
          setCachedResult(cacheKey, code, result);
        }
        return result;
      }

      const hydrateHighlight = async (): Promise<void> => {
        try {
          const shiki = await ensureResourcesLoaded(
            resolvedLang,
            lightTheme,
            darkTheme
          );
          const existing = getCachedResult(cacheKey);
          const result =
            existing ??
            tokenizeIncremental(shiki, code, prefixKey, resolvedLang, {
              light: lightTheme,
              dark: darkTheme,
            });
          if (existing === undefined && !isIncomplete) {
            setCachedResult(cacheKey, code, result);
          }
          onResult?.(result);
        } catch {
          onResult?.(toPlainHighlightResult(code));
        }
      };

      void hydrateHighlight();
      return null;
    },
  };
};
