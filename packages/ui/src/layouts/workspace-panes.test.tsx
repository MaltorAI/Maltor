// @vitest-environment happy-dom

import { act, useEffect, useState } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { WorkspacePanes } from "./workspace-panes";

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

describe("workspace-panes", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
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
    vi.restoreAllMocks();
  });

  it("swaps primary and inspect columns via CSS Grid placement with zero unmounting and no duplicate header tags", () => {
    const mainMounts = vi.fn<() => void>();
    const inspectMounts = vi.fn<() => void>();
    const terminalMounts = vi.fn<() => void>();

    const renderPanes = (swapped: boolean, terminalOpen: boolean) => {
      act(() => {
        root.render(
          <WorkspacePanes
            inspect={
              <StatefulProbe id="inspect-probe" onMount={inspectMounts} />
            }
            inspectHeader={<header>Inspect Header</header>}
            inspectOpen
            main={<StatefulProbe id="main-probe" onMount={mainMounts} />}
            mainHeader={<header>Main Header</header>}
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

    const grid = requireEl(container, '[data-slot="workspace-panes"]');
    const primary = requireEl(
      container,
      '[data-slot="workspace-panes-primary"]'
    );
    const inspect = requireEl(
      container,
      '[data-slot="workspace-panes-inspect"]'
    );
    const resizer = requireEl(
      container,
      '[data-slot="workspace-panes-inspect-resizer"]'
    );
    const mainHeaderWrapper = requireEl(
      container,
      '[data-slot="workspace-panes-main-header"]'
    );
    const inspectHeaderWrapper = requireEl(
      container,
      '[data-slot="workspace-panes-inspect-header"]'
    );
    const terminal = requireEl(
      container,
      '[data-slot="workspace-panes-terminal"]'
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
      inspectWrapperTag: inspectHeaderWrapper.tagName,
      mainWrapperTag: mainHeaderWrapper.tagName,
      nestedHeaders: container.querySelectorAll("header header").length,
      primaryCol: primary.style.gridColumn,
      resizerRow: resizer.style.gridRow,
      terminalInsidePrimary: primary.contains(terminal),
      terminalOutsideInspect: !inspect.contains(terminal),
    };

    renderPanes(true, false);
    renderPanes(true, true);

    expect({
      initialPlacement,
      inspectMountCount: inspectMounts.mock.calls.length,
      mainMountCount: mainMounts.mock.calls.length,
      preservedTicks: [
        mainBtn.textContent,
        inspectBtn.textContent,
        terminalBtn.textContent,
      ],
      swappedPlacement: {
        inspectCol: inspect.style.gridColumn,
        primaryCol: primary.style.gridColumn,
        sameInspectNode:
          requireEl(container, '[data-testid="inspect-probe"]') === inspectBtn,
        sameMainNode:
          requireEl(container, '[data-testid="main-probe"]') === mainBtn,
        sameTerminalNode:
          requireEl(container, '[data-testid="terminal-probe"]') ===
          terminalBtn,
        swappedAttr: grid.dataset.swapped,
      },
      terminalMountCount: terminalMounts.mock.calls.length,
    }).toStrictEqual({
      initialPlacement: {
        inspectCol: "3",
        inspectWrapperTag: "DIV",
        mainWrapperTag: "DIV",
        nestedHeaders: 0,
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

  it("keeps main mounted across compact transitions and renders inspect in a right-side Sheet with close control", () => {
    const mainMounts = vi.fn<() => void>();
    const onInspectOpenChange = vi.fn<(open: boolean) => void>();

    const renderMode = (compact: boolean, inspectOpen: boolean) => {
      act(() => {
        root.render(
          <WorkspacePanes
            compact={compact}
            inspect={<div data-testid="inspect-sheet-body">Diff content</div>}
            inspectOpen={inspectOpen}
            inspectTitle="Changes"
            main={<StatefulProbe id="main-probe" onMount={mainMounts} />}
            onInspectOpenChange={onInspectOpenChange}
          />
        );
      });
    };

    renderMode(false, true);
    const mainBtn = requireEl(container, '[data-testid="main-probe"]');
    act(() => {
      mainBtn.click();
    });

    renderMode(true, true);
    const grid = requireEl(container, '[data-slot="workspace-panes"]');
    const sheet = requireEl(
      document,
      '[data-slot="workspace-panes-inspect-sheet"]'
    );
    const sheetBodyPresent =
      sheet.querySelector('[data-testid="inspect-sheet-body"]') !== null;
    const sameMainNodeInCompact =
      requireEl(container, '[data-testid="main-probe"]') === mainBtn;
    const noInspectResizerInCompact =
      container.querySelector(
        '[data-slot="workspace-panes-inspect-resizer"]'
      ) === null;

    act(() => {
      requireEl(
        document,
        '[data-slot="workspace-panes-inspect-close"]'
      ).click();
    });

    renderMode(false, false);
    const sameMainNodeBackToDocked =
      requireEl(container, '[data-testid="main-probe"]') === mainBtn;

    expect({
      closeCallbackCalls: onInspectOpenChange.mock.calls,
      compactAttr: grid.dataset.compact,
      mainMountCount: mainMounts.mock.calls.length,
      mainTicks: mainBtn.textContent,
      noInspectResizerInCompact,
      sameMainNodeBackToDocked,
      sameMainNodeInCompact,
      sheetBodyPresent,
    }).toStrictEqual({
      closeCallbackCalls: [[false]],
      compactAttr: "false",
      mainMountCount: 1,
      mainTicks: "1",
      noInspectResizerInCompact: true,
      sameMainNodeBackToDocked: true,
      sameMainNodeInCompact: true,
      sheetBodyPresent: true,
    });
  });

  it("resizes inspect and terminal panes via PaneResizer and toggles document data-resizing", () => {
    const inspectWidths: number[] = [];
    const terminalHeights: number[] = [];

    act(() => {
      root.render(
        <WorkspacePanes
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
      '[data-slot="workspace-panes-inspect-resizer"]'
    );
    const terminalResizer = requireEl(
      container,
      '[data-slot="workspace-panes-terminal-resizer"]'
    );

    let resizingInspectDrag: string | undefined;
    act(() => {
      inspectResizer.dispatchEvent(
        new PointerEvent("pointerdown", {
          bubbles: true,
          button: 0,
          clientX: 600,
        })
      );
      resizingInspectDrag = document.documentElement.dataset.resizing;
      window.dispatchEvent(
        new PointerEvent("pointermove", { bubbles: true, clientX: 560 })
      );
      window.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
    });
    const resizingAfterInspect = document.documentElement.dataset.resizing;

    act(() => {
      inspectResizer.dispatchEvent(
        new KeyboardEvent("keydown", { bubbles: true, key: "Home" })
      );
      inspectResizer.dispatchEvent(
        new MouseEvent("dblclick", { bubbles: true })
      );
    });

    let resizingTerminalDrag: string | undefined;
    act(() => {
      terminalResizer.dispatchEvent(
        new PointerEvent("pointerdown", {
          bubbles: true,
          button: 0,
          clientY: 500,
        })
      );
      resizingTerminalDrag = document.documentElement.dataset.resizing;
      window.dispatchEvent(
        new PointerEvent("pointermove", { bubbles: true, clientY: 454 })
      );
      window.dispatchEvent(
        new PointerEvent("pointercancel", { bubbles: true })
      );
    });
    const resizingAfterTerminal = document.documentElement.dataset.resizing;

    act(() => {
      terminalResizer.dispatchEvent(
        new KeyboardEvent("keydown", { bubbles: true, key: "Home" })
      );
      terminalResizer.dispatchEvent(
        new MouseEvent("dblclick", { bubbles: true })
      );
    });

    expect({
      inspectCallbacks: inspectWidths,
      resizingAfterInspect,
      resizingAfterTerminal,
      resizingInspectDrag,
      resizingTerminalDrag,
      terminalCallbacks: terminalHeights,
    }).toStrictEqual({
      inspectCallbacks: [360, 260, 320],
      resizingAfterInspect: undefined,
      resizingAfterTerminal: undefined,
      resizingInspectDrag: "true",
      resizingTerminalDrag: "true",
      terminalCallbacks: [280, 140, 234],
    });
  });

  it("transitions 3-track grid templates and inert/data-state on inspect and terminal toggle without unmounting", () => {
    const mainMounts = vi.fn<() => void>();
    const inspectMounts = vi.fn<() => void>();
    const terminalMounts = vi.fn<() => void>();

    const renderState = (
      inspectOpen: boolean,
      terminalOpen: boolean,
      swapped = false
    ) => {
      act(() => {
        root.render(
          <WorkspacePanes
            compact={false}
            inspect={
              <StatefulProbe id="inspect-probe" onMount={inspectMounts} />
            }
            inspectOpen={inspectOpen}
            main={<StatefulProbe id="main-probe" onMount={mainMounts} />}
            swapped={swapped}
            terminal={
              <StatefulProbe id="terminal-probe" onMount={terminalMounts} />
            }
            terminalOpen={terminalOpen}
          />
        );
      });
    };

    renderState(true, true, false);
    const grid = requireEl(container, '[data-slot="workspace-panes"]');
    const primary = requireEl(
      container,
      '[data-slot="workspace-panes-primary"]'
    );
    const inspect = requireEl(
      container,
      '[data-slot="workspace-panes-inspect"]'
    );
    const terminal = requireEl(
      container,
      '[data-slot="workspace-panes-terminal"]'
    );
    const mainBtn = requireEl(container, '[data-testid="main-probe"]');
    const inspectBtn = requireEl(container, '[data-testid="inspect-probe"]');
    const terminalBtn = requireEl(container, '[data-testid="terminal-probe"]');

    act(() => {
      mainBtn.click();
      inspectBtn.click();
      terminalBtn.click();
    });

    const bothOpen = {
      cols: grid.style.gridTemplateColumns,
      inspectAriaHidden: inspect.getAttribute("aria-hidden"),
      inspectInert: inspect.hasAttribute("inert"),
      inspectState: inspect.dataset.state,
      rows: primary.style.gridTemplateRows,
      terminalAriaHidden: terminal.getAttribute("aria-hidden"),
      terminalInert: terminal.hasAttribute("inert"),
      terminalState: terminal.dataset.state,
    };

    renderState(false, false, false);
    const bothClosed = {
      cols: grid.style.gridTemplateColumns,
      inspectAriaHidden: inspect.getAttribute("aria-hidden"),
      inspectInert: inspect.hasAttribute("inert"),
      inspectState: inspect.dataset.state,
      rows: primary.style.gridTemplateRows,
      terminalAriaHidden: terminal.getAttribute("aria-hidden"),
      terminalInert: terminal.hasAttribute("inert"),
      terminalState: terminal.dataset.state,
    };

    let sawSwappingDuringFlush = false;
    const origGetRect = grid.getBoundingClientRect.bind(grid);
    vi.spyOn(grid, "getBoundingClientRect").mockImplementation(() => {
      if (grid.dataset.swapping === "true") {
        sawSwappingDuringFlush = true;
      }
      return origGetRect();
    });

    renderState(false, false, true);
    const closedSwappedCols = grid.style.gridTemplateColumns;
    const swappingClearedAfterFlush = grid.dataset.swapping === undefined;

    renderState(true, true, true);
    const reopenedSwapped = {
      cols: grid.style.gridTemplateColumns,
      inspectState: inspect.dataset.state,
      mountCounts: [
        mainMounts.mock.calls.length,
        inspectMounts.mock.calls.length,
        terminalMounts.mock.calls.length,
      ],
      preservedTicks: [
        mainBtn.textContent,
        inspectBtn.textContent,
        terminalBtn.textContent,
      ],
      rows: primary.style.gridTemplateRows,
      sameNodes: [
        requireEl(container, '[data-testid="main-probe"]') === mainBtn,
        requireEl(container, '[data-testid="inspect-probe"]') === inspectBtn,
        requireEl(container, '[data-testid="terminal-probe"]') === terminalBtn,
      ],
      sawSwappingDuringFlush,
      swappingClearedAfterFlush,
      terminalState: terminal.dataset.state,
    };

    expect({
      bothClosed,
      bothOpen,
      closedSwappedCols,
      reopenedSwapped,
    }).toStrictEqual({
      bothClosed: {
        cols: "minmax(0, 1fr) 0px 0px",
        inspectAriaHidden: "true",
        inspectInert: true,
        inspectState: "closed",
        rows: "minmax(0, 1fr) 0px 0px",
        terminalAriaHidden: "true",
        terminalInert: true,
        terminalState: "closed",
      },
      bothOpen: {
        cols: "minmax(0, 1fr) var(--hairline, 0.5px) 320px",
        inspectAriaHidden: null,
        inspectInert: false,
        inspectState: "open",
        rows: "minmax(0, 1fr) var(--hairline, 0.5px) 234px",
        terminalAriaHidden: null,
        terminalInert: false,
        terminalState: "open",
      },
      closedSwappedCols: "0px 0px minmax(0, 1fr)",
      reopenedSwapped: {
        cols: "320px var(--hairline, 0.5px) minmax(0, 1fr)",
        inspectState: "open",
        mountCounts: [1, 1, 1],
        preservedTicks: ["1", "1", "1"],
        rows: "minmax(0, 1fr) var(--hairline, 0.5px) 234px",
        sameNodes: [true, true, true],
        sawSwappingDuringFlush: true,
        swappingClearedAfterFlush: true,
        terminalState: "open",
      },
    });
  });
});
