// @vitest-environment happy-dom

import {
  FilterHorizontalIcon,
  PencilEdit02Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { act, useEffect, useState } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Button } from "../components/ui/button";
import { TooltipProvider } from "../components/ui/tooltip";
import { WorkspaceShell, WorkspaceTitlebar } from "./workspace-shell";

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);

const requireEl = (root: ParentNode, selector: string): HTMLElement => {
  const el = root.querySelector(selector);
  if (!(el instanceof HTMLElement)) {
    throw new TypeError(`Expected HTMLElement matching "${selector}"`);
  }
  return el;
};

interface MockObserverRecord {
  notify: ResizeObserverCallback;
  observer: ResizeObserver;
  targets: Set<Element>;
}

const observerRecords: MockObserverRecord[] = [];
const OriginalResizeObserver = globalThis.ResizeObserver;

class MockResizeObserver implements ResizeObserver {
  private readonly record: MockObserverRecord;

  constructor(onResize: ResizeObserverCallback) {
    this.record = { notify: onResize, observer: this, targets: new Set() };
    observerRecords.push(this.record);
  }

  observe(target: Element): void {
    this.record.targets.add(target);
  }

  unobserve(target: Element): void {
    this.record.targets.delete(target);
  }

  disconnect(): void {
    this.record.targets.clear();
  }
}

const emitResize = (target: Element, width: number, height: number): void => {
  for (const record of observerRecords) {
    if (!record.targets.has(target)) {
      continue;
    }
    const entry: ResizeObserverEntry = {
      borderBoxSize: [],
      contentBoxSize: [],
      contentRect: {
        bottom: height,
        height,
        left: 0,
        right: width,
        toJSON: () => ({}),
        top: 0,
        width,
        x: 0,
        y: 0,
      },
      devicePixelContentBoxSize: [],
      target,
    };
    record.notify([entry], record.observer);
  }
};

