// @vitest-environment happy-dom

import { act, useEffect, useState } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DesktopPanes } from "./desktop-panes";

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);

const requireEl = (root: ParentNode, selector: string): HTMLElement => {
  const el = root.querySelector(selector);
  if (!(el instanceof HTMLElement)) {
    throw new TypeError(`Expected HTMLElement matching "${selector}"`);
  }
  return el;
};

const StatefulProbe = ({
  id,
  onMount,
}: {
  readonly id: string;
  readonly onMount: () => void;
}) => {
  const [ticks, setTicks] = useState(0);
  useEffect(() => {
    onMount();
  }, [onMount]);
  return (
    <button
      data-testid={id}
      onClick={() => {
        setTicks((prev) => prev + 1);
      }}
      type="button"
    >
      {ticks}
    </button>
  );
};

describe("desktop-panes", () => {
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
    vi.restoreAllMocks();
  });

  it("swaps primary and inspect columns via CSS Grid placement with zero unmounting", () => {
    const mainMounts = vi.fn<() => void>();
    const inspectMounts = vi.fn<() => void>();
    const terminalMounts = vi.fn<() => void>();

    const renderPanes = (swapped: boolean, terminalOpen: boolean) => {
      act(() => {
        root.render(
          <DesktopPanes
            inspect={
              <StatefulProbe id="inspect-probe" onMount={inspectMounts} />
            }
            inspectHeader={<span>Inspect Header</span>}
            inspectOpen
            main={<StatefulProbe id="main-probe" onMount={mainMounts} />}
            mainHeader={<span>Main Header</span>}
            swapped={swapped}
            terminal={
              <StatefulProbe id="terminal-probe" onMount={terminalMounts} />
            }
            terminalOpen={terminalOpen}
          />
        );
      });
    };

    renderPanes(false, true);

    const grid = requireEl(container, '[data-slot="desktop-panes"]');
    const primary = requireEl(container, '[data-slot="desktop-panes-primary"]');
    const inspect = requireEl(container, '[data-slot="desktop-panes-inspect"]');
    const resizer = requireEl(
      container,
      '[data-slot="desktop-panes-inspect-resizer"]'
    );
    const mainHeader = requireEl(
      container,
      '[data-slot="desktop-panes-main-header"]'
    );
    const inspectHeader = requireEl(
      container,
      '[data-slot="desktop-panes-inspect-header"]'
    );
    const terminal = requireEl(
      container,
      '[data-slot="desktop-panes-terminal"]'
    );
    const mainBtn = requireEl(container, '[data-testid="main-probe"]');
    const inspectBtn = requireEl(container, '[data-testid="inspect-probe"]');
    const terminalBtn = requireEl(container, '[data-testid="terminal-probe"]');

    act(() => {
      mainBtn.click();
      inspectBtn.click();
      terminalBtn.click();
    });

    const initialPlacement = {
      inspectCol: inspect.style.gridColumn,
      inspectHeaderHasBorderB: inspectHeader.classList.contains("border-b"),
      inspectHeaderHasDrag: inspectHeader.classList.contains(
        "shell-titlebar-drag"
      ),
      mainHeaderHasBorderB: mainHeader.classList.contains("border-b"),
      mainHeaderHasDrag: mainHeader.classList.contains("shell-titlebar-drag"),
      primaryCol: primary.style.gridColumn,
      resizerRow: resizer.style.gridRow,
      terminalInsidePrimary: primary.contains(terminal),
      terminalOutsideInspect: !inspect.contains(terminal),
    };

    // Swap primary and inspect; toggle terminal closed and back open.
    renderPanes(true, false);
    renderPanes(true, true);

    const swappedPlacement = {
      inspectCol: inspect.style.gridColumn,
      primaryCol: primary.style.gridColumn,
      sameInspectNode:
        requireEl(container, '[data-testid="inspect-probe"]') === inspectBtn,
      sameMainNode:
        requireEl(container, '[data-testid="main-probe"]') === mainBtn,
      sameTerminalNode:
        requireEl(container, '[data-testid="terminal-probe"]') === terminalBtn,
      swappedAttr: grid.dataset.swapped,
    };

    expect({
      initialPlacement,
      inspectMountCount: inspectMounts.mock.calls.length,
      mainMountCount: mainMounts.mock.calls.length,
      preservedTicks: [
        mainBtn.textContent,
        inspectBtn.textContent,
        terminalBtn.textContent,
      ],
      swappedPlacement,
      terminalMountCount: terminalMounts.mock.calls.length,
    }).toStrictEqual({
      initialPlacement: {
        inspectCol: "3",
        inspectHeaderHasBorderB: false,
        inspectHeaderHasDrag: true,
        mainHeaderHasBorderB: false,
        mainHeaderHasDrag: true,
        primaryCol: "1",
        resizerRow: "1",
        terminalInsidePrimary: true,
        terminalOutsideInspect: true,
      },
      inspectMountCount: 1,
      mainMountCount: 1,
      preservedTicks: ["1", "1", "1"],
      swappedPlacement: {
        inspectCol: "1",
        primaryCol: "3",
        sameInspectNode: true,
        sameMainNode: true,
        sameTerminalNode: true,
        swappedAttr: "true",
      },
      terminalMountCount: 1,
    });
  });

  it("resizes inspect width (respecting swap direction) and terminal height via drag, keyboard, and double-click reset", () => {
    const inspectWidths: number[] = [];
    const terminalHeights: number[] = [];

    act(() => {
      root.render(
        <DesktopPanes
          inspect={<div>Diff</div>}
          inspectOpen
          main={<div>Chat</div>}
          onInspectWidthChange={(w) => {
            inspectWidths.push(w);
          }}
          onTerminalHeightChange={(h) => {
            terminalHeights.push(h);
          }}
          swapped={false}
          terminal={<div>Term</div>}
          terminalOpen
        />
      );
    });

    const inspectResizer = requireEl(
      container,
      '[data-slot="desktop-panes-inspect-resizer"]'
    );
    const terminalResizer = requireEl(
      container,
      '[data-slot="desktop-panes-terminal-resizer"]'
    );

    // Default widths: inspect 320px, terminal 234px.
    expect(inspectResizer.dataset.value).toBe("320");
    expect(terminalResizer.dataset.value).toBe("234");

    // Drag inspect divider left by 40px when inspect is on the right -> 360px.
    act(() => {
      inspectResizer.dispatchEvent(
        new PointerEvent("pointerdown", {
          bubbles: true,
          button: 0,
          clientX: 600,
        })
      );
      window.dispatchEvent(
        new PointerEvent("pointermove", { bubbles: true, clientX: 560 })
      );
      window.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
    });
    const inspectAfterDrag = inspectResizer.dataset.value;

    // Keyboard Home clamps to min 260px; double-click resets to 320px.
    act(() => {
      inspectResizer.dispatchEvent(
        new KeyboardEvent("keydown", { bubbles: true, key: "Home" })
      );
    });
    const inspectAfterHome = inspectResizer.dataset.value;

    act(() => {
      inspectResizer.dispatchEvent(
        new MouseEvent("dblclick", { bubbles: true })
      );
    });
    const inspectAfterReset = inspectResizer.dataset.value;

    // Drag terminal divider up by 46px -> 280px, then Home -> 140px, then double-click -> 234px.
    act(() => {
      terminalResizer.dispatchEvent(
        new PointerEvent("pointerdown", {
          bubbles: true,
          button: 0,
          clientY: 500,
        })
      );
      window.dispatchEvent(
        new PointerEvent("pointermove", { bubbles: true, clientY: 454 })
      );
      window.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
    });
    const terminalAfterDrag = terminalResizer.dataset.value;

    act(() => {
      terminalResizer.dispatchEvent(
        new KeyboardEvent("keydown", { bubbles: true, key: "Home" })
      );
    });
    const terminalAfterHome = terminalResizer.dataset.value;

    act(() => {
      terminalResizer.dispatchEvent(
        new MouseEvent("dblclick", { bubbles: true })
      );
    });
    const terminalAfterReset = terminalResizer.dataset.value;

    expect({
      inspectAfterDrag,
      inspectAfterHome,
      inspectAfterReset,
      inspectCallbacks: inspectWidths,
      terminalAfterDrag,
      terminalAfterHome,
      terminalAfterReset,
      terminalCallbacks: terminalHeights,
    }).toStrictEqual({
      inspectAfterDrag: "360",
      inspectAfterHome: "260",
      inspectAfterReset: "320",
      inspectCallbacks: [360, 260, 320],
      terminalAfterDrag: "280",
      terminalAfterHome: "140",
      terminalAfterReset: "234",
      terminalCallbacks: [280, 140, 234],
    });
  });
});
