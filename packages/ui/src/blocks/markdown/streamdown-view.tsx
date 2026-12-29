import "streamdown/styles.css";
import "katex/dist/katex.min.css";
import "./streamdown-sources.css";
import { Button } from "@maltor/ui/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@maltor/ui/components/ui/dialog";
import { cjk } from "@streamdown/cjk";
import { createMathPlugin } from "@streamdown/math";
import {
  IconArrowUpRight,
  IconArrowsMaximize,
  IconCheck,
  IconCopy,
  IconDownload,
  IconFile,
  IconLoader2,
  IconRotateClockwise,
  IconX,
  IconZoomIn,
  IconZoomOut,
} from "@tabler/icons-react";
import type { TablerIcon } from "@tabler/icons-react";
import { cn } from "cn";
import type { ReactElement, SVGProps } from "react";
import {
  createContext,
  isValidElement,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import type {
  Components,
  CustomRenderer,
  CustomRendererProps,
  DiagramPlugin,
  ExtraProps,
  IconMap,
  LinkSafetyModalProps,
  PluginConfig,
  StreamdownProps,
  StreamdownTranslations,
} from "streamdown";
import {
  defaultRehypePlugins,
  defaultRemarkPlugins,
  Streamdown,
  StreamdownContext,
} from "streamdown";

import type { CodeThemeId } from "../../theme/code-themes";
import { DEFAULT_CODE_THEME_ID } from "../../theme/code-themes";
import type { MarkdownFileLinkTarget } from "./file-link";
import {
  formatFileLinkLocation,
  formatFileLinkTitle,
  getFileLinkBasename,
  parseControlledFileLink,
  shouldAppendFileLinkLocation,
} from "./file-link";
import type { MarkdownAnimationStyle, MarkdownCaretStyle } from "./options";
import {
  buildMarkdownAnimatedOption,
  buildMarkdownCaretOption,
  buildMarkdownCodeThemePair,
  buildMarkdownMermaidOptions,
  buildMarkdownRemarkPlugins,
  createFileLinkRemarkPlugin,
  createMermaidFenceGatePlugin,
  DEFAULT_MARKDOWN_CONTROLS,
  MERMAID_CLOSED_META_MARKER,
  shouldParseIncompleteMarkdown,
} from "./options";
import type { MarkdownRenderMode } from "./security";
import { buildMarkdownRehypePlugins, MALTOR_FILE_LINK_TAG } from "./security";
import { createCuratedStreamdownCodePlugin } from "./streamdown-code-plugin";

export interface MarkdownLabels {
  readonly copyCode?: string | undefined;
  readonly copied?: string | undefined;
  readonly loading?: string | undefined;
  readonly mermaidAriaLabel?: string | undefined;
  readonly mermaidError?: string | undefined;
  readonly linkSafetyTitle?: string | undefined;
  readonly linkSafetyDescription?: string | undefined;
  readonly linkSafetyCancel?: string | undefined;
  readonly linkSafetyConfirm?: string | undefined;
  readonly copyLink?: string | undefined;
  readonly close?: string | undefined;
}

interface ResolvedMarkdownLabels {
  readonly copyCode: string;
  readonly copied: string;
  readonly loading: string;
  readonly mermaidAriaLabel: string;
  readonly mermaidError: string;
  readonly linkSafetyTitle: string;
  readonly linkSafetyDescription: string;
  readonly linkSafetyCancel: string;
  readonly linkSafetyConfirm: string;
  readonly copyLink: string;
  readonly close: string;
}

const DEFAULT_MARKDOWN_LABELS: ResolvedMarkdownLabels = {
  copyCode: "Copy code",
  copied: "Copied",
  loading: "Loading markdown…",
  mermaidAriaLabel: "Mermaid diagram",
  mermaidError: "Failed to render diagram",
  linkSafetyTitle: "Open external link",
  linkSafetyDescription:
    "Verify the destination URL before opening it in a new tab.",
  linkSafetyCancel: "Cancel",
  linkSafetyConfirm: "Open link",
  copyLink: "Copy link",
  close: "Close",
};

export interface StreamdownViewProps {
  readonly content: string;
  readonly mode?: MarkdownRenderMode | undefined;
  readonly isAnimating?: boolean | undefined;
  readonly animated?: MarkdownAnimationStyle | undefined;
  readonly caret?: MarkdownCaretStyle | undefined;
  readonly codeThemeId?: CodeThemeId | undefined;
  readonly appearance: "light" | "dark";
  readonly allowRelativeImages?: boolean | undefined;
  readonly defaultOrigin?: string | undefined;
  readonly labels?: MarkdownLabels | undefined;
  readonly onLinkOpen?: ((url: string) => void) | undefined;
  readonly onFileOpen?: ((target: MarkdownFileLinkTarget) => void) | undefined;
  readonly className?: string | undefined;
}

type StreamdownIconProps = SVGProps<SVGSVGElement> & {
  size?: number | undefined;
};

const createTablerIconAdapter = (
  displayName: string,
  IconComponent: TablerIcon,
  extraClassName?: string
): ((props: StreamdownIconProps) => React.JSX.Element) => {
  const IconAdapter = ({ size = 14, className }: StreamdownIconProps) => (
    <IconComponent
      aria-hidden="true"
      className={cn(extraClassName, className)}
      size={size}
      stroke={1.75}
    />
  );
  IconAdapter.displayName = displayName;
  return IconAdapter;
};

const STREAMDOWN_ICONS: IconMap = {
  CheckIcon: createTablerIconAdapter("StreamdownCheckIcon", IconCheck),
  CopyIcon: createTablerIconAdapter("StreamdownCopyIcon", IconCopy),
  DownloadIcon: createTablerIconAdapter("StreamdownDownloadIcon", IconDownload),
  ExternalLinkIcon: createTablerIconAdapter(
    "StreamdownExternalLinkIcon",
    IconArrowUpRight
  ),
  Loader2Icon: createTablerIconAdapter(
    "StreamdownLoaderIcon",
    IconLoader2,
    "animate-spin"
  ),
  Maximize2Icon: createTablerIconAdapter(
    "StreamdownMaximizeIcon",
    IconArrowsMaximize
  ),
  RotateCcwIcon: createTablerIconAdapter(
    "StreamdownRotateIcon",
    IconRotateClockwise
  ),
  XIcon: createTablerIconAdapter("StreamdownCloseIcon", IconX),
  ZoomInIcon: createTablerIconAdapter("StreamdownZoomInIcon", IconZoomIn),
  ZoomOutIcon: createTablerIconAdapter("StreamdownZoomOutIcon", IconZoomOut),
};

// Static math plugin initialized once inside the lazy `streamdown-view` chunk so
// `plugins`, `remarkPlugins`, and `rehypePlugins` never mutate mid-stream when `$...$` arrives.
const MATH_PLUGIN = createMathPlugin({
  singleDollarTextMath: true,
  errorColor: "var(--destructive-foreground)",
});

let cachedMermaidPlugin: DiagramPlugin | null = null;
let inFlightMermaidPlugin: Promise<DiagramPlugin> | null = null;

const loadMermaidPlugin = async (): Promise<DiagramPlugin> => {
  if (cachedMermaidPlugin !== null) {
    return cachedMermaidPlugin;
  }
  if (inFlightMermaidPlugin !== null) {
    return await inFlightMermaidPlugin;
  }
  const pending = (async (): Promise<DiagramPlugin> => {
    const module = await import("@streamdown/mermaid");
    const plugin = module.createMermaidPlugin({
      config: { securityLevel: "strict" },
    });
    cachedMermaidPlugin = plugin;
    return plugin;
  })();
  inFlightMermaidPlugin = pending;
  try {
    return await pending;
  } finally {
    if (inFlightMermaidPlugin === pending) {
      inFlightMermaidPlugin = null;
    }
  }
};

const MarkdownLabelsContext = createContext<ResolvedMarkdownLabels>(
  DEFAULT_MARKDOWN_LABELS
);

const FileOpenHandlerContext = createContext<
  ((target: MarkdownFileLinkTarget) => void) | undefined
>(undefined);

const mountSanitizedSvg = (
  container: HTMLDivElement | null,
  svgMarkup: string
): void => {
  if (container === null) {
    return;
  }
  if (svgMarkup.length === 0 || typeof DOMParser === "undefined") {
    container.replaceChildren();
    return;
  }
  const parsed = new DOMParser().parseFromString(svgMarkup, "text/html");
  const svgElement = parsed.querySelector("svg");
  if (svgElement === null) {
    container.replaceChildren();
    return;
  }
  const imported = document.importNode(svgElement, true);
  container.replaceChildren(imported);
};

interface MermaidRenderState {
  readonly svg: string;
  readonly error: string | null;
  readonly loading: boolean;
}

/**
 * Custom Streamdown renderer for `mermaid` fences registered up front in `plugins.renderers`.
 * While a fence is still streaming (`isIncomplete=true`), renders a lightweight plain `<pre>`
 * frame without importing `@streamdown/mermaid`. Once closed, lazily loads `@streamdown/mermaid`
 * locally inside this leaf component so `plugins` never mutates and sibling blocks stay memoized.
 */
const MermaidCodeRenderer = ({
  code,
  isIncomplete,
  meta,
}: CustomRendererProps): React.JSX.Element => {
  // CommonMark MDAST verification takes precedence when Streamdown's top-level fence regex
  // misclassifies an indented container closing fence (e.g. `  ``` ` inside a bullet list).
  const effectivelyIncomplete =
    isIncomplete && !(meta?.includes(MERMAID_CLOSED_META_MARKER) ?? false);
  const { mermaid } = useContext(StreamdownContext);
  const labels = useContext(MarkdownLabelsContext);
  const rawId = useId();
  const svgHostRef = useRef<HTMLDivElement | null>(null);
  const mermaidTheme = mermaid?.config?.theme === "dark" ? "dark" : "default";

  const [renderState, setRenderState] = useState<MermaidRenderState>({
    svg: "",
    error: null,
    loading: !effectivelyIncomplete,
  });

  useEffect(() => {
    if (effectivelyIncomplete) {
      return () => {
        // Defer `@streamdown/mermaid` import until the fence is closed.
      };
    }

    let cancelled = false;
    const renderDiagram = async (): Promise<void> => {
      setRenderState((prev) =>
        prev.svg.length > 0
          ? { ...prev, error: null }
          : { svg: "", error: null, loading: true }
      );
      try {
        const plugin = await loadMermaidPlugin();
        if (cancelled) {
          return;
        }
        const instance = plugin.getMermaid({
          securityLevel: "strict",
          theme: mermaidTheme,
        });
        const diagramId = `maltor-mermaid-${rawId.replaceAll(/[^a-zA-Z0-9_-]/gu, "")}`;
        const result = await instance.render(diagramId, code);
        if (!cancelled) {
          setRenderState({ svg: result.svg, error: null, loading: false });
        }
      } catch (error: unknown) {
        if (!cancelled) {
          const message =
            error instanceof Error && error.message.length > 0
              ? error.message
              : labels.mermaidError;
          setRenderState({ svg: "", error: message, loading: false });
        }
      }
    };

    void renderDiagram();

    return () => {
      cancelled = true;
    };
  }, [code, effectivelyIncomplete, mermaidTheme, rawId, labels.mermaidError]);

  useEffect(() => {
    if (effectivelyIncomplete) {
      return;
    }
    mountSanitizedSvg(svgHostRef.current, renderState.svg);
  }, [effectivelyIncomplete, renderState.svg]);

  if (effectivelyIncomplete) {
    return (
      <div
        className="border-border bg-sidebar relative my-4 flex w-full flex-col gap-2 rounded-xl border p-2"
        data-incomplete="true"
        data-language="mermaid"
        data-streamdown="code-block"
        dir="ltr"
      >
        <div
          className="text-muted-foreground flex h-8 items-center text-xs"
          data-language="mermaid"
          data-streamdown="code-block-header"
        >
          <span className="ms-1 font-mono lowercase">mermaid</span>
        </div>
        <div
          className="border-border bg-background overflow-x-auto rounded-md border p-4 text-sm"
          data-language="mermaid"
          data-streamdown="code-block-body"
        >
          <pre>
            <code>{code}</code>
          </pre>
        </div>
      </div>
    );
  }

  return (
    <div
      className="border-border bg-sidebar relative my-4 flex w-full flex-col gap-2 rounded-xl border p-2"
      data-streamdown="mermaid-block"
      dir="ltr"
    >
      <div className="text-muted-foreground flex h-8 items-center text-xs">
        <span className="ms-1 font-mono lowercase">mermaid</span>
      </div>
      <div className="border-border bg-background overflow-x-auto rounded-md border p-4">
        {renderState.error === null ? (
          <>
            {renderState.loading && renderState.svg.length === 0 ? (
              <div className="text-muted-foreground flex items-center justify-center gap-2 py-6 text-xs">
                <IconLoader2
                  aria-hidden="true"
                  className="size-4 animate-spin"
                  stroke={1.75}
                />
                <span>{labels.loading}</span>
              </div>
            ) : null}
            <figure
              aria-label={labels.mermaidAriaLabel}
              className="m-0 flex justify-center [&_svg]:h-auto [&_svg]:max-w-full"
              data-streamdown="mermaid"
              ref={svgHostRef}
            />
          </>
        ) : (
          <div className="flex flex-col gap-2 text-xs">
            <p className="text-destructive font-medium">{renderState.error}</p>
            <pre className="bg-muted/50 border-border overflow-x-auto rounded-md border p-3 font-mono">
              <code>{code}</code>
            </pre>
          </div>
        )}
      </div>
    </div>
  );
};

const STREAMDOWN_RENDERERS: CustomRenderer[] = [
  { language: "mermaid", component: MermaidCodeRenderer },
];

const extractPlainText = (value: unknown): string | null => {
  if (typeof value === "string") {
    return value;
  }
  if (typeof value === "number") {
    return String(value);
  }
  if (Array.isArray(value)) {
    const parts: string[] = [];
    for (const item of value) {
      const part = extractPlainText(item);
      if (part === null) {
        return null;
      }
      parts.push(part);
    }
    return parts.join("");
  }
  if (isValidElement(value)) {
    const { props } = value;
    if (typeof props === "object" && props !== null && "children" in props) {
      return extractPlainText(props.children);
    }
    return "";
  }
  return value === null || value === undefined || typeof value === "boolean"
    ? ""
    : null;
};

type RenderableChild =
  | string
  | number
  | boolean
  | ReactElement
  | null
  | undefined
  | readonly RenderableChild[];

const toRenderableChildren = (value: unknown): RenderableChild => {
  if (
    value === null ||
    value === undefined ||
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean" ||
    isValidElement(value)
  ) {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => toRenderableChildren(item));
  }
  return null;
};

