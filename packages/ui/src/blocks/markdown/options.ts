import type {
  AnimateOptions,
  ControlsConfig,
  MermaidOptions,
  StreamdownProps,
} from "streamdown";

import type {
  CodeThemeId,
  ShikiBundledThemeName,
} from "../../theme/code-themes";
import {
  DEFAULT_CODE_THEME_ID,
  resolveShikiThemePair,
} from "../../theme/code-themes";
import { parseControlledFileLink } from "./file-link";
import type { MarkdownRenderMode } from "./security";
import { MALTOR_FILE_LINK_ATTR, MALTOR_FILE_LINK_TAG } from "./security";

/** Streaming word-reveal animation style exposed as a Settings-ready pure prop. */
export type MarkdownAnimationStyle = "fade" | "blur" | "none";

/** Streaming tail caret style exposed as a Settings-ready pure prop. */
export type MarkdownCaretStyle = "none" | "circle" | "block";

const FADE_ANIMATE_OPTION: AnimateOptions = {
  animation: "fadeIn",
  duration: 150,
  sep: "word",
};

const BLUR_ANIMATE_OPTION: AnimateOptions = {
  animation: "blurIn",
  duration: 180,
  sep: "word",
};

/**
 * Resolves Streamdown's `animated` option.
 * Kept active and referentially stable across `isAnimating: true -> false` in `"streaming"`
 * mode so Streamdown's native animation drain (`Promise.allSettled(p.finished)`) can finish
 * active `sd-*` transitions without wiping memoized blocks or snapping text abruptly.
 */
export const buildMarkdownAnimatedOption = (
  animated: MarkdownAnimationStyle = "fade",
  mode: MarkdownRenderMode = "streaming"
): AnimateOptions | false => {
  if (mode !== "streaming" || animated === "none") {
    return false;
  }
  return animated === "blur" ? BLUR_ANIMATE_OPTION : FADE_ANIMATE_OPTION;
};

/** Resolves Streamdown's `caret` option; disabled outside active streaming turns. */
export const buildMarkdownCaretOption = (
  caret: MarkdownCaretStyle = "none",
  mode: MarkdownRenderMode = "streaming",
  isAnimating = false
): "circle" | "block" | undefined => {
  if (mode !== "streaming" || !isAnimating || caret === "none") {
    return undefined;
  }
  return caret;
};

/** Keeps clean code copy while disabling non-Base-UI table/mermaid/image dropdowns and overlays. */
export const DEFAULT_MARKDOWN_CONTROLS: ControlsConfig = {
  code: { copy: true, download: false },
  table: false,
  mermaid: false,
  image: false,
};

/** Maps a curated `CodeThemeId` to Streamdown's `[light, dark]` Shiki built-in theme tuple. */
export const buildMarkdownCodeThemePair = (
  codeThemeId: CodeThemeId = DEFAULT_CODE_THEME_ID
): [ShikiBundledThemeName, ShikiBundledThemeName] => {
  const pair = resolveShikiThemePair(codeThemeId);
  return [pair.light, pair.dark];
};

/** Resolves strict Mermaid rendering options synced to the active light/dark appearance. */
export const buildMarkdownMermaidOptions = (
  appearance: "light" | "dark"
): MermaidOptions => ({
  config: {
    theme: appearance === "dark" ? "dark" : "default",
    securityLevel: "strict",
  },
});

export type MarkdownRemarkPluginList = NonNullable<
  StreamdownProps["remarkPlugins"]
>;
export type MarkdownRemarkPlugin = MarkdownRemarkPluginList[number];
type RemarkPluginsMap = Readonly<Record<string, MarkdownRemarkPlugin>>;

interface MdastPositionOffset {
  readonly offset?: number | undefined;
}

interface MdastPosition {
  readonly start?: MdastPositionOffset | undefined;
  readonly end?: MdastPositionOffset | undefined;
}

interface MdastNode {
  type: string;
  lang?: string | null | undefined;
  url?: string | undefined;
  value?: string | undefined;
  data?: Record<string, unknown> | undefined;
  position?: MdastPosition | undefined;
  children?: MdastNode[] | undefined;
}

const OPENING_FENCE_PATTERN = /^(?<fence>`{3,}|~{3,})/u;
const BACKTICK_CLOSING_FENCE_PATTERN = /^[ \t>]*(?<fence>`{3,})[ \t]*$/u;
const TILDE_CLOSING_FENCE_PATTERN = /^[ \t>]*(?<fence>~{3,})[ \t]*$/u;
const LINE_SPLIT_PATTERN = /\r\n|\r|\n/u;
const NORMALIZED_BLANK_LINE_PATTERN = /\n[ \t]*\n/u;
const TRAILING_BLANK_LINE_PATTERN = /\n[ \t]*\n$/u;

