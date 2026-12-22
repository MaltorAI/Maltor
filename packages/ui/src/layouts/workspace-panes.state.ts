/** Side pane visibility and focus mode within `WorkspacePanes`. */
export type WorkspaceSideState = "hidden" | "split" | "expanded";

/** Effective terminal layout mode derived from open state and viewport width. */
export type WorkspaceTerminalMode = "closed" | "docked" | "takeover";

/** Stacking tier used to occlude inactive panes while keeping them mounted. */
export type WorkspacePaneZLayer = "hidden" | "base" | "elevated";

/** Pure state model for `WorkspacePanes`. */
export interface WorkspacePanesState {
  sideState: WorkspaceSideState;
  swapped: boolean;
  terminalOpen: boolean;
}

/** Percentage-based box geometry within the `WorkspacePanes` root frame. */
export interface WorkspacePaneRect {
  leftPct: number;
  topPct: number;
  widthPct: number;
  heightPct: number;
}

/** Resolved visibility, accessibility, stacking, and rect for a single pane slot. */
export interface WorkspacePaneSlotLayout {
  visible: boolean;
  inert: boolean;
  zLayer: WorkspacePaneZLayer;
  rect: WorkspacePaneRect;
}

/** Input parameters for `computeWorkspacePaneMetrics`. */
export interface WorkspacePanesMetricsInput {
  sideState: WorkspaceSideState;
  swapped: boolean;
  terminalOpen: boolean;
  containerWidth: number;
  containerHeight: number;
  narrowBreakpoint?: number;
  sideWidthPx: number;
  minSideWidth?: number;
  minMainWidth?: number;
  terminalHeightPx: number;
  minTerminalHeight?: number;
  minMainHeight?: number;
}

/** Clamped pixel and percentage bounds shared 1:1 between Layer 1 CSS vars and Layer 2 tracks. */
export interface WorkspaceSplitAxisBounds {
  axisSizePx: number;
  minPrimaryPx: number;
  minSecondaryPx: number;
  maxSecondaryPx: number;
  minPrimaryPct: number;
  minSecondaryPct: number;
  maxSecondaryPct: number;
}

/** Resolved clamped pixel size and split percentages for a single resizable axis. */
export interface WorkspaceSplitAxisGeometry {
  bounds: WorkspaceSplitAxisBounds;
  clampedSecondaryPx: number;
  primaryPct: number;
  secondaryPct: number;
}

/** Resolved layout metrics and per-pane rectangles for `WorkspacePanes`. */
export interface WorkspacePanesMetrics {
  terminalMode: WorkspaceTerminalMode;
  isNarrow: boolean;
  showHorizontalSplit: boolean;
  showVerticalSplit: boolean;
  horizontalBounds: WorkspaceSplitAxisBounds;
  verticalBounds: WorkspaceSplitAxisBounds;
  leftColumnPct: number;
  rightColumnPct: number;
  topRowPct: number;
  bottomRowPct: number;
  clampedSideWidthPx: number;
  clampedTerminalHeightPx: number;
  main: WorkspacePaneSlotLayout;
  terminal: WorkspacePaneSlotLayout;
  side: WorkspacePaneSlotLayout;
}

/** Default geometry metrics aligned with `specs/LAYOUT.md` §5 and shell CSS tokens. */
export const WORKSPACE_PANES_DEFAULTS = {
  fallbackContainerHeight: 760,
  fallbackContainerWidth: 1200,
  keyboardStepPx: 8,
  minMainHeight: 160,
  minMainWidth: 320,
  minSideWidth: 260,
  minTerminalHeight: 140,
  // Matches minMainWidth (320) + minSideWidth (260) so 900x600 desktop (~652px stage)
  // keeps side-by-side Split + docked Terminal (Plan A) while < 580px collapses cleanly.
  narrowBreakpoint: 580,
  sideWidth: 304,
  terminalHeight: 234,
} as const;

const MIN_FALLBACK_RATIO = 0.25;
const MAX_FALLBACK_RATIO = 0.65;

