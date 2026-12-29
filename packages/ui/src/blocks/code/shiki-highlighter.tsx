import type { CSSProperties, ReactElement, ReactNode } from "react";
import type {
  GrammarState,
  HighlighterCore,
  LanguageRegistration,
  ThemedToken,
  ThemeRegistrationAny,
} from "shiki/core";

import type {
  CodeThemeId,
  ShikiBundledThemeName,
} from "../../theme/code-themes";
import {
  DEFAULT_CODE_THEME_ID,
  resolveShikiThemePair,
} from "../../theme/code-themes";

/**
 * Curated 28 common development languages supported by Maltor's lazy Shiki highlighter.
 * Exotic/huge grammars (e.g. `emacs-lisp`, `wolfram`, `agda`, `fortran-*`, `racket`) are
 * intentionally excluded and degrade cleanly to plain text.
 */
export const CURATED_SHIKI_LANGUAGES = [
  "typescript",
  "tsx",
  "javascript",
  "jsx",
  "json",
  "jsonc",
  "html",
  "css",
  "scss",
  "markdown",
  "mdx",
  "shellscript",
  "python",
  "rust",
  "go",
  "java",
  "kotlin",
  "swift",
  "c",
  "cpp",
  "csharp",
  "sql",
  "yaml",
  "toml",
  "docker",
  "diff",
  "graphql",
  "xml",
] as const;

export type CuratedShikiLanguage = (typeof CURATED_SHIKI_LANGUAGES)[number];

/** Language identifiers handled by Maltor's curated Shiki engine (28 dev languages + built-in ANSI). */
export type CuratedCodeLanguage = CuratedShikiLanguage | "ansi";

type LanguageModuleLoader = () => Promise<{
  default: LanguageRegistration[];
}>;

/**
 * Explicit per-language dynamic imports so Vite/Rolldown emits chunks ONLY for these
 * 28 curated dev languages (never pulling `shiki/langs` full registry).
 */
export const SHIKI_LANGUAGE_LOADERS: Readonly<
  Record<CuratedShikiLanguage, LanguageModuleLoader>
> = {
  typescript: async () => await import("shiki/langs/typescript.mjs"),
  tsx: async () => await import("shiki/langs/tsx.mjs"),
  javascript: async () => await import("shiki/langs/javascript.mjs"),
  jsx: async () => await import("shiki/langs/jsx.mjs"),
  json: async () => await import("shiki/langs/json.mjs"),
  jsonc: async () => await import("shiki/langs/jsonc.mjs"),
  html: async () => await import("shiki/langs/html.mjs"),
  css: async () => await import("shiki/langs/css.mjs"),
  scss: async () => await import("shiki/langs/scss.mjs"),
  markdown: async () => await import("shiki/langs/markdown.mjs"),
  mdx: async () => await import("shiki/langs/mdx.mjs"),
  shellscript: async () => await import("shiki/langs/shellscript.mjs"),
  python: async () => await import("shiki/langs/python.mjs"),
  rust: async () => await import("shiki/langs/rust.mjs"),
  go: async () => await import("shiki/langs/go.mjs"),
  java: async () => await import("shiki/langs/java.mjs"),
  kotlin: async () => await import("shiki/langs/kotlin.mjs"),
  swift: async () => await import("shiki/langs/swift.mjs"),
  c: async () => await import("shiki/langs/c.mjs"),
  cpp: async () => await import("shiki/langs/cpp.mjs"),
  csharp: async () => await import("shiki/langs/csharp.mjs"),
  sql: async () => await import("shiki/langs/sql.mjs"),
  yaml: async () => await import("shiki/langs/yaml.mjs"),
  toml: async () => await import("shiki/langs/toml.mjs"),
  docker: async () => await import("shiki/langs/dockerfile.mjs"),
  diff: async () => await import("shiki/langs/diff.mjs"),
  graphql: async () => await import("shiki/langs/graphql.mjs"),
  xml: async () => await import("shiki/langs/xml.mjs"),
};

