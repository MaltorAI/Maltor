import { describe, expect, it } from "vitest";

import type { FixtureModule } from "./fixtures";
import {
  buildFixtureCatalog,
  formatGroupLabel,
  parseFixtureModulePath,
  resolveFixture,
  resolveFixtureCase,
} from "./fixtures";

const noopCase = () => null;

describe("workbench fixture auto-discovery", () => {
  it("extracts group and name from folder-based fixture paths and ignores non-matching paths", () => {
    expect({
      nested: parseFixtureModulePath("../fixtures/blocks/composer.fixture.tsx"),
      relative: parseFixtureModulePath(
        "./fixtures/components/segmented-control.fixture.tsx"
      ),
      helper: parseFixtureModulePath("../fixtures/shared/code-toolbar.tsx"),
      rootFile: parseFixtureModulePath("../fixtures/orphan.fixture.tsx"),
      label: formatGroupLabel("custom-scenarios"),
    }).toStrictEqual({
      nested: { group: "blocks", name: "composer" },
      relative: { group: "components", name: "segmented-control" },
      helper: null,
      rootFile: null,
      label: "Custom Scenarios",
    });
  });

  it("orders known groups before custom groups, sorts fixtures alphabetically, and resolves cases", () => {
    const modules: Record<string, FixtureModule> = {
      "../fixtures/layouts/workspace-panes.fixture.tsx": {
        layout: "fullscreen",
        default: { Split: noopCase, Swapped: noopCase },
      },
      "../fixtures/blocks/markdown.fixture.tsx": {
        default: { Streaming: noopCase, Static: noopCase },
      },
      "../fixtures/scenarios/checkout.fixture.tsx": {
        default: { Happy: noopCase },
      },
      "../fixtures/foundations/colors.fixture.tsx": {
        default: { Elevation: noopCase },
      },
      "../fixtures/primitives/overview.fixture.tsx": {
        default: { Buttons: noopCase },
      },
      "../fixtures/components/color-chip.fixture.tsx": {
        default: { Default: noopCase },
      },
      "../fixtures/blocks/composer.fixture.tsx": {
        default: { Ready: noopCase, Approval: noopCase },
      },
      "../fixtures/blocks/empty.fixture.tsx": {
        default: {},
      },
    };

    const { fixtures, groups } = buildFixtureCatalog(modules);
    const composer = resolveFixture("blocks/composer", fixtures);
    const fallback = resolveFixture("blocks/missing", fixtures);

    expect({
      groupOrder: groups.map((group) => group.id),
      fixtureIds: fixtures.map((fixture) => fixture.id),
      workspaceLayout: resolveFixture("layouts/workspace-panes", fixtures)
        ?.layout,
      composerCase:
        composer === null
          ? null
          : resolveFixtureCase(composer, "Approval")?.name,
      composerFallbackCase:
        composer === null
          ? null
          : resolveFixtureCase(composer, "Unknown")?.name,
      fallbackId: fallback?.id ?? null,
    }).toStrictEqual({
      groupOrder: [
        "foundations",
        "primitives",
        "components",
        "blocks",
        "layouts",
        "scenarios",
      ],
      fixtureIds: [
        "foundations/colors",
        "primitives/overview",
        "components/color-chip",
        "blocks/composer",
        "blocks/markdown",
        "layouts/workspace-panes",
        "scenarios/checkout",
      ],
      workspaceLayout: "fullscreen",
      composerCase: "Approval",
      composerFallbackCase: "Ready",
      fallbackId: "foundations/colors",
    });
  });
});