interface PreservedTrackRatios {
  preservedLeftPct: number;
  preservedRightPct: number;
  preservedTopPct: number;
  preservedBottomPct: number;
  leftColumnPct: number;
  rightColumnPct: number;
  topRowPct: number;
  bottomRowPct: number;
}

interface ResolvedSlotLayouts {
  main: WorkspacePaneSlotLayout;
  terminal: WorkspacePaneSlotLayout;
  side: WorkspacePaneSlotLayout;
}

const roundPct = (value: number): number => Math.round(value * 10_000) / 10_000;

const roundPx = (value: number): number => Math.round(value * 100) / 100;

const clampNumber = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

const resolveDimension = (value: number, fallback: number): number =>
  Number.isFinite(value) && value > 0 ? value : fallback;

const resolveTerminalMode = (
  terminalOpen: boolean,
  isNarrow: boolean
): WorkspaceTerminalMode => {
  if (!terminalOpen) {
    return "closed";
  }
  return isNarrow ? "takeover" : "docked";
};

const makeSlot = (
  zLayer: WorkspacePaneZLayer,
  rect: WorkspacePaneRect
): WorkspacePaneSlotLayout => ({
  inert: zLayer === "hidden",
  rect,
  visible: zLayer !== "hidden",
  zLayer,
});

const buildTakeoverSlots = (
  sideState: WorkspaceSideState,
  swapped: boolean,
  isNarrow: boolean,
  ratios: PreservedTrackRatios
): ResolvedSlotLayouts => {
  if (isNarrow) {
    return {
      main: makeSlot("hidden", {
        heightPct: 100,
        leftPct: 0,
        topPct: 0,
        widthPct: 100,
      }),
      side: makeSlot("hidden", {
        heightPct: 100,
        leftPct: 0,
        topPct: 0,
        widthPct: 100,
      }),
      terminal: makeSlot("elevated", {
        heightPct: 100,
        leftPct: 0,
        topPct: 0,
        widthPct: 100,
      }),
    };
  }

  const swappedInSplit = sideState === "split" && swapped;
  let mainWidth = 100;
  if (sideState === "split") {
    mainWidth = swappedInSplit
      ? ratios.preservedRightPct
      : ratios.preservedLeftPct;
  }

  return {
    main: makeSlot("hidden", {
      heightPct: 100,
      leftPct: swappedInSplit ? ratios.preservedLeftPct : 0,
      topPct: 0,
      widthPct: mainWidth,
    }),
    side: makeSlot("hidden", {
      heightPct: 100,
      leftPct: swappedInSplit ? 0 : ratios.preservedLeftPct,
      topPct: 0,
      widthPct: swappedInSplit
        ? ratios.preservedLeftPct
        : ratios.preservedRightPct,
    }),
    terminal: makeSlot("elevated", {
      heightPct: 100,
      leftPct: 0,
      topPct: 0,
      widthPct: 100,
    }),
  };
};

const buildNarrowStackSlots = (
  sideState: WorkspaceSideState,
  swapped: boolean,
  ratios: PreservedTrackRatios
): ResolvedSlotLayouts => {
  const fullStageRect: WorkspacePaneRect = {
    heightPct: 100,
    leftPct: 0,
    topPct: 0,
    widthPct: 100,
  };
  const showSideForeground =
    sideState === "expanded" || (sideState === "split" && swapped);

  let sideZLayer: WorkspacePaneZLayer = "hidden";
  if (showSideForeground) {
    sideZLayer = sideState === "expanded" ? "elevated" : "base";
  }

  return {
    main: makeSlot(showSideForeground ? "hidden" : "base", fullStageRect),
    side: makeSlot(sideZLayer, fullStageRect),
    terminal: makeSlot("hidden", {
      heightPct: ratios.preservedBottomPct,
      leftPct: 0,
      topPct: ratios.preservedTopPct,
      widthPct: 100,
    }),
  };
};

