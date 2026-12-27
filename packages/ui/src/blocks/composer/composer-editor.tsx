"use client";

import {
  AiSparklesIcon,
  AlertCircleIcon,
  Cancel01Icon,
  CodeIcon,
  File02Icon,
  Image01Icon,
  Message01Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { FileIcon } from "@maltor/ui/components/file-icon";
import type { Editor, JSONContent } from "@tiptap/core";
import { mergeAttributes, Node } from "@tiptap/core";
import { Document } from "@tiptap/extension-document";
import { HardBreak } from "@tiptap/extension-hard-break";
import { Paragraph } from "@tiptap/extension-paragraph";
import { Text } from "@tiptap/extension-text";
import { Placeholder, UndoRedo } from "@tiptap/extensions";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { EditorState } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import type { NodeViewProps } from "@tiptap/react";
import {
  EditorContent,
  NodeViewWrapper,
  ReactNodeViewRenderer,
  useEditor,
} from "@tiptap/react";
import { cn } from "cn";
import type { RefObject } from "react";
import {
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { createPortal } from "react-dom";

import { formatBytes, isImeComposing, isPlatformMod } from "./text";
import type {
  ComposerContentBlock,
  ComposerContextValue,
  ComposerDeliveryMode,
  ComposerEditorHandle,
  ComposerFile,
  ComposerLineRange,
  ComposerMention,
  ComposerMentionKind,
  ComposerTriggerSnapshot,
} from "./use-composer-files";
import {
  ComposerContext,
  formatLineRange,
  isAttachmentMentionKind,
  parseComposerUploadResult,
  resolveComposerFileDisplayName,
  useComposer,
} from "./use-composer-files";

const noop = (): void => {
  // No cleanup needed for inactive effect branches.
};

const placeholderByEditor = new WeakMap<Editor, string>();
const triggerSnapshotByHintId = new Map<
  string,
  ComposerTriggerSnapshot | null
>();

/** Reads the latest synchronous ProseMirror trigger snapshot for a composer instance. */
export const getComposerTriggerSnapshot = (
  hintId: string
): ComposerTriggerSnapshot | null =>
  triggerSnapshotByHintId.get(hintId) ?? null;

const setMutableRef = <T,>(ref: RefObject<T>, next: T): void => {
  ref.current = next;
};

const HOVER_PREVIEW_DELAY_MS = 150;
const HOVER_IMAGE_PREVIEW_WIDTH = 228;
const HOVER_INFO_CARD_WIDTH = 288;
const HOVER_PREVIEW_MARGIN = 8;
const HOVER_PREVIEW_FLIP_TOP = 190;
const MAX_SPLIT_EXTENSION_LENGTH = 9;
const MAX_PILL_LABEL_UNITS = 26;
const EXTENSION_INVALID_CHARS_RE = /[\s/\\]/u;
const PROGRESS_RING_RADIUS = 5;
const PROGRESS_RING_CIRCUMFERENCE = 2 * Math.PI * PROGRESS_RING_RADIUS;

const CJK_FULLWIDTH_START = 0x2e_80;
const graphemeSegmenter =
  typeof Intl !== "undefined" && typeof Intl.Segmenter === "function"
    ? new Intl.Segmenter(undefined, { granularity: "grapheme" })
    : null;

const splitGraphemes = (value: string): string[] => {
  if (graphemeSegmenter !== null) {
    const result: string[] = [];
    for (const part of graphemeSegmenter.segment(value)) {
      result.push(part.segment);
    }
    return result;
  }
  const fallback: string[] = [];
  for (const char of value) {
    fallback.push(char);
  }
  return fallback;
};

const charVisualUnits = (grapheme: string): number => {
  const code = grapheme.codePointAt(0) ?? 0;
  // Treat CJK / fullwidth glyphs and multi-codepoint emoji clusters as 2 units.
  return code >= CJK_FULLWIDTH_START || grapheme.length > 1 ? 2 : 1;
};

const measureVisualUnits = (value: string): number => {
  let units = 0;
  for (const grapheme of splitGraphemes(value)) {
    units += charVisualUnits(grapheme);
  }
  return units;
};

const takeLeadingUnits = (value: string, budget: number): string => {
  let units = 0;
  let result = "";
  for (const grapheme of splitGraphemes(value)) {
    const next = charVisualUnits(grapheme);
    if (units + next > budget) {
      break;
    }
    units += next;
    result += grapheme;
  }
  return result;
};

const takeTrailingUnits = (value: string, budget: number): string => {
  const graphemes = splitGraphemes(value);
  let units = 0;
  let start = graphemes.length;
  for (let i = graphemes.length - 1; i >= 0; i -= 1) {
    const grapheme = graphemes[i];
    if (grapheme === undefined) {
      break;
    }
    const next = charVisualUnits(grapheme);
    if (units + next > budget) {
      break;
    }
    units += next;
    start = i;
  }
  return graphemes.slice(start).join("");
};

/**
 * Splits a filename into its display stem and extension so long names truncate
 * the stem while keeping a short extension intact. Dotfiles, trailing dots,
 * whitespace/path separators in the suffix, and extensions longer than 9 chars
 * (including the dot) are returned unsplit.
 */
export const splitFilenameForDisplay = (
  name: string
): { readonly stem: string; readonly ext: string } => {
  const lastDot = name.lastIndexOf(".");
  if (lastDot <= 0 || lastDot >= name.length - 1) {
    return { stem: name, ext: "" };
  }
  const ext = name.slice(lastDot);
  if (
    ext.length > MAX_SPLIT_EXTENSION_LENGTH ||
    EXTENSION_INVALID_CHARS_RE.test(ext)
  ) {
    return { stem: name, ext: "" };
  }
  return { stem: name.slice(0, lastDot), ext };
};

const shouldSplitPillFilename = (kind: ComposerMentionKind): boolean =>
  kind === "file" || kind === "image" || kind === "attachment";

/**
 * Middle-truncates overly long pill labels into a single continuous string so
 * extensions (`.zip`) and copy suffixes (`(1)`) stay readable with zero gap
 * before the extension, while CSS `overflow-clip text-ellipsis` still clamps
 * narrower viewports.
 */
const formatCompactPillLabel = (
  name: string,
  kind: ComposerMentionKind
): string => {
  if (measureVisualUnits(name) <= MAX_PILL_LABEL_UNITS) {
    return name;
  }
  if (shouldSplitPillFilename(kind)) {
    const { stem, ext } = splitFilenameForDisplay(name);
    if (ext.length > 0) {
      const extUnits = measureVisualUnits(ext);
      const stemBudget = Math.max(8, MAX_PILL_LABEL_UNITS - extUnits - 1);
      const tailBudget = Math.min(5, Math.floor(stemBudget * 0.26));
      const headBudget = Math.max(4, stemBudget - tailBudget);
      const head = takeLeadingUnits(stem, headBudget).trimEnd();
      const tail = takeTrailingUnits(stem, tailBudget).trimStart();
      return `${head}…${tail}${ext}`;
    }
  }
  const head = takeLeadingUnits(name, MAX_PILL_LABEL_UNITS - 7).trimEnd();
  const tail = takeTrailingUnits(name, 6).trimStart();
  return `${head}…${tail}`;
};

const normalizeMentionKind = (value: unknown): ComposerMentionKind => {
  if (
    value === "agent" ||
    value === "file" ||
    value === "folder" ||
    value === "symbol" ||
    value === "thread" ||
    value === "image" ||
    value === "attachment" ||
    value === "custom"
  ) {
    return value;
  }
  return "file";
};

const readStringAttr = (
  attrs: Record<string, unknown>,
  key: string
): string => {
  const value = attrs[key];
  return typeof value === "string" ? value : "";
};

const readNullableStringAttr = (
  attrs: Record<string, unknown>,
  key: string
): string | null => {
  const value = attrs[key];
  return typeof value === "string" && value.length > 0 ? value : null;
};

const readNullableLineNumber = (
  attrs: Record<string, unknown>,
  key: string
): number | null => {
  const value = attrs[key];
  return typeof value === "number" && Number.isInteger(value) && value >= 1
    ? value
    : null;
};

const readLineRangeFromAttrs = (
  attrs: Record<string, unknown>
): ComposerLineRange | undefined => {
  const start = readNullableLineNumber(attrs, "lineStart");
  if (start === null) {
    return undefined;
  }
  const end = readNullableLineNumber(attrs, "lineEnd");
  return end === null || end === start ? { start } : { start, end };
};

const formatImageAnchorText = (label: string): string =>
  label.startsWith("Image") ? `[${label}]` : `[Image ${label}]`;

const formatMentionText = ({
  kind,
  label,
  lineRange,
}: {
  readonly kind: ComposerMentionKind;
  readonly label: string;
  readonly lineRange?: ComposerLineRange | undefined;
}): string => {
  if (kind === "image") {
    return formatImageAnchorText(label);
  }
  if (kind === "attachment") {
    return `[${label}]`;
  }
  if (kind === "file" || kind === "folder" || kind === "symbol") {
    return `#${label}${formatLineRange(lineRange)}`;
  }
  return `@${label}`;
};

const toAttachmentMention = (file: ComposerFile): ComposerMention => ({
  id: file.id,
  label: resolveComposerFileDisplayName(file),
  kind: file.type.startsWith("image/") ? "image" : "attachment",
});

const parsePx = (value: string): number => Number(value.replace(/px$/u, ""));

const subscribeCoarse = (onStoreChange: () => void): (() => void) => {
  if (typeof window.matchMedia !== "function") {
    return noop;
  }
  const query = window.matchMedia("(pointer: coarse)");
  query.addEventListener("change", onStoreChange);
  return () => {
    query.removeEventListener("change", onStoreChange);
  };
};

const readCoarse = (): boolean =>
  typeof window !== "undefined" &&
  typeof window.matchMedia === "function" &&
  window.matchMedia("(pointer: coarse)").matches;

const useCoarsePointer = (): boolean =>
  useSyncExternalStore(subscribeCoarse, readCoarse, () => false);

const toDomRect = (
  left: number,
  top: number,
  width: number,
  height: number
): DOMRect => {
  if (typeof DOMRect === "function") {
    return new DOMRect(left, top, width, height);
  }
  return {
    x: left,
    y: top,
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
    toJSON: () => ({ x: left, y: top, left, top, width, height }),
  };
};

const getEditorView = (editor: Editor | null): EditorView | null => {
  if (editor === null || editor.isDestroyed) {
    return null;
  }
  try {
    return editor.view;
  } catch {
    return null;
  }
};

const PillProgressRing = ({
  progress,
}: {
  readonly progress?: number | undefined;
}) => {
  const determinate =
    progress !== undefined && Number.isFinite(progress) && progress >= 0;
  const clamped = determinate ? Math.max(0, Math.min(100, progress)) : 0;

  return (
    <svg
      aria-hidden="true"
      className={cn(
        "size-3.5 shrink-0",
        determinate ? "-rotate-90" : "animate-spin"
      )}
      data-slot="composer-pill-progress"
      viewBox="0 0 14 14"
    >
      <circle
        className="stroke-current opacity-25"
        cx="7"
        cy="7"
        fill="none"
        r={PROGRESS_RING_RADIUS}
        strokeWidth="1.75"
      />
      <circle
        className="stroke-current transition-[stroke-dashoffset] duration-150"
        cx="7"
        cy="7"
        fill="none"
        r={PROGRESS_RING_RADIUS}
        strokeDasharray={
          determinate
            ? PROGRESS_RING_CIRCUMFERENCE
            : `${PROGRESS_RING_CIRCUMFERENCE * 0.3} ${PROGRESS_RING_CIRCUMFERENCE}`
        }
        strokeDashoffset={
          determinate
            ? PROGRESS_RING_CIRCUMFERENCE * (1 - clamped / 100)
            : undefined
        }
        strokeLinecap="round"
        strokeWidth="1.75"
      />
    </svg>
  );
};

const MentionKindIcon = ({
  kind,
  label,
  path,
  liveFile,
  previewUrl,
}: {
  readonly kind: ComposerMentionKind;
  readonly label: string;
  readonly path: string | null;
  readonly liveFile: ComposerFile | undefined;
  readonly previewUrl: string | undefined;
}) => {
  if (liveFile?.state === "uploading") {
    return <PillProgressRing progress={liveFile.progress} />;
  }
  if (liveFile?.state === "error") {
    return (
      <HugeiconsIcon
        aria-hidden="true"
        className="text-destructive size-3.5 shrink-0"
        icon={AlertCircleIcon}
        strokeWidth={1.9}
      />
    );
  }
  if (kind === "image") {
    if (previewUrl !== undefined) {
      return (
        <img
          alt=""
          aria-hidden="true"
          className="size-3.5 shrink-0 rounded-[3px] object-cover"
          src={previewUrl}
        />
      );
    }
    return (
      <HugeiconsIcon
        aria-hidden="true"
        className="text-muted-foreground size-3.5 shrink-0"
        icon={Image01Icon}
        strokeWidth={1.8}
      />
    );
  }
  if (kind === "attachment") {
    if (liveFile?.pasted !== undefined) {
      return (
        <HugeiconsIcon
          aria-hidden="true"
          className="text-muted-foreground size-3.5 shrink-0"
          icon={File02Icon}
          strokeWidth={1.8}
        />
      );
    }
    return <FileIcon className="size-3.5 shrink-0" path={label} />;
  }
  if (kind === "agent") {
    return (
      <HugeiconsIcon
        aria-hidden="true"
        className="text-primary size-3.5 shrink-0"
        icon={AiSparklesIcon}
        strokeWidth={1.8}
      />
    );
  }
  if (kind === "file" || kind === "folder") {
    return (
      <FileIcon
        className="size-3.5 shrink-0"
        isFolder={kind === "folder"}
        path={path ?? label}
      />
    );
  }
  if (kind === "symbol") {
    return (
      <HugeiconsIcon
        aria-hidden="true"
        className="text-primary size-3.5 shrink-0"
        icon={CodeIcon}
        strokeWidth={1.8}
      />
    );
  }
  if (kind === "thread") {
    return (
      <HugeiconsIcon
        aria-hidden="true"
        className="text-muted-foreground size-3.5 shrink-0"
        icon={Message01Icon}
        strokeWidth={1.8}
      />
    );
  }
  if (path !== null) {
    return <FileIcon className="size-3.5 shrink-0" path={path} />;
  }
  return (
    <span
      aria-hidden="true"
      className="text-muted-foreground text-xs font-semibold"
    >
      @
    </span>
  );
};

interface HoverPreviewPosition {
  readonly left: number;
  readonly top: number;
  readonly placement: "top" | "bottom";
}

const computeHoverPreviewPosition = (
  rect: DOMRect,
  cardWidth: number,
  align: "center" | "start"
): HoverPreviewPosition => {
  const viewportWidth =
    typeof window === "undefined" || window.innerWidth === 0
      ? 1024
      : window.innerWidth;
  const maxLeft = Math.max(
    HOVER_PREVIEW_MARGIN,
    viewportWidth - cardWidth - HOVER_PREVIEW_MARGIN
  );
  const anchorLeft =
    align === "center" ? rect.left + rect.width / 2 - cardWidth / 2 : rect.left;
  const left = Math.max(HOVER_PREVIEW_MARGIN, Math.min(maxLeft, anchorLeft));
  if (rect.top < HOVER_PREVIEW_FLIP_TOP) {
    return {
      left,
      top: rect.bottom + HOVER_PREVIEW_MARGIN,
      placement: "bottom",
    };
  }
  return { left, top: rect.top - HOVER_PREVIEW_MARGIN, placement: "top" };
};

const resolveAttachmentTypeLabel = (
  name: string,
  mimeType: string | undefined
): string | undefined => {
  const { ext } = splitFilenameForDisplay(name);
  if (ext.length > 1) {
    return ext.slice(1).toUpperCase();
  }
  if (mimeType === undefined) {
    return undefined;
  }
  const slashIndex = mimeType.indexOf("/");
  if (slashIndex === -1 || slashIndex >= mimeType.length - 1) {
    return undefined;
  }
  const subtype = mimeType
    .slice(slashIndex + 1)
    .split(";")[0]
    ?.trim();
  return subtype !== undefined && subtype.length > 0
    ? subtype.toUpperCase()
    : undefined;
};

const MENTION_KIND_SUBTITLE: Record<ComposerMentionKind, string> = {
  file: "File",
  folder: "Folder",
  symbol: "Symbol",
  agent: "Agent",
  thread: "Thread",
  image: "Mention",
  attachment: "Mention",
  custom: "Mention",
};

const ImageHoverPreviewPortal = ({
  position,
  previewUrl,
  displayLabel,
  fileSize,
  degradedHint,
}: {
  readonly position: HoverPreviewPosition;
  readonly previewUrl: string;
  readonly displayLabel: string;
  readonly fileSize: number;
  readonly degradedHint?: string | undefined;
}) => {
  if (typeof document === "undefined") {
    return null;
  }
  return createPortal(
    <div
      aria-hidden="true"
      className={cn(
        "border-border/70 bg-popover text-popover-foreground pointer-events-none fixed z-50 w-[228px] rounded-xl border p-1.5 shadow-lg",
        position.placement === "top" && "-translate-y-full"
      )}
      data-slot="composer-image-hover-preview"
      style={{ left: position.left, top: position.top }}
    >
      <img
        alt=""
        className="bg-muted/50 h-[140px] w-full rounded-lg object-cover"
        src={previewUrl}
      />
      <div className="mt-1 flex items-baseline justify-between gap-2 px-0.5 text-xs leading-snug">
        <span className="line-clamp-2 min-w-0 font-medium break-all">
          {displayLabel}
        </span>
        <span className="text-muted-foreground shrink-0 font-mono text-[11px] leading-snug tabular-nums">
          {formatBytes(fileSize)}
        </span>
      </div>
      {degradedHint === undefined ? null : (
        <div className="text-warning-foreground mt-1 px-0.5 text-[11px]">
          {degradedHint}
        </div>
      )}
    </div>,
    document.body
  );
};

const renderJoinedMetadata = (parts: readonly string[]) =>
  parts.map((part, index) => (
    <span className="inline-flex items-center gap-1.5" key={part}>
      {index > 0 ? <span aria-hidden="true">·</span> : null}
      <span>{part}</span>
    </span>
  ));

const resolveAttachmentMetadataParts = ({
  fullName,
  liveFile,
  context,
}: {
  readonly fullName: string;
  readonly liveFile: ComposerFile | undefined;
  readonly context: ComposerContextValue | null;
}): string[] => {
  if (liveFile === undefined) {
    return [];
  }
  if (liveFile.pasted !== undefined) {
    return context === null
      ? [formatBytes(liveFile.size)]
      : [
          context.labels.lineCount(liveFile.pasted.lines),
          formatBytes(liveFile.size),
        ];
  }
  const parts: string[] = [];
  const typeLabel = resolveAttachmentTypeLabel(fullName, liveFile.type);
  if (typeLabel !== undefined) {
    parts.push(typeLabel);
  }
  parts.push(formatBytes(liveFile.size));
  if (liveFile.state === "uploading" && context !== null) {
    parts.push(
      liveFile.progress !== undefined && Number.isFinite(liveFile.progress)
        ? context.labels.uploadingPercent(Math.round(liveFile.progress))
        : context.labels.uploading
    );
  }
  return parts;
};

const resolveMentionHoverHeader = (
  state: ReturnType<typeof resolveMentionChipState>,
  isCodeMention: boolean
): string => {
  if (isCodeMention) {
    return `${state.path ?? state.displayLabel}${state.lineSuffix}`;
  }
  return state.kind === "agent" ? `@${state.displayLabel}` : state.displayLabel;
};

const AttachmentHoverCardContent = ({
  state,
  context,
}: {
  readonly state: ReturnType<typeof resolveMentionChipState>;
  readonly context: ComposerContextValue | null;
}) => {
  const fullName = state.liveFile?.name ?? state.displayLabel;
  const metadataParts = resolveAttachmentMetadataParts({
    fullName,
    liveFile: state.liveFile,
    context,
  });

  return (
    <>
      <div className="flex items-start gap-1.5">
        <span className="mt-px inline-flex shrink-0">
          <MentionKindIcon
            kind={state.kind}
            label={state.displayLabel}
            liveFile={state.liveFile}
            path={state.path}
            previewUrl={state.previewUrl}
          />
        </span>
        <span className="min-w-0 text-xs leading-snug font-medium break-all">
          {fullName}
        </span>
      </div>
      {metadataParts.length > 0 ? (
        <div className="text-muted-foreground mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 font-mono text-[11px] tabular-nums">
          {renderJoinedMetadata(metadataParts)}
        </div>
      ) : null}
      {state.liveFile?.pasted === undefined ? null : (
        <pre className="bg-muted/60 text-muted-foreground mt-1.5 line-clamp-3 rounded-md px-2 py-1 font-mono text-[11px] break-all whitespace-pre-wrap">
          {state.liveFile.pasted.text}
        </pre>
      )}
      {state.parsedResult?.uri === undefined ? null : (
        <div className="text-muted-foreground/80 mt-1 font-mono text-[11px] break-all">
          {state.parsedResult.uri}
        </div>
      )}
      {state.isError && state.errorReason !== undefined ? (
        <div className="text-destructive-foreground mt-1 text-[11px]">
          {state.errorReason}
        </div>
      ) : null}
      {state.isDegradedImage && context !== null ? (
        <div className="text-warning-foreground mt-1 text-[11px]">
          {context.labels.imageDowngradedHint}
        </div>
      ) : null}
    </>
  );
};

const MentionHoverCardContent = ({
  state,
}: {
  readonly state: ReturnType<typeof resolveMentionChipState>;
}) => {
  const isCodeMention =
    state.kind === "file" || state.kind === "folder" || state.kind === "symbol";

  return (
    <>
      <div className="flex items-start gap-1.5">
        <span className="mt-px inline-flex shrink-0">
          <MentionKindIcon
            kind={state.kind}
            label={state.displayLabel}
            liveFile={state.liveFile}
            path={state.path}
            previewUrl={state.previewUrl}
          />
        </span>
        <span
          className={cn(
            "min-w-0 leading-snug font-medium break-all",
            isCodeMention ? "font-mono text-[11px]" : "text-xs"
          )}
        >
          {resolveMentionHoverHeader(state, isCodeMention)}
        </span>
      </div>
      <div className="text-muted-foreground mt-0.5 text-[11px]">
        {MENTION_KIND_SUBTITLE[state.kind]}
      </div>
    </>
  );
};

const PillHoverCardPortal = ({
  position,
  state,
  context,
}: {
  readonly position: HoverPreviewPosition;
  readonly state: ReturnType<typeof resolveMentionChipState>;
  readonly context: ComposerContextValue | null;
}) => {
  if (typeof document === "undefined") {
    return null;
  }

  return createPortal(
    <div
      aria-hidden="true"
      className={cn(
        "border-border/70 bg-popover text-popover-foreground pointer-events-none fixed z-50 w-max max-w-72 rounded-xl border px-2.5 py-2 shadow-lg",
        position.placement === "top" && "-translate-y-full"
      )}
      data-slot="composer-pill-hover-card"
      style={{ left: position.left, top: position.top }}
    >
      {isAttachmentMentionKind(state.kind) ? (
        <AttachmentHoverCardContent context={context} state={state} />
      ) : (
        <MentionHoverCardContent state={state} />
      )}
    </div>,
    document.body
  );
};

const resolvePillToneClass = ({
  selected,
  isError,
  isDegradedImage,
}: {
  readonly selected: boolean;
  readonly isError: boolean;
  readonly isDegradedImage: boolean;
}): string => {
  if (isError) {
    return selected
      ? "bg-destructive/12 text-destructive-foreground hover:bg-destructive/20 ring-1 ring-primary/50"
      : "bg-destructive/12 text-destructive-foreground hover:bg-destructive/20";
  }
  if (isDegradedImage) {
    return selected
      ? "bg-warning/14 text-warning-foreground hover:bg-warning/22 ring-1 ring-primary/50"
      : "bg-warning/14 text-warning-foreground hover:bg-warning/22";
  }
  if (selected) {
    return "bg-primary/14 text-foreground hover:bg-primary/18 ring-1 ring-primary/50";
  }
  return "bg-foreground/[0.055] text-foreground/90 hover:bg-foreground/[0.11] hover:text-foreground";
};

const resolveBodyCursorClass = ({
  isInteractiveImage,
  isPastedText,
  isRetryableError,
}: {
  readonly isInteractiveImage: boolean;
  readonly isPastedText: boolean;
  readonly isRetryableError: boolean;
}): string | undefined => {
  if (isInteractiveImage) {
    return "cursor-zoom-in";
  }
  if (isPastedText || isRetryableError) {
    return "cursor-pointer";
  }
  return undefined;
};

const resolveAttachmentChipMeta = ({
  id,
  kind,
  label,
  context,
}: {
  readonly id: string;
  readonly kind: ComposerMentionKind;
  readonly label: string;
  readonly context: ComposerContextValue | null;
}) => {
  const isAttachment = isAttachmentMentionKind(kind);
  const liveFile =
    isAttachment && context !== null
      ? context.files.find((entry) => entry.id === id)
      : undefined;
  const parsedResult =
    liveFile === undefined
      ? undefined
      : parseComposerUploadResult(liveFile.result);
  const previewUrl = liveFile?.preview ?? parsedResult?.previewUrl;
  const displayLabel =
    isAttachment && liveFile !== undefined
      ? resolveComposerFileDisplayName(liveFile)
      : label;
  const isError = liveFile?.state === "error";
  const errorReason = isError
    ? (liveFile.error ?? context?.labels.uploadErrorFallback)
    : undefined;
  return {
    isAttachment,
    liveFile,
    parsedResult,
    previewUrl,
    displayLabel,
    isError,
    errorReason,
  };
};

const resolveMentionChipState = (
  attrs: Record<string, unknown>,
  context: ComposerContextValue | null
) => {
  const id = readStringAttr(attrs, "id");
  const label = readStringAttr(attrs, "label");
  const path = readNullableStringAttr(attrs, "path");
  const kind = normalizeMentionKind(attrs.kind);
  const meta = resolveAttachmentChipMeta({ id, kind, label, context });
  const lineRange = meta.isAttachment
    ? undefined
    : readLineRangeFromAttrs(attrs);
  const lineSuffix = formatLineRange(lineRange);

  const hasContext = context !== null;
  const isDegradedImage =
    kind === "image" && hasContext && context.capabilities.image === false;
  const isInteractiveImage =
    kind === "image" &&
    hasContext &&
    meta.liveFile?.state === "done" &&
    meta.previewUrl !== undefined;
  const isPastedText =
    kind === "attachment" &&
    hasContext &&
    meta.liveFile?.pasted !== undefined &&
    !meta.isError;
  const isRetryableError =
    meta.isError && hasContext && meta.liveFile?.retryable === true;

  return {
    id,
    path,
    kind,
    lineSuffix,
    liveFile: meta.liveFile,
    parsedResult: meta.parsedResult,
    previewUrl: meta.previewUrl,
    displayLabel: meta.displayLabel,
    isError: meta.isError,
    errorReason: meta.errorReason,
    isDegradedImage,
    isInteractiveImage,
    isPastedText,
    isRetryableError,
    hasBodyAction: isInteractiveImage || isPastedText || isRetryableError,
    bodyCursorClass: resolveBodyCursorClass({
      isInteractiveImage,
      isPastedText,
      isRetryableError,
    }),
  };
};

const usePillHoverCard = ({
  cardWidth,
  cardAlign,
  iconHovered,
  iconHoveredRef,
  bodyRef,
}: {
  readonly cardWidth: number;
  readonly cardAlign: "center" | "start";
  readonly iconHovered: boolean;
  readonly iconHoveredRef: RefObject<boolean>;
  readonly bodyRef: RefObject<HTMLSpanElement | null>;
}) => {
  const [hoverCard, setHoverCard] = useState<HoverPreviewPosition | null>(null);
  const hoverTimerRef = useRef<number | null>(null);

  const clearHoverTimer = useCallback(() => {
    if (hoverTimerRef.current !== null) {
      window.clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
  }, []);

  const cancelHoverCard = useCallback(() => {
    clearHoverTimer();
    setHoverCard(null);
  }, [clearHoverTimer]);

  useEffect(() => clearHoverTimer, [clearHoverTimer]);

  const scheduleHoverCard = useCallback(() => {
    // Check the synchronous ref rather than React state so sliding the pointer
    // directly from the left icon hot-zone onto the body within one tick still schedules.
    if (iconHoveredRef.current) {
      return;
    }
    clearHoverTimer();
    hoverTimerRef.current = window.setTimeout(() => {
      hoverTimerRef.current = null;
      if (iconHoveredRef.current) {
        return;
      }
      const pillEl =
        bodyRef.current?.closest('[data-slot="composer-mention-chip"]') ??
        bodyRef.current;
      const rect = pillEl?.getBoundingClientRect();
      if (rect === undefined) {
        return;
      }
      setHoverCard(computeHoverPreviewPosition(rect, cardWidth, cardAlign));
    }, HOVER_PREVIEW_DELAY_MS);
  }, [bodyRef, cardAlign, cardWidth, clearHoverTimer, iconHoveredRef]);

  const visibleHoverCard = iconHovered ? null : hoverCard;

  return {
    visibleHoverCard,
    cancelHoverCard,
    scheduleHoverCard,
  };
};

const ComposerPillHoverOverlay = ({
  position,
  state,
  context,
}: {
  readonly position: HoverPreviewPosition;
  readonly state: ReturnType<typeof resolveMentionChipState>;
  readonly context: ComposerContextValue | null;
}) => {
  if (
    state.isInteractiveImage &&
    state.liveFile !== undefined &&
    state.previewUrl !== undefined
  ) {
    return (
      <ImageHoverPreviewPortal
        degradedHint={
          state.isDegradedImage
            ? context?.labels.imageDowngradedHint
            : undefined
        }
        displayLabel={state.displayLabel}
        fileSize={state.liveFile.size}
        position={position}
        previewUrl={state.previewUrl}
      />
    );
  }
  return (
    <PillHoverCardPortal context={context} position={position} state={state} />
  );
};

const ComposerMentionChipView = ({
  node,
  deleteNode,
  selected,
}: NodeViewProps) => {
  const context = useContext(ComposerContext);
  const [iconHovered, setIconHovered] = useState(false);
  const iconHoveredRef = useRef(false);
  const bodyRef = useRef<HTMLSpanElement | null>(null);

  const state = resolveMentionChipState(node.attrs, context);
  const showImagePreview =
    state.isInteractiveImage &&
    state.liveFile !== undefined &&
    state.previewUrl !== undefined;
  const { visibleHoverCard, cancelHoverCard, scheduleHoverCard } =
    usePillHoverCard({
      cardWidth: showImagePreview
        ? HOVER_IMAGE_PREVIEW_WIDTH
        : HOVER_INFO_CARD_WIDTH,
      cardAlign: showImagePreview ? "center" : "start",
      iconHovered,
      iconHoveredRef,
      bodyRef,
    });
  const compactLabel = formatCompactPillLabel(state.displayLabel, state.kind);

  const handleBodyClick = () => {
    if (context === null) {
      return;
    }
    if (state.isInteractiveImage) {
      cancelHoverCard();
      context.openImageLightbox(state.id);
      return;
    }
    if (state.isPastedText) {
      cancelHoverCard();
      context.openPastedTextPreview(state.id);
      return;
    }
    if (state.isRetryableError) {
      cancelHoverCard();
      context.retryFile(state.id);
    }
  };

  return (
    <NodeViewWrapper
      as="span"
      className={cn(
        // Use overflow-clip (not overflow-hidden) so inline-flex preserves baseline alignment with surrounding Latin/CJK text.
        "group/mention mx-0.5 inline-flex max-w-[min(14rem,calc(100%-0.5rem))] items-baseline gap-1 overflow-clip rounded-md px-1.5 py-0.5 align-baseline text-[0.92em] leading-[1.2] font-medium transition-colors select-none",
        resolvePillToneClass({
          selected,
          isError: state.isError,
          isDegradedImage: state.isDegradedImage,
        })
      )}
      contentEditable={false}
      data-error-reason={state.errorReason}
      data-file-state={state.liveFile?.state}
      data-mention-id={state.id}
      data-mention-kind={state.kind}
      data-slot="composer-mention-chip"
    >
      {/* Zero nested focusables inside [contenteditable="true"]: left icon hot-zone swaps to `×` on hover. */}
      <span
        aria-hidden="true"
        className="inline-flex size-4 shrink-0 cursor-pointer items-center justify-center self-center rounded-[3px]"
        data-slot="composer-pill-icon"
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          cancelHoverCard();
          deleteNode();
        }}
        onMouseDown={(event) => {
          event.preventDefault();
          event.stopPropagation();
        }}
        onMouseEnter={() => {
          iconHoveredRef.current = true;
          setIconHovered(true);
          cancelHoverCard();
        }}
        onMouseLeave={() => {
          iconHoveredRef.current = false;
          setIconHovered(false);
        }}
      >
        {iconHovered ? (
          <span
            className={cn(
              "inline-flex size-4 items-center justify-center",
              state.isError ? "text-destructive-foreground" : "text-foreground"
            )}
            data-slot="composer-mention-remove"
          >
            <HugeiconsIcon
              aria-hidden="true"
              className="size-3"
              icon={Cancel01Icon}
              strokeWidth={2.2}
            />
          </span>
        ) : (
          <MentionKindIcon
            kind={state.kind}
            label={state.displayLabel}
            liveFile={state.liveFile}
            path={state.path}
            previewUrl={state.previewUrl}
          />
        )}
      </span>
      {/* oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions -- Non-focusable inline ProseMirror atom body; keyboard selection & deletion live on the surrounding textbox. */}
      <span
        className={cn(
          "inline-flex min-w-0 flex-1 items-baseline overflow-clip",
          state.bodyCursorClass
        )}
        data-slot="composer-pill-body"
        onClick={state.hasBodyAction ? handleBodyClick : undefined}
        onMouseDown={
          state.hasBodyAction
            ? (event) => {
                event.preventDefault();
              }
            : undefined
        }
        onMouseEnter={scheduleHoverCard}
        onMouseLeave={cancelHoverCard}
        ref={bodyRef}
      >
        <span className="min-w-0 overflow-clip text-ellipsis whitespace-nowrap">
          {compactLabel}
        </span>
        {state.lineSuffix.length > 0 ? (
          <span className="text-muted-foreground shrink-0 font-mono text-[0.88em] tabular-nums">
            {state.lineSuffix}
          </span>
        ) : null}
      </span>
      {visibleHoverCard === null ? null : (
        <ComposerPillHoverOverlay
          context={context}
          position={visibleHoverCard}
          state={state}
        />
      )}
    </NodeViewWrapper>
  );
};

const ComposerMentionNode = Node.create({
  name: "composerMention",
  group: "inline",
  inline: true,
  atom: true,
  selectable: true,

  addAttributes: () => ({
    id: { default: "" },
    label: { default: "" },
    path: { default: null },
    kind: { default: "file" },
    lineStart: { default: null },
    lineEnd: { default: null },
  }),

  parseHTML: () => [{ tag: 'span[data-composer-mention="true"]' }],

  renderHTML: ({ HTMLAttributes }) => {
    const kind = normalizeMentionKind(HTMLAttributes.kind);
    const label = readStringAttr(HTMLAttributes, "label");
    const lineRange = readLineRangeFromAttrs(HTMLAttributes);
    return [
      "span",
      mergeAttributes({ "data-composer-mention": "true" }, HTMLAttributes),
      formatMentionText({ kind, label, lineRange }),
    ];
  },

  renderText: ({ node }) => {
    const attrs = node.attrs as Record<string, unknown>;
    const kind = normalizeMentionKind(attrs.kind);
    const label = readStringAttr(attrs, "label");
    const lineRange = readLineRangeFromAttrs(attrs);
    return formatMentionText({ kind, label, lineRange });
  },

  addKeyboardShortcuts() {
    return {
      Backspace: () => {
        const { selection } = this.editor.state;
        if (!selection.empty) {
          return false;
        }
        const { $from } = selection;
        const { nodeBefore } = $from;
        if (nodeBefore?.type.name !== this.name) {
          return false;
        }
        return this.editor
          .chain()
          .deleteRange({
            from: $from.pos - nodeBefore.nodeSize,
            to: $from.pos,
          })
          .run();
      },
      Delete: () => {
        const { selection } = this.editor.state;
        if (!selection.empty) {
          return false;
        }
        const { $from } = selection;
        const { nodeAfter } = $from;
        if (nodeAfter?.type.name !== this.name) {
          return false;
        }
        return this.editor
          .chain()
          .deleteRange({
            from: $from.pos,
            to: $from.pos + nodeAfter.nodeSize,
          })
          .run();
      },
    };
  },

  addNodeView: () => ReactNodeViewRenderer(ComposerMentionChipView),
});

/** Serialized plain text and deduplicated inline mentions extracted from a ProseMirror doc. */
export interface ExtractedEditorMessage {
  readonly text: string;
  readonly mentions: ComposerMention[];
}

/**
 * Extracts plain text (`\n`-joined paragraphs, `#label` for code context,
 * `@label` for agents/threads/custom, `[Image #N]` for image anchors)
 * and deduplicated mentions in document order from a ProseMirror document.
 */
export const extractEditorMessage = (
  doc: ProseMirrorNode
): ExtractedEditorMessage => {
  const lines: string[] = [];
  const mentions: ComposerMention[] = [];
  const seenIds = new Set<string>();

  for (let blockIdx = 0; blockIdx < doc.childCount; blockIdx += 1) {
    const block = doc.child(blockIdx);
    let line = "";
    for (let childIdx = 0; childIdx < block.childCount; childIdx += 1) {
      const child = block.child(childIdx);
      if (child.isText) {
        line += child.text ?? "";
      } else if (child.type.name === "hardBreak") {
        line += "\n";
      } else if (child.type.name === "composerMention") {
        const attrs = child.attrs as Record<string, unknown>;
        const id = readStringAttr(attrs, "id");
        const label = readStringAttr(attrs, "label");
        const path = readNullableStringAttr(attrs, "path");
        const kind = normalizeMentionKind(attrs.kind);
        const lineRange = isAttachmentMentionKind(kind)
          ? undefined
          : readLineRangeFromAttrs(attrs);
        line += formatMentionText({ kind, label, lineRange });
        if (id.length > 0 && !seenIds.has(id)) {
          seenIds.add(id);
          mentions.push({
            id,
            label,
            path: path ?? undefined,
            kind,
            ...(lineRange === undefined ? {} : { lineRange }),
          });
        }
      }
    }
    lines.push(line);
  }

  return {
    text: lines.join("\n"),
    mentions,
  };
};

const collectLiveAttachmentIds = (
  doc: ProseMirrorNode
): ReadonlySet<string> => {
  const ids = new Set<string>();
  doc.descendants((node) => {
    if (node.type.name !== "composerMention") {
      return true;
    }
    const attrs = node.attrs as Record<string, unknown>;
    const kind = normalizeMentionKind(attrs.kind);
    if (isAttachmentMentionKind(kind)) {
      const id = readStringAttr(attrs, "id");
      if (id.length > 0) {
        ids.add(id);
      }
    }
    return true;
  });
  return ids;
};

const buildImageContentBlock = ({
  file,
  allowImages,
  maxInlineImageBytes,
}: {
  readonly file: ComposerFile;
  readonly allowImages: boolean;
  readonly maxInlineImageBytes?: number | undefined;
}): ComposerContentBlock => {
  const upload = parseComposerUploadResult(file.result);
  const name = resolveComposerFileDisplayName(file);
  const mimeType = upload?.mimeType ?? (file.type || "image/png");
  const uri = upload?.uri ?? file.preview ?? file.name;
  const oversized =
    maxInlineImageBytes !== undefined && file.size > maxInlineImageBytes;

  if (allowImages && !oversized) {
    return {
      type: "image",
      fileId: file.id,
      name,
      mimeType,
      ...(uri.length > 0 ? { uri } : {}),
      ...(upload?.data === undefined ? {} : { data: upload.data }),
    };
  }
  return {
    type: "resource_link",
    fileId: file.id,
    name,
    uri,
    mimeType,
    size: file.size,
    description: allowImages
      ? "Oversized image sent as resource link"
      : "Image downgraded for text-only model",
    mentionKind: "image",
  };
};

const buildAttachmentContentBlock = (
  file: ComposerFile
): ComposerContentBlock => {
  const upload = parseComposerUploadResult(file.result);
  const name = resolveComposerFileDisplayName(file);
  const mimeType =
    upload?.mimeType ?? (file.type || "application/octet-stream");
  const uri = upload?.uri ?? file.name;

  return {
    type: "resource_link",
    fileId: file.id,
    name,
    uri,
    mimeType,
    size: file.size,
    ...(file.pasted === undefined
      ? {}
      : { description: `${file.pasted.lines} lines pasted text` }),
    mentionKind: "attachment",
  };
};

const serializeMentionChildToBlocks = ({
  child,
  fileById,
  options,
  flushText,
  appendText,
  blocks,
}: {
  readonly child: ProseMirrorNode;
  readonly fileById: ReadonlyMap<string, ComposerFile>;
  readonly options: {
    readonly allowImages: boolean;
    readonly maxInlineImageBytes?: number | undefined;
  };
  readonly flushText: () => void;
  readonly appendText: (value: string) => void;
  readonly blocks: ComposerContentBlock[];
}): void => {
  const attrs = child.attrs as Record<string, unknown>;
  const id = readStringAttr(attrs, "id");
  const label = readStringAttr(attrs, "label");
  const path = readNullableStringAttr(attrs, "path");
  const kind = normalizeMentionKind(attrs.kind);

  if (kind === "agent" || kind === "thread" || kind === "custom") {
    appendText(`@${label}`);
    return;
  }

  if (kind === "file" || kind === "folder" || kind === "symbol") {
    const lineRange = readLineRangeFromAttrs(attrs);
    flushText();
    blocks.push({
      type: "resource_link",
      name: label,
      uri: `${path ?? label}${formatLineRange(lineRange)}`,
      ...(lineRange === undefined ? {} : { lineRange }),
      mentionKind: kind,
    });
    return;
  }

  const file = fileById.get(id);
  if (file === undefined) {
    return;
  }
  flushText();
  if (kind === "image") {
    blocks.push(
      buildImageContentBlock({
        file,
        allowImages: options.allowImages,
        maxInlineImageBytes: options.maxInlineImageBytes,
      })
    );
    return;
  }
  blocks.push(buildAttachmentContentBlock(file));
};

/**
 * Serializes a ProseMirror document into 1:1 interleaved ACP-aligned `ContentBlock[]`
 * preserving exact inline ordering of prose, images, files, and code references.
 */
export const extractContentBlocksFromDoc = (
  doc: ProseMirrorNode,
  options: {
    readonly files: readonly ComposerFile[];
    readonly allowImages: boolean;
    readonly maxInlineImageBytes?: number | undefined;
  }
): readonly ComposerContentBlock[] => {
  const fileById = new Map<string, ComposerFile>(
    options.files.map((file) => [file.id, file])
  );
  const blocks: ComposerContentBlock[] = [];
  let textBuffer = "";

  const flushText = (): void => {
    const trimmed = textBuffer.trim();
    textBuffer = "";
    if (trimmed.length > 0) {
      blocks.push({ type: "text", text: trimmed });
    }
  };

  const appendText = (value: string): void => {
    textBuffer += value;
  };

  for (let blockIdx = 0; blockIdx < doc.childCount; blockIdx += 1) {
    if (blockIdx > 0) {
      textBuffer += "\n";
    }
    const block = doc.child(blockIdx);
    for (let childIdx = 0; childIdx < block.childCount; childIdx += 1) {
      const child = block.child(childIdx);
      if (child.isText) {
        textBuffer += child.text ?? "";
      } else if (child.type.name === "hardBreak") {
        textBuffer += "\n";
      } else if (child.type.name === "composerMention") {
        serializeMentionChildToBlocks({
          child,
          fileById,
          options,
          flushText,
          appendText,
          blocks,
        });
      }
    }
  }

  flushText();
  return blocks;
};

const isValidProseMirrorDoc = (
  doc: Record<string, unknown> | undefined
): doc is JSONContent =>
  doc !== undefined && doc.type === "doc" && Array.isArray(doc.content);

const makeMentionJsonNode = (mention: ComposerMention): JSONContent => ({
  type: "composerMention",
  attrs: {
    id: mention.id,
    label: mention.label,
    path: mention.path ?? null,
    kind: mention.kind ?? "file",
    lineStart: mention.lineRange?.start ?? null,
    lineEnd: mention.lineRange?.end ?? null,
  },
});

const BOUNDARY_AFTER_RE = /^[\s,.:;!?)\]}]/u;
const LINE_RANGE_SUFFIX_RE = /^:(?<start>\d+)(?:-(?<end>\d+))?/u;

