import { cn } from "cn";
import { lazy, Suspense } from "react";

import type { CodeThemeId } from "../../theme/code-themes";
import { DEFAULT_CODE_THEME_ID } from "../../theme/code-themes";
import type { MarkdownRenderMode } from "./security";
import type { MarkdownLabels } from "./streamdown-view";

const LazyStreamdownView = lazy(async () => {
  const module = await import("./streamdown-view");
  return { default: module.StreamdownView };
});

export type { MarkdownRenderMode } from "./security";
export type { MarkdownLabels } from "./streamdown-view";

export interface MarkdownProps {
  /** Raw Markdown source rendered in streaming or static mode. */
  readonly content: string;
  /** Render pipeline mode (`"streaming"` handles incomplete fences/tokens; `"static"` for persisted file preview). */
  readonly mode?: MarkdownRenderMode | undefined;
  /** Indicates whether tokens are actively streaming into `content` (ignored in `"static"` mode). */
  readonly isAnimating?: boolean | undefined;
  /** Curated Shiki theme pair ID shared with `@maltor/ui/blocks/code/*` (defaults to `"github"`). */
  readonly codeThemeId?: CodeThemeId | undefined;
  /** Explicit light/dark appearance forwarded to Mermaid and synced with `html.dark` Shiki styling. */
  readonly appearance: "light" | "dark";
  /** Opt in to local/relative image rendering when `mode="static"` (external and `data:` images remain blocked). */
  readonly allowRelativeImages?: boolean | undefined;
  /** Explicit origin used to resolve relative URLs in `rehype-harden` (defaults to `"https://maltor.invalid"`). */
  readonly defaultOrigin?: string | undefined;
  /** Localized UI strings for copy controls, loading fallback, and the Base UI link-safety dialog. */
  readonly labels?: MarkdownLabels | undefined;
  /** Optional handler invoked when a user confirms opening a link inside the link-safety dialog. */
  readonly onLinkOpen?: ((url: string) => void) | undefined;
  /** Optional layout-only wrapper classes. */
  readonly className?: string | undefined;
}

/**
 * Pure-presentational Markdown block backed by lazy-loaded Streamdown + Shiki/Mermaid/KaTeX/CJK plugins.
 * All copy, appearance, and code theme state flow strictly via props with zero store or i18n coupling,
 * keeping `streamdown`, `mermaid`, `katex`, and Shiki grammars out of first-paint entry chunks.
 */
export const Markdown = ({
  content,
  mode = "streaming",
  isAnimating = false,
  codeThemeId = DEFAULT_CODE_THEME_ID,
  appearance,
  allowRelativeImages = false,
  defaultOrigin,
  labels,
  onLinkOpen,
  className,
}: MarkdownProps) => (
  <div className={cn("min-w-0", className)} data-slot="markdown">
    <Suspense
      fallback={
        <div className="maltor-prose min-w-0 whitespace-pre-wrap">
          {content}
        </div>
      }
    >
      <LazyStreamdownView
        allowRelativeImages={allowRelativeImages}
        appearance={appearance}
        codeThemeId={codeThemeId}
        content={content}
        defaultOrigin={defaultOrigin}
        isAnimating={isAnimating}
        labels={labels}
        mode={mode}
        onLinkOpen={onLinkOpen}
      />
    </Suspense>
  </div>
);
