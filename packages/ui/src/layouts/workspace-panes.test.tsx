// @vitest-environment happy-dom

import { act, createRef, useEffect } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type {
  WorkspacePanesHandle,
  WorkspaceSideState,
} from "./workspace-panes";
import { WorkspacePanes } from "./workspace-panes";
import {
  WORKSPACE_PANES_DEFAULTS,
  computeWorkspacePaneMetrics,
  createWorkspacePanesState,
  expandSide,
  hideSide,
  openInMain,
  openInSide,
  restoreSide,
  stepSideWidthPx,
  stepTerminalHeightPx,
  swapPanes,
  toggleTerminal,
} from "./workspace-panes.state";

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);

interface MockObserverRecord {
  notify: ResizeObserverCallback;
  observer: ResizeObserver;
  targets: Set<Element>;
}

const observerRecords: MockObserverRecord[] = [];
const OriginalResizeObserver = globalThis.ResizeObserver;

let mockedViewportWidth = 1200;
let mockedViewportHeight = 760;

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

const createRect = (width: number, height: number): DOMRect => ({
  bottom: height,
  height,
  left: 0,
  right: width,
  toJSON: () => ({}),
  top: 0,
  width,
  x: 0,
  y: 0,
});

const createPositionedRect = (
  x: number,
  y: number,
  width: number,
  height: number
): DOMRect => ({
  bottom: y + height,
  height,
  left: x,
  right: x + width,
  toJSON: () => ({}),
  top: y,
  width,
  x,
  y,
});

const emitWorkspaceResize = (
  target: Element,
  width: number,
  height: number
): void => {
  mockedViewportWidth = width;
  mockedViewportHeight = height;

  for (const record of observerRecords) {
    if (!record.targets.has(target)) {
      continue;
    }
    const entry: ResizeObserverEntry = {
      borderBoxSize: [],
      contentBoxSize: [],
      contentRect: createRect(width, height),
      devicePixelContentBoxSize: [],
      target,
    };
    record.notify([entry], record.observer);
  }
};

interface ProbeCounters {
  mounts: number;
  unmounts: number;
}

const probeCountersById = new Map<string, ProbeCounters>();

const getProbeCounters = (id: string): ProbeCounters => {
  const existing = probeCountersById.get(id);
  if (existing !== undefined) {
    return existing;
  }
  const created: ProbeCounters = { mounts: 0, unmounts: 0 };
  probeCountersById.set(id, created);
  return created;
};

const StatefulPaneProbe = ({
  id,
  initialDraft,
}: {
  id: string;
  initialDraft: string;
}) => {
  useEffect(() => {
    const entry = getProbeCounters(id);
    entry.mounts += 1;
    return () => {
      entry.unmounts += 1;
    };
  }, [id]);

  return (
    <div className="size-full overflow-auto" data-testid={`scroll-${id}`}>
      <textarea
        aria-label={`Draft for ${id}`}
        data-testid={`draft-${id}`}
        defaultValue={initialDraft}
      />
    </div>
  );
};

const readPctVar = (el: HTMLElement, name: string): number =>
  Number(el.style.getPropertyValue(name).replace("%", ""));

const isPaneInert = (el: HTMLElement): boolean =>
  el.hasAttribute("inert") || el.inert;

const requireHtmlElement = (
  root: ParentNode,
  selector: string
): HTMLElement => {
  const el = root.querySelector(selector);
  if (!(el instanceof HTMLElement)) {
    throw new TypeError(`Expected HTMLElement matching "${selector}"`);
  }
  return el;
};

const requireTextArea = (
  root: ParentNode,
  selector: string
): HTMLTextAreaElement => {
  const el = root.querySelector(selector);
  if (!(el instanceof HTMLTextAreaElement)) {
    throw new TypeError(`Expected HTMLTextAreaElement matching "${selector}"`);
  }
  return el;
};

