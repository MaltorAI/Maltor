import { cn } from "cn";
import { lazy, Suspense } from "react";

import type { CodeThemeId } from "../../theme/code-themes";
import { DEFAULT_CODE_THEME_ID } from "../../theme/code-themes";
import type { DiffFileSnapshot, DiffStyleMode } from "./pierre-diff";

const LazyPierreDiff = lazy(async () => {
  const module = await import("./pierre-diff");
  return { default: module.PierreDiff };
});

export type { DiffFileSnapshot, DiffStyleMode } from "./pierre-diff";

export interface DiffViewProps {
  /** Before-state file snapshot. */
  readonly oldFile: DiffFileSnapshot;
  /** After-state file snapshot. */
  readonly newFile: DiffFileSnapshot;
  /** Curated Shiki theme pair ID (defaults to `"github"`). */
  readonly codeThemeId?: CodeThemeId;
  /** Explicit light/dark appearance passed directly to `@pierre/diffs`. */
  readonly appearance: "light" | "dark";
  /** Unified or side-by-side split diff presentation. */
  readonly diffStyle?: DiffStyleMode;
  /** Hide the built-in file header bar. */
  readonly disableFileHeader?: boolean;
  /** Horizontal overflow behavior (`"scroll"` or `"wrap"`). */
  readonly overflow?: "scroll" | "wrap";
  /** Optional layout-only wrapper classes. */
  readonly className?: string;
}

/**
 * Pure-presentational diff viewer backed by lazy-loaded `@pierre/diffs`.
 * Theme and appearance are passed strictly via props with zero app-state coupling,
 * keeping `@pierre/diffs` and Shiki assets out of first-paint chunks.
 */
export const DiffView = ({
  oldFile,
  newFile,
  codeThemeId = DEFAULT_CODE_THEME_ID,
  appearance,
  diffStyle = "unified",
  disableFileHeader = false,
  overflow = "scroll",
  className,
}: DiffViewProps) => (
  <div
    className={cn("min-w-0 overflow-hidden", className)}
    data-slot="diff-view"
  >
    <Suspense
      fallback={
        <pre className="bg-card text-card-foreground overflow-x-auto p-4 font-mono [font-size:var(--app-code-size)] leading-relaxed">
          <code>{newFile.contents}</code>
        </pre>
      }
    >
      <LazyPierreDiff
        appearance={appearance}
        codeThemeId={codeThemeId}
        diffStyle={diffStyle}
        disableFileHeader={disableFileHeader}
        newFile={newFile}
        oldFile={oldFile}
        overflow={overflow}
      />
    </Suspense>
  </div>
);
