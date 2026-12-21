import { describe, expect, it } from "vitest";

import {
  CATALOG_ITEMS,
  CATALOG_LAYERS,
  findCatalogItemBySlug,
  getAdjacentCatalogItems,
  resolveCatalogItem,
} from "./registry";

describe("catalog registry", () => {
  it("registers all 4 layers and unique slugs with matching paths", () => {
    expect(CATALOG_LAYERS.map((layer) => layer.id)).toStrictEqual([
      "foundations",
      "primitives",
      "blocks",
      "layouts",
    ]);

    const slugs = CATALOG_ITEMS.map((item) => item.slug);
    expect(new Set(slugs).size).toBe(slugs.length);

    for (const item of CATALOG_ITEMS) {
      expect(item.path).toBe(`/${item.slug}`);
      expect(item.previewPath).toBe(`/preview/${item.slug}`);
    }
  });

  it("resolves adjacent navigation links at boundaries and middle entries", () => {
    const adjacentFirst = getAdjacentCatalogItems("foundations/surfaces");
    expect(adjacentFirst.previous).toBeNull();
    expect(adjacentFirst.next?.slug).toBe("foundations/statuses");

    const adjacentLast = getAdjacentCatalogItems("layouts/app-shell");
    expect(adjacentLast.next).toBeNull();
    expect(adjacentLast.previous?.slug).toBe("blocks/composer");
  });

  it("falls back unknown slugs to blocks/composer while findCatalogItemBySlug stays strict", () => {
    expect(findCatalogItemBySlug("unknown/item")).toBeNull();
    expect(resolveCatalogItem("unknown/item").slug).toBe("blocks/composer");
  });
});