interface MatchedMentionToken {
  readonly mention: ComposerMention;
  readonly length: number;
}

const hasSameLineRange = (
  a: ComposerLineRange | undefined,
  b: ComposerLineRange | undefined
): boolean => a?.start === b?.start && a?.end === b?.end;

const parseLineRangeSuffix = (
  afterLabel: string
): {
  readonly lineRange: ComposerLineRange;
  readonly length: number;
} | null => {
  const match = LINE_RANGE_SUFFIX_RE.exec(afterLabel);
  if (match === null) {
    return null;
  }
  const rest = afterLabel.slice(match[0].length);
  if (rest.length > 0 && !BOUNDARY_AFTER_RE.test(rest)) {
    return null;
  }
  const start = Number(match.groups?.start);
  if (!Number.isInteger(start) || start < 1) {
    return null;
  }
  const endRaw = match.groups?.end;
  if (endRaw === undefined) {
    return { lineRange: { start }, length: match[0].length };
  }
  const end = Number(endRaw);
  if (!Number.isInteger(end) || end < start) {
    return null;
  }
  return {
    lineRange: end === start ? { start } : { start, end },
    length: match[0].length,
  };
};

const matchSigilMentionToken = (
  line: string,
  cursor: number,
  candidate: ComposerMention
): MatchedMentionToken | null => {
  if (cursor > 0 && !/\s/u.test(line[cursor - 1] ?? "")) {
    return null;
  }
  const sigil = line[cursor];
  if (sigil !== "@" && sigil !== "#") {
    return null;
  }
  const baseToken = `${sigil}${candidate.label}`;
  if (!line.startsWith(baseToken, cursor)) {
    return null;
  }
  const after = line.slice(cursor + baseToken.length);
  if (candidate.kind !== "image" && candidate.kind !== "agent") {
    const suffix = parseLineRangeSuffix(after);
    if (suffix !== null) {
      return {
        mention: { ...candidate, lineRange: suffix.lineRange },
        length: baseToken.length + suffix.length,
      };
    }
  }
  if (after.length === 0 || BOUNDARY_AFTER_RE.test(after)) {
    return { mention: candidate, length: baseToken.length };
  }
  return null;
};

