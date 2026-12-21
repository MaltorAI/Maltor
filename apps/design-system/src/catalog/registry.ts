export type CatalogLayerId =
  | "foundations"
  | "primitives"
  | "blocks"
  | "layouts";

export type CatalogSlug =
  | "foundations/surfaces"
  | "foundations/statuses"
  | "foundations/typography"
  | "primitives/button"
  | "primitives/badge"
  | "primitives/input"
  | "primitives/dialog"
  | "primitives/toast"
  | "blocks/composer"
  | "layouts/app-shell";

export interface CatalogItem {
  readonly slug: CatalogSlug;
  readonly path: `/${CatalogSlug}`;
  readonly previewPath: `/preview/${CatalogSlug}`;
  readonly layer: CatalogLayerId;
  readonly navLabelKey:
    | "catalog.items.surfaces.nav"
    | "catalog.items.statuses.nav"
    | "catalog.items.typography.nav"
    | "catalog.items.button.nav"
    | "catalog.items.badge.nav"
    | "catalog.items.input.nav"
    | "catalog.items.dialog.nav"
    | "catalog.items.toast.nav"
    | "catalog.items.composer.nav"
    | "catalog.items.appShell.nav";
  readonly titleKey:
    | "catalog.items.surfaces.title"
    | "catalog.items.statuses.title"
    | "catalog.items.typography.title"
    | "catalog.items.button.title"
    | "catalog.items.badge.title"
    | "catalog.items.input.title"
    | "catalog.items.dialog.title"
    | "catalog.items.toast.title"
    | "catalog.items.composer.title"
    | "catalog.items.appShell.title";
  readonly descriptionKey:
    | "catalog.items.surfaces.description"
    | "catalog.items.statuses.description"
    | "catalog.items.typography.description"
    | "catalog.items.button.description"
    | "catalog.items.badge.description"
    | "catalog.items.input.description"
    | "catalog.items.dialog.description"
    | "catalog.items.toast.description"
    | "catalog.items.composer.description"
    | "catalog.items.appShell.description";
  readonly stageHeightClass: string;
  readonly edgeToEdge?: boolean;
}

export interface CatalogLayerGroup {
  readonly id: CatalogLayerId;
  readonly labelKey:
    | "catalog.layers.foundations"
    | "catalog.layers.primitives"
    | "catalog.layers.blocks"
    | "catalog.layers.layouts";
}

/** Ordered catalog layers displayed in the borderless navigation rail. */
export const CATALOG_LAYERS: readonly CatalogLayerGroup[] = [
  { id: "foundations", labelKey: "catalog.layers.foundations" },
  { id: "primitives", labelKey: "catalog.layers.primitives" },
  { id: "blocks", labelKey: "catalog.layers.blocks" },
  { id: "layouts", labelKey: "catalog.layers.layouts" },
];

const DEFAULT_CATALOG_ITEM: CatalogItem = {
  slug: "blocks/composer",
  path: "/blocks/composer",
  previewPath: "/preview/blocks/composer",
  layer: "blocks",
  navLabelKey: "catalog.items.composer.nav",
  titleKey: "catalog.items.composer.title",
  descriptionKey: "catalog.items.composer.description",
  stageHeightClass: "h-105",
};

