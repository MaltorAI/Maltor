import { describe, expect, it } from "vitest";

import {
  buildPreviewHref,
  buildWorkbenchHref,
  parseWorkbenchRoute,
} from "./routing";

describe("workbench routing and preview hrefs", () => {
  it("parses default Grid routes, Focus query state, and standalone /preview routes", () => {
    expect({
      root: parseWorkbenchRoute("/"),
      grid: parseWorkbenchRoute("/blocks/composer/"),
      focus: parseWorkbenchRoute(
        "/blocks/composer",
        "?mode=focus&case=Approval&vp=mobile"
      ),
      implicitFocusFromViewport: parseWorkbenchRoute(
        "/layouts/app-shell",
        "?vp=tablet"
      ),
      preview: parseWorkbenchRoute(
        "/preview/blocks/markdown",
        "?case=Incomplete+Syntax"
      ),
    }).toStrictEqual({
      root: {
        kind: "workbench",
        fixtureId: null,
        query: { mode: "grid", caseName: null, viewport: "desktop" },
      },
      grid: {
        kind: "workbench",
        fixtureId: "blocks/composer",
        query: { mode: "grid", caseName: null, viewport: "desktop" },
      },
      focus: {
        kind: "workbench",
        fixtureId: "blocks/composer",
        query: { mode: "focus", caseName: "Approval", viewport: "mobile" },
      },
      implicitFocusFromViewport: {
        kind: "workbench",
        fixtureId: "layouts/app-shell",
        query: { mode: "focus", caseName: null, viewport: "tablet" },
      },
      preview: {
        kind: "preview",
        fixtureId: "blocks/markdown",
        caseName: "Incomplete Syntax",
      },
    });
  });

  it("serializes minimal Grid hrefs, Focus hrefs, and /preview hrefs", () => {
    expect({
      gridDefault: buildWorkbenchHref("blocks/composer"),
      focusDesktop: buildWorkbenchHref("blocks/composer", {
        mode: "focus",
        caseName: "Ready",
        viewport: "desktop",
      }),
      focusMobile: buildWorkbenchHref("blocks/composer", {
        mode: "focus",
        caseName: "Long Draft & Path",
        viewport: "mobile",
      }),
      previewWithCase: buildPreviewHref("blocks/composer", "Ready"),
      previewBare: buildPreviewHref("blocks/composer"),
    }).toStrictEqual({
      gridDefault: "/blocks/composer",
      focusDesktop: "/blocks/composer?mode=focus&case=Ready",
      focusMobile:
        "/blocks/composer?mode=focus&case=Long+Draft+%26+Path&vp=mobile",
      previewWithCase: "/preview/blocks/composer?case=Ready",
      previewBare: "/preview/blocks/composer",
    });
  });
});