const matchBracketMentionToken = (
  line: string,
  cursor: number,
  candidate: ComposerMention
): MatchedMentionToken | null => {
  if (candidate.kind === "image") {
    const imageToken = formatImageAnchorText(candidate.label);
    return line.startsWith(imageToken, cursor)
      ? { mention: candidate, length: imageToken.length }
      : null;
  }
  if (candidate.kind === "attachment") {
    const attachmentToken = `[${candidate.label}]`;
    return line.startsWith(attachmentToken, cursor)
      ? { mention: candidate, length: attachmentToken.length }
      : null;
  }
  return null;
};

const findMentionAtCursor = (
  line: string,
  cursor: number,
  sortedMentions: readonly ComposerMention[],
  matchedIds: ReadonlySet<string>
): MatchedMentionToken | undefined => {
  const ch = line[cursor];
  if (ch !== "@" && ch !== "#" && ch !== "[") {
    return undefined;
  }
  let unmatchedFallback: MatchedMentionToken | undefined;
  let fallback: MatchedMentionToken | undefined;
  for (const candidate of sortedMentions) {
    const matched =
      ch === "["
        ? matchBracketMentionToken(line, cursor, candidate)
        : matchSigilMentionToken(line, cursor, candidate);
    if (matched === null) {
      continue;
    }
    // Prefer an unmatched mention first so duplicate basenames (e.g. `src/a/index.ts`
    // and `src/b/index.ts`) bind in order rather than both collapsing onto the first entry.
    if (matchedIds.has(candidate.id)) {
      fallback ??= matched;
    } else if (
      candidate.kind === "image" ||
      candidate.kind === "attachment" ||
      hasSameLineRange(candidate.lineRange, matched.mention.lineRange)
    ) {
      return matched;
    } else {
      unmatchedFallback ??= matched;
    }
  }
  return unmatchedFallback ?? fallback;
};

