import { Copy01Icon, Tick02Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Button } from "@maltor/ui/components/ui/button";
import {
  CodeBlock as CodeBlockPrimitive,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockHeader,
  CodeBlockLine,
  CodeBlockTitle,
} from "@maltor/ui/components/ui/code-block";
import { useHighlightedCode } from "@maltor/ui/hooks/use-highlighted-code";
import { cn } from "cn";
import type { ReactNode } from "react";
import { useEffect, useState } from "react";

import type { CodeThemeId } from "../../theme/code-themes";
import { DEFAULT_CODE_THEME_ID } from "../../theme/code-themes";
import type { CuratedCodeLanguage } from "./shiki-highlighter";
import {
  inferCuratedLanguageFromFilename,
  resolveCuratedLanguage,
} from "./shiki-highlighter";

export type CodeLanguage = string;

export interface CodeBlockProps {
  /** Optional file path, command, or title displayed in the header and used for language inference. */
  readonly name?: string | undefined;
  /** Raw source text to render (syntax-highlighted for curated languages, plain text otherwise). */
  readonly contents: string;
  /** Optional explicit Shiki language override (falls back gracefully to plain text if unsupported). */
  readonly lang?: CodeLanguage | undefined;
  /** Curated Shiki theme pair ID (defaults to `"github"`). */
  readonly codeThemeId?: CodeThemeId | undefined;
  /** Explicit light/dark appearance passed directly to the Shiki token surface. */
  readonly appearance?: "light" | "dark" | undefined;
  /** Visual density (`"sm"` is sized for Trace tool outputs and compact panels). */
  readonly size?: "default" | "sm" | undefined;
  /** Surface variant (`"destructive"` styles error stacks and failed command outputs). */
  readonly variant?: "default" | "destructive" | undefined;
  /** Hide the header bar completely. */
  readonly disableFileHeader?: boolean | undefined;
  /** Hide line numbers in the gutter. */
  readonly disableLineNumbers?: boolean | undefined;
  /** Hide the built-in copy button. */
  readonly disableCopy?: boolean | undefined;
  /** Custom starting line number when line numbers are enabled (defaults to `1`). */
  readonly startLine?: number | undefined;
  /** Horizontal overflow behavior (`"scroll"` or `"wrap"`). */
  readonly overflow?: "scroll" | "wrap" | undefined;
  /** Optional max height (CSS value or px number) enabling vertical scrolling with edge fade. */
  readonly maxHeight?: number | string | undefined;
  /** Force plain-text fast path with zero Shiki initialization overhead. */
  readonly plainText?: boolean | undefined;
  /** Optional leading icon rendered inside `CodeBlockTitle`. */
  readonly titleIcon?: ReactNode | undefined;
  /** Optional additional action controls rendered beside the copy button. */
  readonly actions?: ReactNode | undefined;
  /** Accessible label for the copy button (pure-Props i18n boundary). */
  readonly copyLabel?: string | undefined;
  /** Accessible label announced after copying (pure-Props i18n boundary). */
  readonly copiedLabel?: string | undefined;
  /** Optional layout-only wrapper classes. */
  readonly className?: string | undefined;
}

const formatMaxHeight = (
  maxHeight: number | string | undefined
): string | undefined => {
  if (maxHeight === undefined) {
    return undefined;
  }
  return typeof maxHeight === "number" ? `${maxHeight}px` : maxHeight;
};

const resolveHighlightedLanguage = ({
  lang,
  name,
  plainText,
  variant,
}: Pick<
  CodeBlockProps,
  "lang" | "name" | "plainText" | "variant"
>): CuratedCodeLanguage | null => {
  if (plainText === true || variant === "destructive") {
    return null;
  }
  if (lang !== undefined) {
    return resolveCuratedLanguage(lang);
  }
  return inferCuratedLanguageFromFilename(name);
};

interface HighlightedLinesProps {
  readonly contents: string;
  readonly language: CuratedCodeLanguage;
  readonly codeThemeId: CodeThemeId;
  readonly startLine: number;
}

const HighlightedCodeLines = ({
  contents,
  language,
  codeThemeId,
  startLine,
}: HighlightedLinesProps) => {
  const lines = useHighlightedCode(contents, language, codeThemeId);
  const lineEntries = lines.map((line, offset) => ({
    line,
    lineNumber: startLine + offset,
  }));

  return (
    <>
      {lineEntries.map((entry) => (
        <CodeBlockLine key={entry.lineNumber}>{entry.line}</CodeBlockLine>
      ))}
    </>
  );
};

interface LocalizedCopyButtonProps {
  readonly value: string;
  readonly copyLabel?: string | undefined;
  readonly copiedLabel?: string | undefined;
}

