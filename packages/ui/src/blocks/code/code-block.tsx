import { cn } from "cn";
import { lazy, Suspense } from "react";

import type { CodeThemeId } from "../../theme/code-themes";
import { DEFAULT_CODE_THEME_ID } from "../../theme/code-themes";
import type { CodeLanguage } from "./pierre-file";

const LazyPierreFile = lazy(async () => {
  const module = await import("./pierre-file");
  return { default: module.PierreFile };
});

export interface CodeBlockProps {
  /** File path or filename used for syntax language detection and header display. */
  readonly name: string;
  /** Raw source text to render and syntax-highlight with Shiki. */
  readonly contents: string;
  /** Optional explicit Shiki language override. */
  readonly lang?: CodeLanguage;
  /** Curated Shiki theme pair ID (defaults to `"github"`). */
  readonly codeThemeId?: CodeThemeId;
  /** Explicit light/dark appearance passed directly to the Shiki renderer. */
  readonly appearance: "light" | "dark";
  /** Hide the built-in file header bar. */
  readonly disableFileHeader?: boolean;
  /** Hide line numbers in the gutter. */
  readonly disableLineNumbers?: boolean;
  /** Horizontal overflow behavior (`"scroll"` or `"wrap"`). */
  readonly overflow?: "scroll" | "wrap";
  /** Optional layout-only wrapper classes. */
  readonly className?: string;
}

/**
 * Pure-presentational Shiki code block backed by lazy-loaded `@pierre/diffs`.
 * Theme and appearance are passed strictly via props with zero app-state coupling,
 * keeping Shiki themes, language grammars, and `@pierre/diffs` out of first-paint chunks.
 */
export const CodeBlock = ({
  name,
  contents,
  lang,
  codeThemeId = DEFAULT_CODE_THEME_ID,
  appearance,
  disableFileHeader = false,
  disableLineNumbers = false,
  overflow = "scroll",
  className,
}: CodeBlockProps) => (
  <div
    className={cn("min-w-0 overflow-hidden", className)}
    data-slot="code-block"
  >
    <Suspense
      fallback={
        <pre className="bg-card text-card-foreground overflow-x-auto p-4 font-mono [font-size:var(--app-code-size)] leading-relaxed">
          <code>{contents}</code>
        </pre>
      }
    >
      <LazyPierreFile
        appearance={appearance}
        codeThemeId={codeThemeId}
        contents={contents}
        disableFileHeader={disableFileHeader}
        disableLineNumbers={disableLineNumbers}
        lang={lang}
        name={name}
        overflow={overflow}
      />
    </Suspense>
  </div>
);