const buildExpandedSideSlots = (
  swapped: boolean,
  terminalOpen: boolean,
  ratios: PreservedTrackRatios
): ResolvedSlotLayouts => ({
  main: makeSlot("hidden", {
    heightPct: terminalOpen && !swapped ? ratios.preservedTopPct : 100,
    leftPct: swapped ? ratios.preservedLeftPct : 0,
    topPct: 0,
    widthPct: swapped ? ratios.preservedRightPct : ratios.preservedLeftPct,
  }),
  side: makeSlot("elevated", {
    heightPct: 100,
    leftPct: 0,
    topPct: 0,
    widthPct: 100,
  }),
  terminal: makeSlot("hidden", {
    heightPct: ratios.preservedBottomPct,
    leftPct: 0,
    topPct: ratios.preservedTopPct,
    widthPct: ratios.preservedLeftPct,
  }),
});

const buildHiddenSideSlots = (
  terminalMode: WorkspaceTerminalMode,
  ratios: PreservedTrackRatios
): ResolvedSlotLayouts => ({
  main: makeSlot("base", {
    heightPct: ratios.topRowPct,
    leftPct: 0,
    topPct: 0,
    widthPct: 100,
  }),
  side: makeSlot("hidden", {
    heightPct: 100,
    leftPct: ratios.preservedLeftPct,
    topPct: 0,
    widthPct: ratios.preservedRightPct,
  }),
  terminal:
    terminalMode === "docked"
      ? makeSlot("base", {
          heightPct: ratios.bottomRowPct,
          leftPct: 0,
          topPct: ratios.topRowPct,
          widthPct: 100,
        })
      : makeSlot("hidden", {
          heightPct: ratios.preservedBottomPct,
          leftPct: 0,
          topPct: ratios.preservedTopPct,
          widthPct: 100,
        }),
});

const buildSplitSlots = (
  swapped: boolean,
  terminalMode: WorkspaceTerminalMode,
  ratios: PreservedTrackRatios
): ResolvedSlotLayouts => {
  // When swapped, `side` occupies the wide left track and `main` takes the right track while
  // `terminal` stays docked under the wide left column (Plan A) so LTR drag never reverses.
  const leftPrimaryRect: WorkspacePaneRect = {
    heightPct: ratios.topRowPct,
    leftPct: 0,
    topPct: 0,
    widthPct: ratios.leftColumnPct,
  };
  const rightSecondaryRect: WorkspacePaneRect = {
    heightPct: 100,
    leftPct: ratios.leftColumnPct,
    topPct: 0,
    widthPct: ratios.rightColumnPct,
  };

  return {
    main: makeSlot("base", swapped ? rightSecondaryRect : leftPrimaryRect),
    side: makeSlot("base", swapped ? leftPrimaryRect : rightSecondaryRect),
    terminal:
      terminalMode === "docked"
        ? makeSlot("base", {
            heightPct: ratios.bottomRowPct,
            leftPct: 0,
            topPct: ratios.topRowPct,
            widthPct: ratios.leftColumnPct,
          })
        : makeSlot("hidden", {
            heightPct: ratios.preservedBottomPct,
            leftPct: 0,
            topPct: ratios.preservedTopPct,
            widthPct: ratios.leftColumnPct,
          }),
  };
};

/** Create an initial `WorkspacePanesState` with spec-aligned defaults. */
export const createWorkspacePanesState = (
  initial?: Partial<WorkspacePanesState>
): WorkspacePanesState => ({
  sideState: initial?.sideState ?? "split",
  swapped: initial?.swapped ?? false,
  terminalOpen: initial?.terminalOpen ?? false,
});

/** Bring the main pane into primary focus (restoring from expanded side and un-swapping). */
export const openInMain = (state: WorkspacePanesState): WorkspacePanesState => {
  const nextSideState: WorkspaceSideState =
    state.sideState === "expanded" ? "split" : state.sideState;
  if (nextSideState === state.sideState && !state.swapped) {
    return state;
  }
  return {
    ...state,
    sideState: nextSideState,
    swapped: false,
  };
};

/** Ensure the side pane is open (expanding hidden side into split mode). */
export const openInSide = (state: WorkspacePanesState): WorkspacePanesState => {
  if (state.sideState !== "hidden") {
    return state;
  }
  return {
    ...state,
    sideState: "split",
  };
};

/** Swap primary and secondary positions in split mode (no-op while side is hidden). */
export const swapPanes = (state: WorkspacePanesState): WorkspacePanesState => {
  if (state.sideState === "hidden") {
    return state;
  }
  return {
    ...state,
    sideState: "split",
    swapped: !state.swapped,
  };
};