describe("workspace-shell", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    observerRecords.length = 0;
    globalThis.ResizeObserver = MockResizeObserver;
    delete document.documentElement.dataset.resizing;
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    delete document.documentElement.dataset.resizing;
    globalThis.ResizeObserver = OriginalResizeObserver;
    vi.restoreAllMocks();
  });

  it("applies semantic titlebar insets, omits attribute when inheriting from html, and clears inset in fullscreen", () => {
    act(() => {
      root.render(
        <TooltipProvider delay={0}>
          <WorkspaceShell
            headerTitle={<span>Main</span>}
            sidebar={<div>Nav</div>}
            sidebarHeader={<span data-testid="brand">Maltor</span>}
            titlebarInset="leading"
          >
            <div>Canvas</div>
          </WorkspaceShell>
        </TooltipProvider>
      );
    });

    const shell = requireEl(container, '[data-slot="workspace-shell"]');
    const sidebarHeader = requireEl(
      container,
      '[data-slot="workspace-shell-sidebar-header"]'
    );
    const mainHeader = requireEl(
      container,
      '[data-slot="workspace-shell-header"]'
    );
    const leadingOpen = {
      insetAttr: shell.dataset.titlebarInset,
      mainHasInsetLeft: mainHeader.classList.contains(
        "shell-titlebar-inset-left"
      ),
      sidebarHasInsetLeft: sidebarHeader.classList.contains(
        "shell-titlebar-inset-left"
      ),
    };

    // Collapse sidebar: leading inset shifts onto the main header.
    act(() => {
      requireEl(
        container,
        '[data-slot="workspace-shell-sidebar-trigger"]'
      ).click();
    });
    const leadingCollapsedMainInset = requireEl(
      container,
      '[data-slot="workspace-shell-header"]'
    ).classList.contains("shell-titlebar-inset-left");

    // Fullscreen resets data-titlebar-inset to "none".
    act(() => {
      root.render(
        <TooltipProvider delay={0}>
          <WorkspaceShell
            isFullscreen
            sidebar={<div>Nav</div>}
            sidebarHeader={<span data-testid="brand">Maltor</span>}
            sidebarOpen
            titlebarInset="leading"
          >
            <div>Canvas</div>
          </WorkspaceShell>
        </TooltipProvider>
      );
    });
    const fullscreenInsetAttr = shell.dataset.titlebarInset;
    const fullscreenAttr = shell.dataset.fullscreen;

    // Trailing inset stamps "trailing" and applies right inset class.
    act(() => {
      root.render(
        <TooltipProvider delay={0}>
          <WorkspaceShell
            sidebar={<div>Nav</div>}
            sidebarOpen
            titlebarInset="trailing"
          >
            <div>Canvas</div>
          </WorkspaceShell>
        </TooltipProvider>
      );
    });
    const trailingState = {
      insetAttr: shell.dataset.titlebarInset,
      mainHasInsetRight: requireEl(
        container,
        '[data-slot="workspace-shell-header"]'
      ).classList.contains("shell-titlebar-inset-right"),
    };

    // Omitting titlebarInset removes the root attribute so CSS inherits from html[data-titlebar-inset].
    act(() => {
      root.render(
        <TooltipProvider delay={0}>
          <WorkspaceShell sidebar={<div>Nav</div>} sidebarOpen>
            <div>Canvas</div>
          </WorkspaceShell>
        </TooltipProvider>
      );
    });

    expect({
      fullscreenAttr,
      fullscreenInsetAttr,
      leadingCollapsedMainInset,
      leadingOpen,
      omittedHasAttr: Object.hasOwn(shell.dataset, "titlebarInset"),
      trailingState,
    }).toStrictEqual({
      fullscreenAttr: "true",
      fullscreenInsetAttr: "none",
      leadingCollapsedMainInset: true,
      leadingOpen: {
        insetAttr: "leading",
        mainHasInsetLeft: false,
        sidebarHasInsetLeft: true,
      },
      omittedHasAttr: false,
      trailingState: {
        insetAttr: "trailing",
        mainHasInsetRight: true,
      },
    });
  });

  it("stamps Tauri v2 data-tauri-drag-region deep/false when draggableTitlebar is enabled and strips them in fullscreen", () => {
    act(() => {
      root.render(
        <TooltipProvider delay={0}>
          <WorkspaceShell
            collapsedSidebarActions={
              <Button
                aria-label="New thread"
                data-testid="new-thread-action"
                size="icon-sm"
                type="button"
                variant="ghost"
              >
                <HugeiconsIcon aria-hidden="true" icon={PencilEdit02Icon} />
              </Button>
            }
            draggableTitlebar
            headerActions={<button type="button">Inspect</button>}
            headerLeading={<button type="button">Back</button>}
            headerTitle={<span>Workspace Title</span>}
            sidebar={<div>Nav</div>}
            sidebarHeader={<span>Maltor</span>}
            sidebarHeaderActions={
              <Button
                aria-label="Filter threads"
                data-testid="filter-action"
                size="icon-sm"
                type="button"
                variant="ghost"
              >
                <HugeiconsIcon aria-hidden="true" icon={FilterHorizontalIcon} />
              </Button>
            }
            toggleSidebarShortcut="⌘B"
          >
            <div>Canvas</div>
          </WorkspaceShell>
        </TooltipProvider>
      );
    });

    const sidebarHeader = requireEl(
      container,
      '[data-slot="workspace-shell-sidebar-header"]'
    );
    const sidebarHeaderActions = requireEl(
      container,
      '[data-slot="workspace-shell-sidebar-header-actions"]'
    );
    const mainHeader = requireEl(
      container,
      '[data-slot="workspace-shell-header"]'
    );
    const headerLeading = requireEl(
      container,
      '[data-slot="workspace-shell-header-leading"]'
    );
    const headerActions = requireEl(
      container,
      '[data-slot="workspace-shell-header-actions"]'
    );
    const titleSlot = requireEl(
      container,
      '[data-slot="workspace-shell-header-title"]'
    );

    const expandedDrag = {
      filterInSidebar:
        sidebarHeader.querySelector('[data-testid="filter-action"]') !== null,
      headerActionsDrag: headerActions.dataset.tauriDragRegion,
      headerLeadingDrag: headerLeading.dataset.tauriDragRegion,
      mainHeaderDrag: mainHeader.dataset.tauriDragRegion,
      sidebarActionsDrag: sidebarHeaderActions.dataset.tauriDragRegion,
      sidebarHeaderDrag: sidebarHeader.dataset.tauriDragRegion,
      titleDrag: titleSlot.dataset.tauriDragRegion,
    };

    // Collapse sidebar: collapsed controls opt out of drag.
    act(() => {
      requireEl(
        container,
        '[data-slot="workspace-shell-sidebar-trigger"]'
      ).click();
    });
    const collapsedControls = requireEl(
      container,
      '[data-slot="workspace-shell-collapsed-controls"]'
    );
    const collapsedDrag = {
      collapsedControlsDrag: collapsedControls.dataset.tauriDragRegion,
      filterHidden:
        container.querySelector('[data-testid="filter-action"]') === null,
      newThreadInCollapsed:
        collapsedControls.querySelector('[data-testid="new-thread-action"]') !==
        null,
    };

    // Drawer header keeps inset-left and drag region when open below 1024px (WC-04).
    act(() => {
      root.render(
        <TooltipProvider delay={0}>
          <WorkspaceShell
            draggableTitlebar
            layoutMode="drawer"
            sidebar={<div>Nav</div>}
            sidebarHeader={<span>Maltor</span>}
            sidebarOpen
            titlebarInset="leading"
          >
            <div>Canvas</div>
          </WorkspaceShell>
        </TooltipProvider>
      );
    });
    const drawerHeader = requireEl(
      document,
      '[data-slot="workspace-shell-drawer-header"]'
    );
    const drawerHeaderActions = requireEl(
      document,
      '[data-slot="workspace-shell-drawer-header-actions"]'
    );
    const drawerDrag = {
      actionsDrag: drawerHeaderActions.dataset.tauriDragRegion,
      hasInsetLeft: drawerHeader.classList.contains(
        "shell-titlebar-inset-left"
      ),
      headerDrag: drawerHeader.dataset.tauriDragRegion,
    };

    // Fullscreen strips drag attributes from headers.
    act(() => {
      root.render(
        <TooltipProvider delay={0}>
          <WorkspaceShell
            draggableTitlebar
            isFullscreen
            sidebar={<div>Nav</div>}
            sidebarHeader={<span>Maltor</span>}
            sidebarOpen
          >
            <div>Canvas</div>
          </WorkspaceShell>
        </TooltipProvider>
      );
    });

    expect({
      collapsedDrag,
      drawerDrag,
      expandedDrag,
      fullscreenMainHeaderDrag: requireEl(
        container,
        '[data-slot="workspace-shell-header"]'
      ).dataset.tauriDragRegion,
      fullscreenSidebarHeaderDrag: requireEl(
        container,
        '[data-slot="workspace-shell-sidebar-header"]'
      ).dataset.tauriDragRegion,
    }).toStrictEqual({
      collapsedDrag: {
        collapsedControlsDrag: "false",
        filterHidden: true,
        newThreadInCollapsed: true,
      },
      drawerDrag: {
        actionsDrag: "false",
        hasInsetLeft: true,
        headerDrag: "deep",
      },
      expandedDrag: {
        filterInSidebar: true,
        headerActionsDrag: "false",
        headerLeadingDrag: "false",
        mainHeaderDrag: "deep",
        sidebarActionsDrag: "false",
        sidebarHeaderDrag: "deep",
        titleDrag: undefined,
      },
      fullscreenMainHeaderDrag: undefined,
      fullscreenSidebarHeaderDrag: undefined,
    });
  });

  it("supports headlessStage with WorkspaceTitlebar delegating collapsed controls, insets, and compactHeaderActions", () => {
    act(() => {
      root.render(
        <TooltipProvider delay={0}>
          <WorkspaceShell
            collapsedSidebarActions={
              <Button
                aria-label="New thread"
                data-testid="headless-new-thread"
                size="icon-sm"
                type="button"
                variant="ghost"
              >
                <HugeiconsIcon aria-hidden="true" icon={PencilEdit02Icon} />
              </Button>
            }
            compactHeaderActions={
              <button data-testid="compact-action" type="button">
                Inspect
              </button>
            }
            headlessStage
            layoutMode="compact"
            sidebar={<div>Nav</div>}
            sidebarOpen={false}
            titlebarInset="none"
          >
            <div className="flex size-full">
              <WorkspaceTitlebar
                data-slot="left-col-bar"
                leadingEdge
                title={<span>Left Column</span>}
                trailingEdge={false}
              />
              <WorkspaceTitlebar
                data-slot="right-col-bar"
                leadingEdge={false}
                title={<span>Right Column</span>}
                trailingEdge
              />
            </div>
          </WorkspaceShell>
        </TooltipProvider>
      );
    });

    const leftBar = requireEl(container, '[data-slot="left-col-bar"]');
    const rightBar = requireEl(container, '[data-slot="right-col-bar"]');

    expect({
      spanningHeaderAbsent:
        container.querySelector('[data-slot="workspace-shell-header"]') ===
        null,
      leftBarHasInsetLeft: leftBar.classList.contains(
        "shell-titlebar-inset-left"
      ),
      leftBarHasToggle:
        leftBar.querySelector(
          '[data-slot="workspace-shell-sidebar-trigger"]'
        ) !== null,
      leftBarHasNewThread:
        leftBar.querySelector('[data-testid="headless-new-thread"]') !== null,
      rightBarHasInsetLeft: rightBar.classList.contains(
        "shell-titlebar-inset-left"
      ),
      rightBarHasInsetRight: rightBar.classList.contains(
        "shell-titlebar-inset-right"
      ),
      rightBarHasCompactAction:
        rightBar.querySelector('[data-testid="compact-action"]') !== null,
    }).toStrictEqual({
      spanningHeaderAbsent: true,
      leftBarHasInsetLeft: true,
      leftBarHasToggle: true,
      leftBarHasNewThread: true,
      rightBarHasInsetLeft: false,
      rightBarHasInsetRight: true,
      rightBarHasCompactAction: true,
    });
  });

  it("resizes docked sidebar via PaneResizer, locks document data-resizing while dragging, and resets on double-click", () => {
    const widths: number[] = [];

    act(() => {
      root.render(
        <TooltipProvider delay={0}>
          <WorkspaceShell
            onSidebarWidthChange={(w) => {
              widths.push(w);
            }}
            sidebar={<div>Nav</div>}
          >
            <div>Canvas</div>
          </WorkspaceShell>
        </TooltipProvider>
      );
    });

    const sidebar = requireEl(
      container,
      '[data-slot="workspace-shell-sidebar"]'
    );
    const resizer = requireEl(
      container,
      '[data-slot="workspace-shell-resizer"]'
    );

    expect(sidebar.style.width).toBe("248px");
    expect(resizer.getAttribute("role")).toBe("separator");

    let resizingDuringDrag: string | undefined;
    act(() => {
      resizer.dispatchEvent(
        new PointerEvent("pointerdown", {
          bubbles: true,
          button: 0,
          clientX: 248,
        })
      );
      resizingDuringDrag = document.documentElement.dataset.resizing;
      window.dispatchEvent(
        new PointerEvent("pointermove", { bubbles: true, clientX: 348 })
      );
      window.dispatchEvent(
        new PointerEvent("pointermove", { bubbles: true, clientX: 700 })
      );
      window.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
    });
    const resizingAfterDrag = document.documentElement.dataset.resizing;
    const afterDrag = sidebar.style.width;

    act(() => {
      resizer.dispatchEvent(
        new KeyboardEvent("keydown", { bubbles: true, key: "Home" })
      );
    });
    const afterHome = sidebar.style.width;

    act(() => {
      resizer.dispatchEvent(
        new KeyboardEvent("keydown", { bubbles: true, key: "ArrowRight" })
      );
    });
    const afterArrowRight = sidebar.style.width;

    act(() => {
      resizer.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    });
    const afterReset = sidebar.style.width;

    expect({
      afterArrowRight,
      afterDrag,
      afterHome,
      afterReset,
      callbackCount: widths.length,
      resizingAfterDrag,
      resizingDuringDrag,
    }).toStrictEqual({
      afterArrowRight: "224px",
      afterDrag: "400px",
      afterHome: "216px",
      afterReset: "248px",
      callbackCount: 5,
      resizingAfterDrag: undefined,
      resizingDuringDrag: "true",
    });
  });

  it("keeps children mounted across docked -> drawer -> compact -> docked transitions and respects allowCompact={false}", () => {
    const mountSpy = vi.fn<() => void>();

    const StatefulCanvas = () => {
      const [count, setCount] = useState(0);
      useEffect(() => {
        mountSpy();
      }, []);
      return (
        <button
          data-testid="canvas-counter"
          onClick={() => {
            setCount((prev) => prev + 1);
          }}
          type="button"
        >
          {count}
        </button>
      );
    };

    act(() => {
      root.render(
        <TooltipProvider delay={0}>
          <WorkspaceShell
            bottomBar={<div data-testid="bottom-bar">Tabs</div>}
            defaultSidebarOpen
            sidebar={<div data-testid="nav">Nav</div>}
          >
            <StatefulCanvas />
          </WorkspaceShell>
        </TooltipProvider>
      );
    });

    const shell = requireEl(container, '[data-slot="workspace-shell"]');
    const counterBtn = requireEl(container, '[data-testid="canvas-counter"]');
    act(() => {
      counterBtn.click();
    });

    act(() => {
      emitResize(shell, 820, 900);
    });
    const drawerState = {
      compact: shell.dataset.compact,
      dockedSidebarPresent:
        container.querySelector('[data-slot="workspace-shell-sidebar"]') !==
        null,
      layoutMode: shell.dataset.layoutMode,
      overlay: shell.dataset.sidebarOverlay,
    };

    act(() => {
      emitResize(shell, 640, 900);
    });
    const compactState = {
      bottomBarVisible:
        container.querySelector('[data-testid="bottom-bar"]') !== null,
      compact: shell.dataset.compact,
      layoutMode: shell.dataset.layoutMode,
      overlay: shell.dataset.sidebarOverlay,
    };

    act(() => {
      emitResize(shell, 1280, 900);
    });
    const restoredDockedState = {
      bottomBarVisible:
        container.querySelector('[data-testid="bottom-bar"]') !== null,
      compact: shell.dataset.compact,
      count: counterBtn.textContent,
      layoutMode: shell.dataset.layoutMode,
      sameNode:
        requireEl(container, '[data-testid="canvas-counter"]') === counterBtn,
    };

    // With allowCompact={false}, 640px/720px stays in "drawer" mode.
    act(() => {
      root.render(
        <TooltipProvider delay={0}>
          <WorkspaceShell
            allowCompact={false}
            bottomBar={<div data-testid="bottom-bar">Tabs</div>}
            sidebar={<div data-testid="nav">Nav</div>}
          >
            <StatefulCanvas />
          </WorkspaceShell>
        </TooltipProvider>
      );
    });
    act(() => {
      emitResize(shell, 640, 900);
    });
    const noCompact640 = shell.dataset.layoutMode;
    act(() => {
      emitResize(shell, 720, 900);
    });
    const noCompact720 = shell.dataset.layoutMode;

    expect({
      compactState,
      drawerState,
      mountCount: mountSpy.mock.calls.length,
      noCompact640,
      noCompact720,
      restoredDockedState,
    }).toStrictEqual({
      compactState: {
        bottomBarVisible: true,
        compact: "true",
        layoutMode: "compact",
        overlay: "true",
      },
      drawerState: {
        compact: "false",
        dockedSidebarPresent: false,
        layoutMode: "drawer",
        overlay: "true",
      },
      mountCount: 1,
      noCompact640: "drawer",
      noCompact720: "drawer",
      restoredDockedState: {
        bottomBarVisible: false,
        compact: "false",
        count: "1",
        layoutMode: "docked",
        sameNode: true,
      },
    });
  });

  it("keeps expanded sidebar toggle free of stuck popup aria-expanded background styling", () => {
    act(() => {
      root.render(
        <TooltipProvider>
          <WorkspaceShell
            layoutMode="docked"
            sidebar={<div>Nav</div>}
            sidebarOpen
            titlebarInset="leading"
          >
            <div>Stage</div>
          </WorkspaceShell>
        </TooltipProvider>
      );
    });

    const toggle = requireEl(
      container,
      '[data-slot="workspace-shell-sidebar-trigger"]'
    );
    const tokens = toggle.className.split(/\s+/u);

    expect({
      ariaExpanded: toggle.getAttribute("aria-expanded"),
      ariaHaspopup: toggle.getAttribute("aria-haspopup"),
      hasBareAriaExpandedBg: tokens.some((token) =>
        token.startsWith("aria-expanded:bg-")
      ),
      hasPopupScopedAriaExpandedBg: tokens.some((token) =>
        token.startsWith("aria-[haspopup]:aria-expanded:bg-")
      ),
    }).toStrictEqual({
      ariaExpanded: "true",
      ariaHaspopup: null,
      hasBareAriaExpandedBg: false,
      hasPopupScopedAriaExpandedBg: true,
    });
  });
});
