import { describe, expect, it } from "vitest";

import {
  CATALOG_ENTRIES,
  CATALOG_LAYERS,
  findCatalogEntryBySlug,
  getAdjacentCatalogEntries,
  getVisibleCatalogLayers,
  resolveCatalogEntry,
} from "./registry";

const EXPECTED_PACKAGE_PRIMITIVES = [
  "attachment",
  "badge",
  "bubble",
  "button",
  "card",
  "collapsible",
  "dialog",
  "field",
  "input",
  "label",
  "marker",
  "message",
  "message-scroller",
  "popover",
  "resizable",
  "scroll-area",
  "select",
  "separator",
  "sheet",
  "switch",
  "tabs",
  "toast",
  "toggle",
  "toggle-group",
  "tooltip",
  "trace",
] as const;

describe("design-system catalog registry", () => {
  it("defines 5 ordered layers with empty reserved Scenarios hidden from visible layers", () => {
    expect({
      allLayers: CATALOG_LAYERS.map((layer) => layer.id),
      visibleLayers: getVisibleCatalogLayers().map((layer) => layer.id),
    }).toStrictEqual({
      allLayers: [
        "foundations",
        "components",
        "blocks",
        "layouts",
        "scenarios",
      ],
      visibleLayers: ["foundations", "components", "blocks", "layouts"],
    });
  });

  it("keeps slugs unique, paths aligned, and covers all 26 @maltor/ui primitives", () => {
    const slugs = CATALOG_ENTRIES.map((entry) => entry.slug);
    const covered = CATALOG_ENTRIES.flatMap(
      (entry) => entry.coveredPrimitives ?? []
    ).toSorted();

    expect({
      uniqueCount: new Set(slugs).size,
      totalCount: slugs.length,
      pathsAligned: CATALOG_ENTRIES.every(
        (entry) => entry.path === `/${entry.slug}`
      ),
      coveredPrimitives: covered,
    }).toStrictEqual({
      uniqueCount: slugs.length,
      totalCount: 39,
      pathsAligned: true,
      coveredPrimitives: [...EXPECTED_PACKAGE_PRIMITIVES],
    });
  });

  it("computes Prev/Next boundaries and falls back unknown slugs to introduction", () => {
    const [first] = CATALOG_ENTRIES;
    const last = CATALOG_ENTRIES.at(-1);
    expect({
      firstPrev:
        first === undefined
          ? undefined
          : getAdjacentCatalogEntries(first.slug).previous,
      lastNext:
        last === undefined
          ? undefined
          : getAdjacentCatalogEntries(last.slug).next,
      strictMissing: findCatalogEntryBySlug("components/non-existent"),
      fallbackSlug: resolveCatalogEntry("themes").slug,
    }).toStrictEqual({
      firstPrev: null,
      lastNext: null,
      strictMissing: null,
      fallbackSlug: "introduction",
    });
  });
});
