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

/** Resolves Streamdown's `animated` option; disabled outside active streaming turns. */
export const buildMarkdownAnimatedOption = (
  animated: MarkdownAnimationStyle = "fade",
  mode: MarkdownRenderMode = "streaming",
  isAnimating = false
): AnimateOptions | false => {
  if (mode !== "streaming" || !isAnimating || animated === "none") {
    return false;
  }
  if (animated === "blur") {
    return { animation: "blurIn", duration: 180, sep: "word" };
  }
  return { animation: "fadeIn", duration: 150, sep: "word" };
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

/** Per-render context read by the remark MDAST Mermaid fence gate plugin. */
export interface MermaidFenceGateContext {
  readonly onClosedMermaid: () => void;
}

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

const FENCE_TOKEN_PATTERN = /```|~~~/u;
const OPENING_FENCE_PATTERN = /^(?<fence>`{3,}|~{3,})/u;
const BACKTICK_CLOSING_FENCE_PATTERN = /^[ \t>]*(?<fence>`{3,})[ \t]*$/u;
const TILDE_CLOSING_FENCE_PATTERN = /^[ \t>]*(?<fence>~{3,})[ \t]*$/u;
const LINE_SPLIT_PATTERN = /\r\n|\r|\n/u;
const NORMALIZED_BLANK_LINE_PATTERN = /\n[ \t]*\n/u;

/**
 * Disables upstream `remend` preprocessing whenever the trailing streaming block
 * contains a code fence token (` ``` ` or `~~~`). Upstream `remend` misparses
 * tab-indented and nested quote/list fences—injecting synthetic closers or link
 * completions into open fence bodies and collapsing open/closed quote-tab fences
 * to identical memoized strings—while separate trailing top-level prose blocks
 * after closed fences keep full streaming completions.
 */
export const shouldParseIncompleteMarkdown = (
  content: string,
  mode: MarkdownRenderMode,
  parseBlocksFn: (markdown: string) => string[]
): boolean => {
  if (mode !== "streaming") {
    return false;
  }
  if (!FENCE_TOKEN_PATTERN.test(content)) {
    return true;
  }
  const blocks = parseBlocksFn(content);
  return !FENCE_TOKEN_PATTERN.test(blocks.at(-1) ?? "");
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
  visit: (current: MdastNode, currentIsRightmost: boolean) => void
): void => {
  visit(node, isRightmost);
  if (!Array.isArray(node.children)) {
    return;
  }
  const lastIndex = node.children.length - 1;
  for (let index = 0; index <= lastIndex; index += 1) {
    const child = node.children[index];
    if (isMdastNode(child)) {
      walkMdast(child, isRightmost && index === lastIndex, visit);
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

const isClosedMermaidInLastBlock = (
  node: MdastNode,
  isRightmost: boolean,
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
  return NORMALIZED_BLANK_LINE_PATTERN.test(normalizedTail);
};

/**
 * Builds a stable, plain-function remark plugin (not a `[plugin, options]` tuple,
 * preserving Streamdown's unified processor cache and `Block` memoization) that gates
 * Mermaid rendering on CommonMark-closed fences parsed by `remark-parse`.
 * Unclosed fences are downgraded to `lang = "text"` in MDAST before `remark-rehype`.
 */
export const createMermaidFenceGatePlugin = (
  getContext: () => MermaidFenceGateContext,
  isLastBlock: boolean
): MarkdownRemarkPlugin => {
  const mermaidFenceGatePlugin =
    () =>
    (tree: unknown, file: unknown): void => {
      if (!isMdastNode(tree)) {
        return;
      }

      const ctx = getContext();
      const blockText = isLastBlock ? extractFileText(file) : "";

      walkMdast(tree, true, (node, isRightmost) => {
        if (
          node.type !== "code" ||
          typeof node.lang !== "string" ||
          node.lang.toLowerCase() !== "mermaid"
        ) {
          return;
        }

        if (
          !isLastBlock ||
          isClosedMermaidInLastBlock(node, isRightmost, blockText)
        ) {
          ctx.onClosedMermaid();
          return;
        }

        node.lang = "text";
      });
    };

  return mermaidFenceGatePlugin;
};

const fileLinkRemarkPlugin: MarkdownRemarkPlugin =
  () =>
  (tree: unknown): void => {
    if (!isMdastNode(tree)) {
      return;
    }
    walkMdast(tree, true, (node) => {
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

/** Swaps one remark plugin identity for another while preserving plugin ordering and CJK/GFM/math entries. */
export const swapRemarkPlugin = (
  plugins: MarkdownRemarkPluginList,
  fromPlugin: MarkdownRemarkPlugin,
  toPlugin: MarkdownRemarkPlugin
): MarkdownRemarkPluginList =>
  plugins.map((entry) => (entry === fromPlugin ? toPlugin : entry));

/** Per-instance controller coordinating Streamdown block splits, MDAST Mermaid gating, and memo-stable plugin swapping. */
export interface MermaidGateController {
  readonly lastBlockPlugin: MarkdownRemarkPlugin;
  readonly nonLastBlockPlugin: MarkdownRemarkPlugin;
  readonly parseBlocks: (markdown: string) => string[];
  readonly resolveBlockRemarkPlugins: (
    index: number,
    remarkPlugins: MarkdownRemarkPluginList | undefined
  ) => MarkdownRemarkPluginList | undefined;
  readonly hasClosedMermaid: () => boolean;
}

/** Creates an isolated Mermaid fence gate controller for one `StreamdownView` instance. */
export const createMermaidGateController = (
  parseBlocksFn: (markdown: string) => string[]
): MermaidGateController => {
  let blockCount = 0;
  let closedMermaidDetected = false;
  const nonLastPluginsCache = new WeakMap<
    MarkdownRemarkPluginList,
    MarkdownRemarkPluginList
  >();

  const onClosedMermaid = (): void => {
    closedMermaidDetected = true;
  };

  const context: MermaidFenceGateContext = {
    onClosedMermaid,
  };

  const getContext = (): MermaidFenceGateContext => context;

  const lastBlockPlugin = createMermaidFenceGatePlugin(getContext, true);
  const nonLastBlockPlugin = createMermaidFenceGatePlugin(getContext, false);

  const parseBlocks = (markdown: string): string[] => {
    const blocks = parseBlocksFn(markdown);
    blockCount = blocks.length;
    return blocks;
  };

  const resolveBlockRemarkPlugins = (
    index: number,
    remarkPlugins: MarkdownRemarkPluginList | undefined
  ): MarkdownRemarkPluginList | undefined => {
    if (remarkPlugins === undefined || index === blockCount - 1) {
      return remarkPlugins;
    }
    const cached = nonLastPluginsCache.get(remarkPlugins);
    if (cached !== undefined) {
      return cached;
    }
    const swapped = swapRemarkPlugin(
      remarkPlugins,
      lastBlockPlugin,
      nonLastBlockPlugin
    );
    nonLastPluginsCache.set(remarkPlugins, swapped);
    return swapped;
  };

  const hasClosedMermaid = (): boolean => closedMermaidDetected;

  return {
    lastBlockPlugin,
    nonLastBlockPlugin,
    parseBlocks,
    resolveBlockRemarkPlugins,
    hasClosedMermaid,
  };
};
