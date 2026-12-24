// @vitest-environment happy-dom

import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { CompactShell } from "./compact-shell";

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);

const requireEl = (root: ParentNode, selector: string): HTMLElement => {
  const el = root.querySelector(selector);
  if (!(el instanceof HTMLElement)) {
    throw new TypeError(`Expected HTMLElement matching "${selector}"`);
  }
  return el;
};

describe("compact-shell", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  it("renders sticky safe-area header, single-view stage, CSS keyboard inset, and opens nav + full-height inspect sheets", () => {
    act(() => {
      root.render(
        <CompactShell
          bottomBar={<div data-testid="bottom-bar">Tabs</div>}
          headerTitle={<span data-testid="mobile-title">Thread</span>}
          inspect={<div data-testid="inspect-body">Diff content</div>}
          inspectTitle="Changes"
          sidebar={<nav data-testid="nav-body">Threads</nav>}
          sidebarTitle="Navigation"
        >
          <div data-testid="main-stage">Chat Stream</div>
        </CompactShell>
      );
    });

    const shell = requireEl(container, '[data-slot="compact-shell"]');
    const header = requireEl(container, '[data-slot="compact-shell-header"]');
    const bottom = requireEl(container, '[data-slot="compact-shell-bottom"]');

    // Open slide-over navigation sheet.
    act(() => {
      requireEl(container, '[data-slot="compact-shell-nav-trigger"]').click();
    });
    const navSheetOpen =
      shell.dataset.sidebarOpen === "true" &&
      document.querySelector('[data-testid="nav-body"]') !== null;

    // Open full-height inspect sheet and close it via its close button.
    act(() => {
      requireEl(
        container,
        '[data-slot="compact-shell-inspect-trigger"]'
      ).click();
    });
    const inspectSheetOpen =
      shell.dataset.inspectOpen === "true" &&
      document.querySelector('[data-testid="inspect-body"]') !== null;

    act(() => {
      requireEl(document, '[data-slot="compact-shell-inspect-close"]').click();
    });
    const inspectClosedAfterClick = shell.dataset.inspectOpen === "false";

    expect({
      bottomHasSafeInset: bottom.classList.contains("shell-safe-bottom"),
      hasNoDesktopResizer:
        container.querySelector(
          '[role="separator"], [data-slot$="-resizer"]'
        ) === null,
      headerHasSafeTop: header.classList.contains("shell-safe-top"),
      inspectClosedAfterClick,
      inspectSheetOpen,
      navSheetOpen,
    }).toStrictEqual({
      bottomHasSafeInset: true,
      hasNoDesktopResizer: true,
      headerHasSafeTop: true,
      inspectClosedAfterClick: true,
      inspectSheetOpen: true,
      navSheetOpen: true,
    });
  });
});