const parseLineWithMentions = (
  line: string,
  sortedMentions: readonly ComposerMention[],
  matchedIds: Set<string>
): JSONContent[] => {
  if (line.length === 0) {
    return [];
  }
  if (sortedMentions.length === 0) {
    return [{ type: "text", text: line }];
  }

  const nodes: JSONContent[] = [];
  let cursor = 0;
  let buffer = "";

  while (cursor < line.length) {
    const matched = findMentionAtCursor(
      line,
      cursor,
      sortedMentions,
      matchedIds
    );
    if (matched === undefined) {
      buffer += line[cursor] ?? "";
      cursor += 1;
    } else {
      if (buffer.length > 0) {
        nodes.push({ type: "text", text: buffer });
        buffer = "";
      }
      nodes.push(makeMentionJsonNode(matched.mention));
      matchedIds.add(matched.mention.id);
      cursor += matched.length;
    }
  }

  if (buffer.length > 0) {
    nodes.push({ type: "text", text: buffer });
  }
  return nodes;
};

const paragraphNeedsLeadingSpace = (nodes: readonly JSONContent[]): boolean => {
  const lastNode = nodes.at(-1);
  if (lastNode === undefined) {
    return false;
  }
  if (lastNode.type === "composerMention") {
    return true;
  }
  if (lastNode.type === "text" && typeof lastNode.text === "string") {
    return lastNode.text.length > 0 && !/\s$/u.test(lastNode.text);
  }
  return false;
};

