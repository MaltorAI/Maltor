export type CatalogLayerId =
  | "foundations"
  | "components"
  | "blocks"
  | "layouts"
  | "scenarios";

export type ComponentCategory = "primitive" | "composite";

export type CatalogOrigin =
  | "shadcn-nova"
  | "maltor-composite"
  | "maltor-block"
  | "maltor-layout";

export type MaltorExtensionSummaryKey =
  | "extensions.sidebarItemVariant"
  | "extensions.edgeFadeAndViewportRef"
  | "extensions.insetFocusRing"
  | "extensions.expandedHitTarget"
  | "extensions.seamlessHandleAppearance"
  | "extensions.imperativeRefExports"
  | "extensions.nonModalOverlayToggle"
  | "extensions.slidingTabsIndicator"
  | "extensions.unifiedFocusRing"
  | "extensions.semanticStatusToastIcons"
  | "extensions.directHookReexports";

export interface MaltorExtensionDoc {
  /** Must match `// @maltor-extension <id>:` in `packages/ui/src/components/ui/*.tsx`. */
  readonly id: string;
  readonly summaryKey: MaltorExtensionSummaryKey;
}

export type CatalogItemI18nKey =
  | "introduction"
  | "colors"
  | "codeTerminal"
  | "typography"
  | "sizing"
  | "materials"
  | "statuses"
  | "motion"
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
  | "resizable"
  | "toast"
  | "messageScroller"
  | "message"
  | "bubble"
  | "marker"
  | "trace"
  | "attachment"
  | "collapsible"
  | "segmentedControl"
  | "colorChip"
  | "composer"
  | "markdown"
  | "appShell"
  | "workspacePanes"
  | "sidebarRail";

export type CatalogSlug =
  | "introduction"
  | "foundations/colors"
  | "foundations/code-terminal"
  | "foundations/typography"
  | "foundations/sizing"
  | "foundations/materials"
  | "foundations/statuses"
  | "foundations/motion"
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
  | "components/resizable"
  | "components/toast"
  | "components/message-scroller"
  | "components/message"
  | "components/bubble"
  | "components/marker"
  | "components/trace"
  | "components/attachment"
  | "components/collapsible"
  | "components/segmented-control"
  | "components/color-chip"
  | "blocks/composer"
  | "blocks/markdown"
  | "layouts/app-shell"
  | "layouts/workspace-panes"
  | "layouts/sidebar-rail";

export interface CatalogEntry {
  readonly slug: CatalogSlug;
  readonly path: `/${CatalogSlug}`;
  readonly previewPath?: `/preview/${CatalogSlug}`;
  readonly layer: CatalogLayerId;
  readonly category?: ComponentCategory;
  readonly origin?: CatalogOrigin;
  /** Formal read-only `@maltor/ui` module export path displayed in the page hero. */
  readonly exportPath: string;
  /** Covered `@maltor/ui/components/ui/*.tsx` files when one entry documents multiple related primitives. */
  readonly coveredPrimitives?: readonly string[];
  /** Explicit documented project extensions over upstream `shadcn` primitives (enforced 1:1 by CI). */
  readonly maltorExtensions?: readonly MaltorExtensionDoc[];
  /** Primary semantic tokens consumed by this component, surfaced directly in the hero. */
  readonly tokens?: readonly string[];
  readonly i18nKey: CatalogItemI18nKey;
  readonly stageHeightClass?: string;
  readonly edgeToEdge?: boolean;
}

export interface CatalogLayerGroup {
  readonly id: CatalogLayerId;
  readonly labelKey: `catalog.layers.${CatalogLayerId}`;
}