const CURATED_LANGUAGE_SET = new Set<string>(CURATED_SHIKI_LANGUAGES);

const SHIKI_LANGUAGE_ALIASES: Readonly<Record<string, CuratedShikiLanguage>> = {
  ts: "typescript",
  cts: "typescript",
  mts: "typescript",
  js: "javascript",
  cjs: "javascript",
  mjs: "javascript",
  json5: "jsonc",
  htm: "html",
  md: "markdown",
  bash: "shellscript",
  sh: "shellscript",
  shell: "shellscript",
  zsh: "shellscript",
  console: "shellscript",
  shellsession: "shellscript",
  py: "python",
  rs: "rust",
  golang: "go",
  kt: "kotlin",
  kts: "kotlin",
  h: "c",
  "c++": "cpp",
  cc: "cpp",
  cxx: "cpp",
  hpp: "cpp",
  hh: "cpp",
  "c#": "csharp",
  cs: "csharp",
  yml: "yaml",
  dockerfile: "docker",
  patch: "diff",
  gql: "graphql",
  svg: "xml",
  plist: "xml",
};

const FILENAME_EXACT_LANGUAGE_MAP: Readonly<
  Record<string, CuratedShikiLanguage>
> = {
  dockerfile: "docker",
  containerfile: "docker",
};

const EXTENSION_LANGUAGE_MAP: Readonly<Record<string, CuratedShikiLanguage>> = {
  ts: "typescript",
  mts: "typescript",
  cts: "typescript",
  tsx: "tsx",
  js: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  jsx: "jsx",
  json: "json",
  jsonc: "jsonc",
  json5: "jsonc",
  html: "html",
  htm: "html",
  css: "css",
  scss: "scss",
  md: "markdown",
  markdown: "markdown",
  mdx: "mdx",
  sh: "shellscript",
  bash: "shellscript",
  zsh: "shellscript",
  py: "python",
  rs: "rust",
  go: "go",
  java: "java",
  kt: "kotlin",
  kts: "kotlin",
  swift: "swift",
  c: "c",
  h: "c",
  cpp: "cpp",
  cc: "cpp",
  cxx: "cpp",
  hpp: "cpp",
  hh: "cpp",
  cs: "csharp",
  sql: "sql",
  yaml: "yaml",
  yml: "yaml",
  toml: "toml",
  dockerfile: "docker",
  diff: "diff",
  patch: "diff",
  graphql: "graphql",
  gql: "graphql",
  xml: "xml",
  svg: "xml",
  plist: "xml",
};

// Explicit per-theme dynamic imports strictly matching Maltor's 4 curated Shiki theme pairs.
const CURATED_THEME_LOADERS: Readonly<
  Record<
    ShikiBundledThemeName,
    () => Promise<{ default: ThemeRegistrationAny }>
  >
> = {
  "github-light": async () => await import("shiki/themes/github-light.mjs"),
  "github-dark": async () => await import("shiki/themes/github-dark.mjs"),
  "vitesse-light": async () => await import("shiki/themes/vitesse-light.mjs"),
  "vitesse-dark": async () => await import("shiki/themes/vitesse-dark.mjs"),
  "catppuccin-latte": async () =>
    await import("shiki/themes/catppuccin-latte.mjs"),
  "catppuccin-mocha": async () =>
    await import("shiki/themes/catppuccin-mocha.mjs"),
  "rose-pine-dawn": async () => await import("shiki/themes/rose-pine-dawn.mjs"),
  "rose-pine": async () => await import("shiki/themes/rose-pine.mjs"),
};

/** Returns true when `language` is one of Maltor's 28 canonical curated Shiki languages. */
export const isCuratedShikiLanguage = (
  language: string
): language is CuratedShikiLanguage => CURATED_LANGUAGE_SET.has(language);

/**
 * Resolves a language label or alias to a curated Shiki language identifier (`CuratedCodeLanguage`),
 * or returns `null` for plain text and excluded/unsupported languages so callers skip Shiki cleanly.
 */
