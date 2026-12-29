"use client";

import { FileIcon } from "@maltor/ui/components/file-icon";
import {
  IconAlertCircle,
  IconCode,
  IconFileText,
  IconMessageCircle,
  IconPhoto,
  IconSparkles,
  IconX,
} from "@tabler/icons-react";
import { mergeAttributes, Node } from "@tiptap/core";
import type { NodeViewProps } from "@tiptap/react";
import { NodeViewWrapper, ReactNodeViewRenderer } from "@tiptap/react";
import { cn } from "cn";
import type { RefObject } from "react";
import { useCallback, useContext, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import {
  formatMentionText,
  normalizeMentionKind,
  readLineRangeFromAttrs,
  readNullableStringAttr,
  readStringAttr,
} from "./doc-codec";
import { formatBytes } from "./text";
import type {
  ComposerContextValue,
  ComposerFile,
  ComposerMentionKind,
} from "./use-composer-files";
import {
  ComposerContext,
  formatLineRange,
  isAttachmentMentionKind,
  parseComposerUploadResult,
  resolveComposerFileDisplayName,
} from "./use-composer-files";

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
      <IconAlertCircle
        aria-hidden="true"
        className="text-destructive size-3.5 shrink-0"
        stroke={1.9}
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
      <IconPhoto
        aria-hidden="true"
        className="text-muted-foreground size-3.5 shrink-0"
        stroke={1.8}
      />
    );
  }
  if (kind === "attachment") {
    if (liveFile?.pasted !== undefined) {
      return (
        <IconFileText
          aria-hidden="true"
          className="text-muted-foreground size-3.5 shrink-0"
          stroke={1.8}
        />
      );
    }
    return <FileIcon className="size-3.5 shrink-0" path={label} />;
  }
  if (kind === "agent") {
    return (
      <IconSparkles
        aria-hidden="true"
        className="text-primary size-3.5 shrink-0"
        stroke={1.8}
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
      <IconCode
        aria-hidden="true"
        className="text-primary size-3.5 shrink-0"
        stroke={1.8}
      />
    );
  }
  if (kind === "thread") {
    return (
      <IconMessageCircle
        aria-hidden="true"
        className="text-muted-foreground size-3.5 shrink-0"
        stroke={1.8}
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
            <IconX aria-hidden="true" className="size-3" stroke={2.2} />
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

export const ComposerMentionNode = Node.create({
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