/**
 * Re-validates the inert `data-file-href` attribute before rendering an inline focusable file badge.
 * Any forged, missing, or invalid href degrades to a non-interactive `<span>` with zero `<a>` tags.
 */
const FileLinkBadge = (props: Record<string, unknown> & ExtraProps) => {
  const onFileOpen = useContext(FileOpenHandlerContext);
  const rawHref = props["data-file-href"];
  const target =
    typeof rawHref === "string" ? parseControlledFileLink(rawHref) : null;

  if (target === null || onFileOpen === undefined) {
    return <span>{toRenderableChildren(props.children)}</span>;
  }

  // Flatten children to plain text so forged raw HTML (e.g. `<maltor-file-link><div>...`)
  // never nests block elements inside the interactive `<button>`.
  const plainText = extractPlainText(props.children);
  const trimmedLabel = plainText?.trim() ?? "";
  const displayLabel =
    trimmedLabel.length > 0 ? trimmedLabel : getFileLinkBasename(target.path);
  const location = formatFileLinkLocation(target);
  const showLocation = shouldAppendFileLinkLocation(
    plainText,
    target,
    location
  );

  return (
    <Button
      className="mx-0.5 max-w-full rounded-md px-1.5 text-xs font-normal"
      data-slot="markdown-file-link"
      onClick={() => {
        onFileOpen(target);
      }}
      size="xs"
      title={formatFileLinkTitle(target)}
      type="button"
      variant="secondary"
    >
      <IconFile
        aria-hidden="true"
        className="text-muted-foreground size-3.5 shrink-0"
        stroke={1.75}
      />
      <span className="truncate">{displayLabel}</span>
      {showLocation ? (
        <span className="text-muted-foreground shrink-0 font-mono text-xs tabular-nums">
          {location}
        </span>
      ) : null}
    </Button>
  );
};

