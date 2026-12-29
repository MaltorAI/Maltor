import type { JSONContent } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";

import type {
  ComposerContentBlock,
  ComposerFile,
  ComposerLineRange,
  ComposerMention,
  ComposerMentionKind,
} from "./use-composer-files";
import {
  formatLineRange,
  isAttachmentMentionKind,
  parseComposerUploadResult,
  resolveComposerFileDisplayName,
} from "./use-composer-files";

export const normalizeMentionKind = (value: unknown): ComposerMentionKind => {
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

export const readStringAttr = (
  attrs: Record<string, unknown>,
  key: string
): string => {
  const value = attrs[key];
  return typeof value === "string" ? value : "";
};

export const readNullableStringAttr = (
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

export const readLineRangeFromAttrs = (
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

export const formatMentionText = ({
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

export const collectLiveAttachmentIds = (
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

export const makeMentionJsonNode = (mention: ComposerMention): JSONContent => ({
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

export const needsLeadingSpaceAt = (
  doc: ProseMirrorNode,
  pos: number
): boolean => {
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

export const buildAttachmentNodes = (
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
export const plainTextToInlineNodes = (value: string): JSONContent[] => {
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