/** Expand the side pane to fill the workspace stage while preserving swap state for restore. */
export const expandSide = (state: WorkspacePanesState): WorkspacePanesState => {
  if (state.sideState === "expanded") {
    return state;
  }
  return {
    ...state,
    sideState: "expanded",
  };
};

/** Restore the side pane back to split mode. */
export const restoreSide = (
  state: WorkspacePanesState
): WorkspacePanesState => {
  if (state.sideState === "split") {
    return state;
  }
  return {
    ...state,
    sideState: "split",
  };
};

/** Hide the side pane so the primary pane takes full workspace width. */
export const hideSide = (state: WorkspacePanesState): WorkspacePanesState => {
  if (state.sideState === "hidden") {
    return state;
  }
  return {
    ...state,
    sideState: "hidden",
  };
};

/** Toggle or explicitly set the terminal open state. */
export const toggleTerminal = (
  state: WorkspacePanesState,
  nextOpen?: boolean
): WorkspacePanesState => {
  const resolvedOpen = nextOpen ?? !state.terminalOpen;
  if (resolvedOpen === state.terminalOpen) {
    return state;
  }
  return {
    ...state,
    terminalOpen: resolvedOpen,
  };
};

/**
 * Resolve exact primary/secondary clamping bounds shared 1:1 between Layer 1 CSS custom properties
 * and Layer 2 `<ResizablePanel>` tracks so handle geometry never diverges from content boxes.
 */
export const resolveSplitAxisBounds = (
  axisSize: number,
  fallbackAxisSize: number,
  minPrimary: number,
  minSecondary: number
): WorkspaceSplitAxisBounds => {
  const effectiveAxis = resolveDimension(axisSize, fallbackAxisSize);
  const safeMinPrimary = Math.max(1, minPrimary);
  const safeMinSecondary = Math.max(1, minSecondary);
  const rawMaxSecondary = effectiveAxis - safeMinPrimary;

  let minPrimaryPx: number;
  let minSecondaryPx: number;
  let maxSecondaryPx: number;

  // Fall back to proportional bounds on constrained axes so neither pane collapses to 0px
  // and `minPrimaryPct + minSecondaryPct <= 100` always holds for react-resizable-panels.
  if (rawMaxSecondary < safeMinSecondary) {
    minSecondaryPx = Math.max(
      1,
      Math.round(effectiveAxis * MIN_FALLBACK_RATIO)
    );
    maxSecondaryPx = Math.max(
      minSecondaryPx,
      Math.round(effectiveAxis * MAX_FALLBACK_RATIO)
    );
    minPrimaryPx = Math.max(1, effectiveAxis - maxSecondaryPx);
  } else {
    minPrimaryPx = safeMinPrimary;
    minSecondaryPx = safeMinSecondary;
    maxSecondaryPx = rawMaxSecondary;
  }

  const minSecondaryPct = roundPct((minSecondaryPx / effectiveAxis) * 100);
  const maxSecondaryPct = roundPct((maxSecondaryPx / effectiveAxis) * 100);
  const minPrimaryPct = roundPct(100 - maxSecondaryPct);

  return {
    axisSizePx: effectiveAxis,
    maxSecondaryPct,
    maxSecondaryPx,
    minPrimaryPct,
    minPrimaryPx,
    minSecondaryPct,
    minSecondaryPx,
  };
};

/** Resolve clamped pixel size and exact split percentages for one resizable axis. */
export const resolveSplitAxisGeometry = (
  secondaryPx: number,
  axisSize: number,
  fallbackAxisSize: number,
  minPrimary: number,
  minSecondary: number
): WorkspaceSplitAxisGeometry => {
  const bounds = resolveSplitAxisBounds(
    axisSize,
    fallbackAxisSize,
    minPrimary,
    minSecondary
  );
  const clampedSecondaryPx = roundPx(
    clampNumber(secondaryPx, bounds.minSecondaryPx, bounds.maxSecondaryPx)
  );
  const secondaryPct = roundPct((clampedSecondaryPx / bounds.axisSizePx) * 100);
  const primaryPct = roundPct(100 - secondaryPct);

  return {
    bounds,
    clampedSecondaryPx,
    primaryPct,
    secondaryPct,
  };
};

