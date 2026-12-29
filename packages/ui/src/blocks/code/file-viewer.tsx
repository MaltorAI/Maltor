import { cn } from "cn";
import { lazy, Suspense } from "react";

import type { CodeThemeId } from "../../theme/code-themes";
import { DEFAULT_CODE_THEME_ID } from "../../theme/code-themes";
import type { PierreFileLanguage } from "./pierre-file";

const LazyPierreFile = lazy(async () => {
  const module = await import("./pierre-file");
  return { default: module.PierreFile };
});

export interface FileViewerProps {
  /** File path or filename used for syntax language detection and header display. */
  readonly name: string;
  /** Raw source text to render in the Shadow DOM file viewer. */
  readonly contents: string;
  /** Optional explicit `@pierre/diffs` language override. */
  readonly lang?: PierreFileLanguage | undefined;
  /** Curated Shiki theme pair ID (defaults to `"github"`). */
  readonly codeThemeId?: CodeThemeId | undefined;
  /** Explicit light/dark appearance passed directly to `@pierre/diffs`. */
  readonly appearance: "light" | "dark";
  /** Hide the built-in file header bar. */
  readonly disableFileHeader?: boolean | undefined;
  /** Hide line numbers in the gutter. */
  readonly disableLineNumbers?: boolean | undefined;
  /** Horizontal overflow behavior (`"scroll"` or `"wrap"`). */
  readonly overflow?: "scroll" | "wrap" | undefined;
  /** Optional layout-only wrapper classes. */
  readonly className?: string | undefined;
}

/**
 * Optional read-only large-file preview backed by lazy-loaded `@pierre/diffs` `<File>`.
 * For general-purpose code snippets, tool logs, error stacks, and Trace embeds, prefer
 * `@maltor/ui/components/ui/code-block` or `@maltor/ui/blocks/code/code-block`.
 */
export const FileViewer = ({
  name,
  contents,
  lang,
  codeThemeId = DEFAULT_CODE_THEME_ID,
  appearance,
  disableFileHeader = false,
  disableLineNumbers = false,
  overflow = "scroll",
  className,
}: FileViewerProps) => (
  <div
    className={cn("min-w-0 overflow-hidden", className)}
    data-slot="file-viewer"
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