describe("workspace-panes.state", () => {
  it("runs pure state transitions cleanly without mutating previous states", () => {
    const initial = createWorkspacePanesState();
    const swapped = swapPanes(initial);
    const expanded = expandSide(swapped);
    const restored = restoreSide(expanded);
    const focusedMain = openInMain(expanded);
    const hidden = hideSide(focusedMain);
    const swappedWhileHidden = swapPanes(hidden);
    const reopenedSide = openInSide(hidden);
    const termOn = toggleTerminal(reopenedSide);

    expect({
      expanded,
      focusedMain,
      hidden,
      initial,
      reopenedSide,
      restored,
      swapped,
      termClosed: toggleTerminal(termOn),
      termForcedOpen: toggleTerminal(termOn, true),
      termOn,
    }).toStrictEqual({
      expanded: { sideState: "expanded", swapped: true, terminalOpen: false },
      focusedMain: { sideState: "split", swapped: false, terminalOpen: false },
      hidden: { sideState: "hidden", swapped: false, terminalOpen: false },
      initial: { sideState: "split", swapped: false, terminalOpen: false },
      reopenedSide: { sideState: "split", swapped: false, terminalOpen: false },
      restored: { sideState: "split", swapped: true, terminalOpen: false },
      swapped: { sideState: "split", swapped: true, terminalOpen: false },
      termClosed: { sideState: "split", swapped: false, terminalOpen: false },
      termForcedOpen: {
        sideState: "split",
        swapped: false,
        terminalOpen: true,
      },
      termOn: { sideState: "split", swapped: false, terminalOpen: true },
    });

    // Swapping while side is hidden is a safe no-op returning the original reference.
    expect(swappedWhileHidden).toBe(hidden);
  });

  it("computes non-zero rects for all three panes across split, swapped, hidden, and narrow takeover", () => {
    const baseInput = {
      containerHeight: 800,
      containerWidth: 1200,
      sideWidthPx: WORKSPACE_PANES_DEFAULTS.sideWidth,
      terminalHeightPx: WORKSPACE_PANES_DEFAULTS.terminalHeight,
    };

    const splitMetrics = computeWorkspacePaneMetrics({
      ...baseInput,
      sideState: "split",
      swapped: false,
      terminalOpen: true,
    });
    const swappedMetrics = computeWorkspacePaneMetrics({
      ...baseInput,
      sideState: "split",
      swapped: true,
      terminalOpen: true,
    });
    const hiddenMetrics = computeWorkspacePaneMetrics({
      ...baseInput,
      sideState: "hidden",
      swapped: true,
      terminalOpen: false,
    });
    const takeoverMetrics = computeWorkspacePaneMetrics({
      ...baseInput,
      containerWidth: 520,
      sideState: "split",
      swapped: false,
      terminalOpen: true,
    });

    expect({
      splitMainLeft: splitMetrics.main.rect.leftPct,
      splitSideLeft: splitMetrics.side.rect.leftPct,
      splitTerminalDockedUnderLeft:
        splitMetrics.terminal.rect.leftPct === 0 &&
        splitMetrics.terminal.rect.widthPct === splitMetrics.leftColumnPct,
      swappedMainOnRight:
        swappedMetrics.main.rect.leftPct === splitMetrics.leftColumnPct &&
        swappedMetrics.main.rect.widthPct === splitMetrics.rightColumnPct &&
        swappedMetrics.main.rect.heightPct === 100,
      swappedSideOnLeft:
        swappedMetrics.side.rect.leftPct === 0 &&
        swappedMetrics.side.rect.widthPct === splitMetrics.leftColumnPct,
      swappedTerminalStillUnderWideLeft:
        swappedMetrics.terminal.rect.leftPct === 0 &&
        swappedMetrics.terminal.rect.widthPct === splitMetrics.leftColumnPct,
      terminalMode: splitMetrics.terminalMode,
    }).toStrictEqual({
      splitMainLeft: 0,
      splitSideLeft: splitMetrics.leftColumnPct,
      splitTerminalDockedUnderLeft: true,
      swappedMainOnRight: true,
      swappedSideOnLeft: true,
      swappedTerminalStillUnderWideLeft: true,
      terminalMode: "docked",
    });

    expect({
      hiddenMainFull:
        hiddenMetrics.main.visible &&
        hiddenMetrics.main.rect.widthPct === 100 &&
        hiddenMetrics.main.rect.heightPct === 100,
      hiddenSidePreservedBox:
        hiddenMetrics.side.inert &&
        hiddenMetrics.side.rect.widthPct > 0 &&
        hiddenMetrics.side.rect.heightPct > 0,
      hiddenTerminalPreservedBox:
        hiddenMetrics.terminal.inert &&
        hiddenMetrics.terminal.rect.widthPct > 0 &&
        hiddenMetrics.terminal.rect.heightPct > 0,
      takeoverElevatedFull:
        takeoverMetrics.terminalMode === "takeover" &&
        takeoverMetrics.terminal.zLayer === "elevated" &&
        takeoverMetrics.terminal.rect.widthPct === 100 &&
        takeoverMetrics.terminal.rect.heightPct === 100,
      takeoverOccludesMainAndSide:
        takeoverMetrics.main.inert &&
        takeoverMetrics.side.inert &&
        takeoverMetrics.main.rect.widthPct > 0 &&
        takeoverMetrics.side.rect.widthPct > 0,
    }).toStrictEqual({
      hiddenMainFull: true,
      hiddenSidePreservedBox: true,
      hiddenTerminalPreservedBox: true,
      takeoverElevatedFull: true,
      takeoverOccludesMainAndSide: true,
    });
  });

  it("clamps keyboard 8px steps within side, main, and terminal constraints", () => {
    expect({
      sideAtMax: stepSideWidthPx({
        containerWidth: 1200,
        currentPx: 876,
        deltaPx: 8,
        minMainWidth: 320,
        minSideWidth: 260,
      }),
      sideAtMin: stepSideWidthPx({
        containerWidth: 1200,
        currentPx: 264,
        deltaPx: -8,
        minMainWidth: 320,
        minSideWidth: 260,
      }),
      sideStepUp: stepSideWidthPx({
        containerWidth: 1200,
        currentPx: 304,
        deltaPx: 8,
        minMainWidth: 320,
        minSideWidth: 260,
      }),
      terminalAtMin: stepTerminalHeightPx({
        containerHeight: 760,
        currentPx: 144,
        deltaPx: -8,
        minTerminalHeight: 140,
      }),
      terminalStepUp: stepTerminalHeightPx({
        containerHeight: 760,
        currentPx: 234,
        deltaPx: 8,
        minTerminalHeight: 140,
      }),
    }).toStrictEqual({
      sideAtMax: 880,
      sideAtMin: 260,
      sideStepUp: 312,
      terminalAtMin: 140,
      terminalStepUp: 242,
    });
  });
});