const needsLeadingSpaceAt = (doc: ProseMirrorNode, pos: number): boolean => {
  const clamped = Math.max(0, Math.min(doc.content.size, pos));
  const { nodeBefore } = doc.resolve(clamped);
  if (nodeBefore === null) {
    return false;
  }
  if (nodeBefore.type.name === "composerMention") {
    return true;
  }
  if (nodeBefore.isText) {
    const text = nodeBefore.text ?? "";
    return text.length > 0 && !/\s$/u.test(text);
  }
  return false;
};

const buildAttachmentNodes = (
  files: readonly ComposerFile[],
  options?: { readonly leadingSpace?: boolean }
): JSONContent[] => {
  if (files.length === 0) {
    return [];
  }
  const nodes: JSONContent[] = [];
  if (options?.leadingSpace === true) {
    nodes.push({ type: "text", text: " " });
  }
  for (const file of files) {
    nodes.push(makeMentionJsonNode(toAttachmentMention(file)), {
      type: "text",
      text: " ",
    });
  }
  return nodes;
};

/**
 * Builds a Tiptap JSON document from a message snapshot, reusing `doc` when valid
 * or hydrating inline `composerMention` atoms for matching `#label`/`@label` tokens,
 * unmatched mentions, and any attached `files` not already represented in the doc.
 */