/** Convert a fresh layout percentage from `onLayoutChange` directly into clamped axis pixels. */
export const resolveSecondaryPxFromPct = (
  secondaryPct: number,
  bounds: WorkspaceSplitAxisBounds
): number => {
  const clampedPct = clampNumber(
    secondaryPct,
    bounds.minSecondaryPct,
    bounds.maxSecondaryPct
  );
  return roundPx((clampedPct / 100) * bounds.axisSizePx);
};

/** Convert a clamped pixel size into its exact axis percentage for imperative `panelRef.resize`. */
export const resolveSecondaryPctFromPx = (
  secondaryPx: number,
  bounds: WorkspaceSplitAxisBounds
): number => {
  const clampedPx = clampNumber(
    secondaryPx,
    bounds.minSecondaryPx,
    bounds.maxSecondaryPx
  );
  return roundPct((clampedPx / bounds.axisSizePx) * 100);
};

/** Clamp the secondary column width while guaranteeing strictly non-zero main and side widths. */
export const clampSideWidthPx = (
  widthPx: number,
  containerWidth: number,
  minSideWidth: number = WORKSPACE_PANES_DEFAULTS.minSideWidth,
  minMainWidth: number = WORKSPACE_PANES_DEFAULTS.minMainWidth
): number => {
  const bounds = resolveSplitAxisBounds(
    containerWidth,
    WORKSPACE_PANES_DEFAULTS.fallbackContainerWidth,
    minMainWidth,
    minSideWidth
  );
  return Math.round(
    clampNumber(widthPx, bounds.minSecondaryPx, bounds.maxSecondaryPx)
  );
};

/** Clamp the docked terminal height while guaranteeing strictly non-zero top and terminal heights. */
export const clampTerminalHeightPx = (
  heightPx: number,
  containerHeight: number,
  minTerminalHeight: number = WORKSPACE_PANES_DEFAULTS.minTerminalHeight,
  minMainHeight: number = WORKSPACE_PANES_DEFAULTS.minMainHeight
): number => {
  const bounds = resolveSplitAxisBounds(
    containerHeight,
    WORKSPACE_PANES_DEFAULTS.fallbackContainerHeight,
    minMainHeight,
    minTerminalHeight
  );
  return Math.round(
    clampNumber(heightPx, bounds.minSecondaryPx, bounds.maxSecondaryPx)
  );
};

/** Apply a clamped keyboard pixel delta to the secondary column width. */
export const stepSideWidthPx = ({
  containerWidth,
  currentPx,
  deltaPx,
  minMainWidth = WORKSPACE_PANES_DEFAULTS.minMainWidth,
  minSideWidth = WORKSPACE_PANES_DEFAULTS.minSideWidth,
}: {
  containerWidth: number;
  currentPx: number;
  deltaPx: number;
  minMainWidth?: number;
  minSideWidth?: number;
}): number =>
  clampSideWidthPx(
    currentPx + deltaPx,
    containerWidth,
    minSideWidth,
    minMainWidth
  );

/** Apply a clamped keyboard pixel delta to the docked terminal height. */
export const stepTerminalHeightPx = ({
  containerHeight,
  currentPx,
  deltaPx,
  minMainHeight = WORKSPACE_PANES_DEFAULTS.minMainHeight,
  minTerminalHeight = WORKSPACE_PANES_DEFAULTS.minTerminalHeight,
}: {
  containerHeight: number;
  currentPx: number;
  deltaPx: number;
  minMainHeight?: number;
  minTerminalHeight?: number;
}): number =>
  clampTerminalHeightPx(
    currentPx + deltaPx,
    containerHeight,
    minTerminalHeight,
    minMainHeight
  );

/**
 * Compute deterministic slot rectangles, visibility, and inert flags for the dual-layer stage.
 *
 * Every pane keeps a strictly non-zero layout box even when hidden or occluded so scroll offsets
 * and terminal geometry survive `split / swapped / expanded / hidden / takeover` transitions.
 */
