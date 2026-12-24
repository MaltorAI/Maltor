// @vitest-environment happy-dom

import { act, useEffect, useState } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { WorkspaceShell } from "./workspace-shell";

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

  it("applies explicit chrome window-control insets and releases them in fullscreen", () => {
    act(() => {
      root.render(
        <WorkspaceShell
          chrome="mac-desktop"
          headerTitle={<span>Main</span>}
          sidebar={<div>Nav</div>}
          sidebarHeader={<span>Maltor</span>}
        >
          <div>Canvas</div>
        </WorkspaceShell>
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
      mainHasMacInset: macMainHeader.className.includes("pl-[76px]"),
      sidebarHasMacInset: macSidebarHeader.className.includes("pl-[76px]"),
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
    ).className.includes("pl-[76px]");

    // Fullscreen releases traffic-light reservation.
    act(() => {
      root.render(
        <WorkspaceShell
          chrome="mac-desktop"
          isFullscreen
          sidebar={<div>Nav</div>}
          sidebarOpen={false}
        >
          <div>Canvas</div>
        </WorkspaceShell>
      );
    });
    const macFullscreenMainInset = requireEl(
      container,
      '[data-slot="workspace-shell-header"]'
    ).className.includes("pl-[76px]");

    // Windows/Linux WCO reserves right-side WCO and releases in fullscreen.
    act(() => {
      root.render(
        <WorkspaceShell
          chrome="win-linux-desktop"
          sidebar={<div>Nav</div>}
          sidebarOpen
        >
          <div>Canvas</div>
        </WorkspaceShell>
      );
    });
    const winHeader = requireEl(
      container,
      '[data-slot="workspace-shell-header"]'
    );
    const winHasWcoRight = winHeader.classList.contains(
      "shell-titlebar-wco-right"
    );

    act(() => {
      root.render(
        <WorkspaceShell
          chrome="win-linux-desktop"
          isFullscreen
          sidebar={<div>Nav</div>}
          sidebarOpen
        >
          <div>Canvas</div>
        </WorkspaceShell>
      );
    });
    const winFullscreenWcoRight = requireEl(
      container,
      '[data-slot="workspace-shell-header"]'
    ).classList.contains("shell-titlebar-wco-right");

    // Web chrome has zero native window-control inset.
    act(() => {
      root.render(
        <WorkspaceShell chrome="web" sidebar={<div>Nav</div>} sidebarOpen>
          <div>Canvas</div>
        </WorkspaceShell>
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
      macCollapsedMainInset,
      macFullscreenMainInset,
      macOpenState,
      webHasMacOrWco:
        webSidebarHeader.className.includes("pl-[76px]") ||
        webMainHeader.classList.contains("shell-titlebar-wco-right"),
      winFullscreenWcoRight,
      winHasWcoRight,
    }).toStrictEqual({
      macCollapsedMainInset: true,
      macFullscreenMainInset: false,
      macOpenState: { mainHasMacInset: false, sidebarHasMacInset: true },
      webHasMacOrWco: false,
      winFullscreenWcoRight: false,
      winHasWcoRight: true,
    });
  });

  it("resizes docked sidebar via pointer drag, keyboard arrows, and double-click reset clamped to 216–400px", () => {
    const widths: number[] = [];

    act(() => {
      root.render(
        <WorkspaceShell
          onSidebarWidthChange={(w) => {
            widths.push(w);
          }}
          sidebar={<div>Nav</div>}
        >
          <div>Canvas</div>
        </WorkspaceShell>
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

    expect(sidebar.style.width).toBe("240px");

    // Pointer drag +100px -> 340px, then clamp at 400px.
    act(() => {
      resizer.dispatchEvent(
        new PointerEvent("pointerdown", {
          bubbles: true,
          button: 0,
          clientX: 240,
        })
      );
      window.dispatchEvent(
        new PointerEvent("pointermove", { bubbles: true, clientX: 340 })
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

    // Double-click resets to 240px.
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
      afterReset: "240px",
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
        <WorkspaceShell
          defaultSidebarOpen
          sidebar={<div data-testid="nav">Nav</div>}
        >
          <StatefulCanvas />
        </WorkspaceShell>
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