const MERMAID_FENCE_GATE_PLUGIN = createMermaidFenceGatePlugin();
const FILE_LINK_REMARK_PLUGIN = createFileLinkRemarkPlugin();

const STATIC_REMARK_PLUGINS_DEFAULT = buildMarkdownRemarkPlugins(
  defaultRemarkPlugins,
  MERMAID_FENCE_GATE_PLUGIN
);

const STATIC_REMARK_PLUGINS_WITH_FILE_LINKS = buildMarkdownRemarkPlugins(
  defaultRemarkPlugins,
  MERMAID_FENCE_GATE_PLUGIN,
  [FILE_LINK_REMARK_PLUGIN]
);

const FILE_LINK_COMPONENTS: Components = {
  [MALTOR_FILE_LINK_TAG]: FileLinkBadge,
};

interface LinkSafetyDialogProps extends LinkSafetyModalProps {
  readonly labels: ResolvedMarkdownLabels;
  readonly onLinkOpen?: ((url: string) => void) | undefined;
}

const LinkSafetyDialog = ({
  isOpen,
  onClose,
  onConfirm,
  url,
  labels,
  onLinkOpen,
}: LinkSafetyDialogProps) => (
  <Dialog
    onOpenChange={(open) => {
      if (!open) {
        onClose();
      }
    }}
    open={isOpen}
  >
    <DialogContent>
      <DialogHeader className="min-w-0">
        <DialogTitle>{labels.linkSafetyTitle}</DialogTitle>
        <DialogDescription>{labels.linkSafetyDescription}</DialogDescription>
      </DialogHeader>
      <div className="bg-muted border-border rounded-lg border px-3 py-2 font-mono text-xs break-all">
        {url}
      </div>
      <DialogFooter>
        <DialogClose
          render={<Button size="sm" type="button" variant="outline" />}
        >
          {labels.linkSafetyCancel}
        </DialogClose>
        <Button
          onClick={() => {
            if (onLinkOpen === undefined) {
              onConfirm();
            } else {
              onLinkOpen(url);
              onClose();
            }
          }}
          size="sm"
          type="button"
        >
          {labels.linkSafetyConfirm}
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
);