/** Declarative component and foundation catalog registry. */
export const CATALOG_ITEMS: readonly CatalogItem[] = [
  {
    slug: "foundations/surfaces",
    path: "/foundations/surfaces",
    previewPath: "/preview/foundations/surfaces",
    layer: "foundations",
    navLabelKey: "catalog.items.surfaces.nav",
    titleKey: "catalog.items.surfaces.title",
    descriptionKey: "catalog.items.surfaces.description",
    stageHeightClass: "h-85",
  },
  {
    slug: "foundations/statuses",
    path: "/foundations/statuses",
    previewPath: "/preview/foundations/statuses",
    layer: "foundations",
    navLabelKey: "catalog.items.statuses.nav",
    titleKey: "catalog.items.statuses.title",
    descriptionKey: "catalog.items.statuses.description",
    stageHeightClass: "h-105",
  },
  {
    slug: "foundations/typography",
    path: "/foundations/typography",
    previewPath: "/preview/foundations/typography",
    layer: "foundations",
    navLabelKey: "catalog.items.typography.nav",
    titleKey: "catalog.items.typography.title",
    descriptionKey: "catalog.items.typography.description",
    stageHeightClass: "h-120",
  },
  {
    slug: "primitives/button",
    path: "/primitives/button",
    previewPath: "/preview/primitives/button",
    layer: "primitives",
    navLabelKey: "catalog.items.button.nav",
    titleKey: "catalog.items.button.title",
    descriptionKey: "catalog.items.button.description",
    stageHeightClass: "h-100",
  },
  {
    slug: "primitives/badge",
    path: "/primitives/badge",
    previewPath: "/preview/primitives/badge",
    layer: "primitives",
    navLabelKey: "catalog.items.badge.nav",
    titleKey: "catalog.items.badge.title",
    descriptionKey: "catalog.items.badge.description",
    stageHeightClass: "h-70",
  },
  {
    slug: "primitives/input",
    path: "/primitives/input",
    previewPath: "/preview/primitives/input",
    layer: "primitives",
    navLabelKey: "catalog.items.input.nav",
    titleKey: "catalog.items.input.title",
    descriptionKey: "catalog.items.input.description",
    stageHeightClass: "h-90",
  },
  {
    slug: "primitives/dialog",
    path: "/primitives/dialog",
    previewPath: "/preview/primitives/dialog",
    layer: "primitives",
    navLabelKey: "catalog.items.dialog.nav",
    titleKey: "catalog.items.dialog.title",
    descriptionKey: "catalog.items.dialog.description",
    stageHeightClass: "h-90",
  },
  {
    slug: "primitives/toast",
    path: "/primitives/toast",
    previewPath: "/preview/primitives/toast",
    layer: "primitives",
    navLabelKey: "catalog.items.toast.nav",
    titleKey: "catalog.items.toast.title",
    descriptionKey: "catalog.items.toast.description",
    stageHeightClass: "h-80",
  },
  DEFAULT_CATALOG_ITEM,
  {
    slug: "layouts/app-shell",
    path: "/layouts/app-shell",
    previewPath: "/preview/layouts/app-shell",
    layer: "layouts",
    navLabelKey: "catalog.items.appShell.nav",
    titleKey: "catalog.items.appShell.title",
    descriptionKey: "catalog.items.appShell.description",
    stageHeightClass: "h-130",
    edgeToEdge: true,
  },
];

/** Resolves a catalog item by slug, falling back to `blocks/composer` for unknown slugs. */
export const resolveCatalogItem = (slug: string): CatalogItem =>
  CATALOG_ITEMS.find((item) => item.slug === slug) ?? DEFAULT_CATALOG_ITEM;

/** Resolves a catalog item strictly by slug, returning `null` if not registered. */
export const findCatalogItemBySlug = (slug: string): CatalogItem | null =>
  CATALOG_ITEMS.find((item) => item.slug === slug) ?? null;

/** Returns the previous and next catalog items in registry order for sequential navigation. */
export const getAdjacentCatalogItems = (
  slug: CatalogSlug
): { previous: CatalogItem | null; next: CatalogItem | null } => {
  const index = CATALOG_ITEMS.findIndex((item) => item.slug === slug);
  if (index === -1) {
    return { previous: null, next: null };
  }
  return {
    previous: index > 0 ? (CATALOG_ITEMS[index - 1] ?? null) : null,
    next:
      index < CATALOG_ITEMS.length - 1
        ? (CATALOG_ITEMS[index + 1] ?? null)
        : null,
  };
};