export const resolveCuratedLanguage = (
  language: string | undefined
): CuratedCodeLanguage | null => {
  if (language === undefined) {
    return null;
  }
  const normalized = language.trim().toLowerCase();
  if (
    normalized.length === 0 ||
    normalized === "text" ||
    normalized === "plaintext" ||
    normalized === "txt"
  ) {
    return null;
  }
  if (normalized === "ansi") {
    return "ansi";
  }
  if (isCuratedShikiLanguage(normalized)) {
    return normalized;
  }
  return SHIKI_LANGUAGE_ALIASES[normalized] ?? null;
};

/** Infers a curated Shiki language from a filename or path, returning `null` for unknown/plain files. */
export const inferCuratedLanguageFromFilename = (
  filename: string | undefined
): CuratedShikiLanguage | null => {
  if (filename === undefined) {
    return null;
  }
  const trimmed = filename.trim();
  if (trimmed.length === 0) {
    return null;
  }
  const basename = trimmed.split("/").at(-1)?.toLowerCase() ?? "";
  if (basename.length === 0) {
    return null;
  }
  const exact = FILENAME_EXACT_LANGUAGE_MAP[basename];
  if (exact !== undefined) {
    return exact;
  }
  const dotIndex = basename.lastIndexOf(".");
  if (dotIndex <= 0 || dotIndex === basename.length - 1) {
    return null;
  }
  const extension = basename.slice(dotIndex + 1);
  return EXTENSION_LANGUAGE_MAP[extension] ?? null;
};

let sharedHighlighterPromise: Promise<HighlighterCore> | null = null;
const inflightLanguages = new Map<CuratedShikiLanguage, Promise<void>>();
const inflightThemes = new Map<ShikiBundledThemeName, Promise<void>>();

const createSharedShikiHighlighterCore = async (): Promise<HighlighterCore> => {
  try {
    // Lazy-import Shiki core + JS engine so plain-text CodeBlock usage incurs zero Shiki bundle cost.
    const [{ createHighlighterCore }, { createJavaScriptRegexEngine }] =
      await Promise.all([
        import("shiki/core"),
        import("shiki/engine/javascript"),
      ]);
    return await createHighlighterCore({
      themes: [],
      langs: [],
      engine: createJavaScriptRegexEngine({ forgiving: true }),
    });
  } catch (error: unknown) {
    sharedHighlighterPromise = null;
    throw error;
  }
};

/** Lazily initializes and shares a single `shiki/core` JS-regex highlighter with zero eager bundles. */
export const getSharedShikiHighlighterCore =
  async (): Promise<HighlighterCore> => {
    sharedHighlighterPromise ??= createSharedShikiHighlighterCore();
    return await sharedHighlighterPromise;
  };

/** Lazily loads one of Maltor's 8 curated Shiki theme JSONs into the shared highlighter core. */
export const ensureShikiThemeLoaded = async (
  shiki: HighlighterCore,
  themeName: ShikiBundledThemeName
): Promise<void> => {
  if (shiki.getLoadedThemes().includes(themeName)) {
    return;
  }
  const existing = inflightThemes.get(themeName);
  if (existing !== undefined) {
    await existing;
    return;
  }
  const pending = (async (): Promise<void> => {
    try {
      const module = await CURATED_THEME_LOADERS[themeName]();
      if (!shiki.getLoadedThemes().includes(themeName)) {
        await shiki.loadTheme(module.default);
      }
    } finally {
      inflightThemes.delete(themeName);
    }
  })();
  inflightThemes.set(themeName, pending);
  await pending;
};