const MARKDOWN_LABEL_KEYS: readonly (keyof ResolvedMarkdownLabels)[] = [
  "copyCode",
  "copied",
  "loading",
  "mermaidAriaLabel",
  "mermaidError",
  "linkSafetyTitle",
  "linkSafetyDescription",
  "linkSafetyCancel",
  "linkSafetyConfirm",
  "copyLink",
  "close",
];

const resolveMarkdownLabels = (
  labels: MarkdownLabels | undefined
): ResolvedMarkdownLabels => {
  if (labels === undefined) {
    return DEFAULT_MARKDOWN_LABELS;
  }
  const merged: Record<keyof ResolvedMarkdownLabels, string> = {
    ...DEFAULT_MARKDOWN_LABELS,
  };
  for (const key of MARKDOWN_LABEL_KEYS) {
    const override = labels[key];
    if (override !== undefined) {
      merged[key] = override;
    }
  }
  return merged;
};

/**
 * Pure hook resolving referentially stable Streamdown props across an entire streaming turn.
 * Keeps `plugins`, `remarkPlugins`, `rehypePlugins`, and `animated` stable so completed blocks
 * never invalidate memoization, preserves Streamdown's built-in incremental `remend` cache
 * (zero `parseMarkdownIntoBlocksFn` / `BlockComponent` overrides), and lets active `sd-*`
 * animations drain naturally when `isAnimating` transitions `true -> false`.
 */