export const buildDocFromMessage = ({
  text,
  mentions = [],
  files = [],
  doc,
}: {
  readonly text: string;
  readonly mentions?: readonly ComposerMention[] | undefined;
  readonly files?: readonly ComposerFile[] | undefined;
  readonly doc?: Record<string, unknown> | undefined;
}): JSONContent => {
  if (isValidProseMirrorDoc(doc)) {
    return doc;
  }

  const sortedMentions = [...mentions].toSorted(
    (a, b) => b.label.length - a.label.length
  );
  const matchedIds = new Set<string>();
  const lines = text.split("\n");
  const paragraphContents = lines.map((line) =>
    parseLineWithMentions(line, sortedMentions, matchedIds)
  );

  const presentIds = new Set<string>(matchedIds);
  const remaining = mentions.filter((item) => !matchedIds.has(item.id));
  if (remaining.length > 0) {
    const prefix: JSONContent[] = [];
    for (const mention of remaining) {
      prefix.push(makeMentionJsonNode(mention), { type: "text", text: " " });
      presentIds.add(mention.id);
    }
    const first = paragraphContents[0] ?? [];
    paragraphContents[0] = [...prefix, ...first];
  }

  const missingFiles = files.filter((file) => !presentIds.has(file.id));
  if (missingFiles.length > 0) {
    const lastIndex = Math.max(0, paragraphContents.length - 1);
    const last = paragraphContents[lastIndex] ?? [];
    const attachmentNodes = buildAttachmentNodes(missingFiles, {
      leadingSpace: paragraphNeedsLeadingSpace(last),
    });
    paragraphContents[lastIndex] = [...last, ...attachmentNodes];
  }

  return {
    type: "doc",
    content: paragraphContents.map((content) =>
      content.length > 0
        ? { type: "paragraph", content }
        : { type: "paragraph" }
    ),
  };
};

// Always emit explicit ProseMirror text/hardBreak nodes instead of raw strings so Tiptap
// never parses user-typed or pasted markup as HTML.
const plainTextToInlineNodes = (value: string): JSONContent[] => {
  const segments = value.split(/\r?\n/u);
  const nodes: JSONContent[] = [];
  for (const [index, segment] of segments.entries()) {
    if (index > 0) {
      nodes.push({ type: "hardBreak" });
    }
    if (segment.length > 0) {
      nodes.push({ type: "text", text: segment });
    }
  }
  return nodes;
};

const resolveEnterDeliveryMode = (
  context: ComposerContextValue,
  isMod: boolean
): ComposerDeliveryMode => {
  if (!context.busy) {
    return "send";
  }
  const steerSupported = context.capabilities.steer === true;
  if (isMod) {
    if (steerSupported) {
      return context.followUpMode === "queue" ? "steer" : "queue";
    }
    return "interrupt";
  }
  return steerSupported ? context.followUpMode : "queue";
};

const syncMentionsWithContext = (
  nextMentions: readonly ComposerMention[],
  context: ComposerContextValue
): void => {
  const currentIds = new Set(context.mentions.map((item) => item.id));
  const nextIds = new Set(nextMentions.map((item) => item.id));
  for (const mention of nextMentions) {
    if (!currentIds.has(mention.id)) {
      context.addMention(mention);
    }
  }
  for (const existing of context.mentions) {
    if (!nextIds.has(existing.id)) {
      context.removeMention(existing.id);
    }
  }
};

const handleEnterKey = (
  event: KeyboardEvent,
  context: ComposerContextValue,
  coarse: boolean
): boolean => {
  if (event.shiftKey || event.altKey) {
    return false;
  }
  const mod = isPlatformMod(event);
  const hasAnyMod = event.metaKey || event.ctrlKey;
  if (mod || (context.submitOn === "enter" && !coarse && !hasAnyMod)) {
    event.preventDefault();
    context.submit(resolveEnterDeliveryMode(context, mod));
    return true;
  }
  return false;
};

const handleArrowUpKey = ({
  view,
  event,
  context,
  editorRef,
  lastEmittedTextRef,
}: {
  readonly view: EditorView;
  readonly event: KeyboardEvent;
  readonly context: ComposerContextValue;
  readonly editorRef: RefObject<Editor | null>;
  readonly lastEmittedTextRef: RefObject<string>;
}): boolean => {
  const hasModifier =
    event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;
  const extracted = extractEditorMessage(view.state.doc);
  if (
    hasModifier ||
    extracted.text.length > 0 ||
    extracted.mentions.length > 0 ||
    context.onEditLast === undefined
  ) {
    return false;
  }
  const previous = context.onEditLast();
  if (typeof previous !== "string") {
    return false;
  }
  event.preventDefault();
  const editor = editorRef.current;
  if (editor !== null && !editor.isDestroyed) {
    setMutableRef(lastEmittedTextRef, previous);
    editor.commands.setContent(buildDocFromMessage({ text: previous }), {
      emitUpdate: false,
    });
    editor.commands.focus("end");
    triggerSnapshotByHintId.set(context.hintId, createTriggerSnapshot(editor));
  }
  context.setText(previous);
  context.notifyEditorChange();
  return true;
};

const handleEditorKeyDown = ({
  view,
  event,
  context,
  coarse,
  editorRef,
  lastEmittedTextRef,
}: {
  readonly view: EditorView;
  readonly event: KeyboardEvent;
  readonly context: ComposerContextValue;
  readonly coarse: boolean;
  readonly editorRef: RefObject<Editor | null>;
  readonly lastEmittedTextRef: RefObject<string>;
}): boolean => {
  if (view.composing || isImeComposing(event)) {
    return false;
  }
  if (context.menu !== null && context.menu.handleKey(event)) {
    return true;
  }
  if (event.key === "Enter") {
    return handleEnterKey(event, context, coarse);
  }
  if (event.key === "Escape" && context.busy && context.stop !== undefined) {
    event.preventDefault();
    context.stop();
    return true;
  }
  if (event.key === "ArrowUp") {
    return handleArrowUpKey({
      view,
      event,
      context,
      editorRef,
      lastEmittedTextRef,
    });
  }
  return false;
};