const LocalizedCodeCopyButton = ({
  value,
  copyLabel = "Copy",
  copiedLabel = "Copied",
}: LocalizedCopyButtonProps) => {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) {
      return () => {
        // Idle state needs no reset timer.
      };
    }
    const timer = setTimeout(() => {
      setCopied(false);
    }, 2000);
    return () => {
      clearTimeout(timer);
    };
  }, [copied]);

  const handleCopy = async (): Promise<void> => {
    if (
      typeof navigator === "undefined" ||
      typeof navigator.clipboard?.writeText !== "function"
    ) {
      return;
    }
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
    } catch {
      // Ignore clipboard permission errors in restricted contexts.
    }
  };

  return (
    <>
      <Button
        aria-label={copied ? copiedLabel : copyLabel}
        data-copied={copied || undefined}
        data-slot="code-block-copy-button"
        onClick={() => {
          void handleCopy();
        }}
        size="icon-xs"
        type="button"
        variant="ghost"
      >
        <HugeiconsIcon
          aria-hidden="true"
          icon={copied ? Tick02Icon : Copy01Icon}
          strokeWidth={2}
        />
      </Button>
      <span aria-live="polite" className="sr-only">
        {copied ? copiedLabel : ""}
      </span>
    </>
  );
};

interface CodeBlockActionSlotProps {
  readonly actions?: ReactNode | undefined;
  readonly contents: string;
  readonly disableCopy: boolean;
  readonly copyLabel?: string | undefined;
  readonly copiedLabel?: string | undefined;
}

const CodeBlockActionSlot = ({
  actions,
  contents,
  disableCopy,
  copyLabel,
  copiedLabel,
}: CodeBlockActionSlotProps) => {
  if (disableCopy && actions === undefined) {
    return null;
  }
  return (
    <CodeBlockActions>
      {actions}
      {disableCopy ? null : (
        <LocalizedCodeCopyButton
          copiedLabel={copiedLabel}
          copyLabel={copyLabel}
          value={contents}
        />
      )}
    </CodeBlockActions>
  );
};

/**
 * Pure-presentational general-purpose code block built on the official `shadcn` `CodeBlock`
 * primitive and Maltor's curated 28-language Shiki core engine (`github` | `vitesse` |
 * `catppuccin` | `rose-pine`). Plain-text logs, error stacks, and unsupported languages
 * render through the zero-Shiki fast path without loading any grammar or theme chunks.
 */
export const CodeBlock = ({
  name,
  contents,
  lang,
  codeThemeId = DEFAULT_CODE_THEME_ID,
  appearance,
  size = "default",
  variant = "default",
  disableFileHeader = false,
  disableLineNumbers = false,
  disableCopy = false,
  startLine = 1,
  overflow = "scroll",
  maxHeight,
  plainText = false,
  titleIcon,
  actions,
  copyLabel,
  copiedLabel,
  className,
}: CodeBlockProps) => {
  const highlightedLanguage = resolveHighlightedLanguage({
    lang,
    name,
    plainText,
    variant,
  });
  const showHeader =
    !disableFileHeader && name !== undefined && name.length > 0;
  const resolvedMaxHeight = formatMaxHeight(maxHeight);

  const actionControls = (
    <CodeBlockActionSlot
      actions={actions}
      contents={contents}
      copiedLabel={copiedLabel}
      copyLabel={copyLabel}
      disableCopy={disableCopy}
    />
  );

  return (
    <CodeBlockPrimitive
      className={className}
      data-appearance={appearance}
      data-surface={variant === "default" ? "recessed" : undefined}
      size={size}
      variant={variant}
    >
      {showHeader ? (
        <CodeBlockHeader>
          <CodeBlockTitle>
            {titleIcon}
            {name}
          </CodeBlockTitle>
          {actionControls}
        </CodeBlockHeader>
      ) : (
        actionControls
      )}
      <CodeBlockContent
        className={cn(
          size === "default" ? "[font-size:var(--app-code-size)]" : undefined,
          resolvedMaxHeight === undefined ? undefined : "scroll-fade-y"
        )}
        lineNumbers={!disableLineNumbers}
        startLine={startLine}
        style={
          resolvedMaxHeight === undefined
            ? undefined
            : { maxHeight: resolvedMaxHeight }
        }
        wrap={overflow === "wrap"}
      >
        {highlightedLanguage === null ? (
          contents
        ) : (
          <HighlightedCodeLines
            codeThemeId={codeThemeId}
            contents={contents}
            language={highlightedLanguage}
            startLine={startLine}
          />
        )}
      </CodeBlockContent>
    </CodeBlockPrimitive>
  );
};