export const useStreamdownViewConfig = ({
  content,
  mode = "streaming",
  isAnimating = false,
  animated = "fade",
  caret = "none",
  codeThemeId = DEFAULT_CODE_THEME_ID,
  appearance,
  allowRelativeImages = false,
  defaultOrigin,
  labels,
  onLinkOpen,
  onFileOpen,
}: Omit<StreamdownViewProps, "className">) => {
  const hasFileOpenHandler = onFileOpen !== undefined;

  const parseIncompleteMarkdown = useMemo(
    () => shouldParseIncompleteMarkdown(content, mode),
    [content, mode]
  );

  const animatedOption = useMemo(
    () => buildMarkdownAnimatedOption(animated, mode),
    [animated, mode]
  );

  const caretOption = useMemo(
    () => buildMarkdownCaretOption(caret, mode, isAnimating),
    [caret, mode, isAnimating]
  );

  const resolvedLabels = useMemo<ResolvedMarkdownLabels>(
    () => resolveMarkdownLabels(labels),
    [labels]
  );

  const shikiTheme = useMemo(
    () => buildMarkdownCodeThemePair(codeThemeId),
    [codeThemeId]
  );

  const codePlugin = useMemo(
    () => createCuratedStreamdownCodePlugin({ themes: shikiTheme }),
    [shikiTheme]
  );

  const plugins = useMemo<PluginConfig>(
    () => ({
      cjk,
      code: codePlugin,
      math: MATH_PLUGIN,
      renderers: STREAMDOWN_RENDERERS,
    }),
    [codePlugin]
  );

  const remarkPlugins = hasFileOpenHandler
    ? STATIC_REMARK_PLUGINS_WITH_FILE_LINKS
    : STATIC_REMARK_PLUGINS_DEFAULT;

  const rehypePlugins = useMemo(
    () =>
      buildMarkdownRehypePlugins(defaultRehypePlugins, {
        mode,
        allowRelativeImages,
        defaultOrigin,
        allowFileLinks: hasFileOpenHandler,
      }),
    [mode, allowRelativeImages, defaultOrigin, hasFileOpenHandler]
  );

  const mermaidOptions = useMemo(
    () => buildMarkdownMermaidOptions(appearance),
    [appearance]
  );

  const translations = useMemo<Partial<StreamdownTranslations>>(
    () => ({
      close: resolvedLabels.close,
      copied: resolvedLabels.copied,
      copyCode: resolvedLabels.copyCode,
      copyLink: resolvedLabels.copyLink,
      errorMermaid: resolvedLabels.mermaidError,
      mermaidAriaLabel: resolvedLabels.mermaidAriaLabel,
      openExternalLink: resolvedLabels.linkSafetyTitle,
      externalLinkWarning: resolvedLabels.linkSafetyDescription,
      openLink: resolvedLabels.linkSafetyConfirm,
    }),
    [resolvedLabels]
  );

  const linkSafety = useMemo(
    () => ({
      enabled: true,
      renderModal: (modalProps: LinkSafetyModalProps) => (
        <LinkSafetyDialog
          {...modalProps}
          labels={resolvedLabels}
          onLinkOpen={onLinkOpen}
        />
      ),
    }),
    [resolvedLabels, onLinkOpen]
  );

  const streamdownProps: Omit<StreamdownProps, "children" | "className"> = {
    animated: animatedOption,
    caret: caretOption,
    components: hasFileOpenHandler ? FILE_LINK_COMPONENTS : undefined,
    controls: DEFAULT_MARKDOWN_CONTROLS,
    icons: STREAMDOWN_ICONS,
    isAnimating: mode === "streaming" && isAnimating,
    linkSafety,
    mermaid: mermaidOptions,
    mode,
    parseIncompleteMarkdown,
    plugins,
    rehypePlugins,
    remarkPlugins,
    shikiTheme,
    translations,
  };

  return { resolvedLabels, streamdownProps };
};

