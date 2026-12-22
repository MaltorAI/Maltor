import { describe, expect, it } from "vitest";

import { parseWorkbenchRoute } from "./navigation";
import { parsePreviewQuery, serializePreviewQuery } from "./query";

describe("design-system routing and preview query contract", () => {
  it("routes root to introduction and removes legacy /themes and /fonts special kinds", () => {
    expect({
      root: parseWorkbenchRoute("/"),
      intro: parseWorkbenchRoute("/introduction/"),
      component: parseWorkbenchRoute("/components/button"),
      legacyThemes: parseWorkbenchRoute("/themes"),
      legacyFonts: parseWorkbenchRoute("/fonts"),
    }).toStrictEqual({
      root: {
        kind: "doc",
        slug: "introduction",
        query: { state: null, variant: null, breakMode: false, viewport: null },
      },
      intro: {
        kind: "doc",
        slug: "introduction",
        query: { state: null, variant: null, breakMode: false, viewport: null },
      },
      component: {
        kind: "doc",
        slug: "components/button",
        query: { state: null, variant: null, breakMode: false, viewport: null },
      },
      legacyThemes: {
        kind: "doc",
        slug: "themes",
        query: { state: null, variant: null, breakMode: false, viewport: null },
      },
      legacyFonts: {
        kind: "doc",
        slug: "fonts",
        query: { state: null, variant: null, breakMode: false, viewport: null },
      },
    });
  });

  it("parses canonical __state, __variant, __break, __viewport and legacy state fallback", () => {
    expect({
      canonical: parseWorkbenchRoute(
        "/preview/blocks/composer",
        "?__state=approval&__variant=compact&__break=1&__viewport=mobile"
      ),
      legacyState: parsePreviewQuery("?state=streaming"),
      precedence: parsePreviewQuery("?state=old&__state=error&__break=true"),
      serialized: serializePreviewQuery({
        state: "approval",
        variant: "compact",
        breakMode: true,
        viewport: "mobile",
      }),
      mediumViewport: parsePreviewQuery("?__viewport=medium"),
      serializedMedium: serializePreviewQuery({
        viewport: "medium",
      }),
      serializedDesktop: serializePreviewQuery({
        state: null,
        viewport: "desktop",
      }),
    }).toStrictEqual({
      canonical: {
        kind: "preview",
        slug: "blocks/composer",
        query: {
          state: "approval",
          variant: "compact",
          breakMode: true,
          viewport: "mobile",
        },
      },
      legacyState: {
        state: "streaming",
        variant: null,
        breakMode: false,
        viewport: null,
      },
      precedence: {
        state: "error",
        variant: null,
        breakMode: true,
        viewport: null,
      },
      serialized:
        "?__state=approval&__variant=compact&__break=1&__viewport=mobile",
      mediumViewport: {
        state: null,
        variant: null,
        breakMode: false,
        viewport: "medium",
      },
      serializedMedium: "?__viewport=medium",
      serializedDesktop: "",
    });
  });
});
