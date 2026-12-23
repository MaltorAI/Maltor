import type {
  CatalogEntry,
  CatalogLayerGroup,
  CatalogLayerId,
  CatalogSlug,
} from "./schema";

/**
 * Ordered formal sidebar groups. Empty groups (such as reserved `scenarios`)
 * are filtered out by `getVisibleCatalogLayers()` until entries are registered.
 */
export const CATALOG_LAYERS: readonly CatalogLayerGroup[] = [
  { id: "foundations", labelKey: "catalog.layers.foundations" },
  { id: "components", labelKey: "catalog.layers.components" },
  { id: "blocks", labelKey: "catalog.layers.blocks" },
  { id: "layouts", labelKey: "catalog.layers.layouts" },
  { id: "scenarios", labelKey: "catalog.layers.scenarios" },
];

const INTRODUCTION_ENTRY: CatalogEntry = {
  slug: "introduction",
  path: "/introduction",
  layer: "foundations",
  exportPath: "@maltor/ui",
  i18nKey: "introduction",
};

/** Lightweight on-demand showcase catalog covering Foundations, curated `@maltor/ui` primitives, L2 composites, Blocks, and Layouts. */
export const CATALOG_ENTRIES: readonly CatalogEntry[] = [
  INTRODUCTION_ENTRY,
  {
    slug: "foundations/colors",
    path: "/foundations/colors",
    layer: "foundations",
    exportPath: "@maltor/ui/styles/globals.css",
    i18nKey: "colors",
  },
  {
    slug: "foundations/code-terminal",
    path: "/foundations/code-terminal",
    layer: "foundations",
    exportPath: "@maltor/ui/theme",
    i18nKey: "codeTerminal",
  },
  {
    slug: "foundations/typography",
    path: "/foundations/typography",
    layer: "foundations",
    exportPath: "@maltor/ui/fonts/store",
    i18nKey: "typography",
  },
  {
    slug: "foundations/sizing",
    path: "/foundations/sizing",
    layer: "foundations",
    exportPath: "@maltor/ui/styles/globals.css",
    i18nKey: "sizing",
  },
  {
    slug: "foundations/materials",
    path: "/foundations/materials",
    layer: "foundations",
    exportPath: "@maltor/ui/styles/globals.css",
    i18nKey: "materials",
  },
  {
    slug: "foundations/statuses",
    path: "/foundations/statuses",
    layer: "foundations",
    exportPath: "@maltor/ui/styles/globals.css",
    i18nKey: "statuses",
  },
  {
    slug: "foundations/motion",
    path: "/foundations/motion",
    layer: "foundations",
    exportPath: "@maltor/ui/motion/presets",
    i18nKey: "motion",
  },
  {
    slug: "components/button",
    path: "/components/button",
    layer: "components",
    category: "primitive",
    origin: "shadcn-nova",
    exportPath: "@maltor/ui/components/ui/button",
    coveredPrimitives: ["button"],
    maltorExtensions: [
      {
        id: "sidebar-item-variant",
        summaryKey: "extensions.sidebarItemVariant",
      },
    ],
    tokens: [
      "--primary",
      "--secondary",
      "--muted",
      "--destructive",
      "--ring",
      "--sidebar-foreground",
      "--sidebar-accent",
    ],
    i18nKey: "button",
  },
  {
    slug: "components/badge",
    path: "/components/badge",
    layer: "components",
    category: "primitive",
    origin: "shadcn-nova",
    exportPath: "@maltor/ui/components/ui/badge",
    coveredPrimitives: ["badge"],
    tokens: ["--primary", "--secondary", "--border", "--destructive"],
    i18nKey: "badge",
  },
  {
    slug: "components/card",
    path: "/components/card",
    layer: "components",
    category: "primitive",
    origin: "shadcn-nova",
    exportPath: "@maltor/ui/components/ui/card",
    coveredPrimitives: ["card"],
    tokens: ["--card", "--card-foreground", "--foreground", "--radius-xl"],
    i18nKey: "card",
  },
  {
    slug: "components/input",
    path: "/components/input",
    layer: "components",
    category: "primitive",
    origin: "shadcn-nova",
    exportPath: "@maltor/ui/components/ui/input",
    coveredPrimitives: ["input", "field", "label"],
    tokens: [
      "--input",
      "--foreground",
      "--muted-foreground",
      "--ring",
      "--destructive",
    ],
    i18nKey: "input",
  },
  {
    slug: "components/dialog",
    path: "/components/dialog",
    layer: "components",
    category: "primitive",
    origin: "shadcn-nova",
    exportPath: "@maltor/ui/components/ui/dialog",
    coveredPrimitives: ["dialog"],
    tokens: ["--popover", "--popover-foreground", "--muted", "--ring"],
    i18nKey: "dialog",
  },
  {
    slug: "components/popover",
    path: "/components/popover",
    layer: "components",
    category: "primitive",
    origin: "shadcn-nova",
    exportPath: "@maltor/ui/components/ui/popover",
    coveredPrimitives: ["popover"],
    tokens: ["--popover", "--popover-foreground", "--foreground"],
    i18nKey: "popover",
  },
  {
    slug: "components/select",
    path: "/components/select",
    layer: "components",
    category: "primitive",
    origin: "shadcn-nova",
    exportPath: "@maltor/ui/components/ui/select",
    coveredPrimitives: ["select"],
    tokens: [
      "--input",
      "--popover",
      "--accent",
      "--muted-foreground",
      "--ring",
    ],
    i18nKey: "select",
  },
  {
    slug: "components/sheet",
    path: "/components/sheet",
    layer: "components",
    category: "primitive",
    origin: "shadcn-nova",
    exportPath: "@maltor/ui/components/ui/sheet",
    coveredPrimitives: ["sheet"],
    maltorExtensions: [
      {
        id: "non-modal-overlay-toggle",
        summaryKey: "extensions.nonModalOverlayToggle",
      },
    ],
    tokens: [
      "--popover",
      "--popover-foreground",
      "--muted-foreground",
      "--border",
    ],
    i18nKey: "sheet",
  },
  {
    slug: "components/switch",
    path: "/components/switch",
    layer: "components",
    category: "primitive",
    origin: "shadcn-nova",
    exportPath: "@maltor/ui/components/ui/switch",
    coveredPrimitives: ["switch"],
    tokens: ["--primary", "--input", "--background", "--ring"],
    i18nKey: "switch",
  },
  {
    slug: "components/tabs",
    path: "/components/tabs",
    layer: "components",
    category: "primitive",
    origin: "shadcn-nova",
    exportPath: "@maltor/ui/components/ui/tabs",
    coveredPrimitives: ["tabs"],
    maltorExtensions: [
      {
        id: "sliding-tabs-indicator",
        summaryKey: "extensions.slidingTabsIndicator",
      },
    ],
    tokens: ["--muted", "--background", "--foreground", "--ring"],
    i18nKey: "tabs",
  },
  {
    slug: "components/toggle",
    path: "/components/toggle",
    layer: "components",
    category: "primitive",
    origin: "shadcn-nova",
    exportPath: "@maltor/ui/components/ui/toggle",
    coveredPrimitives: ["toggle"],
    maltorExtensions: [
      {
        id: "unified-focus-ring",
        summaryKey: "extensions.unifiedFocusRing",
      },
    ],
    tokens: ["--muted", "--input", "--foreground", "--ring"],
    i18nKey: "toggle",
  },
  {
    slug: "components/toggle-group",
    path: "/components/toggle-group",
    layer: "components",
    category: "primitive",
    origin: "shadcn-nova",
    exportPath: "@maltor/ui/components/ui/toggle-group",
    coveredPrimitives: ["toggle-group"],
    tokens: ["--muted", "--input", "--foreground", "--ring"],
    i18nKey: "toggleGroup",
  },
  {
    slug: "components/tooltip",
    path: "/components/tooltip",
    layer: "components",
    category: "primitive",
    origin: "shadcn-nova",
    exportPath: "@maltor/ui/components/ui/tooltip",
    coveredPrimitives: ["tooltip"],
    tokens: ["--foreground", "--background"],
    i18nKey: "tooltip",
  },
  {
    slug: "components/separator",
    path: "/components/separator",
    layer: "components",
    category: "primitive",
    origin: "shadcn-nova",
    exportPath: "@maltor/ui/components/ui/separator",
    coveredPrimitives: ["separator"],
    tokens: ["--border"],
    i18nKey: "separator",
  },
  {
    slug: "components/scroll-area",
    path: "/components/scroll-area",
    layer: "components",
    category: "primitive",
    origin: "shadcn-nova",
    exportPath: "@maltor/ui/components/ui/scroll-area",
    coveredPrimitives: ["scroll-area"],
    maltorExtensions: [
      {
        id: "edge-fade-and-viewport-ref",
        summaryKey: "extensions.edgeFadeAndViewportRef",
      },
      {
        id: "inset-focus-ring",
        summaryKey: "extensions.insetFocusRing",
      },
    ],
    tokens: ["--border", "--hairline-strong", "--ring"],
    i18nKey: "scrollArea",
  },
  {
    slug: "components/resizable",
    path: "/components/resizable",
    layer: "components",
    category: "primitive",
    origin: "shadcn-nova",
    exportPath: "@maltor/ui/components/ui/resizable",
    coveredPrimitives: ["resizable"],
    maltorExtensions: [
      {
        id: "expanded-hit-target",
        summaryKey: "extensions.expandedHitTarget",
      },
      {
        id: "seamless-handle-appearance",
        summaryKey: "extensions.seamlessHandleAppearance",
      },
      {
        id: "imperative-ref-exports",
        summaryKey: "extensions.imperativeRefExports",
      },
    ],
    tokens: ["--border", "--hairline-strong", "--ring", "--background"],
    i18nKey: "resizable",
  },
  {
    slug: "components/toast",
    path: "/components/toast",
    layer: "components",
    category: "primitive",
    origin: "shadcn-nova",
    exportPath: "@maltor/ui/components/ui/toast",
    coveredPrimitives: ["toast"],
    maltorExtensions: [
      {
        id: "semantic-status-toast-icons",
        summaryKey: "extensions.semanticStatusToastIcons",
      },
    ],
    tokens: [
      "--popover",
      "--popover-foreground",
      "--status-info",
      "--status-success",
      "--status-warning",
      "--status-danger",
    ],
    i18nKey: "toast",
  },
  {
    slug: "components/message-scroller",
    path: "/components/message-scroller",
    layer: "components",
    category: "primitive",
    origin: "shadcn-nova",
    exportPath: "@maltor/ui/components/ui/message-scroller",
    coveredPrimitives: ["message-scroller"],
    maltorExtensions: [
      {
        id: "direct-hook-reexports",
        summaryKey: "extensions.directHookReexports",
      },
    ],
    tokens: ["--background", "--foreground", "--border", "--muted"],
    i18nKey: "messageScroller",
  },
  {
    slug: "components/message",
    path: "/components/message",
    layer: "components",
    category: "primitive",
    origin: "shadcn-nova",
    exportPath: "@maltor/ui/components/ui/message",
    coveredPrimitives: ["message"],
    tokens: ["--muted", "--muted-foreground"],
    i18nKey: "message",
  },
  {
    slug: "components/bubble",
    path: "/components/bubble",
    layer: "components",
    category: "primitive",
    origin: "shadcn-nova",
    exportPath: "@maltor/ui/components/ui/bubble",
    coveredPrimitives: ["bubble"],
    tokens: [
      "--primary",
      "--secondary",
      "--muted",
      "--background",
      "--border",
      "--destructive",
      "--ring",
    ],
    i18nKey: "bubble",
  },
  {
    slug: "components/marker",
    path: "/components/marker",
    layer: "components",
    category: "primitive",
    origin: "shadcn-nova",
    exportPath: "@maltor/ui/components/ui/marker",
    coveredPrimitives: ["marker"],
    tokens: ["--muted-foreground", "--border", "--foreground"],
    i18nKey: "marker",
  },
  {
    slug: "components/trace",
    path: "/components/trace",
    layer: "components",
    category: "primitive",
    origin: "shadcn-nova",
    exportPath: "@maltor/ui/components/ui/trace",
    coveredPrimitives: ["trace"],
    tokens: ["--muted-foreground", "--foreground", "--destructive", "--ring"],
    i18nKey: "trace",
  },
  {
    slug: "components/attachment",
    path: "/components/attachment",
    layer: "components",
    category: "primitive",
    origin: "shadcn-nova",
    exportPath: "@maltor/ui/components/ui/attachment",
    coveredPrimitives: ["attachment"],
    tokens: [
      "--card",
      "--card-foreground",
      "--muted",
      "--muted-foreground",
      "--destructive",
      "--ring",
    ],
    i18nKey: "attachment",
  },
  {
    slug: "components/collapsible",
    path: "/components/collapsible",
    layer: "components",
    category: "primitive",
    origin: "shadcn-nova",
    exportPath: "@maltor/ui/components/ui/collapsible",
    coveredPrimitives: ["collapsible"],
    tokens: ["--foreground", "--muted-foreground", "--border"],
    i18nKey: "collapsible",
  },
  {
    slug: "components/segmented-control",
    path: "/components/segmented-control",
    layer: "components",
    category: "composite",
    origin: "maltor-composite",
    exportPath: "@maltor/ui/components/segmented-control",
    tokens: ["--muted", "--card", "--hairline", "--foreground", "--ring"],
    i18nKey: "segmentedControl",
  },
  {
    slug: "components/color-chip",
    path: "/components/color-chip",
    layer: "components",
    category: "composite",
    origin: "maltor-composite",
    exportPath: "@maltor/ui/components/color-chip",
    tokens: ["--input", "--hairline-strong", "--ring", "--destructive"],
    i18nKey: "colorChip",
  },
  {
    slug: "blocks/composer",
    path: "/blocks/composer",
    previewPath: "/preview/blocks/composer",
    layer: "blocks",
    origin: "maltor-block",
    exportPath: "@maltor/ui/blocks/composer/tray-well",
    tokens: [
      "--muted",
      "--card",
      "--hairline",
      "--hairline-strong",
      "--primary",
    ],
    i18nKey: "composer",
    stageHeightClass: "h-105",
  },
  {
    slug: "blocks/markdown",
    path: "/blocks/markdown",
    previewPath: "/preview/blocks/markdown",
    layer: "blocks",
    origin: "maltor-block",
    exportPath: "@maltor/ui/blocks/markdown/markdown",
    tokens: [
      "--foreground",
      "--muted-foreground",
      "--card",
      "--muted",
      "--hairline",
      "--hairline-strong",
      "--primary",
    ],
    i18nKey: "markdown",
    stageHeightClass: "h-160",
  },
  {
    slug: "layouts/app-shell",
    path: "/layouts/app-shell",
    previewPath: "/preview/layouts/app-shell",
    layer: "layouts",
    origin: "maltor-layout",
    exportPath: "@maltor/ui/layouts/app-shell",
    tokens: [
      "--sidebar",
      "--background",
      "--card",
      "--hairline",
      "--shell-titlebar-height",
      "--shell-radius",
      "--shell-sidebar-width",
    ],
    i18nKey: "appShell",
    stageHeightClass: "h-160",
    edgeToEdge: true,
  },
  {
    slug: "layouts/workspace-panes",
    path: "/layouts/workspace-panes",
    previewPath: "/preview/layouts/workspace-panes",
    layer: "layouts",
    origin: "maltor-layout",
    exportPath: "@maltor/ui/layouts/workspace-panes",
    tokens: [
      "--card",
      "--border",
      "--hairline",
      "--hairline-strong",
      "--ring",
      "--shell-side-width",
      "--shell-terminal-height",
    ],
    i18nKey: "workspacePanes",
    stageHeightClass: "h-160",
    edgeToEdge: true,
  },
  {
    slug: "layouts/sidebar-rail",
    path: "/layouts/sidebar-rail",
    previewPath: "/preview/layouts/sidebar-rail",
    layer: "layouts",
    origin: "maltor-layout",
    exportPath: "@maltor/ui/layouts/sidebar-rail",
    tokens: [
      "--sidebar",
      "--sidebar-foreground",
      "--sidebar-accent",
      "--hairline-strong",
      "--shell-sidebar-footer-height",
      "--shell-branch-elbow-radius",
    ],
    i18nKey: "sidebarRail",
    stageHeightClass: "h-160",
    edgeToEdge: true,
  },
];