const SCROLLABLE_STREAMDOWN_SELECTOR =
  '[data-streamdown="code-block-body"] > pre, [data-streamdown="table-wrapper"] > div';
const INTERACTIVE_DESCENDANT_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

const syncKeyboardScrollableRegions = (root: HTMLElement): void => {
  for (const element of root.querySelectorAll<HTMLElement>(
    SCROLLABLE_STREAMDOWN_SELECTOR
  )) {
    const hasInteractiveChild =
      element.querySelector(INTERACTIVE_DESCENDANT_SELECTOR) !== null;
    if (hasInteractiveChild) {
      if (element.getAttribute("tabindex") === "0") {
        element.removeAttribute("tabindex");
      }
    } else if (!element.hasAttribute("tabindex")) {
      // Allow keyboard-only scrolling on overflowed Streamdown code/table regions (WCAG 2.1.1).
      element.tabIndex = 0;
    }
  }
};

/**
 * Lazy-loaded Streamdown renderer wiring curated 28-language Shiki highlighting,
 * static KaTeX/CJK plugins, lazy closed-fence Mermaid rendering, Tabler,
 * Base UI link-safety dialog, and strict `rehype-harden` defaults.
 */
export const StreamdownView = ({
  content,
  mode = "streaming",
  isAnimating = false,
  animated = "fade",
  caret = "none",
  codeThemeId = DEFAULT_CODE_THEME_ID,
  appearance,
  allowRelativeImages = false,
  defaultOrigin,
  labels,
  onLinkOpen,
  onFileOpen,
  className,
}: StreamdownViewProps) => {
  const rawScopeId = useId();
  const scopeClass = useMemo(
    () => `maltor-sd-${rawScopeId.replaceAll(/[^a-zA-Z0-9_-]/gu, "")}`,
    [rawScopeId]
  );
  const { resolvedLabels, streamdownProps } = useStreamdownViewConfig({
    content,
    mode,
    isAnimating,
    animated,
    caret,
    codeThemeId,
    appearance,
    allowRelativeImages,
    defaultOrigin,
    labels,
    onLinkOpen,
    onFileOpen,
  });

  // Scope MutationObserver strictly to this Streamdown root (coalesced per frame)
  // rather than document.body so streaming tokens never trigger document-wide DOM scans,
  // without introducing an extra wrapper element around Streamdown's root.
  useEffect(() => {
    if (typeof document === "undefined") {
      return () => {
        // Non-DOM environment.
      };
    }
    const root = document.querySelector<HTMLElement>(`.${scopeClass}`);
    if (root === null) {
      return () => {
        // Streamdown root not mounted in document.
      };
    }
    syncKeyboardScrollableRegions(root);
    if (typeof MutationObserver === "undefined") {
      return () => {
        // MutationObserver unavailable in non-DOM test environments.
      };
    }

    let scheduled = false;
    let rafId: number | null = null;
    const flush = (): void => {
      scheduled = false;
      rafId = null;
      syncKeyboardScrollableRegions(root);
    };

    const observer = new MutationObserver(() => {
      if (scheduled) {
        return;
      }
      scheduled = true;
      if (typeof globalThis.requestAnimationFrame === "function") {
        rafId = globalThis.requestAnimationFrame(flush);
      } else {
        queueMicrotask(flush);
      }
    });
    observer.observe(root, { childList: true, subtree: true });

    return () => {
      observer.disconnect();
      if (
        rafId !== null &&
        typeof globalThis.cancelAnimationFrame === "function"
      ) {
        globalThis.cancelAnimationFrame(rafId);
      }
    };
  }, [scopeClass]);

  return (
    <MarkdownLabelsContext value={resolvedLabels}>
      <FileOpenHandlerContext value={onFileOpen}>
        <Streamdown
          {...streamdownProps}
          className={cn("maltor-prose min-w-0", scopeClass, className)}
        >
          {content}
        </Streamdown>
      </FileOpenHandlerContext>
    </MarkdownLabelsContext>
  );
};
