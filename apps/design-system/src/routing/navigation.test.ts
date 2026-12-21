import { describe, expect, it } from "vitest";

import { DEFAULT_CATALOG_PATH, parseWorkbenchRoute } from "./navigation";

describe("workbench route parsing", () => {
  it("resolves root path to default catalog landing", () => {
    expect(parseWorkbenchRoute("/")).toStrictEqual({
      kind: "catalog",
      slug: DEFAULT_CATALOG_PATH.slice(1),
    });
  });

  it("parses studio and catalog routes cleanly", () => {
    expect(parseWorkbenchRoute("/themes")).toStrictEqual({ kind: "themes" });
    expect(parseWorkbenchRoute("/fonts/")).toStrictEqual({ kind: "fonts" });
    expect(parseWorkbenchRoute("/primitives/button")).toStrictEqual({
      kind: "catalog",
      slug: "primitives/button",
    });
  });

  it("parses isolated preview routes with optional state query parameter", () => {
    expect(
      parseWorkbenchRoute("/preview/blocks/composer", "?state=approval")
    ).toStrictEqual({
      kind: "preview",
      slug: "blocks/composer",
      initialState: "approval",
    });
    expect(parseWorkbenchRoute("/preview/layouts/app-shell")).toStrictEqual({
      kind: "preview",
      slug: "layouts/app-shell",
      initialState: null,
    });
  });
});
