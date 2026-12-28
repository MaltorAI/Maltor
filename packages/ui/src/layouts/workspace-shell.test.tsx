// @vitest-environment happy-dom

import { IconAdjustmentsHorizontal, IconEdit } from "@tabler/icons-react";
import { act, useEffect, useState } from "react";
import { describe, expect, it, vi } from "vitest";

import { Button } from "../components/ui/button";
import { TooltipProvider } from "../components/ui/tooltip";
import { requireEl, setupDomHarness } from "../testing/render";
import { WorkspaceShell, WorkspaceTitlebar } from "./workspace-shell";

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

const StatefulSidebarProbe = ({
  onMount,
}: {
  readonly onMount: () => void;
}) => {
  const [count, setCount] = useState(0);
  useEffect(() => {
    onMount();
  }, [onMount]);
  return (
    <button
      data-testid="sidebar-counter"
      onClick={() => {
        setCount((prev) => prev + 1);
      }}
      type="button"
    >
      {count}
    </button>
  );
};

describe("workspace-shell", () => {
  const dom = setupDomHarness({
    beforeEach: () => {
      observerRecords.length = 0;
      globalThis.ResizeObserver = MockResizeObserver;
      delete document.documentElement.dataset.resizing;
    },
    afterEach: () => {
      delete document.documentElement.dataset.resizing;
      globalThis.ResizeObserver = OriginalResizeObserver;
      vi.restoreAllMocks();
    },
  });

  it("applies semantic titlebar insets, omits attribute when inheriting from html, and clears inset in fullscreen", () => {
    act(() => {
      dom.root.render(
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

    const shell = requireEl(dom.container, '[data-slot="workspace-shell"]');
    const sidebarHeader = requireEl(
      dom.container,
      '[data-slot="workspace-shell-sidebar-header"]'
    );
    const mainHeader = requireEl(
      dom.container,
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
        dom.container,
        '[data-slot="workspace-shell-sidebar-trigger"]'
      ).click();
    });
    const leadingCollapsedMainInset = requireEl(
      dom.container,
      '[data-slot="workspace-shell-header"]'
    ).classList.contains("shell-titlebar-inset-left");

    // Fullscreen resets data-titlebar-inset to "none".
    act(() => {
      dom.root.render(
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
      dom.root.render(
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
        dom.container,
        '[data-slot="workspace-shell-header"]'
      ).classList.contains("shell-titlebar-inset-right"),
    };

    // Omitting titlebarInset removes the root attribute so CSS inherits from html[data-titlebar-inset].
    act(() => {
      dom.root.render(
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

  it("stamps semantic data-window-drag true/false when draggableTitlebar is enabled and omits them when disabled or fullscreen", () => {
    act(() => {
      dom.root.render(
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
                <IconEdit aria-hidden="true" />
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
                <IconAdjustmentsHorizontal aria-hidden="true" />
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
      dom.container,
      '[data-slot="workspace-shell-sidebar-header"]'
    );
    const sidebarHeaderActions = requireEl(
      dom.container,
      '[data-slot="workspace-shell-sidebar-header-actions"]'
    );
    const mainHeader = requireEl(
      dom.container,
      '[data-slot="workspace-shell-header"]'
    );
    const headerLeading = requireEl(
      dom.container,
      '[data-slot="workspace-shell-header-leading"]'
    );
    const headerActions = requireEl(
      dom.container,
      '[data-slot="workspace-shell-header-actions"]'
    );
    const titleSlot = requireEl(
      dom.container,
      '[data-slot="workspace-shell-header-title"]'
    );

    const expandedDrag = {
      filterInSidebar:
        sidebarHeader.querySelector('[data-testid="filter-action"]') !== null,
      headerActionsDrag: headerActions.dataset.windowDrag,
      headerLeadingDrag: headerLeading.dataset.windowDrag,
      mainHeaderDrag: mainHeader.dataset.windowDrag,
      resizerDrag: requireEl(
        dom.container,
        '[data-slot="workspace-shell-resizer"]'
      ).dataset.windowDrag,
      sidebarActionsDrag: sidebarHeaderActions.dataset.windowDrag,
      sidebarHeaderDrag: sidebarHeader.dataset.windowDrag,
      tauriDragNodes: [...document.querySelectorAll("*")].filter((el) =>
        el.getAttributeNames().some((attr) => attr.includes("tauri-drag"))
      ).length,
      titleDrag: titleSlot.dataset.windowDrag,
    };

    // Collapse sidebar: collapsed controls opt out of drag.
    act(() => {
      requireEl(
        dom.container,
        '[data-slot="workspace-shell-sidebar-trigger"]'
      ).click();
    });
    const collapsedControls = requireEl(
      dom.container,
      '[data-slot="workspace-shell-collapsed-controls"]'
    );
    const collapsedDrag = {
      collapsedControlsDrag: collapsedControls.dataset.windowDrag,
      filterHidden:
        dom.container.querySelector('[data-testid="filter-action"]') === null,
      newThreadInCollapsed:
        collapsedControls.querySelector('[data-testid="new-thread-action"]') !==
        null,
    };

    // Drawer header keeps inset-left, drag region, and synced sidebar width when open below 1024px (WC-04).
    act(() => {
      dom.root.render(
        <TooltipProvider delay={0}>
          <WorkspaceShell
            draggableTitlebar
            layoutMode="drawer"
            sidebar={<div>Nav</div>}
            sidebarHeader={<span>Maltor</span>}
            sidebarHeaderActions={
              <button data-testid="drawer-filter" type="button">
                Filter
              </button>
            }
            sidebarOpen
            titlebarInset="leading"
          >
            <div>Canvas</div>
          </WorkspaceShell>
        </TooltipProvider>
      );
    });
    const drawer = requireEl(document, '[data-slot="workspace-shell-drawer"]');
    const drawerHeader = requireEl(
      document,
      '[data-slot="workspace-shell-drawer-header"]'
    );
    const drawerHeaderActions = requireEl(
      document,
      '[data-slot="workspace-shell-drawer-header-actions"]'
    );
    const drawerDrag = {
      actionsDrag: drawerHeaderActions.dataset.windowDrag,
      drawerWidth: drawer.style.width,
      hasInsetLeft: drawerHeader.classList.contains(
        "shell-titlebar-inset-left"
      ),
      headerDrag: drawerHeader.dataset.windowDrag,
      triggerCount: document.querySelectorAll(
        '[data-slot="workspace-shell-sidebar-trigger"]'
      ).length,
    };

    // Fullscreen strips drag attributes from headers.
    act(() => {
      dom.root.render(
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
    const fullscreenMainHeaderDrag = requireEl(
      dom.container,
      '[data-slot="workspace-shell-header"]'
    ).dataset.windowDrag;
    const fullscreenSidebarHeaderDrag = requireEl(
      dom.container,
      '[data-slot="workspace-shell-sidebar-header"]'
    ).dataset.windowDrag;

    // Disabling draggableTitlebar omits data-window-drag on headers and action wrappers.
    act(() => {
      dom.root.render(
        <TooltipProvider delay={0}>
          <WorkspaceShell
            draggableTitlebar={false}
            headerActions={<button type="button">Inspect</button>}
            headerLeading={<button type="button">Back</button>}
            sidebar={<div>Nav</div>}
            sidebarHeader={<span>Maltor</span>}
            sidebarHeaderActions={<button type="button">Filter</button>}
            sidebarOpen
          >
            <div>Canvas</div>
          </WorkspaceShell>
        </TooltipProvider>
      );
    });
    const disabledDrag = {
      headerActionsDrag: requireEl(
        dom.container,
        '[data-slot="workspace-shell-header-actions"]'
      ).dataset.windowDrag,
      headerLeadingDrag: requireEl(
        dom.container,
        '[data-slot="workspace-shell-header-leading"]'
      ).dataset.windowDrag,
      mainHeaderDrag: requireEl(
        dom.container,
        '[data-slot="workspace-shell-header"]'
      ).dataset.windowDrag,
      sidebarActionsDrag: requireEl(
        dom.container,
        '[data-slot="workspace-shell-sidebar-header-actions"]'
      ).dataset.windowDrag,
      sidebarHeaderDrag: requireEl(
        dom.container,
        '[data-slot="workspace-shell-sidebar-header"]'
      ).dataset.windowDrag,
    };

    expect({
      collapsedDrag,
      disabledDrag,
      drawerDrag,
      expandedDrag,
      fullscreenMainHeaderDrag,
      fullscreenSidebarHeaderDrag,
    }).toStrictEqual({
      collapsedDrag: {
        collapsedControlsDrag: "false",
        filterHidden: true,
        newThreadInCollapsed: true,
      },
      disabledDrag: {
        headerActionsDrag: undefined,
        headerLeadingDrag: undefined,
        mainHeaderDrag: undefined,
        sidebarActionsDrag: undefined,
        sidebarHeaderDrag: undefined,
      },
      drawerDrag: {
        actionsDrag: "false",
        drawerWidth: "248px",
        hasInsetLeft: true,
        headerDrag: "true",
        triggerCount: 1,
      },
      expandedDrag: {
        filterInSidebar: true,
        headerActionsDrag: "false",
        headerLeadingDrag: "false",
        mainHeaderDrag: "true",
        resizerDrag: "false",
        sidebarActionsDrag: "false",
        sidebarHeaderDrag: "true",
        tauriDragNodes: 0,
        titleDrag: undefined,
      },
      fullscreenMainHeaderDrag: undefined,
      fullscreenSidebarHeaderDrag: undefined,
    });
  });

  it("supports headlessStage with WorkspaceTitlebar delegating collapsed controls, insets, and compactHeaderActions", () => {
    act(() => {
      dom.root.render(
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
                <IconEdit aria-hidden="true" />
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

    const leftBar = requireEl(dom.container, '[data-slot="left-col-bar"]');
    const rightBar = requireEl(dom.container, '[data-slot="right-col-bar"]');

    expect({
      spanningHeaderAbsent:
        dom.container.querySelector('[data-slot="workspace-shell-header"]') ===
        null,
      leftBarHasInsetLeft: leftBar.classList.contains(
        "shell-titlebar-inset-left"
      ),
      leftBarHasToggle:
        dom.container.querySelector(
          '[data-slot="workspace-shell-pinned-controls"] [data-slot="workspace-shell-sidebar-trigger"]'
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
      dom.root.render(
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
      dom.container,
      '[data-slot="workspace-shell-sidebar"]'
    );
    const resizer = requireEl(
      dom.container,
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
      dom.root.render(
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

    const shell = requireEl(dom.container, '[data-slot="workspace-shell"]');
    const counterBtn = requireEl(
      dom.container,
      '[data-testid="canvas-counter"]'
    );
    act(() => {
      counterBtn.click();
    });

    act(() => {
      emitResize(shell, 820, 900);
    });
    const drawerState = {
      compact: shell.dataset.compact,
      dockedSidebarPresent:
        dom.container.querySelector('[data-slot="workspace-shell-sidebar"]') !==
        null,
      layoutMode: shell.dataset.layoutMode,
      overlay: shell.dataset.sidebarOverlay,
    };

    act(() => {
      emitResize(shell, 640, 900);
    });
    const compactState = {
      bottomBarVisible:
        dom.container.querySelector('[data-testid="bottom-bar"]') !== null,
      compact: shell.dataset.compact,
      layoutMode: shell.dataset.layoutMode,
      overlay: shell.dataset.sidebarOverlay,
    };

    act(() => {
      emitResize(shell, 1280, 900);
    });
    const restoredDockedState = {
      bottomBarVisible:
        dom.container.querySelector('[data-testid="bottom-bar"]') !== null,
      compact: shell.dataset.compact,
      count: counterBtn.textContent,
      layoutMode: shell.dataset.layoutMode,
      sameNode:
        requireEl(dom.container, '[data-testid="canvas-counter"]') ===
        counterBtn,
    };

    // With allowCompact={false}, 640px/720px stays in "drawer" mode.
    act(() => {
      dom.root.render(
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
      dom.root.render(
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
      dom.container,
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

  it("keeps docked sidebar mounted across collapse/re-open with inert closed state and unmounted header actions", () => {
    const sidebarMounts = vi.fn<() => void>();

    const renderDocked = (sidebarOpen: boolean) => {
      act(() => {
        dom.root.render(
          <TooltipProvider delay={0}>
            <WorkspaceShell
              collapsedSidebarActions={
                <Button
                  aria-label="New thread"
                  data-testid="docked-new-thread"
                  size="icon-sm"
                  type="button"
                  variant="ghost"
                >
                  <IconEdit aria-hidden="true" />
                </Button>
              }
              draggableTitlebar
              layoutMode="docked"
              sidebar={<StatefulSidebarProbe onMount={sidebarMounts} />}
              sidebarHeader={<span>Maltor</span>}
              sidebarHeaderActions={
                <Button
                  aria-label="Filter threads"
                  data-testid="docked-filter"
                  size="icon-sm"
                  type="button"
                  variant="ghost"
                >
                  <IconAdjustmentsHorizontal aria-hidden="true" />
                </Button>
              }
              sidebarOpen={sidebarOpen}
              titlebarInset="leading"
            >
              <div>Canvas</div>
            </WorkspaceShell>
          </TooltipProvider>
        );
      });
    };

    renderDocked(true);
    const sidebar = requireEl(
      dom.container,
      '[data-slot="workspace-shell-sidebar"]'
    );
    const sidebarCounter = requireEl(
      dom.container,
      '[data-testid="sidebar-counter"]'
    );
    act(() => {
      sidebarCounter.click();
    });

    const openState = {
      ariaHidden: sidebar.getAttribute("aria-hidden"),
      dataState: sidebar.dataset.state,
      hasHeaderActions:
        sidebar.querySelector(
          '[data-slot="workspace-shell-sidebar-header-actions"]'
        ) !== null,
      inert: sidebar.hasAttribute("inert"),
      resizerHidden: requireEl(
        dom.container,
        '[data-slot="workspace-shell-resizer"]'
      ).classList.contains("hidden"),
      triggerCount: dom.container.querySelectorAll(
        '[data-slot="workspace-shell-sidebar-trigger"]'
      ).length,
      width: sidebar.style.width,
    };

    renderDocked(false);
    const closedState = {
      ariaHidden: sidebar.getAttribute("aria-hidden"),
      dataState: sidebar.dataset.state,
      filterPresent:
        dom.container.querySelector('[data-testid="docked-filter"]') !== null,
      hasHeaderActions:
        sidebar.querySelector(
          '[data-slot="workspace-shell-sidebar-header-actions"]'
        ) !== null,
      inert: sidebar.hasAttribute("inert"),
      resizerHidden: requireEl(
        dom.container,
        '[data-slot="workspace-shell-resizer"]'
      ).classList.contains("hidden"),
      sameSidebarNode:
        requireEl(dom.container, '[data-slot="workspace-shell-sidebar"]') ===
        sidebar,
      sidebarHeaderDrag: requireEl(
        dom.container,
        '[data-slot="workspace-shell-sidebar-header"]'
      ).dataset.windowDrag,
      triggerCount: dom.container.querySelectorAll(
        '[data-slot="workspace-shell-sidebar-trigger"]'
      ).length,
      width: sidebar.style.width,
    };

    renderDocked(true);
    const reopenedState = {
      ariaHidden: sidebar.getAttribute("aria-hidden"),
      count: sidebarCounter.textContent,
      dataState: sidebar.dataset.state,
      inert: sidebar.hasAttribute("inert"),
      mountCount: sidebarMounts.mock.calls.length,
      sameCounterNode:
        requireEl(dom.container, '[data-testid="sidebar-counter"]') ===
        sidebarCounter,
      width: sidebar.style.width,
    };

    expect({ closedState, openState, reopenedState }).toStrictEqual({
      closedState: {
        ariaHidden: "true",
        dataState: "closed",
        filterPresent: false,
        hasHeaderActions: false,
        inert: true,
        resizerHidden: true,
        sameSidebarNode: true,
        sidebarHeaderDrag: undefined,
        triggerCount: 1,
        width: "0px",
      },
      openState: {
        ariaHidden: null,
        dataState: "open",
        hasHeaderActions: true,
        inert: false,
        resizerHidden: false,
        triggerCount: 1,
        width: "248px",
      },
      reopenedState: {
        ariaHidden: null,
        count: "1",
        dataState: "open",
        inert: false,
        mountCount: 1,
        sameCounterNode: true,
        width: "248px",
      },
    });
  });

  it("keeps pinned toggle after titlebar containers in DOM order and stamps pinned spacers no-drag when draggable", () => {
    const cases: readonly {
      readonly name: string;
      readonly layoutMode: "docked" | "drawer";
      readonly sidebarOpen: boolean;
      readonly draggableTitlebar: boolean;
      readonly isFullscreen: boolean;
      readonly headlessStage: boolean;
      readonly expectedSpacerDrag: "false" | undefined;
    }[] = [
      {
        draggableTitlebar: true,
        expectedSpacerDrag: "false",
        headlessStage: false,
        isFullscreen: false,
        layoutMode: "docked",
        name: "docked-open",
        sidebarOpen: true,
      },
      {
        draggableTitlebar: true,
        expectedSpacerDrag: "false",
        headlessStage: false,
        isFullscreen: false,
        layoutMode: "docked",
        name: "docked-collapsed",
        sidebarOpen: false,
      },
      {
        draggableTitlebar: true,
        expectedSpacerDrag: "false",
        headlessStage: false,
        isFullscreen: false,
        layoutMode: "drawer",
        name: "drawer-open",
        sidebarOpen: true,
      },
      {
        draggableTitlebar: true,
        expectedSpacerDrag: "false",
        headlessStage: true,
        isFullscreen: false,
        layoutMode: "docked",
        name: "headless-stage",
        sidebarOpen: true,
      },
      {
        draggableTitlebar: true,
        expectedSpacerDrag: undefined,
        headlessStage: false,
        isFullscreen: true,
        layoutMode: "docked",
        name: "fullscreen",
        sidebarOpen: true,
      },
      {
        draggableTitlebar: false,
        expectedSpacerDrag: undefined,
        headlessStage: false,
        isFullscreen: false,
        layoutMode: "docked",
        name: "drag-disabled",
        sidebarOpen: true,
      },
    ];

    const results = cases.map((testCase) => {
      act(() => {
        dom.root.render(
          <TooltipProvider delay={0}>
            <WorkspaceShell
              draggableTitlebar={testCase.draggableTitlebar}
              headlessStage={testCase.headlessStage}
              isFullscreen={testCase.isFullscreen}
              layoutMode={testCase.layoutMode}
              sidebar={<div>Nav</div>}
              sidebarHeader={<span>Maltor</span>}
              sidebarOpen={testCase.sidebarOpen}
              titlebarInset="leading"
            >
              <div>Canvas</div>
            </WorkspaceShell>
          </TooltipProvider>
        );
      });

      const pinnedControls = requireEl(
        dom.container,
        '[data-slot="workspace-shell-pinned-controls"]'
      );
      const spacers = [
        ...dom.container.querySelectorAll(
          '[data-slot="workspace-shell-pinned-spacer"]'
        ),
      ].filter((el): el is HTMLElement => el instanceof HTMLElement);
      const precededBy = (selector: string): boolean | null => {
        const target = dom.container.querySelector(selector);
        if (!(target instanceof HTMLElement)) {
          return null;
        }
        return (
          target.compareDocumentPosition(pinnedControls) ===
          Node.DOCUMENT_POSITION_FOLLOWING
        );
      };

      const drawerBackdrop = dom.container.querySelector(
        '[data-slot="workspace-shell-drawer-backdrop"]'
      );

      return {
        afterDrawer: precededBy('[data-slot="workspace-shell-drawer"]'),
        afterMain: precededBy('[data-slot="workspace-shell-main"]'),
        afterSidebar: precededBy('[data-slot="workspace-shell-sidebar"]'),
        drawerBackdropDrag:
          drawerBackdrop instanceof HTMLElement
            ? drawerBackdrop.dataset.windowDrag
            : null,
        name: testCase.name,
        spacerCountPositive: spacers.length > 0,
        spacerDragMatches: spacers.every((spacer) =>
          testCase.expectedSpacerDrag === undefined
            ? !Object.hasOwn(spacer.dataset, "windowDrag")
            : spacer.dataset.windowDrag === testCase.expectedSpacerDrag
        ),
      };
    });

    expect(results).toStrictEqual([
      {
        afterDrawer: null,
        afterMain: true,
        afterSidebar: true,
        drawerBackdropDrag: null,
        name: "docked-open",
        spacerCountPositive: true,
        spacerDragMatches: true,
      },
      {
        afterDrawer: null,
        afterMain: true,
        afterSidebar: true,
        drawerBackdropDrag: null,
        name: "docked-collapsed",
        spacerCountPositive: true,
        spacerDragMatches: true,
      },
      {
        afterDrawer: true,
        afterMain: true,
        afterSidebar: null,
        drawerBackdropDrag: "false",
        name: "drawer-open",
        spacerCountPositive: true,
        spacerDragMatches: true,
      },
      {
        afterDrawer: null,
        afterMain: true,
        afterSidebar: true,
        drawerBackdropDrag: null,
        name: "headless-stage",
        spacerCountPositive: true,
        spacerDragMatches: true,
      },
      {
        afterDrawer: null,
        afterMain: true,
        afterSidebar: true,
        drawerBackdropDrag: null,
        name: "fullscreen",
        spacerCountPositive: true,
        spacerDragMatches: true,
      },
      {
        afterDrawer: null,
        afterMain: true,
        afterSidebar: true,
        drawerBackdropDrag: null,
        name: "drag-disabled",
        spacerCountPositive: true,
        spacerDragMatches: true,
      },
    ]);
  });
});