describe("WorkspacePanes DOM behavior", () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    observerRecords.length = 0;
    probeCountersById.clear();
    mockedViewportWidth = 1200;
    mockedViewportHeight = 760;

    globalThis.ResizeObserver = MockResizeObserver;
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(
      function mockRect(this: Element): DOMRect {
        if (this instanceof HTMLElement) {
          if (this.dataset.workspaceHandle === "horizontal") {
            return createRect(1, mockedViewportHeight);
          }
          if (this.dataset.workspaceHandle === "vertical") {
            return createRect(mockedViewportWidth, 1);
          }
        }
        return createRect(mockedViewportWidth, mockedViewportHeight);
      }
    );

    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    host.remove();
    globalThis.ResizeObserver = OriginalResizeObserver;
    vi.restoreAllMocks();
  });

  const renderProbeStage = (props: {
    narrowBreakpoint?: number;
    sideState: WorkspaceSideState;
    swapped?: boolean;
    terminalOpen: boolean;
  }) => {
    act(() => {
      root.render(
        <WorkspacePanes
          main={<StatefulPaneProbe id="main" initialDraft="main-initial" />}
          {...(props.narrowBreakpoint === undefined
            ? {}
            : { narrowBreakpoint: props.narrowBreakpoint })}
          side={<StatefulPaneProbe id="side" initialDraft="side-initial" />}
          sideState={props.sideState}
          swapped={props.swapped ?? false}
          terminal={
            <StatefulPaneProbe id="terminal" initialDraft="terminal-initial" />
          }
          terminalOpen={props.terminalOpen}
        />
      );
    });
  };

  it("preserves zero-unmount state, drafts, scrollTop, and inert flags across split -> swapped -> expanded -> split -> hidden -> split", () => {
    renderProbeStage({
      sideState: "split",
      swapped: false,
      terminalOpen: true,
    });

    const stage = requireHtmlElement(host, '[data-slot="workspace-panes"]');
    const mainPane = requireHtmlElement(
      host,
      '[data-slot="workspace-pane-main"]'
    );
    const terminalPane = requireHtmlElement(
      host,
      '[data-slot="workspace-pane-terminal"]'
    );
    const sidePane = requireHtmlElement(
      host,
      '[data-slot="workspace-pane-side"]'
    );

    const mainInput = requireTextArea(host, '[data-testid="draft-main"]');
    const terminalInput = requireTextArea(
      host,
      '[data-testid="draft-terminal"]'
    );
    const sideInput = requireTextArea(host, '[data-testid="draft-side"]');
    const mainScroll = requireHtmlElement(host, '[data-testid="scroll-main"]');
    const terminalScroll = requireHtmlElement(
      host,
      '[data-testid="scroll-terminal"]'
    );
    const sideScroll = requireHtmlElement(host, '[data-testid="scroll-side"]');

    mainInput.value = "unsent composer prompt";
    terminalInput.value = "pnpm test --watch";
    sideInput.value = "diff review note";
    mainScroll.scrollTop = 240;
    terminalScroll.scrollTop = 180;
    sideScroll.scrollTop = 95;

    const initialMainWidth = readPctVar(stage, "--wp-main-width");
    const initialSideWidth = readPctVar(stage, "--wp-side-width");

    // 1. split -> swapped
    renderProbeStage({ sideState: "split", swapped: true, terminalOpen: true });
    const swappedSnapshot = {
      mainLeftMatchesInitialMainWidth:
        Math.abs(readPctVar(stage, "--wp-main-left") - initialMainWidth) < 0.05,
      mainWidthMatchesInitialSideWidth:
        Math.abs(readPctVar(stage, "--wp-main-width") - initialSideWidth) <
        0.05,
      sideLeft: readPctVar(stage, "--wp-side-left"),
      sideWidthMatchesInitialMainWidth:
        Math.abs(readPctVar(stage, "--wp-side-width") - initialMainWidth) <
        0.05,
      terminalDockedUnderWideLeft:
        readPctVar(stage, "--wp-terminal-left") === 0 &&
        Math.abs(readPctVar(stage, "--wp-terminal-width") - initialMainWidth) <
          0.05,
    };

    // 2. swapped -> expanded
    renderProbeStage({
      sideState: "expanded",
      swapped: true,
      terminalOpen: true,
    });
    const expandedSnapshot = {
      mainInertWithNonZeroWidth:
        isPaneInert(mainPane) && readPctVar(stage, "--wp-main-width") > 0,
      sideFullAndInteractive:
        !isPaneInert(sidePane) &&
        readPctVar(stage, "--wp-side-left") === 0 &&
        readPctVar(stage, "--wp-side-width") === 100 &&
        readPctVar(stage, "--wp-side-height") === 100,
      terminalInertWithNonZeroHeight:
        isPaneInert(terminalPane) &&
        readPctVar(stage, "--wp-terminal-height") > 0,
    };

    // 3. expanded -> split -> hidden -> split
    renderProbeStage({
      sideState: "split",
      swapped: false,
      terminalOpen: true,
    });
    const splitRestoredInert = {
      main: isPaneInert(mainPane),
      side: isPaneInert(sidePane),
      terminal: isPaneInert(terminalPane),
    };

    renderProbeStage({
      sideState: "hidden",
      swapped: false,
      terminalOpen: true,
    });
    const hiddenSnapshot = {
      mainFullAndInteractive:
        !isPaneInert(mainPane) && readPctVar(stage, "--wp-main-width") === 100,
      sideInertWithNonZeroBox:
        isPaneInert(sidePane) && readPctVar(stage, "--wp-side-width") > 0,
      terminalInteractive: !isPaneInert(terminalPane),
    };

    renderProbeStage({
      sideState: "split",
      swapped: false,
      terminalOpen: true,
    });

    expect({
      expandedSnapshot,
      hiddenSnapshot,
      splitRestoredInert,
      swappedSnapshot,
    }).toStrictEqual({
      expandedSnapshot: {
        mainInertWithNonZeroWidth: true,
        sideFullAndInteractive: true,
        terminalInertWithNonZeroHeight: true,
      },
      hiddenSnapshot: {
        mainFullAndInteractive: true,
        sideInertWithNonZeroBox: true,
        terminalInteractive: true,
      },
      splitRestoredInert: { main: false, side: false, terminal: false },
      swappedSnapshot: {
        mainLeftMatchesInitialMainWidth: true,
        mainWidthMatchesInitialSideWidth: true,
        sideLeft: 0,
        sideWidthMatchesInitialMainWidth: true,
        terminalDockedUnderWideLeft: true,
      },
    });

    expect({
      childOrder: [...stage.children]
        .slice(0, 3)
        .map((child) =>
          child instanceof HTMLElement ? child.dataset.slot : undefined
        ),
      counters: {
        main: getProbeCounters("main"),
        side: getProbeCounters("side"),
        terminal: getProbeCounters("terminal"),
      },
      drafts: {
        main: mainInput.value,
        side: sideInput.value,
        terminal: terminalInput.value,
      },
      finalSideInert: isPaneInert(sidePane),
      scrollTops: {
        main: mainScroll.scrollTop,
        side: sideScroll.scrollTop,
        terminal: terminalScroll.scrollTop,
      },
    }).toStrictEqual({
      childOrder: [
        "workspace-pane-main",
        "workspace-pane-terminal",
        "workspace-pane-side",
      ],
      counters: {
        main: { mounts: 1, unmounts: 0 },
        side: { mounts: 1, unmounts: 0 },
        terminal: { mounts: 1, unmounts: 0 },
      },
      drafts: {
        main: "unsent composer prompt",
        side: "diff review note",
        terminal: "pnpm test --watch",
      },
      finalSideInert: false,
      scrollTops: { main: 240, side: 95, terminal: 180 },
    });
  });

  it("switches terminal between Plan A docked, narrow takeover, back to docked, and closed with zero unmount", () => {
    renderProbeStage({
      narrowBreakpoint: 768,
      sideState: "split",
      terminalOpen: true,
    });

    const stage = requireHtmlElement(host, '[data-slot="workspace-panes"]');
    const mainPane = requireHtmlElement(
      host,
      '[data-slot="workspace-pane-main"]'
    );
    const terminalPane = requireHtmlElement(
      host,
      '[data-slot="workspace-pane-terminal"]'
    );
    const sidePane = requireHtmlElement(
      host,
      '[data-slot="workspace-pane-side"]'
    );
    const terminalInput = requireTextArea(
      host,
      '[data-testid="draft-terminal"]'
    );
    const terminalScroll = requireHtmlElement(
      host,
      '[data-testid="scroll-terminal"]'
    );

    terminalInput.value = "tail -f daemon.log";
    terminalScroll.scrollTop = 315;

    act(() => {
      emitWorkspaceResize(stage, 1200, 760);
    });
    const dockedDesktop = {
      mainInert: isPaneInert(mainPane),
      mode: stage.dataset.terminalMode,
      sideInert: isPaneInert(sidePane),
      terminalInert: isPaneInert(terminalPane),
      terminalMatchesLeftColumn:
        Math.abs(
          readPctVar(stage, "--wp-terminal-width") -
            readPctVar(stage, "--wp-left-pct")
        ) < 0.05,
    };

    act(() => {
      emitWorkspaceResize(stage, 520, 760);
    });
    const takeoverNarrow = {
      mainInert: isPaneInert(mainPane),
      mode: stage.dataset.terminalMode,
      sideInert: isPaneInert(sidePane),
      terminalFillsStage:
        readPctVar(stage, "--wp-terminal-left") === 0 &&
        readPctVar(stage, "--wp-terminal-top") === 0 &&
        readPctVar(stage, "--wp-terminal-width") === 100 &&
        readPctVar(stage, "--wp-terminal-height") === 100,
      terminalInert: isPaneInert(terminalPane),
    };

    act(() => {
      emitWorkspaceResize(stage, 1200, 760);
    });
    const returnedDocked = {
      mainInert: isPaneInert(mainPane),
      mode: stage.dataset.terminalMode,
      sideInert: isPaneInert(sidePane),
      terminalInert: isPaneInert(terminalPane),
    };

    renderProbeStage({
      narrowBreakpoint: 768,
      sideState: "split",
      terminalOpen: false,
    });
    const closedState = {
      mode: stage.dataset.terminalMode,
      terminalInert: isPaneInert(terminalPane),
      terminalPreservedNonZeroBox:
        readPctVar(stage, "--wp-terminal-width") > 0 &&
        readPctVar(stage, "--wp-terminal-height") > 0,
    };

    expect({
      closedState,
      dockedDesktop,
      returnedDocked,
      takeoverNarrow,
      terminalCounters: getProbeCounters("terminal"),
      terminalDraft: terminalInput.value,
      terminalScrollTop: terminalScroll.scrollTop,
    }).toStrictEqual({
      closedState: {
        mode: "closed",
        terminalInert: true,
        terminalPreservedNonZeroBox: true,
      },
      dockedDesktop: {
        mainInert: false,
        mode: "docked",
        sideInert: false,
        terminalInert: false,
        terminalMatchesLeftColumn: true,
      },
      returnedDocked: {
        mainInert: false,
        mode: "docked",
        sideInert: false,
        terminalInert: false,
      },
      takeoverNarrow: {
        mainInert: true,
        mode: "takeover",
        sideInert: true,
        terminalFillsStage: true,
        terminalInert: false,
      },
      terminalCounters: { mounts: 1, unmounts: 0 },
      terminalDraft: "tail -f daemon.log",
      terminalScrollTop: 315,
    });
  });

  it("supports keyboard 8px stepping and double-click reset on horizontal and vertical handles", () => {
    act(() => {
      root.render(
        <WorkspacePanes
          defaultSideWidth={304}
          defaultTerminalHeight={234}
          main={<div>Main</div>}
          minMainWidth={320}
          minSideWidth={260}
          minTerminalHeight={140}
          resizeHandleLabels={{
            horizontal: "Resize side pane",
            vertical: "Resize terminal pane",
          }}
          side={<div>Side</div>}
          sideState="split"
          terminal={<div>Terminal</div>}
          terminalOpen
        />
      );
    });

    const stage = requireHtmlElement(host, '[data-slot="workspace-panes"]');
    const horizontalHandle = requireHtmlElement(
      host,
      '[data-workspace-handle="horizontal"]'
    );
    const verticalHandle = requireHtmlElement(
      host,
      '[data-workspace-handle="vertical"]'
    );

    act(() => {
      emitWorkspaceResize(stage, 1200, 800);
    });

    const readSidePx = (): number =>
      Math.round((readPctVar(stage, "--wp-right-pct") / 100) * 1200);
    const readTerminalPx = (): number =>
      Math.round((readPctVar(stage, "--wp-bottom-pct") / 100) * 800);

    const initialSidePx = readSidePx();
    const initialTerminalPx = readTerminalPx();

    act(() => {
      horizontalHandle.dispatchEvent(
        new KeyboardEvent("keydown", {
          bubbles: true,
          cancelable: true,
          key: "ArrowLeft",
        })
      );
    });
    const sideAfterLeft = readSidePx();

    act(() => {
      horizontalHandle.dispatchEvent(
        new KeyboardEvent("keydown", {
          bubbles: true,
          cancelable: true,
          key: "ArrowRight",
        })
      );
      horizontalHandle.dispatchEvent(
        new KeyboardEvent("keydown", {
          bubbles: true,
          cancelable: true,
          key: "ArrowRight",
        })
      );
    });
    const sideAfterTwoRights = readSidePx();

    act(() => {
      horizontalHandle.dispatchEvent(
        new MouseEvent("dblclick", { bubbles: true, cancelable: true })
      );
    });
    const sideAfterReset = readSidePx();

    act(() => {
      verticalHandle.dispatchEvent(
        new KeyboardEvent("keydown", {
          bubbles: true,
          cancelable: true,
          key: "ArrowUp",
        })
      );
    });
    const terminalAfterUp = readTerminalPx();

    act(() => {
      verticalHandle.dispatchEvent(
        new KeyboardEvent("keydown", {
          bubbles: true,
          cancelable: true,
          key: "ArrowDown",
        })
      );
      verticalHandle.dispatchEvent(
        new KeyboardEvent("keydown", {
          bubbles: true,
          cancelable: true,
          key: "ArrowDown",
        })
      );
    });
    const terminalAfterTwoDowns = readTerminalPx();

    act(() => {
      verticalHandle.dispatchEvent(
        new MouseEvent("dblclick", { bubbles: true, cancelable: true })
      );
    });
    const terminalAfterReset = readTerminalPx();

    expect({
      horizontalLabel: horizontalHandle.getAttribute("aria-label"),
      initialSidePx,
      initialTerminalPx,
      sideAfterLeft,
      sideAfterReset,
      sideAfterTwoRights,
      terminalAfterReset,
      terminalAfterTwoDowns,
      terminalAfterUp,
      verticalLabel: verticalHandle.getAttribute("aria-label"),
    }).toStrictEqual({
      horizontalLabel: "Resize side pane",
      initialSidePx: 304,
      initialTerminalPx: 234,
      sideAfterLeft: 312,
      sideAfterReset: 304,
      sideAfterTwoRights: 296,
      terminalAfterReset: 234,
      terminalAfterTwoDowns: 226,
      terminalAfterUp: 242,
      verticalLabel: "Resize terminal pane",
    });
  });

  it("supports uncontrolled mode via workspaceRef transitions and change callbacks", () => {
    const workspaceRef = createRef<WorkspacePanesHandle>();
    const onSideStateChange = vi.fn<(next: WorkspaceSideState) => void>();
    const onSwappedChange = vi.fn<(next: boolean) => void>();
    const onTerminalOpenChange = vi.fn<(next: boolean) => void>();

    act(() => {
      root.render(
        <WorkspacePanes
          defaultSideState="split"
          defaultSwapped={false}
          defaultTerminalOpen={false}
          main={<div>Main</div>}
          onSideStateChange={onSideStateChange}
          onSwappedChange={onSwappedChange}
          onTerminalOpenChange={onTerminalOpenChange}
          side={<div>Side</div>}
          terminal={<div>Terminal</div>}
          workspaceRef={workspaceRef}
        />
      );
    });

    const stage = requireHtmlElement(host, '[data-slot="workspace-panes"]');

    act(() => {
      workspaceRef.current?.swapPanes();
      workspaceRef.current?.toggleTerminal(true);
      workspaceRef.current?.expandSide();
    });

    const afterExpand = {
      sideState: stage.dataset.sideState,
      swapped: stage.dataset.swapped,
      terminalMode: stage.dataset.terminalMode,
    };

    act(() => {
      workspaceRef.current?.restoreSide();
      workspaceRef.current?.hideSide();
      workspaceRef.current?.openInSide();
      workspaceRef.current?.openInMain();
    });

    expect({
      afterExpand,
      afterResetToMain: {
        sideState: stage.dataset.sideState,
        swapped: stage.dataset.swapped,
      },
      sideStateCalls: onSideStateChange.mock.calls.map(([next]) => next),
      swappedCalls: onSwappedChange.mock.calls.map(([next]) => next),
      terminalCalls: onTerminalOpenChange.mock.calls.map(([next]) => next),
    }).toStrictEqual({
      afterExpand: {
        sideState: "expanded",
        swapped: "true",
        terminalMode: "docked",
      },
      afterResetToMain: {
        sideState: "split",
        swapped: "false",
      },
      sideStateCalls: ["expanded", "split", "hidden", "split"],
      swappedCalls: [true, false],
      terminalCalls: [true],
    });
  });

  it("keeps 0px lag between Layer 1 CSS vars and Layer 2 tracks even when offsetWidth/offsetHeight lag a frame behind onLayoutChange", () => {
    const workspaceRef = createRef<WorkspacePanesHandle>();
    const containerWidth = 1000;
    const containerHeight = 700;
    mockedViewportWidth = containerWidth;
    mockedViewportHeight = containerHeight;

    let laggedSideOffsetWidth = 304;
    let laggedTerminalOffsetHeight = 234;
    let currentLeftWidth = containerWidth - 304 - 1;
    let currentTopHeight = containerHeight - 234 - 1;

    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(
      function mockGeometry(this: Element): DOMRect {
        if (!(this instanceof HTMLElement)) {
          return createRect(containerWidth, containerHeight);
        }
        if (this.dataset.workspaceHandle === "horizontal") {
          return createPositionedRect(currentLeftWidth, 0, 1, containerHeight);
        }
        if (this.dataset.workspaceHandle === "vertical") {
          return createPositionedRect(0, currentTopHeight, currentLeftWidth, 1);
        }
        if (Object.hasOwn(this.dataset, "panel")) {
          if (this.id.endsWith("-left")) {
            return createPositionedRect(
              0,
              0,
              currentLeftWidth,
              containerHeight
            );
          }
          if (this.id.endsWith("-right")) {
            return createPositionedRect(
              currentLeftWidth + 1,
              0,
              containerWidth - currentLeftWidth - 1,
              containerHeight
            );
          }
          if (this.id.endsWith("-top")) {
            return createPositionedRect(
              0,
              0,
              currentLeftWidth,
              currentTopHeight
            );
          }
          if (this.id.endsWith("-bottom")) {
            return createPositionedRect(
              0,
              currentTopHeight + 1,
              currentLeftWidth,
              containerHeight - currentTopHeight - 1
            );
          }
        }
        return createRect(containerWidth, containerHeight);
      }
    );

    // Simulate real browser layout boxes where offsetLeft/offsetTop match positions while
    // offsetWidth/offsetHeight lag one render behind synchronous `onLayoutChange` callbacks.
    vi.spyOn(HTMLElement.prototype, "offsetLeft", "get").mockImplementation(
      function mockOffsetLeft(this: HTMLElement): number {
        if (this.dataset.workspaceHandle === "horizontal") {
          return containerWidth - laggedSideOffsetWidth - 1;
        }
        if (
          Object.hasOwn(this.dataset, "panel") &&
          this.id.endsWith("-right")
        ) {
          return containerWidth - laggedSideOffsetWidth;
        }
        return 0;
      }
    );
    vi.spyOn(HTMLElement.prototype, "offsetTop", "get").mockImplementation(
      function mockOffsetTop(this: HTMLElement): number {
        if (this.dataset.workspaceHandle === "vertical") {
          return containerHeight - laggedTerminalOffsetHeight - 1;
        }
        if (
          Object.hasOwn(this.dataset, "panel") &&
          this.id.endsWith("-bottom")
        ) {
          return containerHeight - laggedTerminalOffsetHeight;
        }
        return 0;
      }
    );
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(
      function mockOffsetWidth(this: HTMLElement): number {
        if (this.dataset.workspaceHandle === "horizontal") {
          return 1;
        }
        if (Object.hasOwn(this.dataset, "panel")) {
          if (this.id.endsWith("-left")) {
            return containerWidth - laggedSideOffsetWidth - 1;
          }
          if (this.id.endsWith("-right")) {
            return laggedSideOffsetWidth;
          }
          if (this.id.endsWith("-top") || this.id.endsWith("-bottom")) {
            return containerWidth - laggedSideOffsetWidth - 1;
          }
        }
        return containerWidth;
      }
    );
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(
      function mockOffsetHeight(this: HTMLElement): number {
        if (this.dataset.workspaceHandle === "vertical") {
          return 1;
        }
        if (Object.hasOwn(this.dataset, "panel")) {
          if (this.id.endsWith("-top")) {
            return containerHeight - laggedTerminalOffsetHeight - 1;
          }
          if (this.id.endsWith("-bottom")) {
            return laggedTerminalOffsetHeight;
          }
        }
        return containerHeight;
      }
    );

    // Mirror real browser ARIAMixin (`element.ariaDisabled === null` when unset); happy-dom
    // leaves `ariaDisabled` as `undefined`, which react-resizable-panels treats as disabled
    // during Group mount (`separatorToItems`) and pointer hit testing.
    const originalAriaDisabled = Object.getOwnPropertyDescriptor(
      HTMLElement.prototype,
      "ariaDisabled"
    );
    Object.defineProperty(HTMLElement.prototype, "ariaDisabled", {
      configurable: true,
      get(this: HTMLElement): string | null {
        return this.getAttribute("aria-disabled");
      },
    });

    try {
      const renderStage = (swapped: boolean) => {
        act(() => {
          root.render(
            <WorkspacePanes
              defaultSideWidth={304}
              defaultTerminalHeight={234}
              main={<div>Main</div>}
              side={<div>Side</div>}
              sideState="split"
              swapped={swapped}
              terminal={<div>Terminal</div>}
              terminalOpen
              workspaceRef={workspaceRef}
            />
          );
        });
      };

      renderStage(false);

      const stage = requireHtmlElement(host, '[data-slot="workspace-panes"]');
      const horizontalHandle = requireHtmlElement(
        host,
        '[data-workspace-handle="horizontal"]'
      );
      const verticalHandle = requireHtmlElement(
        host,
        '[data-workspace-handle="vertical"]'
      );
      const leftPanel = requireHtmlElement(host, '[id$="-left"][data-panel]');
      const rightPanel = requireHtmlElement(host, '[id$="-right"][data-panel]');
      const topPanel = requireHtmlElement(host, '[id$="-top"][data-panel]');
      const bottomPanel = requireHtmlElement(
        host,
        '[id$="-bottom"][data-panel]'
      );

      const readLayer2RightPct = (): number => {
        const leftFlex = Number(leftPanel.style.flexGrow);
        const rightFlex = Number(rightPanel.style.flexGrow);
        return (rightFlex / (leftFlex + rightFlex)) * 100;
      };
      const readLayer2BottomPct = (): number => {
        const topFlex = Number(topPanel.style.flexGrow);
        const bottomFlex = Number(bottomPanel.style.flexGrow);
        return (bottomFlex / (topFlex + bottomFlex)) * 100;
      };

      const defaultLabels = {
        horizontal: horizontalHandle.getAttribute("aria-label"),
        vertical: verticalHandle.getAttribute("aria-label"),
      };

      // 1. First ArrowLeft while offsetWidth is frozen at stale 304px.
      act(() => {
        horizontalHandle.dispatchEvent(
          new KeyboardEvent("keydown", {
            bubbles: true,
            cancelable: true,
            key: "ArrowLeft",
          })
        );
      });
      const afterFirstArrowLeft = {
        desyncPct: Math.abs(
          readPctVar(stage, "--wp-right-pct") - readLayer2RightPct()
        ),
        leftPct: readPctVar(stage, "--wp-left-pct"),
        rightPct: readPctVar(stage, "--wp-right-pct"),
      };

      // 2. First ArrowRight while offsetWidth STILL lags at 304px.
      act(() => {
        horizontalHandle.dispatchEvent(
          new KeyboardEvent("keydown", {
            bubbles: true,
            cancelable: true,
            key: "ArrowRight",
          })
        );
      });
      const afterFirstArrowRight = {
        desyncPct: Math.abs(
          readPctVar(stage, "--wp-right-pct") - readLayer2RightPct()
        ),
        rightPct: readPctVar(stage, "--wp-right-pct"),
      };

      // 3. Live pointer drag (-100px left) with stale offsetWidth remaining at 304px during onLayoutChange.
      const dragStartX = currentLeftWidth;
      act(() => {
        horizontalHandle.dispatchEvent(
          new PointerEvent("pointerdown", {
            bubbles: true,
            button: 0,
            buttons: 1,
            cancelable: true,
            clientX: dragStartX,
            clientY: 200,
            pointerId: 1,
            pointerType: "mouse",
          })
        );
      });
      const sepAfterDown = horizontalHandle.dataset.separator;
      act(() => {
        document.dispatchEvent(
          new PointerEvent("pointermove", {
            bubbles: true,
            buttons: 1,
            cancelable: true,
            clientX: dragStartX - 100,
            clientY: 200,
            movementX: -100,
            movementY: 0,
            pointerId: 1,
            pointerType: "mouse",
          })
        );
      });
      act(() => {
        document.dispatchEvent(
          new PointerEvent("pointerup", {
            bubbles: true,
            button: 0,
            buttons: 0,
            cancelable: true,
            clientX: dragStartX - 100,
            clientY: 200,
            pointerId: 1,
            pointerType: "mouse",
          })
        );
      });
      const draggedRightPct = readPctVar(stage, "--wp-right-pct");
      const draggedLeftPct = readPctVar(stage, "--wp-left-pct");
      const dragSnapshot = {
        desyncPct: Math.abs(draggedRightPct - readLayer2RightPct()),
        leftPlusRight: Math.round(draggedLeftPct + draggedRightPct),
        rightPx: Math.round((draggedRightPct / 100) * containerWidth),
        sepAfterDown,
      };

      // Advance lagged offsetWidth to the dragged value (404px) before double-click reset so
      // stale offsetWidth would wrongly revert to 404px if getSize().inPixels were preferred.
      laggedSideOffsetWidth = dragSnapshot.rightPx;
      currentLeftWidth = containerWidth - dragSnapshot.rightPx - 1;

      // 4. Switch to swapped mode and verify double-click reset unlocks seam back to 304px on 1st click.
      renderStage(true);
      act(() => {
        horizontalHandle.dispatchEvent(
          new MouseEvent("dblclick", { bubbles: true, cancelable: true })
        );
      });
      const swappedResetSnapshot = {
        desyncPct: Math.abs(
          readPctVar(stage, "--wp-right-pct") - readLayer2RightPct()
        ),
        mainLeftMatchesSeam:
          readPctVar(stage, "--wp-main-left") ===
          readPctVar(stage, "--wp-left-pct"),
        rightPx: Math.round(
          (readPctVar(stage, "--wp-right-pct") / 100) * containerWidth
        ),
      };

      // 5. Vertical 1st ArrowUp + workspaceRef.resetTerminalHeight with lagging offsetHeight.
      act(() => {
        verticalHandle.dispatchEvent(
          new KeyboardEvent("keydown", {
            bubbles: true,
            cancelable: true,
            key: "ArrowUp",
          })
        );
      });
      const terminalAfterFirstUp = {
        bottomPx: Math.round(
          (readPctVar(stage, "--wp-bottom-pct") / 100) * containerHeight
        ),
        desyncPct: Math.abs(
          readPctVar(stage, "--wp-bottom-pct") - readLayer2BottomPct()
        ),
      };

      laggedTerminalOffsetHeight = 242;
      currentTopHeight = containerHeight - 242 - 1;
      act(() => {
        workspaceRef.current?.resetTerminalHeight();
      });
      const terminalAfterImperativeReset = {
        bottomPx: Math.round(
          (readPctVar(stage, "--wp-bottom-pct") / 100) * containerHeight
        ),
        desyncPct: Math.abs(
          readPctVar(stage, "--wp-bottom-pct") - readLayer2BottomPct()
        ),
      };

      expect({
        afterFirstArrowLeft: {
          leftPct: Math.round(afterFirstArrowLeft.leftPct * 10) / 10,
          rightPct: Math.round(afterFirstArrowLeft.rightPct * 10) / 10,
          zeroDesync: afterFirstArrowLeft.desyncPct < 0.05,
        },
        afterFirstArrowRight: {
          rightPct: Math.round(afterFirstArrowRight.rightPct * 10) / 10,
          zeroDesync: afterFirstArrowRight.desyncPct < 0.05,
        },
        defaultLabels,
        dragSnapshot: {
          leftPlusRight: dragSnapshot.leftPlusRight,
          rightPx: dragSnapshot.rightPx,
          sepAfterDown: dragSnapshot.sepAfterDown,
          zeroDesync: dragSnapshot.desyncPct < 0.05,
        },
        swappedResetSnapshot: {
          mainLeftMatchesSeam: swappedResetSnapshot.mainLeftMatchesSeam,
          rightPx: swappedResetSnapshot.rightPx,
          zeroDesync: swappedResetSnapshot.desyncPct < 0.05,
        },
        terminalAfterFirstUp: {
          bottomPx: terminalAfterFirstUp.bottomPx,
          zeroDesync: terminalAfterFirstUp.desyncPct < 0.05,
        },
        terminalAfterImperativeReset: {
          bottomPx: terminalAfterImperativeReset.bottomPx,
          zeroDesync: terminalAfterImperativeReset.desyncPct < 0.05,
        },
      }).toStrictEqual({
        afterFirstArrowLeft: {
          leftPct: 68.8,
          rightPct: 31.2,
          zeroDesync: true,
        },
        afterFirstArrowRight: {
          rightPct: 30.4,
          zeroDesync: true,
        },
        defaultLabels: {
          horizontal: "Resize main and side panes",
          vertical: "Resize terminal pane",
        },
        dragSnapshot: {
          leftPlusRight: 100,
          rightPx: 404,
          sepAfterDown: "active",
          zeroDesync: true,
        },
        swappedResetSnapshot: {
          mainLeftMatchesSeam: true,
          rightPx: 304,
          zeroDesync: true,
        },
        terminalAfterFirstUp: {
          bottomPx: 242,
          zeroDesync: true,
        },
        terminalAfterImperativeReset: {
          bottomPx: 234,
          zeroDesync: true,
        },
      });
    } finally {
      if (originalAriaDisabled === undefined) {
        Reflect.deleteProperty(HTMLElement.prototype, "ariaDisabled");
      } else {
        Object.defineProperty(
          HTMLElement.prototype,
          "ariaDisabled",
          originalAriaDisabled
        );
      }
    }
  });

  it("keeps 652px (900x600 desktop) in Split + docked Terminal and collapses 519px/390px to single-column stack with zero unmount", () => {
    expect(WORKSPACE_PANES_DEFAULTS.narrowBreakpoint).toBe(580);

    renderProbeStage({
      sideState: "split",
      swapped: false,
      terminalOpen: true,
    });

    const stage = requireHtmlElement(host, '[data-slot="workspace-panes"]');
    const mainPane = requireHtmlElement(
      host,
      '[data-slot="workspace-pane-main"]'
    );
    const terminalPane = requireHtmlElement(
      host,
      '[data-slot="workspace-pane-terminal"]'
    );
    const sidePane = requireHtmlElement(
      host,
      '[data-slot="workspace-pane-side"]'
    );
    const mainInput = requireTextArea(host, '[data-testid="draft-main"]');
    const sideInput = requireTextArea(host, '[data-testid="draft-side"]');
    const terminalInput = requireTextArea(
      host,
      '[data-testid="draft-terminal"]'
    );
    const mainScroll = requireHtmlElement(host, '[data-testid="scroll-main"]');
    const sideScroll = requireHtmlElement(host, '[data-testid="scroll-side"]');
    const terminalScroll = requireHtmlElement(
      host,
      '[data-testid="scroll-terminal"]'
    );

    mainInput.value = "desktop 900x600 draft";
    sideInput.value = "inspector draft survives mobile stack";
    terminalInput.value = "pnpm check";
    mainScroll.scrollTop = 140;
    sideScroll.scrollTop = 88;
    terminalScroll.scrollTop = 210;

    // 1. 900x600 desktop workspace (~652px) keeps side-by-side Split + docked Terminal (Plan A).
    act(() => {
      emitWorkspaceResize(stage, 652, 556);
    });
    const desktop652 = {
      hasHorizontalHandle:
        host.querySelector('[data-workspace-handle="horizontal"]') !== null,
      hasVerticalHandle:
        host.querySelector('[data-workspace-handle="vertical"]') !== null,
      mainInert: isPaneInert(mainPane),
      narrow: stage.dataset.narrow,
      sideInert: isPaneInert(sidePane),
      terminalInert: isPaneInert(terminalPane),
      terminalMode: stage.dataset.terminalMode,
    };

    // 2. 768x1024 tablet with 240px sidebar open (~519px): collapses to single-column stack.
    renderProbeStage({
      sideState: "split",
      swapped: false,
      terminalOpen: false,
    });
    act(() => {
      emitWorkspaceResize(stage, 519, 980);
    });
    const tablet519Main = {
      hasHorizontalHandle:
        host.querySelector('[data-workspace-handle="horizontal"]') !== null,
      mainFull:
        !isPaneInert(mainPane) &&
        readPctVar(stage, "--wp-main-left") === 0 &&
        readPctVar(stage, "--wp-main-width") === 100,
      narrow: stage.dataset.narrow,
      sideInert: isPaneInert(sidePane),
    };

    // 3. 390x844 mobile: split+!swapped shows full 390px main; swapped/expanded shows full 390px side; terminal takes over.
    act(() => {
      emitWorkspaceResize(stage, 390, 844);
    });
    const mobile390Main = {
      hasHorizontalHandle:
        host.querySelector('[data-workspace-handle="horizontal"]') !== null,
      mainFull:
        !isPaneInert(mainPane) &&
        readPctVar(stage, "--wp-main-left") === 0 &&
        readPctVar(stage, "--wp-main-width") === 100,
      sideInert: isPaneInert(sidePane),
    };

    renderProbeStage({
      sideState: "split",
      swapped: true,
      terminalOpen: false,
    });
    const mobile390Swapped = {
      hasHorizontalHandle:
        host.querySelector('[data-workspace-handle="horizontal"]') !== null,
      mainInert: isPaneInert(mainPane),
      sideFull:
        !isPaneInert(sidePane) &&
        readPctVar(stage, "--wp-side-left") === 0 &&
        readPctVar(stage, "--wp-side-width") === 100,
    };

    renderProbeStage({
      sideState: "expanded",
      swapped: false,
      terminalOpen: false,
    });
    const mobile390Expanded = {
      mainInert: isPaneInert(mainPane),
      sideFull:
        !isPaneInert(sidePane) &&
        readPctVar(stage, "--wp-side-left") === 0 &&
        readPctVar(stage, "--wp-side-width") === 100,
    };

    renderProbeStage({
      sideState: "split",
      swapped: false,
      terminalOpen: true,
    });
    const mobile390TerminalTakeover = {
      mainInert: isPaneInert(mainPane),
      sideInert: isPaneInert(sidePane),
      terminalFull:
        !isPaneInert(terminalPane) &&
        readPctVar(stage, "--wp-terminal-left") === 0 &&
        readPctVar(stage, "--wp-terminal-width") === 100 &&
        readPctVar(stage, "--wp-terminal-height") === 100,
      terminalMode: stage.dataset.terminalMode,
    };

    // 4. Resize back to 1000px desktop: split + docked terminal restored with zero unmount.
    act(() => {
      emitWorkspaceResize(stage, 1000, 760);
    });
    const restoredDesktop1000 = {
      hasHorizontalHandle:
        host.querySelector('[data-workspace-handle="horizontal"]') !== null,
      hasVerticalHandle:
        host.querySelector('[data-workspace-handle="vertical"]') !== null,
      mainInert: isPaneInert(mainPane),
      narrow: stage.dataset.narrow,
      sideInert: isPaneInert(sidePane),
      terminalInert: isPaneInert(terminalPane),
      terminalMode: stage.dataset.terminalMode,
    };

    expect({
      counters: {
        main: getProbeCounters("main"),
        side: getProbeCounters("side"),
        terminal: getProbeCounters("terminal"),
      },
      desktop652,
      drafts: {
        main: mainInput.value,
        side: sideInput.value,
        terminal: terminalInput.value,
      },
      mobile390Expanded,
      mobile390Main,
      mobile390Swapped,
      mobile390TerminalTakeover,
      restoredDesktop1000,
      scrollTops: {
        main: mainScroll.scrollTop,
        side: sideScroll.scrollTop,
        terminal: terminalScroll.scrollTop,
      },
      tablet519Main,
    }).toStrictEqual({
      counters: {
        main: { mounts: 1, unmounts: 0 },
        side: { mounts: 1, unmounts: 0 },
        terminal: { mounts: 1, unmounts: 0 },
      },
      desktop652: {
        hasHorizontalHandle: true,
        hasVerticalHandle: true,
        mainInert: false,
        narrow: "false",
        sideInert: false,
        terminalInert: false,
        terminalMode: "docked",
      },
      drafts: {
        main: "desktop 900x600 draft",
        side: "inspector draft survives mobile stack",
        terminal: "pnpm check",
      },
      mobile390Expanded: {
        mainInert: true,
        sideFull: true,
      },
      mobile390Main: {
        hasHorizontalHandle: false,
        mainFull: true,
        sideInert: true,
      },
      mobile390Swapped: {
        hasHorizontalHandle: false,
        mainInert: true,
        sideFull: true,
      },
      mobile390TerminalTakeover: {
        mainInert: true,
        sideInert: true,
        terminalFull: true,
        terminalMode: "takeover",
      },
      restoredDesktop1000: {
        hasHorizontalHandle: true,
        hasVerticalHandle: true,
        mainInert: false,
        narrow: "false",
        sideInert: false,
        terminalInert: false,
        terminalMode: "docked",
      },
      scrollTops: {
        main: 140,
        side: 88,
        terminal: 210,
      },
      tablet519Main: {
        hasHorizontalHandle: false,
        mainFull: true,
        narrow: "true",
        sideInert: true,
      },
    });
  });
});
