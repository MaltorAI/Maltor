import "streamdown/styles.css";
import "./streamdown-sources.css";
import {
  ArrowUpRight01Icon,
  Cancel01Icon,
  Copy01Icon,
  Download01Icon,
  File01Icon,
  Loading03Icon,
  Maximize02Icon,
  Rotate01Icon,
  Tick02Icon,
  ZoomInIcon,
  ZoomOutIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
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
import { createCodePlugin } from "@streamdown/code";
import { cn } from "cn";
import type { ReactElement, SVGProps } from "react";
import {
  createContext,
  isValidElement,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import type {
  BlockProps,
  Components,
  DiagramPlugin,
  ExtraProps,
  IconMap,
  LinkSafetyModalProps,
  MathPlugin,
  PluginConfig,
  StreamdownTranslations,
} from "streamdown";
import {
  Block,
  defaultRehypePlugins,
  defaultRemarkPlugins,
  parseMarkdownIntoBlocks,
  Streamdown,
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
import type {
  MarkdownAnimationStyle,
  MarkdownCaretStyle,
  MermaidGateController,
} from "./options";
import {
  buildMarkdownAnimatedOption,
  buildMarkdownCaretOption,
  buildMarkdownCodeThemePair,
  buildMarkdownMermaidOptions,
  buildMarkdownRemarkPlugins,
  createFileLinkRemarkPlugin,
  createMermaidGateController,
  DEFAULT_MARKDOWN_CONTROLS,
  shouldParseIncompleteMarkdown,
} from "./options";
import type { MarkdownRenderMode } from "./security";
import { buildMarkdownRehypePlugins, MALTOR_FILE_LINK_TAG } from "./security";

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

const createHugeiconAdapter = (
  displayName: string,
  icon: typeof Copy01Icon,
  extraClassName?: string
): ((props: StreamdownIconProps) => React.JSX.Element) => {
  const IconAdapter = ({ size = 14, className }: StreamdownIconProps) => (
    <HugeiconsIcon
      aria-hidden="true"
      className={cn(extraClassName, className)}
      icon={icon}
      size={size}
      strokeWidth={1.75}
    />
  );
  IconAdapter.displayName = displayName;
  return IconAdapter;
};

const STREAMDOWN_HUGEICONS: IconMap = {
  CheckIcon: createHugeiconAdapter("StreamdownCheckIcon", Tick02Icon),
  CopyIcon: createHugeiconAdapter("StreamdownCopyIcon", Copy01Icon),
  DownloadIcon: createHugeiconAdapter("StreamdownDownloadIcon", Download01Icon),
  ExternalLinkIcon: createHugeiconAdapter(
    "StreamdownExternalLinkIcon",
    ArrowUpRight01Icon
  ),
  Loader2Icon: createHugeiconAdapter(
    "StreamdownLoaderIcon",
    Loading03Icon,
    "animate-spin"
  ),
  Maximize2Icon: createHugeiconAdapter(
    "StreamdownMaximizeIcon",
    Maximize02Icon
  ),
  RotateCcwIcon: createHugeiconAdapter("StreamdownRotateIcon", Rotate01Icon),
  XIcon: createHugeiconAdapter("StreamdownCloseIcon", Cancel01Icon),
  ZoomInIcon: createHugeiconAdapter("StreamdownZoomInIcon", ZoomInIcon),
  ZoomOutIcon: createHugeiconAdapter("StreamdownZoomOutIcon", ZoomOutIcon),
};

const MATH_SYNTAX_PATTERN = /(?:\$\$|\$[^\s$]|\\\[|\\\()/u;

let cachedMermaidPlugin: DiagramPlugin | null = null;
let inFlightMermaidPlugin: Promise<DiagramPlugin> | null = null;
let cachedMathPlugin: MathPlugin | null = null;
let inFlightMathPlugin: Promise<MathPlugin> | null = null;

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

const loadMathPlugin = async (): Promise<MathPlugin> => {
  if (cachedMathPlugin !== null) {
    return cachedMathPlugin;
  }
  if (inFlightMathPlugin !== null) {
    return await inFlightMathPlugin;
  }
  const pending = (async (): Promise<MathPlugin> => {
    const [module] = await Promise.all([
      import("@streamdown/math"),
      import("katex/dist/katex.min.css"),
    ]);
    const plugin = module.createMathPlugin({
      singleDollarTextMath: true,
      errorColor: "var(--destructive-foreground)",
    });
    cachedMathPlugin = plugin;
    return plugin;
  })();
  inFlightMathPlugin = pending;
  try {
    return await pending;
  } finally {
    if (inFlightMathPlugin === pending) {
      inFlightMathPlugin = null;
    }
  }
};

const MermaidBlockGateContext = createContext<MermaidGateController | null>(
  null
);

const FileOpenHandlerContext = createContext<
  ((target: MarkdownFileLinkTarget) => void) | undefined
>(undefined);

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
      className="mx-0.5 max-w-full"
      data-slot="markdown-file-link"
      onClick={() => {
        onFileOpen(target);
      }}
      size="inline-badge"
      title={formatFileLinkTitle(target)}
      type="button"
      variant="inline-badge"
    >
      <HugeiconsIcon
        aria-hidden="true"
        className="text-muted-foreground size-3.5 shrink-0"
        icon={File01Icon}
        strokeWidth={1.75}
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

const FILE_LINK_REMARK_PLUGIN = createFileLinkRemarkPlugin();

const FILE_LINK_COMPONENTS: Components = {
  [MALTOR_FILE_LINK_TAG]: FileLinkBadge,
};

const MermaidGatedBlock = (props: BlockProps) => {
  const controller = useContext(MermaidBlockGateContext);
  if (controller === null) {
    return <Block {...props} />;
  }
  const remarkPlugins = controller.resolveBlockRemarkPlugins(
    props.index,
    props.remarkPlugins
  );
  return <Block {...props} remarkPlugins={remarkPlugins} />;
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
 * Lazy-loaded Streamdown renderer wiring all 4 plugins (`code`, `mermaid`, `math`, `cjk`),
 * Hugeicons, Base UI link-safety dialog, and strict `rehype-harden` defaults.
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
  const gateController = useMemo(
    () => createMermaidGateController(parseMarkdownIntoBlocks),
    []
  );

  const hasFileOpenHandler = onFileOpen !== undefined;

  const parseIncompleteMarkdown = useMemo(
    () => shouldParseIncompleteMarkdown(content, mode, parseMarkdownIntoBlocks),
    [content, mode]
  );

  const animatedOption = useMemo(
    () => buildMarkdownAnimatedOption(animated, mode, isAnimating),
    [animated, mode, isAnimating]
  );

  const caretOption = useMemo(
    () => buildMarkdownCaretOption(caret, mode, isAnimating),
    [caret, mode, isAnimating]
  );

  const needsMath = MATH_SYNTAX_PATTERN.test(content);

  const [mermaidPlugin, setMermaidPlugin] = useState<DiagramPlugin | null>(
    () => cachedMermaidPlugin
  );
  const [mathPlugin, setMathPlugin] = useState<MathPlugin | null>(() =>
    needsMath ? cachedMathPlugin : null
  );

  useEffect(() => {
    let cancelled = false;
    if (mermaidPlugin === null && gateController.hasClosedMermaid()) {
      const hydrateMermaid = async (): Promise<void> => {
        try {
          const plugin = await loadMermaidPlugin();
          if (!cancelled) {
            setMermaidPlugin(plugin);
          }
        } catch {
          // Keep raw mermaid code block readable if dynamic chunk load fails.
        }
      };
      void hydrateMermaid();
    }
    return () => {
      cancelled = true;
    };
  });

  useEffect(() => {
    let cancelled = false;
    if (needsMath && mathPlugin === null) {
      const hydrateMath = async (): Promise<void> => {
        try {
          const plugin = await loadMathPlugin();
          if (!cancelled) {
            setMathPlugin(plugin);
          }
        } catch {
          // Keep raw TeX delimiters readable if dynamic KaTeX chunk load fails.
        }
      };
      void hydrateMath();
    }
    return () => {
      cancelled = true;
    };
  }, [needsMath, mathPlugin]);

  const resolvedLabels = useMemo<ResolvedMarkdownLabels>(
    () => resolveMarkdownLabels(labels),
    [labels]
  );

  const shikiTheme = useMemo(
    () => buildMarkdownCodeThemePair(codeThemeId),
    [codeThemeId]
  );

  const codePlugin = useMemo(
    () => createCodePlugin({ themes: shikiTheme }),
    [shikiTheme]
  );

  const plugins = useMemo<PluginConfig>(
    () => ({
      cjk,
      code: codePlugin,
      ...(mermaidPlugin === null ? {} : { mermaid: mermaidPlugin }),
      ...(needsMath && mathPlugin !== null ? { math: mathPlugin } : {}),
    }),
    [codePlugin, mermaidPlugin, needsMath, mathPlugin]
  );

  const lastBlockRemarkPlugins = useMemo(
    () =>
      buildMarkdownRemarkPlugins(
        defaultRemarkPlugins,
        gateController.lastBlockPlugin,
        hasFileOpenHandler ? [FILE_LINK_REMARK_PLUGIN] : []
      ),
    [gateController, hasFileOpenHandler]
  );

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

  return (
    <FileOpenHandlerContext value={onFileOpen}>
      <MermaidBlockGateContext value={gateController}>
        <Streamdown
          animated={animatedOption}
          BlockComponent={MermaidGatedBlock}
          caret={caretOption}
          className={cn("maltor-prose min-w-0", className)}
          components={hasFileOpenHandler ? FILE_LINK_COMPONENTS : undefined}
          controls={DEFAULT_MARKDOWN_CONTROLS}
          icons={STREAMDOWN_HUGEICONS}
          isAnimating={mode === "streaming" && isAnimating}
          linkSafety={linkSafety}
          mermaid={mermaidOptions}
          mode={mode}
          parseIncompleteMarkdown={parseIncompleteMarkdown}
          parseMarkdownIntoBlocksFn={gateController.parseBlocks}
          plugins={plugins}
          rehypePlugins={rehypePlugins}
          remarkPlugins={lastBlockRemarkPlugins}
          shikiTheme={shikiTheme}
          translations={translations}
        >
          {content}
        </Streamdown>
      </MermaidBlockGateContext>
    </FileOpenHandlerContext>
  );
};