/** Lazily loads one of Maltor's 28 curated Shiki grammars into the shared highlighter core. */
export const ensureShikiLanguageLoaded = async (
  shiki: HighlighterCore,
  lang: CuratedShikiLanguage
): Promise<void> => {
  if (shiki.getLoadedLanguages().includes(lang)) {
    return;
  }
  const existing = inflightLanguages.get(lang);
  if (existing !== undefined) {
    await existing;
    return;
  }
  const pending = (async (): Promise<void> => {
    try {
      const module = await SHIKI_LANGUAGE_LOADERS[lang]();
      if (!shiki.getLoadedLanguages().includes(lang)) {
        await shiki.loadLanguage(module.default);
      }
    } finally {
      inflightLanguages.delete(lang);
    }
  })();
  inflightLanguages.set(lang, pending);
  await pending;
};

type TokenCssStyle = CSSProperties & Record<`--${string}`, string>;

const buildTokenStyle = (
  htmlStyle: Record<string, string> | undefined
): TokenCssStyle | undefined => {
  if (htmlStyle === undefined) {
    return undefined;
  }
  const style: TokenCssStyle = {};
  let hasEntries = false;
  for (const [key, value] of Object.entries(htmlStyle)) {
    if (key.startsWith("--")) {
      Reflect.set(style, key, value);
      hasEntries = true;
    } else if (key === "font-style") {
      style.fontStyle = value;
      hasEntries = true;
    } else if (key === "font-weight") {
      style.fontWeight = value;
      hasEntries = true;
    } else if (key === "text-decoration") {
      style.textDecoration = value;
      hasEntries = true;
    }
  }
  return hasEntries ? style : undefined;
};

const renderTokenLine = (tokens: readonly ThemedToken[]): ReactElement[] =>
  tokens.map((token) => (
    <span
      data-slot="code-block-token"
      key={`${token.offset}:${token.content}`}
      style={buildTokenStyle(token.htmlStyle)}
    >
      {token.content}
    </span>
  ));

/** Incremental line highlighter bound to a specific curated language and Maltor Shiki theme pair. */
export interface CodeLineHighlighter {
  readonly language: CuratedCodeLanguage;
  readonly codeThemeId: CodeThemeId;
  readonly highlight: (
    code: string,
    state?: GrammarState
  ) => {
    readonly lines: ReactNode[];
    readonly state?: GrammarState | undefined;
  };
}

/**
 * Lazily loads the curated Shiki language grammar and Maltor light/dark theme pair,
 * returning an incremental line highlighter—or `null` immediately for plain text and
 * unsupported languages without initializing Shiki.
 */
export const loadCodeHighlighter = async (
  language: string,
  codeThemeId: CodeThemeId = DEFAULT_CODE_THEME_ID
): Promise<CodeLineHighlighter | null> => {
  const resolvedLang = resolveCuratedLanguage(language);
  if (resolvedLang === null) {
    return null;
  }

  const shiki = await getSharedShikiHighlighterCore();
  const pair = resolveShikiThemePair(codeThemeId);

  const loads: Promise<void>[] = [
    ensureShikiThemeLoaded(shiki, pair.light),
    ensureShikiThemeLoaded(shiki, pair.dark),
  ];
  if (resolvedLang !== "ansi") {
    loads.push(ensureShikiLanguageLoaded(shiki, resolvedLang));
  }
  await Promise.all(loads);

  return {
    language: resolvedLang,
    codeThemeId,
    highlight: (code: string, state?: GrammarState) => {
      const tokenize = (text: string): ThemedToken[][] =>
        shiki.codeToTokens(text, {
          lang: resolvedLang,
          themes: { light: pair.light, dark: pair.dark },
          defaultColor: false,
          grammarState: state,
        }).tokens;

      // ANSI has no cross-line grammar state; tokenizing per line guarantees identical colors while streaming.
      const tokenLines =
        resolvedLang === "ansi"
          ? code.split("\n").flatMap((line) => tokenize(line))
          : tokenize(code);

      return {
        lines: tokenLines.map((line) => renderTokenLine(line)),
        state:
          resolvedLang === "ansi"
            ? undefined
            : shiki.getLastGrammarState(tokenLines),
      };
    },
  };
};
