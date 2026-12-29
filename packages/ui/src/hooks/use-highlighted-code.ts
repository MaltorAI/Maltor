import type { ReactNode } from "react";
import { useEffect, useMemo, useState } from "react";
import type { GrammarState } from "shiki/core";

import type { CodeLineHighlighter } from "../blocks/code/shiki-highlighter";
import {
  loadCodeHighlighter,
  resolveCuratedLanguage,
} from "../blocks/code/shiki-highlighter";
import type { CodeThemeId } from "../theme/code-themes";
import { DEFAULT_CODE_THEME_ID } from "../theme/code-themes";

interface HighlightedPrefixState {
  readonly highlighter: CodeLineHighlighter | null;
  readonly text: string;
  readonly lines: readonly ReactNode[];
  readonly state?: GrammarState | undefined;
}

const EMPTY_PREFIX_STATE: HighlightedPrefixState = {
  highlighter: null,
  text: "",
  lines: [],
};

/**
 * Incrementally highlights code lines using Maltor's curated 28-language Shiki engine
 * and active Shiki theme pair (`github` | `vitesse` | `catppuccin` | `rose-pine`).
 *
 * Plain text and unsupported languages return raw string lines immediately with zero
 * Shiki initialization overhead. While code streams in, completed lines reuse cached
 * grammar state so only newly completed lines and the trailing line are tokenized.
 */
export const useHighlightedCode = (
  value: string,
  language: string | undefined,
  codeThemeId: CodeThemeId = DEFAULT_CODE_THEME_ID
): readonly ReactNode[] => {
  // Strip a single trailing newline so it does not render as a phantom empty line.
  const code = value.endsWith("\n") ? value.slice(0, -1) : value;
  const resolvedLanguage = resolveCuratedLanguage(language);

  const [loaded, setLoaded] = useState<{
    readonly language: string;
    readonly codeThemeId: CodeThemeId;
    readonly highlighter: CodeLineHighlighter | null;
  } | null>(null);

  const highlighter =
    resolvedLanguage !== null &&
    loaded?.language === resolvedLanguage &&
    loaded.codeThemeId === codeThemeId
      ? loaded.highlighter
      : null;

  useEffect(() => {
    if (resolvedLanguage === null) {
      return () => {
        // Plain-text fast path: never initialize Shiki for empty/plain/unsupported languages.
      };
    }

    let cancelled = false;
    const hydrate = async (): Promise<void> => {
      try {
        const nextHighlighter = await loadCodeHighlighter(
          resolvedLanguage,
          codeThemeId
        );
        if (!cancelled) {
          setLoaded({
            language: resolvedLanguage,
            codeThemeId,
            highlighter: nextHighlighter,
          });
        }
      } catch {
        if (!cancelled) {
          setLoaded({
            language: resolvedLanguage,
            codeThemeId,
            highlighter: null,
          });
        }
      }
    };

    void hydrate();

    return () => {
      cancelled = true;
    };
  }, [resolvedLanguage, codeThemeId]);

  const [done, setDone] = useState<HighlightedPrefixState>(EMPTY_PREFIX_STATE);

  let next = done;
  if (next.highlighter !== highlighter || !code.startsWith(next.text)) {
    next = { highlighter, text: "", lines: [] };
  }

  const end = code.lastIndexOf("\n") + 1;
  if (highlighter !== null && end > next.text.length) {
    const result = highlighter.highlight(
      code.slice(next.text.length, end - 1),
      next.state
    );
    next = {
      highlighter,
      text: code.slice(0, end),
      lines: [...next.lines, ...result.lines],
      state: result.state,
    };
  }

  if (next !== done) {
    setDone(next);
  }

  const tail = code.slice(end);

  return useMemo<readonly ReactNode[]>(() => {
    if (highlighter === null) {
      return code.split("\n");
    }
    const tailLine = highlighter.highlight(tail, next.state).lines[0] ?? tail;
    return [...next.lines, tailLine];
  }, [code, highlighter, next, tail]);
};
