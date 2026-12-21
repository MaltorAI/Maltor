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

/** Declarative catalog covering Foundations, all 18 `@maltor/ui` primitives, Blocks, and Layouts. */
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
    slug: "components/button",
    path: "/components/button",
    layer: "components",
    category: "primitive",
    exportPath: "@maltor/ui/components/ui/button",
    coveredPrimitives: ["button"],
    i18nKey: "button",
  },
  {
    slug: "components/badge",
    path: "/components/badge",
    layer: "components",
    category: "primitive",
    exportPath: "@maltor/ui/components/ui/badge",
    coveredPrimitives: ["badge"],
    i18nKey: "badge",
  },
  {
    slug: "components/card",
    path: "/components/card",
    layer: "components",
    category: "primitive",
    exportPath: "@maltor/ui/components/ui/card",
    coveredPrimitives: ["card"],
    i18nKey: "card",
  },
  {
    slug: "components/input",
    path: "/components/input",
    layer: "components",
    category: "primitive",
    exportPath: "@maltor/ui/components/ui/input",
    coveredPrimitives: ["input", "field", "label"],
    i18nKey: "input",
  },
  {
    slug: "components/dialog",
    path: "/components/dialog",
    layer: "components",
    category: "primitive",
    exportPath: "@maltor/ui/components/ui/dialog",
    coveredPrimitives: ["dialog"],
    i18nKey: "dialog",
  },
  {
    slug: "components/popover",
    path: "/components/popover",
    layer: "components",
    category: "primitive",
    exportPath: "@maltor/ui/components/ui/popover",
    coveredPrimitives: ["popover"],
    i18nKey: "popover",
  },
  {
    slug: "components/select",
    path: "/components/select",
    layer: "components",
    category: "primitive",
    exportPath: "@maltor/ui/components/ui/select",
    coveredPrimitives: ["select"],
    i18nKey: "select",
  },
  {
    slug: "components/sheet",
    path: "/components/sheet",
    layer: "components",
    category: "primitive",
    exportPath: "@maltor/ui/components/ui/sheet",
    coveredPrimitives: ["sheet"],
    i18nKey: "sheet",
  },
  {
    slug: "components/switch",
    path: "/components/switch",
    layer: "components",
    category: "primitive",
    exportPath: "@maltor/ui/components/ui/switch",
    coveredPrimitives: ["switch"],
    i18nKey: "switch",
  },
  {
    slug: "components/tabs",
    path: "/components/tabs",
    layer: "components",
    category: "primitive",
    exportPath: "@maltor/ui/components/ui/tabs",
    coveredPrimitives: ["tabs"],
    i18nKey: "tabs",
  },
  {
    slug: "components/toggle",
    path: "/components/toggle",
    layer: "components",
    category: "primitive",
    exportPath: "@maltor/ui/components/ui/toggle",
    coveredPrimitives: ["toggle"],
    i18nKey: "toggle",
  },
  {
    slug: "components/toggle-group",
    path: "/components/toggle-group",
    layer: "components",
    category: "primitive",
    exportPath: "@maltor/ui/components/ui/toggle-group",
    coveredPrimitives: ["toggle-group"],
    i18nKey: "toggleGroup",
  },
  {
    slug: "components/tooltip",
    path: "/components/tooltip",
    layer: "components",
    category: "primitive",
    exportPath: "@maltor/ui/components/ui/tooltip",
    coveredPrimitives: ["tooltip"],
    i18nKey: "tooltip",
  },
  {
    slug: "components/separator",
    path: "/components/separator",
    layer: "components",
    category: "primitive",
    exportPath: "@maltor/ui/components/ui/separator",
    coveredPrimitives: ["separator"],
    i18nKey: "separator",
  },
  {
    slug: "components/scroll-area",
    path: "/components/scroll-area",
    layer: "components",
    category: "primitive",
    exportPath: "@maltor/ui/components/ui/scroll-area",
    coveredPrimitives: ["scroll-area"],
    i18nKey: "scrollArea",
  },
  {
    slug: "components/toast",
    path: "/components/toast",
    layer: "components",
    category: "primitive",
    exportPath: "@maltor/ui/components/ui/toast",
    coveredPrimitives: ["toast"],
    i18nKey: "toast",
  },
  {
    slug: "blocks/composer",
    path: "/blocks/composer",
    previewPath: "/preview/blocks/composer",
    layer: "blocks",
    exportPath: "@maltor/ui/blocks/composer/tray-well",
    i18nKey: "composer",
    stageHeightClass: "h-105",
  },
  {
    slug: "layouts/app-shell",
    path: "/layouts/app-shell",
    previewPath: "/preview/layouts/app-shell",
    layer: "layouts",
    exportPath: "@maltor/ui/layouts/app-shell",
    i18nKey: "appShell",
    stageHeightClass: "h-130",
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