export const computeWorkspacePaneMetrics = (
  input: WorkspacePanesMetricsInput
): WorkspacePanesMetrics => {
  const effectiveWidth = resolveDimension(
    input.containerWidth,
    WORKSPACE_PANES_DEFAULTS.fallbackContainerWidth
  );
  const effectiveHeight = resolveDimension(
    input.containerHeight,
    WORKSPACE_PANES_DEFAULTS.fallbackContainerHeight
  );
  const narrowBreakpoint =
    input.narrowBreakpoint ?? WORKSPACE_PANES_DEFAULTS.narrowBreakpoint;
  const minSideWidth =
    input.minSideWidth ?? WORKSPACE_PANES_DEFAULTS.minSideWidth;
  const minMainWidth =
    input.minMainWidth ?? WORKSPACE_PANES_DEFAULTS.minMainWidth;
  const minTerminalHeight =
    input.minTerminalHeight ?? WORKSPACE_PANES_DEFAULTS.minTerminalHeight;
  const minMainHeight =
    input.minMainHeight ?? WORKSPACE_PANES_DEFAULTS.minMainHeight;

  const isNarrow = effectiveWidth < narrowBreakpoint;
  const terminalMode = resolveTerminalMode(input.terminalOpen, isNarrow);

  const horizontal = resolveSplitAxisGeometry(
    input.sideWidthPx,
    effectiveWidth,
    WORKSPACE_PANES_DEFAULTS.fallbackContainerWidth,
    minMainWidth,
    minSideWidth
  );
  const vertical = resolveSplitAxisGeometry(
    input.terminalHeightPx,
    effectiveHeight,
    WORKSPACE_PANES_DEFAULTS.fallbackContainerHeight,
    minMainHeight,
    minTerminalHeight
  );

  // Preserved non-zero split ratios keep hidden/occluded panes sized cleanly for scroll & xterm continuity.
  const preservedRightPct = horizontal.secondaryPct;
  const preservedLeftPct = horizontal.primaryPct;
  const preservedBottomPct = vertical.secondaryPct;
  const preservedTopPct = vertical.primaryPct;

  const showHorizontalSplit =
    !isNarrow && input.sideState === "split" && terminalMode !== "takeover";
  const showVerticalSplit =
    terminalMode === "docked" && input.sideState !== "expanded";

  const ratios: PreservedTrackRatios = {
    bottomRowPct: showVerticalSplit ? preservedBottomPct : 0,
    leftColumnPct: showHorizontalSplit ? preservedLeftPct : 100,
    preservedBottomPct,
    preservedLeftPct,
    preservedRightPct,
    preservedTopPct,
    rightColumnPct: showHorizontalSplit ? preservedRightPct : 0,
    topRowPct: showVerticalSplit ? preservedTopPct : 100,
  };

  let slots: ResolvedSlotLayouts;
  if (terminalMode === "takeover") {
    slots = buildTakeoverSlots(
      input.sideState,
      input.swapped,
      isNarrow,
      ratios
    );
  } else if (isNarrow) {
    slots = buildNarrowStackSlots(input.sideState, input.swapped, ratios);
  } else if (input.sideState === "expanded") {
    slots = buildExpandedSideSlots(input.swapped, input.terminalOpen, ratios);
  } else if (input.sideState === "hidden") {
    slots = buildHiddenSideSlots(terminalMode, ratios);
  } else {
    slots = buildSplitSlots(input.swapped, terminalMode, ratios);
  }

  return {
    bottomRowPct: ratios.bottomRowPct,
    clampedSideWidthPx: horizontal.clampedSecondaryPx,
    clampedTerminalHeightPx: vertical.clampedSecondaryPx,
    horizontalBounds: horizontal.bounds,
    isNarrow,
    leftColumnPct: ratios.leftColumnPct,
    main: slots.main,
    rightColumnPct: ratios.rightColumnPct,
    showHorizontalSplit,
    showVerticalSplit,
    side: slots.side,
    terminal: slots.terminal,
    terminalMode,
    topRowPct: ratios.topRowPct,
    verticalBounds: vertical.bounds,
  };
};