const handleEditorPaste = ({
  event,
  context,
  editorRef,
}: {
  readonly event: ClipboardEvent;
  readonly context: ComposerContextValue;
  readonly editorRef: RefObject<Editor | null>;
}): boolean => {
  const data = event.clipboardData;
  if (data === null) {
    return false;
  }
  const pastedFiles = [...data.files];
  const plain = data.getData("text/plain");

  if (pastedFiles.length > 0 && plain.length === 0) {
    event.preventDefault();
    context.addFiles(pastedFiles, { source: "pasted" });
    return true;
  }

  if (context.pasteLimit !== false && plain.length > context.pasteLimit) {
    event.preventDefault();
    if (pastedFiles.length > 0) {
      context.addFiles(pastedFiles, { source: "pasted" });
    }
    context.addFiles(
      [
        new File([plain], context.labels.pastedTextFileName, {
          type: "text/plain",
        }),
      ],
      { pasted: plain, source: "pasted" }
    );
    return true;
  }

  if (plain.length > 0) {
    event.preventDefault();
    const editor = editorRef.current;
    const accepted =
      pastedFiles.length > 0
        ? context.addFiles(pastedFiles, {
            source: "pasted",
            insertIntoEditor: false,
          })
        : [];
    if (editor !== null && !editor.isDestroyed) {
      const leadingSpace =
        accepted.length > 0 &&
        needsLeadingSpaceAt(editor.state.doc, editor.state.selection.from);
      const nodes = [
        ...buildAttachmentNodes(accepted, { leadingSpace }),
        ...plainTextToInlineNodes(plain),
      ];
      if (nodes.length > 0) {
        editor.chain().focus().insertContent(nodes).run();
      }
    }
    return true;
  }
  return false;
};

const createTriggerSnapshot = (
  editor: Editor
): ComposerTriggerSnapshot | null => {
  if (editor.isDestroyed) {
    return null;
  }
  const { $from, empty } = editor.state.selection;
  if (!empty) {
    return null;
  }
  // Encode inline atom leaves as single UTF-16 `\uFFFC` characters so trigger offsets
  // map 1-to-1 to ProseMirror positions (`blockStart + offset`).
  const textBeforeCaret = $from.parent.textBetween(
    0,
    $from.parentOffset,
    "\uFFFC",
    "\uFFFC"
  );
  const blockStart = $from.start();
  return {
    textBeforeCaret,
    caretOffset: textBeforeCaret.length,
    blockStart,
    getRectAtOffset: (offset) => {
      const view = getEditorView(editor);
      if (view === null) {
        return null;
      }
      try {
        const pos = Math.max(
          blockStart,
          Math.min(editor.state.doc.content.size, blockStart + offset)
        );
        const coords = view.coordsAtPos(pos);
        return toDomRect(
          coords.left,
          coords.top,
          Math.max(1, coords.right - coords.left),
          Math.max(16, coords.bottom - coords.top)
        );
      } catch {
        const box = view.dom.getBoundingClientRect();
        if (box.width === 0 && box.height === 0) {
          return null;
        }
        return toDomRect(box.left, box.top, 1, 20);
      }
    },
  };
};

const buildEditorHandle = ({
  editor,
  contextRef,
  lastEmittedTextRef,
}: {
  readonly editor: Editor;
  readonly contextRef: RefObject<ComposerContextValue>;
  readonly lastEmittedTextRef: RefObject<string>;
}): ComposerEditorHandle => ({
  focus: (position) => {
    if (editor.isDestroyed) {
      return;
    }
    if (position === undefined) {
      editor.commands.focus();
    } else {
      editor.commands.focus(position);
    }
  },
  isFocused: () => !editor.isDestroyed && editor.isFocused,
  insertText: (value, range) => {
    if (editor.isDestroyed) {
      return;
    }
    const nodes = plainTextToInlineNodes(value);
    if (nodes.length === 0) {
      return;
    }
    if (range === undefined) {
      editor.chain().focus().insertContent(nodes).run();
    } else {
      editor
        .chain()
        .focus()
        .insertContentAt({ from: range.from, to: range.to }, nodes)
        .run();
    }
  },
  insertMention: (mention, range) => {
    if (editor.isDestroyed) {
      return;
    }
    contextRef.current.addMention(mention);
    const nodes: JSONContent[] = [
      makeMentionJsonNode(mention),
      { type: "text", text: " " },
    ];
    if (range === undefined) {
      editor.chain().focus().insertContent(nodes).run();
    } else {
      editor
        .chain()
        .focus()
        .insertContentAt({ from: range.from, to: range.to }, nodes)
        .run();
    }
  },
  insertAttachments: (files) => {
    if (editor.isDestroyed || files.length === 0) {
      return;
    }
    const focused = editor.isFocused;
    const insertPos = focused
      ? editor.state.selection.from
      : Math.max(0, editor.state.doc.content.size - 1);
    const leadingSpace = needsLeadingSpaceAt(editor.state.doc, insertPos);
    const nodes = buildAttachmentNodes(files, { leadingSpace });
    if (nodes.length === 0) {
      return;
    }
    if (focused) {
      editor.chain().focus().insertContent(nodes).run();
    } else {
      editor.chain().focus("end").insertContent(nodes).run();
    }
  },
  removeMentionById: (id) => {
    const view = getEditorView(editor);
    if (view === null || id.length === 0) {
      return;
    }
    const ranges: { readonly from: number; readonly to: number }[] = [];
    view.state.doc.descendants((node, pos) => {
      if (
        node.type.name === "composerMention" &&
        readStringAttr(node.attrs, "id") === id
      ) {
        ranges.push({ from: pos, to: pos + node.nodeSize });
      }
      return true;
    });
    if (ranges.length === 0) {
      return;
    }
    const { tr } = view.state;
    for (let index = ranges.length - 1; index >= 0; index -= 1) {
      const range = ranges[index];
      if (range !== undefined) {
        tr.delete(range.from, range.to);
      }
    }
    view.dispatch(tr);
  },
  replaceMentionWithText: (id, value) => {
    if (editor.isDestroyed || id.length === 0) {
      return;
    }
    let targetRange: { readonly from: number; readonly to: number } | null =
      null;
    editor.state.doc.descendants((node, pos) => {
      if (
        targetRange === null &&
        node.type.name === "composerMention" &&
        readStringAttr(node.attrs, "id") === id
      ) {
        targetRange = { from: pos, to: pos + node.nodeSize };
        return false;
      }
      return targetRange === null;
    });
    if (targetRange === null) {
      return;
    }
    const nodes = plainTextToInlineNodes(value);
    editor.chain().focus().insertContentAt(targetRange, nodes).run();
  },
  setContentFromMessage: ({ text, mentions, files, doc }) => {
    if (editor.isDestroyed) {
      return;
    }
    const nextDoc = buildDocFromMessage({ text, mentions, files, doc });
    setMutableRef(lastEmittedTextRef, text);
    editor.commands.setContent(nextDoc, { emitUpdate: false });
    const view = getEditorView(editor);
    if (view !== null) {
      // Start a clean undo boundary for restored or edited-from-queue drafts.
      view.updateState(
        EditorState.create({
          doc: view.state.doc,
          schema: view.state.schema,
          plugins: view.state.plugins,
        })
      );
    }
    const extracted = extractEditorMessage(editor.state.doc);
    setMutableRef(lastEmittedTextRef, extracted.text);
    triggerSnapshotByHintId.set(
      contextRef.current.hintId,
      createTriggerSnapshot(editor)
    );
    contextRef.current.notifyEditorChange();
  },
  clear: () => {
    if (editor.isDestroyed) {
      return;
    }
    setMutableRef(lastEmittedTextRef, "");
    const view = getEditorView(editor);
    const emptyDoc = view?.state.schema.topNodeType.createAndFill() ?? null;
    if (view !== null && emptyDoc !== null) {
      // Reset EditorState with fresh plugins so post-submit Mod+Z cannot resurrect
      // already-sent attachment pills after submit() disposes the soft-delete pool.
      view.updateState(
        EditorState.create({
          doc: emptyDoc,
          schema: view.state.schema,
          plugins: view.state.plugins,
        })
      );
    } else {
      editor.commands.clearContent(false);
    }
    triggerSnapshotByHintId.set(
      contextRef.current.hintId,
      createTriggerSnapshot(editor)
    );
    contextRef.current.notifyEditorChange();
  },
  getDocSnapshot: () =>
    editor.isDestroyed
      ? undefined
      : (editor.getJSON() as Record<string, unknown>),
  getTriggerSnapshot: () => createTriggerSnapshot(editor),
  getLiveAttachmentIds: () =>
    editor.isDestroyed
      ? new Set<string>()
      : collectLiveAttachmentIds(editor.state.doc),
  extractContentBlocks: (options) =>
    editor.isDestroyed
      ? []
      : extractContentBlocksFromDoc(editor.state.doc, options),
});

const useAutoLayoutMorph = ({
  wrapperRef,
  context,
}: {
  readonly wrapperRef: RefObject<HTMLDivElement | null>;
  readonly context: ComposerContextValue;
}): void => {
  const { text, files, mentions, tools, expanded, setExpanded, layout } =
    context;
  const empty =
    text.length === 0 &&
    files.length === 0 &&
    mentions.length === 0 &&
    tools === 0;
  const forced =
    text.includes("\n") || files.length > 0 || mentions.length > 0 || tools > 0;

  useLayoutEffect(() => {
    const container = wrapperRef.current;
    if (container === null || layout !== "auto") {
      return noop;
    }
    if (empty) {
      if (expanded) {
        setExpanded(false);
      }
      return noop;
    }
    if (expanded) {
      return noop;
    }
    const check = () => {
      const style = getComputedStyle(container);
      const parsedLine = parsePx(style.lineHeight);
      const line = Number.isFinite(parsedLine) ? parsedLine : 24;
      const paddingTop = parsePx(style.paddingTop);
      const paddingBottom = parsePx(style.paddingBottom);
      const padding =
        (Number.isFinite(paddingTop) ? paddingTop : 0) +
        (Number.isFinite(paddingBottom) ? paddingBottom : 0);
      if (forced || container.scrollHeight - padding > line * 1.5) {
        setExpanded(true);
      }
    };
    check();
    if (typeof ResizeObserver === "undefined") {
      return noop;
    }
    const observer = new ResizeObserver(check);
    observer.observe(container);
    return () => {
      observer.disconnect();
    };
  }, [wrapperRef, empty, forced, expanded, setExpanded, layout]);
};