/** Internal metastring marker stamped by the MDAST Mermaid gate once CommonMark confirms fence closure. */
export const MERMAID_CLOSED_META_MARKER = "maltor-mermaid-closed";

// Upstream `remend` misclassifies a literal tab immediately between a blockquote/list marker
// and a fence token (`>\t``` ` or `-\t``` `) as an unclosed inline code span and injects
// synthetic closing tokens. Normal fences (` ``` `, `> ``` `, `- ``` `) are unaffected.
const REMEND_TAB_CONTAINER_FENCE_PATTERN =
  /(?:^|\n)[ \t]*(?:>[ \t]*|[-+*][ \t]+|\d{1,9}[.)][ \t]+)*(?:[-+*>]|\d{1,9}[.)])\t+(?:`{3,}|~{3,})/u;

/**
 * Keeps `parseIncompleteMarkdown` permanently enabled (`true`) across normal `"streaming"`
 * turns — including top-level and space-indented code/Mermaid fences — so Streamdown's
 * incremental `remend` prefix cache never thrashes and incomplete `[label](file:///...` links
 * never dump raw URLs before collapsing into badges. Only disables `remend` on its known
 * tab-after-quote/list container fence trap or in `"static"` mode.
 */
export const shouldParseIncompleteMarkdown = (
  content: string,
  mode: MarkdownRenderMode
): boolean => {
  if (mode !== "streaming") {
    return false;
  }
  return !REMEND_TAB_CONTAINER_FENCE_PATTERN.test(content);
};

const isMdastNode = (value: unknown): value is MdastNode =>
  typeof value === "object" &&
  value !== null &&
  "type" in value &&
  typeof value.type === "string";

const extractFileText = (file: unknown): string => {
  if (typeof file === "object" && file !== null && "value" in file) {
    const { value } = file;
    if (typeof value === "string") {
      return value;
    }
    if (value instanceof Uint8Array) {
      return new TextDecoder().decode(value);
    }
  }
  return "";
};

const walkMdast = (
  node: MdastNode,
  isRightmost: boolean,
  inContainer: boolean,
  visit: (
    current: MdastNode,
    currentIsRightmost: boolean,
    currentInContainer: boolean
  ) => void
): void => {
  visit(node, isRightmost, inContainer);
  if (!Array.isArray(node.children)) {
    return;
  }
  const childInContainer =
    inContainer || node.type === "blockquote" || node.type === "listItem";
  const lastIndex = node.children.length - 1;
  for (let index = 0; index <= lastIndex; index += 1) {
    const child = node.children[index];
    if (isMdastNode(child)) {
      walkMdast(
        child,
        isRightmost && index === lastIndex,
        childInContainer,
        visit
      );
    }
  }
};

const hasExplicitClosingFence = (raw: string, value: string): boolean => {
  const rawLines = raw.split(LINE_SPLIT_PATTERN);
  if (rawLines.length < 2) {
    return false;
  }

  const openingFence = OPENING_FENCE_PATTERN.exec(rawLines[0] ?? "")?.groups
    ?.fence;
  if (openingFence === undefined) {
    return false;
  }

  // Micromark omits a real closing fence from `node.value` while keeping invalid
  // fake closers (e.g. 4-space indented, shorter, wrong char, or trailing text) inside it.
  const valueLineCount =
    value.length === 0 ? 0 : value.split(LINE_SPLIT_PATTERN).length;
  if (rawLines.length < valueLineCount + 2) {
    return false;
  }

  const lastRawLine = rawLines.at(-1) ?? "";
  const closingPattern = openingFence.startsWith("~")
    ? TILDE_CLOSING_FENCE_PATTERN
    : BACKTICK_CLOSING_FENCE_PATTERN;
  const closingFence = closingPattern.exec(lastRawLine)?.groups?.fence;
  return (
    closingFence !== undefined && closingFence.length >= openingFence.length
  );
};

const isClosedMermaidNode = (
  node: MdastNode,
  isRightmost: boolean,
  inContainer: boolean,
  blockText: string
): boolean => {
  // Any following sibling along the MDAST ancestor chain proves CommonMark exited
  // the fence's enclosing container (e.g. a subsequent list item, blockquote, or paragraph).
  if (!isRightmost) {
    return true;
  }

  const start = node.position?.start?.offset;
  const end = node.position?.end?.offset;
  if (start === undefined || end === undefined) {
    return false;
  }

  const raw = blockText.slice(start, end);
  if (hasExplicitClosingFence(raw, node.value ?? "")) {
    return true;
  }

  // Normalize CRLF/CR before checking for a blank line so a single `\r\n`
  // cannot match as two line breaks via regex backtracking.
  const normalizedTail = blockText.slice(end).replaceAll(/\r\n?/gu, "\n");
  if (NORMALIZED_BLANK_LINE_PATTERN.test(normalizedTail)) {
    return true;
  }

  // In list items, remark-parse includes the trailing blank line inside `node.position.end`,
  // leaving `blockText.slice(end)` empty even when Streamdown split the block on `\n\n`.
  if (inContainer) {
    const normalizedBlock = blockText.replaceAll(/\r\n?/gu, "\n");
    return TRAILING_BLANK_LINE_PATTERN.test(normalizedBlock);
  }

  return false;
};

const isPlainRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const stampClosedMermaidMeta = (node: MdastNode): void => {
  const existingData = node.data ?? {};
  const existingProps = isPlainRecord(existingData.hProperties)
    ? existingData.hProperties
    : {};
  const prevMeta =
    typeof existingProps.metastring === "string"
      ? existingProps.metastring
      : "";
  let nextMeta = MERMAID_CLOSED_META_MARKER;
  if (prevMeta.includes(MERMAID_CLOSED_META_MARKER)) {
    nextMeta = prevMeta;
  } else if (prevMeta.length > 0) {
    nextMeta = `${prevMeta} ${MERMAID_CLOSED_META_MARKER}`;
  }
  node.data = {
    ...existingData,
    hProperties: {
      ...existingProps,
      metastring: nextMeta,
    },
  };
};

const mermaidFenceGateRemarkPlugin: MarkdownRemarkPlugin =
  () =>
  (tree: unknown, file: unknown): void => {
    if (!isMdastNode(tree)) {
      return;
    }

    const blockText = extractFileText(file);

    walkMdast(tree, true, false, (node, isRightmost, inContainer) => {
      if (
        node.type !== "code" ||
        typeof node.lang !== "string" ||
        node.lang.toLowerCase() !== "mermaid"
      ) {
        return;
      }

      if (isClosedMermaidNode(node, isRightmost, inContainer, blockText)) {
        stampClosedMermaidMeta(node);
      } else {
        node.lang = "text";
      }
    });
  };

/**
 * Returns a single, module-stable plain-function remark plugin (never swapped per block,
 * preserving Streamdown's unified processor cache and `Block` memoization) that downgrades
 * unclosed CommonMark Mermaid fences to `lang = "text"` before `remark-rehype`.
 */
export const createMermaidFenceGatePlugin = (): MarkdownRemarkPlugin =>
  mermaidFenceGateRemarkPlugin;

const fileLinkRemarkPlugin: MarkdownRemarkPlugin =
  () =>
  (tree: unknown): void => {
    if (!isMdastNode(tree)) {
      return;
    }
    walkMdast(tree, true, false, (node) => {
      if (node.type !== "link" || typeof node.url !== "string") {
        return;
      }
      const target = parseControlledFileLink(node.url);
      if (target === null) {
        return;
      }
      node.data = {
        ...node.data,
        hName: MALTOR_FILE_LINK_TAG,
        hProperties: {
          [MALTOR_FILE_LINK_ATTR]: target.rawHref,
        },
      };
    });
  };

/**
 * Returns a stable, plain-function remark plugin (no `[plugin, options]` tuple, preserving
 * Streamdown's unified processor cache) that rewrites validated local `file://` MDAST link nodes
 * into `maltor-file-link` custom HAST elements carrying a single inert `dataFileHref` property.
 * Invalid `file://` URLs remain untouched so `rehype-harden` blocks them by default.
 */
export const createFileLinkRemarkPlugin = (): MarkdownRemarkPlugin =>
  fileLinkRemarkPlugin;

/** Preserves Streamdown's default remark plugins (`gfm`, `codeMeta`), appends the Mermaid fence gate, and adds optional plugins. */
export const buildMarkdownRemarkPlugins = (
  defaultPlugins: RemarkPluginsMap,
  gatePlugin: MarkdownRemarkPlugin,
  extraPlugins: readonly MarkdownRemarkPlugin[] = []
): MarkdownRemarkPluginList => [
  ...Object.values(defaultPlugins),
  gatePlugin,
  ...extraPlugins,
];
