import type { StreamdownProps } from "streamdown";

/** Safe RFC 2606 fallback origin ensuring `rehype-harden` never throws when specific prefixes are configured. */
export const DEFAULT_MARKDOWN_ORIGIN = "https://maltor.invalid";

/** Custom sanitized HAST tag name for controlled local `file://` badges. */
export const MALTOR_FILE_LINK_TAG = "maltor-file-link";

/** Single inert HAST property name (`data-file-href` in DOM) passed to `FileLinkBadge` for re-validation. */
export const MALTOR_FILE_LINK_ATTR = "dataFileHref";

export type MarkdownRenderMode = "streaming" | "static";

export interface MarkdownSecurityOptions {
  readonly mode: MarkdownRenderMode;
  readonly allowRelativeImages?: boolean | undefined;
  readonly defaultOrigin?: string | undefined;
  /** Allows `MALTOR_FILE_LINK_TAG` with `MALTOR_FILE_LINK_ATTR` through `rehype-sanitize` while keeping `rehype-harden` strict. */
  readonly allowFileLinks?: boolean | undefined;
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

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const extendSanitizeSchemaForFileLinks = (
  baseSchema: unknown
): Record<string, unknown> => {
  const schemaRecord = isRecord(baseSchema) ? baseSchema : {};
  const existingTagNames = Array.isArray(schemaRecord.tagNames)
    ? schemaRecord.tagNames.filter(
        (item): item is string => typeof item === "string"
      )
    : [];
  const nextTagNames = existingTagNames.includes(MALTOR_FILE_LINK_TAG)
    ? existingTagNames
    : [...existingTagNames, MALTOR_FILE_LINK_TAG];

  const existingAttributes = isRecord(schemaRecord.attributes)
    ? schemaRecord.attributes
    : {};

  return {
    ...schemaRecord,
    tagNames: nextTagNames,
    attributes: {
      ...existingAttributes,
      [MALTOR_FILE_LINK_TAG]: [MALTOR_FILE_LINK_ATTR],
    },
  };
};

/**
 * Replaces Streamdown's default permissive `harden` options while preserving its
 * `raw`, `sanitize`, `undoubleClobberPrefix`, and streaming incomplete-image wrapper.
 * When `allowFileLinks` is enabled, extends `rehype-sanitize` solely with `maltor-file-link`
 * and its inert `dataFileHref` property without weakening `rehype-harden`'s protocol ban.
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
    } else if (key === "sanitize" && securityOptions.allowFileLinks === true) {
      const sanitizePlugin = Array.isArray(plugin) ? plugin[0] : plugin;
      const baseSchema: unknown = Array.isArray(plugin) ? plugin[1] : undefined;
      if (typeof sanitizePlugin === "function") {
        plugins.push([
          sanitizePlugin,
          extendSanitizeSchemaForFileLinks(baseSchema),
        ]);
      } else {
        plugins.push(plugin);
      }
    } else {
      plugins.push(plugin);
    }
  }

  return plugins;
};