export interface ComposerEditorProps {
  readonly className?: string;
  readonly autoFocus?: boolean;
  readonly placeholder?: string;
  readonly "aria-label"?: string;
  readonly onFocus?: () => void;
  readonly onBlur?: () => void;
}

/**
 * Tiptap/ProseMirror rich prompt editor supporting inline atomic `@mention` chips,
 * plain-text paste hygiene, IME-safe keyboard submission, and caret trigger snapshots.
 */
export const ComposerEditor = ({
  className,
  autoFocus,
  placeholder,
  "aria-label": ariaLabel,
  onFocus,
  onBlur,
}: ComposerEditorProps) => {
  const context = useComposer("ComposerEditor");
  const { textareaRef, editorRef, hintId } = context;
  const coarse = useCoarsePointer();
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const contextRef = useRef(context);
  const coarseRef = useRef(coarse);
  const callbacksRef = useRef({ onFocus, onBlur });
  const editorInstanceRef = useRef<Editor | null>(null);
  const lastEmittedTextRef = useRef(context.text);
  const resolvedPlaceholder = placeholder ?? context.labels.placeholder;

  useLayoutEffect(() => {
    contextRef.current = context;
    coarseRef.current = coarse;
    callbacksRef.current = { onFocus, onBlur };
  }, [context, coarse, onFocus, onBlur]);

  const extensions = useMemo(
    () => [
      Document,
      Paragraph,
      Text,
      HardBreak,
      UndoRedo,
      ComposerMentionNode,
      Placeholder.configure({
        placeholder: ({ editor: activeEditor }) =>
          placeholderByEditor.get(activeEditor) ?? "",
      }),
    ],
    []
  );

  const editor = useEditor({
    immediatelyRender: true,
    editable: !context.disabled,
    content: buildDocFromMessage({
      text: context.text,
      mentions: context.mentions,
      files: context.files,
    }),
    extensions,
    editorProps: {
      attributes: {
        "data-slot": "composer-textarea",
        "data-focus-tier": "ambient",
        role: "textbox",
        "aria-multiline": "true",
        "aria-autocomplete": "list",
        dir: "auto",
        spellcheck: "true",
        class: "min-h-full text-sm leading-6 outline-none",
      },
      handleDOMEvents: {
        // Guard WebKit/WKWebView post-compositionend Enter (`keyCode === 229` / `"Process"` with
        // `view.composing === false`) before ProseMirror's base keymap splits the paragraph.
        keydown: (view, event) => !view.composing && isImeComposing(event),
      },
      handleKeyDown: (view, event) =>
        handleEditorKeyDown({
          view,
          event,
          context: contextRef.current,
          coarse: coarseRef.current,
          editorRef: editorInstanceRef,
          lastEmittedTextRef,
        }),
      handlePaste: (_view, event) =>
        handleEditorPaste({
          event,
          context: contextRef.current,
          editorRef: editorInstanceRef,
        }),
    },
    onCreate: ({ editor: activeEditor }) => {
      placeholderByEditor.set(activeEditor, resolvedPlaceholder);
      triggerSnapshotByHintId.set(
        contextRef.current.hintId,
        createTriggerSnapshot(activeEditor)
      );
    },
    onUpdate: ({ editor: activeEditor }) => {
      const ctx = contextRef.current;
      const extracted = extractEditorMessage(activeEditor.state.doc);
      const liveAttachmentIds = collectLiveAttachmentIds(
        activeEditor.state.doc
      );
      lastEmittedTextRef.current = extracted.text;
      if (extracted.text !== ctx.text) {
        ctx.setText(extracted.text);
      }
      syncMentionsWithContext(extracted.mentions, ctx);
      ctx.syncLiveFileIds(liveAttachmentIds);
      const snapshot = createTriggerSnapshot(activeEditor);
      triggerSnapshotByHintId.set(ctx.hintId, snapshot);
      if (snapshot !== null) {
        ctx.setCaret(snapshot.caretOffset);
      }
      ctx.notifyEditorChange();
    },
    onSelectionUpdate: ({ editor: activeEditor }) => {
      const ctx = contextRef.current;
      const snapshot = createTriggerSnapshot(activeEditor);
      triggerSnapshotByHintId.set(ctx.hintId, snapshot);
      if (snapshot !== null) {
        ctx.setCaret(snapshot.caretOffset);
      }
      ctx.notifyEditorChange();
    },
    onFocus: ({ editor: activeEditor }) => {
      const ctx = contextRef.current;
      ctx.setFocused(true);
      const snapshot = createTriggerSnapshot(activeEditor);
      triggerSnapshotByHintId.set(ctx.hintId, snapshot);
      if (snapshot !== null) {
        ctx.setCaret(snapshot.caretOffset);
      }
      ctx.notifyEditorChange();
      callbacksRef.current.onFocus?.();
    },
    onBlur: () => {
      const ctx = contextRef.current;
      triggerSnapshotByHintId.set(ctx.hintId, null);
      ctx.setFocused(false);
      callbacksRef.current.onBlur?.();
    },
  });

  // Expose ProseMirror DOM & imperative handle on shared composer refs.
  useLayoutEffect(() => {
    editorInstanceRef.current = editor;
    const view = getEditorView(editor);
    setMutableRef(textareaRef, view?.dom ?? null);
    setMutableRef(
      editorRef,
      editor === null
        ? null
        : buildEditorHandle({ editor, contextRef, lastEmittedTextRef })
    );
    return () => {
      editorInstanceRef.current = null;
      setMutableRef(textareaRef, null);
      setMutableRef(editorRef, null);
      triggerSnapshotByHintId.delete(hintId);
    };
  }, [editor, textareaRef, editorRef, hintId]);

  // Keep dynamic placeholder text reactive when mode changes without recreating the editor.
  useEffect(() => {
    if (editor === null || editor.isDestroyed) {
      return;
    }
    placeholderByEditor.set(editor, resolvedPlaceholder);
    const view = getEditorView(editor);
    if (view !== null) {
      view.dispatch(
        view.state.tr.setMeta("composerPlaceholder", resolvedPlaceholder)
      );
    }
  }, [editor, resolvedPlaceholder]);

  // Keep dynamic editable state synced with context.disabled.
  useEffect(() => {
    if (editor !== null && !editor.isDestroyed) {
      editor.setEditable(!context.disabled);
    }
  }, [editor, context.disabled]);

  // Sync controlled/external `value` mutations without resetting caret during normal typing.
  useEffect(() => {
    if (editor === null || editor.isDestroyed) {
      return;
    }
    if (context.text === lastEmittedTextRef.current) {
      return;
    }
    lastEmittedTextRef.current = context.text;
    const nextDoc = buildDocFromMessage({
      text: context.text,
      mentions: context.mentions,
      files: contextRef.current.files,
    });
    editor.commands.setContent(nextDoc, { emitUpdate: false });
    triggerSnapshotByHintId.set(
      contextRef.current.hintId,
      createTriggerSnapshot(editor)
    );
    contextRef.current.notifyEditorChange();
  }, [editor, context.text, context.mentions]);

  // Keep dynamic ARIA attributes synced directly onto the ProseMirror root element.
  const effectiveAriaLabel = ariaLabel ?? context.labels.messageAriaLabel;
  const isOverMaxLength =
    context.maxLength !== undefined && context.text.length > context.maxLength;
  const enterKeyHint =
    coarse || context.submitOn !== "enter" ? "enter" : "send";

  useLayoutEffect(() => {
    const view = getEditorView(editor);
    if (view === null) {
      return;
    }
    const root = view.dom;
    root.setAttribute("aria-label", effectiveAriaLabel);
    root.setAttribute("aria-describedby", hintId);
    root.setAttribute("enterkeyhint", enterKeyHint);
    if (isOverMaxLength) {
      root.setAttribute("aria-invalid", "true");
    } else {
      root.removeAttribute("aria-invalid");
    }
    if (context.disabled) {
      root.setAttribute("aria-disabled", "true");
    } else {
      root.removeAttribute("aria-disabled");
    }
    if (context.menu?.listId === undefined) {
      root.removeAttribute("aria-controls");
    } else {
      root.setAttribute("aria-controls", context.menu.listId);
    }
    if (context.menu?.activeId === undefined) {
      root.removeAttribute("aria-activedescendant");
    } else {
      root.setAttribute("aria-activedescendant", context.menu.activeId);
    }
  }, [
    editor,
    effectiveAriaLabel,
    hintId,
    context.disabled,
    context.menu?.listId,
    context.menu?.activeId,
    isOverMaxLength,
    enterKeyHint,
  ]);

  useEffect(() => {
    if (
      autoFocus === true &&
      !readCoarse() &&
      editor !== null &&
      !editor.isDestroyed
    ) {
      editor.commands.focus("end");
    }
  }, [autoFocus, editor]);

  useAutoLayoutMorph({ wrapperRef, context });

  return (
    <div
      className={cn(
        "text-foreground order-2 max-h-52 min-h-8 min-w-0 flex-1 basis-0 cursor-text overflow-y-auto px-2.5 pt-1.5 pb-1 text-sm leading-6 outline-none group-data-dictating/composer:invisible group-data-[layout=expanded]/composer:order-1 group-data-[layout=expanded]/composer:min-h-14 group-data-[layout=expanded]/composer:basis-full data-disabled:cursor-not-allowed",
        className
      )}
      data-disabled={context.disabled ? "" : undefined}
      data-focus-tier="ambient"
      data-slot="composer-editor"
      ref={wrapperRef}
    >
      <EditorContent className="min-h-full" editor={editor} />
    </div>
  );
};
