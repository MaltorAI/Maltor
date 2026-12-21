export type CatalogLayerId =
  | "foundations"
  | "components"
  | "blocks"
  | "layouts"
  | "scenarios";

export type ComponentCategory = "primitive" | "composite";

export type CatalogItemI18nKey =
  | "introduction"
  | "colors"
  | "codeTerminal"
  | "typography"
  | "sizing"
  | "materials"
  | "statuses"
  | "button"
  | "badge"
  | "card"
  | "input"
  | "dialog"
  | "popover"
  | "select"
  | "sheet"
  | "switch"
  | "tabs"
  | "toggle"
  | "toggleGroup"
  | "tooltip"
  | "separator"
  | "scrollArea"
  | "toast"
  | "composer"
  | "appShell";

export type CatalogSlug =
  | "introduction"
  | "foundations/colors"
  | "foundations/code-terminal"
  | "foundations/typography"
  | "foundations/sizing"
  | "foundations/materials"
  | "foundations/statuses"
  | "components/button"
  | "components/badge"
  | "components/card"
  | "components/input"
  | "components/dialog"
  | "components/popover"
  | "components/select"
  | "components/sheet"
  | "components/switch"
  | "components/tabs"
  | "components/toggle"
  | "components/toggle-group"
  | "components/tooltip"
  | "components/separator"
  | "components/scroll-area"
  | "components/toast"
  | "blocks/composer"
  | "layouts/app-shell";

export interface CatalogEntry {
  readonly slug: CatalogSlug;
  readonly path: `/${CatalogSlug}`;
  readonly previewPath?: `/preview/${CatalogSlug}`;
  readonly layer: CatalogLayerId;
  readonly category?: ComponentCategory;
  /** Formal read-only `@maltor/ui` module export path displayed in the page hero. */
  readonly exportPath: string;
  /** Covered `@maltor/ui/components/ui/*.tsx` files when one entry documents multiple related primitives. */
  readonly coveredPrimitives?: readonly string[];
  readonly i18nKey: CatalogItemI18nKey;
  readonly stageHeightClass?: string;
  readonly edgeToEdge?: boolean;
}

export interface CatalogLayerGroup {
  readonly id: CatalogLayerId;
  readonly labelKey: `catalog.layers.${CatalogLayerId}`;
}
