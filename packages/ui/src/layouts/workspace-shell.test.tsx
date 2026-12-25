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
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    globalThis.ResizeObserver = OriginalResizeObserver;
    vi.restoreAllMocks();
  });

  it("applies zoom-locked chrome insets, shows macOS sidebar identity beside traffic lights, and releases insets in fullscreen", () => {
    act(() => {
      root.render(
        <TooltipProvider delay={0}>
          <WorkspaceShell
            chrome="mac-desktop"
            headerTitle={<span>Main</span>}
            sidebar={<div>Nav</div>}
            sidebarHeader={<span data-testid="brand">Maltor</span>}
          >
            <div>Canvas</div>
          </WorkspaceShell>
        </TooltipProvider>
      );
    });

    const macSidebarHeader = requireEl(
      container,
      '[data-slot="workspace-shell-sidebar-header"]'
    );
    const macMainHeader = requireEl(
      container,
      '[data-slot="workspace-shell-header"]'
    );
    const macOpenState = {
      brandVisibleBesideTrafficLights:
        container.querySelector('[data-testid="brand"]') !== null,
      mainHasMacInset: macMainHeader.classList.contains(
        "shell-titlebar-mac-left"
      ),
      sidebarHasMacInset: macSidebarHeader.classList.contains(
        "shell-titlebar-mac-left"
      ),
    };

    // Collapse sidebar: macOS traffic-light reservation shifts to the main header.
    act(() => {
      requireEl(
        container,
        '[data-slot="workspace-shell-sidebar-trigger"]'
      ).click();
    });
    const macCollapsedMainInset = requireEl(
      container,
      '[data-slot="workspace-shell-header"]'
    ).classList.contains("shell-titlebar-mac-left");

    // Fullscreen releases traffic-light reservation and reveals sidebar identity when open.
    act(() => {
      root.render(
        <TooltipProvider delay={0}>
          <WorkspaceShell
            chrome="mac-desktop"
            isFullscreen
            sidebar={<div>Nav</div>}
            sidebarHeader={<span data-testid="brand">Maltor</span>}
            sidebarOpen
          >
            <div>Canvas</div>
          </WorkspaceShell>
        </TooltipProvider>
      );
    });
    const macFullscreenState = {
      brandVisibleInFullscreen:
        container.querySelector('[data-testid="brand"]') !== null,
      sidebarHasMacInset: requireEl(
        container,
        '[data-slot="workspace-shell-sidebar-header"]'
      ).classList.contains("shell-titlebar-mac-left"),
      sidebarAlignedAt16px: requireEl(
        container,
        '[data-slot="workspace-shell-sidebar-header"]'
      ).classList.contains("pl-4"),
    };

    // Windows WCO reserves right-side WCO and releases in fullscreen.
    act(() => {
      root.render(
        <TooltipProvider delay={0}>
          <WorkspaceShell
            chrome="windows-desktop"
            sidebar={<div>Nav</div>}
            sidebarHeader={<span data-testid="brand">Maltor</span>}
            sidebarOpen
          >
            <div>Canvas</div>
          </WorkspaceShell>
        </TooltipProvider>
      );
    });
    const winHeader = requireEl(
      container,
      '[data-slot="workspace-shell-header"]'
    );
    const winHasWcoRight = winHeader.classList.contains(
      "shell-titlebar-wco-right"
    );
    const winBrandVisible =
      container.querySelector('[data-testid="brand"]') !== null;

    act(() => {
      root.render(
        <TooltipProvider delay={0}>
          <WorkspaceShell
            chrome="windows-desktop"
            isFullscreen
            sidebar={<div>Nav</div>}
            sidebarOpen
          >
            <div>Canvas</div>
          </WorkspaceShell>
        </TooltipProvider>
      );
    });
    const winFullscreenWcoRight = requireEl(
      container,
      '[data-slot="workspace-shell-header"]'
    ).classList.contains("shell-titlebar-wco-right");

    // Linux uses native OS decorations and reserves neither mac-left nor WCO-right.
    act(() => {
      root.render(
        <TooltipProvider delay={0}>
          <WorkspaceShell
            chrome="linux-desktop"
            sidebar={<div>Nav</div>}
            sidebarHeader={<span data-testid="brand">Maltor</span>}
            sidebarOpen
          >
            <div>Canvas</div>
          </WorkspaceShell>
        </TooltipProvider>
      );
    });
    const linuxSidebarHeader = requireEl(
      container,
      '[data-slot="workspace-shell-sidebar-header"]'
    );
    const linuxMainHeader = requireEl(
      container,
      '[data-slot="workspace-shell-header"]'
    );

    // Web chrome has zero native window-control inset and aligns brand at pl-4 (16px).
    act(() => {
      root.render(
        <TooltipProvider delay={0}>
          <WorkspaceShell
            chrome="web"
            sidebar={<div>Nav</div>}
            sidebarHeader={<span data-testid="brand">Maltor</span>}
            sidebarOpen
          >
            <div>Canvas</div>
          </WorkspaceShell>
        </TooltipProvider>
      );
    });
    const webSidebarHeader = requireEl(
      container,
      '[data-slot="workspace-shell-sidebar-header"]'
    );
    const webMainHeader = requireEl(
      container,
      '[data-slot="workspace-shell-header"]'
    );

    expect({
      linuxAlignedAt16px: linuxSidebarHeader.classList.contains("pl-4"),
      linuxHasMacOrWco:
        linuxSidebarHeader.classList.contains("shell-titlebar-mac-left") ||
        linuxSidebarHeader.classList.contains("shell-titlebar-wco-left") ||
        linuxMainHeader.classList.contains("shell-titlebar-wco-right"),
      macCollapsedMainInset,
      macFullscreenState,
      macOpenState,
      webAlignedAt16px: webSidebarHeader.classList.contains("pl-4"),
      webHasMacOrWco:
        webSidebarHeader.classList.contains("shell-titlebar-mac-left") ||
        webMainHeader.classList.contains("shell-titlebar-wco-right"),
      winBrandVisible,
      winFullscreenWcoRight,
      winHasWcoRight,
    }).toStrictEqual({
      linuxAlignedAt16px: true,
      linuxHasMacOrWco: false,
      macCollapsedMainInset: true,
      macFullscreenState: {
        brandVisibleInFullscreen: true,
        sidebarAlignedAt16px: true,
        sidebarHasMacInset: false,
      },
      macOpenState: {
        brandVisibleBesideTrafficLights: true,
        mainHasMacInset: false,
        sidebarHasMacInset: true,
      },
      webAlignedAt16px: true,
      webHasMacOrWco: false,
      winBrandVisible: true,
      winFullscreenWcoRight: false,
      winHasWcoRight: true,
    });
  });

  it("enforces flush zero border-b, clean drag/no-drag boundaries, and dual sidebar action slot visibility", () => {
    act(() => {
      root.render(
        <TooltipProvider delay={0}>
          <WorkspaceShell
            chrome="web"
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
            headerActions={<button type="button">Inspect</button>}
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
    const mainHeader = requireEl(
      container,
      '[data-slot="workspace-shell-header"]'
    );
    const titleSlot = requireEl(
      container,
      '[data-slot="workspace-shell-header-title"]'
    );
    const sidebarTrigger = requireEl(
      container,
      '[data-slot="workspace-shell-sidebar-trigger"]'
    );

    const anyFlexOneHasNoDrag = [
      ...container.querySelectorAll(".shell-titlebar-no-drag"),
    ].some((el) => el.classList.contains("flex-1"));

    const expandedState = {
      anyFlexOneHasNoDrag,
      filterInSidebar:
        sidebarHeader.querySelector('[data-testid="filter-action"]') !== null,
      mainHasBorderB: mainHeader.classList.contains("border-b"),
      mainHasDrag: mainHeader.classList.contains("shell-titlebar-drag"),
      newThreadCount: container.querySelectorAll(
        '[data-testid="new-thread-action"]'
      ).length,
      newThreadInSidebar:
        sidebarHeader.querySelector('[data-testid="new-thread-action"]') !==
        null,
      sidebarHasBorderB: sidebarHeader.classList.contains("border-b"),
      sidebarHasDrag: sidebarHeader.classList.contains("shell-titlebar-drag"),
      titleHasNoDrag: titleSlot.classList.contains("shell-titlebar-no-drag"),
      triggerHasNoSecondaryBox:
        !sidebarTrigger.classList.contains("bg-secondary"),
    };

    // Collapse sidebar: filter hides, new-thread surfaces beside toggle inside main header.
    act(() => {
      sidebarTrigger.click();
    });

    const collapsedMainHeader = requireEl(
      container,
      '[data-slot="workspace-shell-header"]'
    );
    const collapsedControls = requireEl(
      collapsedMainHeader,
      '[data-slot="workspace-shell-collapsed-controls"]'
    );

    const collapsedState = {
      filterHidden:
        container.querySelector('[data-testid="filter-action"]') === null,
      newThreadCount: container.querySelectorAll(
        '[data-testid="new-thread-action"]'
      ).length,
      newThreadInCollapsedControls:
        collapsedControls.querySelector('[data-testid="new-thread-action"]') !==
        null,
      toggleInCollapsedControls:
        collapsedControls.querySelector(
          '[data-slot="workspace-shell-sidebar-trigger"]'
        ) !== null,
    };

    expect({ expandedState, collapsedState }).toStrictEqual({
      expandedState: {
        anyFlexOneHasNoDrag: false,
        filterInSidebar: true,
        mainHasBorderB: false,
        mainHasDrag: true,
        newThreadCount: 1,
        newThreadInSidebar: true,
        sidebarHasBorderB: false,
        sidebarHasDrag: true,
        titleHasNoDrag: false,
        triggerHasNoSecondaryBox: true,
      },
      collapsedState: {
        filterHidden: true,
        newThreadCount: 1,
        newThreadInCollapsedControls: true,
        toggleInCollapsedControls: true,
      },
    });
  });

  it("supports headlessStage with WorkspaceTitlebar delegating collapsed controls and chrome insets to leftmost/rightmost columns", () => {
    act(() => {
      root.render(
        <TooltipProvider delay={0}>
          <WorkspaceShell
            chrome="mac-desktop"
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
            headlessStage
            sidebar={<div>Nav</div>}
            sidebarOpen={false}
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
      leftBarHasMacInset: leftBar.classList.contains("shell-titlebar-mac-left"),
      leftBarHasToggle:
        leftBar.querySelector(
          '[data-slot="workspace-shell-sidebar-trigger"]'
        ) !== null,
      leftBarHasNewThread:
        leftBar.querySelector('[data-testid="headless-new-thread"]') !== null,
      rightBarHasMacInset: rightBar.classList.contains(
        "shell-titlebar-mac-left"
      ),
      rightBarHasToggle:
        rightBar.querySelector(
          '[data-slot="workspace-shell-sidebar-trigger"]'
        ) !== null,
    }).toStrictEqual({
      spanningHeaderAbsent: true,
      leftBarHasMacInset: true,
      leftBarHasToggle: true,
      leftBarHasNewThread: true,
      rightBarHasMacInset: false,
      rightBarHasToggle: false,
    });
  });

  it("resizes docked sidebar via pointer drag, keyboard arrows, and double-click reset clamped to 216–400px", () => {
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
    expect(sidebar.classList.contains("border-r")).toBeFalsy();

    // Pointer drag +100px -> 348px, then clamp at 400px.
    act(() => {
      resizer.dispatchEvent(
        new PointerEvent("pointerdown", {
          bubbles: true,
          button: 0,
          clientX: 248,
        })
      );
      window.dispatchEvent(
        new PointerEvent("pointermove", { bubbles: true, clientX: 348 })
      );
      window.dispatchEvent(
        new PointerEvent("pointermove", { bubbles: true, clientX: 700 })
      );
      window.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
    });
    const afterDrag = sidebar.style.width;

    // Keyboard Home -> 216px, ArrowRight -> 224px, End -> 400px.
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

    // Double-click resets to 248px.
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
    }).toStrictEqual({
      afterArrowRight: "224px",
      afterDrag: "400px",
      afterHome: "216px",
      afterReset: "248px",
      callbackCount: 5,
    });
  });

  it("switches to tablet overlay drawer below 1024px without unmounting canvas state", () => {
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
            defaultSidebarOpen
            sidebar={<div data-testid="nav">Nav</div>}
          >
            <StatefulCanvas />
          </WorkspaceShell>
        </TooltipProvider>
      );
    });

    const shell = requireEl(container, '[data-slot="workspace-shell"]');
    act(() => {
      requireEl(container, '[data-testid="canvas-counter"]').click();
    });

    // Resize to tablet width (820px < 1024px): docked sidebar disappears, overlay drawer handles sidebar.
    act(() => {
      emitResize(shell, 820, 900);
    });

    const tabletDockedSidebar = container.querySelector(
      '[data-slot="workspace-shell-sidebar"]'
    );
    const tabletOverlayAttr = shell.dataset.sidebarOverlay;
    const countAfterResize = requireEl(
      container,
      '[data-testid="canvas-counter"]'
    ).textContent;

    expect({
      countAfterResize,
      mountCount: mountSpy.mock.calls.length,
      tabletDockedSidebarPresent: tabletDockedSidebar !== null,
      tabletOverlayAttr,
    }).toStrictEqual({
      countAfterResize: "1",
      mountCount: 1,
      tabletDockedSidebarPresent: false,
      tabletOverlayAttr: "true",
    });
  });
});