/** Returns only layers that currently have at least one registered entry. */
export const getVisibleCatalogLayers = (): readonly CatalogLayerGroup[] =>
  CATALOG_LAYERS.filter((layer) =>
    CATALOG_ENTRIES.some((entry) => entry.layer === layer.id)
  );

/** Returns all entries belonging to a specific catalog layer. */
export const getEntriesForLayer = (
  layer: CatalogLayerId
): readonly CatalogEntry[] =>
  CATALOG_ENTRIES.filter((entry) => entry.layer === layer);

/** Resolves a catalog entry by slug, falling back to `introduction` for unknown paths. */
export const resolveCatalogEntry = (slug: string): CatalogEntry =>
  CATALOG_ENTRIES.find((entry) => entry.slug === slug) ?? INTRODUCTION_ENTRY;

/** Resolves a catalog entry strictly by slug, returning `null` when unregistered. */
export const findCatalogEntryBySlug = (slug: string): CatalogEntry | null =>
  CATALOG_ENTRIES.find((entry) => entry.slug === slug) ?? null;

/** Returns the previous and next entries in registry order for Geist footer pagination. */
export const getAdjacentCatalogEntries = (
  slug: CatalogSlug
): { previous: CatalogEntry | null; next: CatalogEntry | null } => {
  const index = CATALOG_ENTRIES.findIndex((entry) => entry.slug === slug);
  if (index === -1) {
    return { previous: null, next: null };
  }
  return {
    previous: index > 0 ? (CATALOG_ENTRIES[index - 1] ?? null) : null,
    next:
      index < CATALOG_ENTRIES.length - 1
        ? (CATALOG_ENTRIES[index + 1] ?? null)
        : null,
  };
};
