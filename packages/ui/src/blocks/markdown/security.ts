import type { StreamdownProps } from "streamdown";

/** Safe RFC 2606 fallback origin ensuring `rehype-harden` never throws when specific prefixes are configured. */
export const DEFAULT_MARKDOWN_ORIGIN = "https://maltor.invalid";

export type MarkdownRenderMode = "streaming" | "static";

export interface MarkdownSecurityOptions {
  readonly mode: MarkdownRenderMode;
  readonly allowRelativeImages?: boolean | undefined;
  readonly defaultOrigin?: string | undefined;
}

export interface MarkdownHardenOptions {
  readonly defaultOrigin: string;
  readonly allowedImagePrefixes: readonly string[];
  readonly allowedLinkPrefixes: readonly string[];
  readonly allowedProtocols: readonly string[];
  readonly allowDataImages: boolean;
  readonly allowBlob: boolean;
  readonly blockedImageClass: string;
  readonly blockedLinkClass: string;
}

const normalizeOrigin = (
  rawOrigin: string | undefined
): { readonly originWithPath: string; readonly origin: string } => {
  const candidate = rawOrigin?.trim();
  if (candidate !== undefined && candidate.length > 0) {
    try {
      const parsed = new URL(candidate);
      if (
        (parsed.protocol === "https:" || parsed.protocol === "http:") &&
        parsed.username.length === 0 &&
        parsed.password.length === 0
      ) {
        return {
          originWithPath: `${parsed.origin}${parsed.pathname}`,
          origin: parsed.origin,
        };
      }
    } catch {
      // Fall back to RFC 2606 origin below so rehype-harden never throws.
    }
  }
  return {
    originWithPath: DEFAULT_MARKDOWN_ORIGIN,
    origin: DEFAULT_MARKDOWN_ORIGIN,
  };
};

/**
 * Builds strict `rehype-harden` options for Maltor Markdown rendering.
 * Always supplies a valid `defaultOrigin`, blocks `data:`/`blob:` images and dangerous schemes,
 * and allows relative local images only in explicit static file-preview opt-in mode.
 */
export const buildMarkdownHardenOptions = ({
  mode,
  allowRelativeImages = false,
  defaultOrigin,
}: MarkdownSecurityOptions): MarkdownHardenOptions => {
  const normalized = normalizeOrigin(defaultOrigin);
  const allowLocalImages = mode === "static" && allowRelativeImages;

  return {
    defaultOrigin: normalized.originWithPath,
    allowedImagePrefixes: allowLocalImages ? [normalized.origin] : [],
    allowedLinkPrefixes: ["*"],
    allowedProtocols: ["https:", "http:", "mailto:"],
    allowDataImages: false,
    allowBlob: false,
    blockedImageClass:
      "inline-flex items-center gap-1 rounded-md border border-hairline bg-muted px-2 py-0.5 text-xs text-muted-foreground",
    blockedLinkClass: "text-muted-foreground line-through",
  };
};

type RehypePluginsMap = Readonly<
  Record<string, NonNullable<StreamdownProps["rehypePlugins"]>[number]>
>;

/**
 * Replaces Streamdown's default permissive `harden` options while preserving its
 * `raw`, `sanitize`, `undoubleClobberPrefix`, and streaming incomplete-image wrapper.
 */
export const buildMarkdownRehypePlugins = (
  defaultPlugins: RehypePluginsMap,
  securityOptions: MarkdownSecurityOptions
): NonNullable<StreamdownProps["rehypePlugins"]> => {
  const hardenOptions = buildMarkdownHardenOptions(securityOptions);
  const plugins: NonNullable<StreamdownProps["rehypePlugins"]> = [];

  for (const [key, plugin] of Object.entries(defaultPlugins)) {
    if (key === "harden") {
      const hardenPlugin = Array.isArray(plugin) ? plugin[0] : plugin;
      if (typeof hardenPlugin === "function") {
        plugins.push([hardenPlugin, hardenOptions]);
      } else {
        plugins.push(plugin);
      }
    } else {
      plugins.push(plugin);
    }
  }

  return plugins;
};
