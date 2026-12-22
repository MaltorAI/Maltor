import type { CSSProperties, KeyboardEvent, ReactNode, Ref } from "react";
import {
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import type {
  GroupImperativeHandle,
  ResizableLayout,
} from "../components/ui/resizable";
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
  useGroupRef,
} from "../components/ui/resizable";
import { cn } from "../lib/utils";
import type {
  WorkspacePaneSlotLayout,
  WorkspacePanesMetrics,
  WorkspacePanesState,
  WorkspaceSideState,
} from "./workspace-panes.state";
import {
  WORKSPACE_PANES_DEFAULTS,
  clampSideWidthPx,
  clampTerminalHeightPx,
  computeWorkspacePaneMetrics,
  expandSide,
  hideSide,
  openInMain,
  openInSide,
  resolveSecondaryPctFromPx,
  resolveSecondaryPxFromPct,
  resolveSplitAxisBounds,
  restoreSide,
  stepSideWidthPx,
  stepTerminalHeightPx,
  swapPanes,
  toggleTerminal,
} from "./workspace-panes.state";

const DEFAULT_RESIZE_HANDLE_LABELS = {
  horizontal: "Resize main and side panes",
  vertical: "Resize terminal pane",
} as const;

const TRACK_PCT_EPSILON = 0.005;

/** Accessible labels for the horizontal and vertical resize handles. */
export interface WorkspaceResizeHandleLabels {
  /** Label for the horizontal split handle separating primary and secondary columns. */
  horizontal?: string;
  /** Label for the vertical split handle separating the primary stage and docked terminal. */
  vertical?: string;
}

/** Imperative state and size reset actions exposed via `workspaceRef`. */
export interface WorkspacePanesHandle {
  openInMain: () => void;
  openInSide: () => void;
  swapPanes: () => void;
  expandSide: () => void;
  restoreSide: () => void;
  hideSide: () => void;
  toggleTerminal: (nextOpen?: boolean) => void;
  resetSideWidth: () => void;
  resetTerminalHeight: () => void;
}

/** Props for the pure-slot `WorkspacePanes` L4 multi-pane stage. */
export interface WorkspacePanesProps {
  /** Primary stage slot (always mounted at child index 0). */
  main: ReactNode;
  /** Secondary inspector/companion slot (always mounted at child index 2). */
  side?: ReactNode;
  /** Terminal slot docked under the wide left column or elevated on narrow viewports (index 1). */
  terminal?: ReactNode;
  /** Controlled side pane state (`"hidden" | "split" | "expanded"`). */
  sideState?: WorkspaceSideState;
  /** Initial side pane state for uncontrolled usage. Defaults to `"split"`. */
  defaultSideState?: WorkspaceSideState;
  /** Fired when the side pane state changes via imperative transitions. */
  onSideStateChange?: (next: WorkspaceSideState) => void;
  /** Controlled swap state (`true` maps `side` to the wide left column and `main` to the right). */
  swapped?: boolean;
  /** Initial swap state for uncontrolled usage. Defaults to `false`. */
  defaultSwapped?: boolean;
  /** Fired when the swap state changes via imperative transitions. */
  onSwappedChange?: (next: boolean) => void;
  /** Controlled terminal visibility flag. */
  terminalOpen?: boolean;
  /** Initial terminal open state for uncontrolled usage. Defaults to `false`. */
  defaultTerminalOpen?: boolean;
  /** Fired when the terminal open state changes via imperative transitions. */
  onTerminalOpenChange?: (next: boolean) => void;
  /** Default pixel width of the secondary right column. Defaults to `304`. */
  defaultSideWidth?: number;
  /** Minimum pixel width of the secondary right column. Defaults to `260`. */
  minSideWidth?: number;
  /** Minimum pixel width of the primary left column. Defaults to `320`. */
  minMainWidth?: number;
  /** Default pixel height of the docked terminal. Defaults to `234`. */
  defaultTerminalHeight?: number;
  /** Minimum pixel height of the docked terminal. Defaults to `140`. */
  minTerminalHeight?: number;
  /** Container width threshold in pixels below which horizontal split stacks and an open terminal switches to takeover mode. Defaults to `580`. */
  narrowBreakpoint?: number;
  /** Fired when the stage crosses `narrowBreakpoint` between side-by-side split and narrow stacked mode. */
  onNarrowChange?: (narrow: boolean) => void;
  /** Optional localized accessible labels for horizontal and vertical resize handles. */
  resizeHandleLabels?: WorkspaceResizeHandleLabels;
  /** Optional imperative handle for driving uncontrolled or bridged state transitions. */
  workspaceRef?: Ref<WorkspacePanesHandle | null>;
  /** Optional class name merged onto the root workspace stage container. */
  className?: string;
}

type WorkspaceCssVarKey =
  | "--wp-left-pct"
  | "--wp-right-pct"
  | "--wp-top-pct"
  | "--wp-bottom-pct"
  | "--wp-main-left"
  | "--wp-main-top"
  | "--wp-main-width"
  | "--wp-main-height"
  | "--wp-terminal-left"
  | "--wp-terminal-top"
  | "--wp-terminal-width"
  | "--wp-terminal-height"
  | "--wp-side-left"
  | "--wp-side-top"
  | "--wp-side-width"
  | "--wp-side-height";

type WorkspaceStageStyle = CSSProperties & Record<WorkspaceCssVarKey, string>;

interface ContainerSize {
  height: number;
  measured: boolean;
  width: number;
}

const buildStageCssVars = (
  metrics: WorkspacePanesMetrics
): WorkspaceStageStyle => ({
  "--wp-bottom-pct": `${metrics.bottomRowPct}%`,
  "--wp-left-pct": `${metrics.leftColumnPct}%`,
  "--wp-main-height": `${metrics.main.rect.heightPct}%`,
  "--wp-main-left": `${metrics.main.rect.leftPct}%`,
  "--wp-main-top": `${metrics.main.rect.topPct}%`,
  "--wp-main-width": `${metrics.main.rect.widthPct}%`,
  "--wp-right-pct": `${metrics.rightColumnPct}%`,
  "--wp-side-height": `${metrics.side.rect.heightPct}%`,
  "--wp-side-left": `${metrics.side.rect.leftPct}%`,
  "--wp-side-top": `${metrics.side.rect.topPct}%`,
  "--wp-side-width": `${metrics.side.rect.widthPct}%`,
  "--wp-terminal-height": `${metrics.terminal.rect.heightPct}%`,
  "--wp-terminal-left": `${metrics.terminal.rect.leftPct}%`,
  "--wp-terminal-top": `${metrics.terminal.rect.topPct}%`,
  "--wp-terminal-width": `${metrics.terminal.rect.widthPct}%`,
  "--wp-top-pct": `${metrics.topRowPct}%`,
});

const MAIN_PANE_STYLE: CSSProperties = {
  height: "var(--wp-main-height)",
  left: "var(--wp-main-left)",
  top: "var(--wp-main-top)",
  width: "var(--wp-main-width)",
};

const TERMINAL_PANE_STYLE: CSSProperties = {
  height: "var(--wp-terminal-height)",
  left: "var(--wp-terminal-left)",
  top: "var(--wp-terminal-top)",
  width: "var(--wp-terminal-width)",
};

const SIDE_PANE_STYLE: CSSProperties = {
  height: "var(--wp-side-height)",
  left: "var(--wp-side-left)",
  top: "var(--wp-side-top)",
  width: "var(--wp-side-width)",
};

const resolveVisibleZClass = (slot: WorkspacePaneSlotLayout): string =>
  slot.zLayer === "elevated" ? "z-20" : "z-10";

const toDataBool = (value: boolean): "true" | "false" =>
  value ? "true" : "false";

const useWorkspaceContainerSize = (
  rootRef: Ref<HTMLDivElement | null>
): ContainerSize => {
  const [size, setSize] = useState<ContainerSize>({
    height: WORKSPACE_PANES_DEFAULTS.fallbackContainerHeight,
    measured: false,
    width: WORKSPACE_PANES_DEFAULTS.fallbackContainerWidth,
  });

  useLayoutEffect(() => {
    const rootNode =
      rootRef !== null && typeof rootRef === "object" ? rootRef.current : null;
    if (rootNode === null) {
      return () => {
        // Root element unavailable before mount.
      };
    }

    const applyMeasuredBox = (width: number, height: number): void => {
      if (width <= 0 || height <= 0) {
        return;
      }
      setSize((prev) =>
        prev.measured && prev.width === width && prev.height === height
          ? prev
          : { height, measured: true, width }
      );
    };

    const initialRect = rootNode.getBoundingClientRect();
    if (initialRect.width > 0 && initialRect.height > 0) {
      applyMeasuredBox(initialRect.width, initialRect.height);
    } else {
      setSize((prev) => (prev.measured ? prev : { ...prev, measured: true }));
    }

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver((entries) => {
        const latest = entries.at(-1);
        if (latest === undefined) {
          return;
        }
        applyMeasuredBox(latest.contentRect.width, latest.contentRect.height);
      });
      observer.observe(rootNode);
    }

    return () => {
      observer?.disconnect();
    };
  }, [rootRef]);

  return size;
};

const syncGroupTrackToPct = ({
  group,
  primaryId,
  secondaryId,
  syncFlagRef,
  targetSecondaryPct,
}: {
  group: GroupImperativeHandle | null;
  primaryId: string;
  secondaryId: string;
  syncFlagRef: { current: boolean };
  targetSecondaryPct: number;
}): boolean => {
  if (group === null) {
    return false;
  }
  const layout = group.getLayout();
  const currentPct = layout[secondaryId];
  if (currentPct === undefined || layout[primaryId] === undefined) {
    return false;
  }
  if (Math.abs(currentPct - targetSecondaryPct) <= TRACK_PCT_EPSILON) {
    return true;
  }
  const targetPrimaryPct =
    Math.round((100 - targetSecondaryPct) * 10_000) / 10_000;
  syncFlagRef.current = true;
  try {
    group.setLayout({
      [primaryId]: targetPrimaryPct,
      [secondaryId]: targetSecondaryPct,
    });
  } finally {
    syncFlagRef.current = false;
  }
  return true;
};

interface WorkspaceTrackLayerProps {
  baseId: string;
  containerSize: ContainerSize;
  defaultSideWidth: number;
  defaultTerminalHeight: number;
  horizontalGroupRef: ReturnType<typeof useGroupRef>;
  isSyncingHorizontalRef: { current: boolean };
  isSyncingVerticalRef: { current: boolean };
  metrics: WorkspacePanesMetrics;
  minMainWidth: number;
  minSideWidth: number;
  minTerminalHeight: number;
  onSideWidthChange: (nextPx: number) => void;
  onTerminalHeightChange: (nextPx: number) => void;
  resizeHandleLabels: WorkspaceResizeHandleLabels | undefined;
  sideWidthRef: { current: number };
  terminalHeightRef: { current: number };
  verticalGroupRef: ReturnType<typeof useGroupRef>;
}

const WorkspaceTrackLayer = ({
  baseId,
  containerSize,
  defaultSideWidth,
  defaultTerminalHeight,
  horizontalGroupRef,
  isSyncingHorizontalRef,
  isSyncingVerticalRef,
  metrics,
  minMainWidth,
  minSideWidth,
  minTerminalHeight,
  onSideWidthChange,
  onTerminalHeightChange,
  resizeHandleLabels,
  sideWidthRef,
  terminalHeightRef,
  verticalGroupRef,
}: WorkspaceTrackLayerProps) => {
  const leftTrackId = `${baseId}-left`;
  const rightTrackId = `${baseId}-right`;
  const topTrackId = `${baseId}-top`;
  const bottomTrackId = `${baseId}-bottom`;

  const horizontalGroupElRef = useRef<HTMLDivElement | null>(null);
  const verticalGroupElRef = useRef<HTMLDivElement | null>(null);
  const syncedHorizontalWidthRef = useRef<number | null>(null);
  const syncedHorizontalSplitRef = useRef<boolean>(false);
  const syncedVerticalHeightRef = useRef<number | null>(null);
  const syncedVerticalSplitRef = useRef<boolean>(false);

  const {
    axisSizePx: hAxisSizePx,
    maxSecondaryPct: hMaxSecondaryPct,
    maxSecondaryPx: hMaxSecondaryPx,
    minPrimaryPct: hMinPrimaryPct,
    minPrimaryPx: hMinPrimaryPx,
    minSecondaryPct: hMinSecondaryPct,
    minSecondaryPx: hMinSecondaryPx,
  } = metrics.horizontalBounds;

  const {
    axisSizePx: vAxisSizePx,
    maxSecondaryPct: vMaxSecondaryPct,
    maxSecondaryPx: vMaxSecondaryPx,
    minPrimaryPct: vMinPrimaryPct,
    minPrimaryPx: vMinPrimaryPx,
    minSecondaryPct: vMinSecondaryPct,
    minSecondaryPx: vMinSecondaryPx,
  } = metrics.verticalBounds;

  // Synchronize Layer 2 group layout with Layer 1 whenever container geometry or split
  // visibility changes; runs in `useEffect` after react-resizable-panels finishes registering
  // newly mounted panels, without depending on live drag width updates.
  useEffect(() => {
    if (!containerSize.measured) {
      return;
    }
    if (!metrics.showHorizontalSplit) {
      syncedHorizontalSplitRef.current = false;
      return;
    }

    const targetPct = resolveSecondaryPctFromPx(sideWidthRef.current, {
      axisSizePx: hAxisSizePx,
      maxSecondaryPct: hMaxSecondaryPct,
      maxSecondaryPx: hMaxSecondaryPx,
      minPrimaryPct: hMinPrimaryPct,
      minPrimaryPx: hMinPrimaryPx,
      minSecondaryPct: hMinSecondaryPct,
      minSecondaryPx: hMinSecondaryPx,
    });
    const synced = syncGroupTrackToPct({
      group: horizontalGroupRef.current,
      primaryId: leftTrackId,
      secondaryId: rightTrackId,
      syncFlagRef: isSyncingHorizontalRef,
      targetSecondaryPct: targetPct,
    });
    syncedHorizontalWidthRef.current = containerSize.width;
    syncedHorizontalSplitRef.current = synced;
  }, [
    containerSize.measured,
    containerSize.width,
    hAxisSizePx,
    hMaxSecondaryPct,
    hMaxSecondaryPx,
    hMinPrimaryPct,
    hMinPrimaryPx,
    hMinSecondaryPct,
    hMinSecondaryPx,
    horizontalGroupRef,
    isSyncingHorizontalRef,
    leftTrackId,
    metrics.showHorizontalSplit,
    rightTrackId,
    sideWidthRef,
  ]);

  useEffect(() => {
    if (!containerSize.measured) {
      return;
    }
    if (!metrics.showVerticalSplit) {
      syncedVerticalSplitRef.current = false;
      return;
    }

    const targetPct = resolveSecondaryPctFromPx(terminalHeightRef.current, {
      axisSizePx: vAxisSizePx,
      maxSecondaryPct: vMaxSecondaryPct,
      maxSecondaryPx: vMaxSecondaryPx,
      minPrimaryPct: vMinPrimaryPct,
      minPrimaryPx: vMinPrimaryPx,
      minSecondaryPct: vMinSecondaryPct,
      minSecondaryPx: vMinSecondaryPx,
    });
    const synced = syncGroupTrackToPct({
      group: verticalGroupRef.current,
      primaryId: topTrackId,
      secondaryId: bottomTrackId,
      syncFlagRef: isSyncingVerticalRef,
      targetSecondaryPct: targetPct,
    });
    syncedVerticalHeightRef.current = containerSize.height;
    syncedVerticalSplitRef.current = synced;
  }, [
    bottomTrackId,
    containerSize.height,
    containerSize.measured,
    isSyncingVerticalRef,
    metrics.showVerticalSplit,
    terminalHeightRef,
    topTrackId,
    vAxisSizePx,
    vMaxSecondaryPct,
    vMaxSecondaryPx,
    vMinPrimaryPct,
    vMinPrimaryPx,
    vMinSecondaryPct,
    vMinSecondaryPx,
    verticalGroupRef,
  ]);

  // Never read `panelRef.current?.getSize().inPixels` here: react-resizable-panels v4 fires
  // `onLayoutChange` synchronously before React commits new `flexGrow` styles, so `offsetWidth`
  // still holds the previous frame's box. Compute directly from the fresh layout percentage.
  const handleHorizontalLayoutChange = useCallback(
    (layout: ResizableLayout) => {
      if (!containerSize.measured || isSyncingHorizontalRef.current) {
        return;
      }

      const rightPct = layout[rightTrackId];
      if (rightPct === undefined || !Number.isFinite(rightPct)) {
        return;
      }

      const measuredWidth =
        horizontalGroupElRef.current?.getBoundingClientRect().width ?? 0;
      if (
        measuredWidth > 0 &&
        Math.abs(measuredWidth - containerSize.width) > 1
      ) {
        return;
      }

      const bounds = resolveSplitAxisBounds(
        containerSize.width,
        WORKSPACE_PANES_DEFAULTS.fallbackContainerWidth,
        minMainWidth,
        minSideWidth
      );

      // If Group deferred initial layout (e.g. mounted hidden) and just resolved its first
      // non-zero layout, lock Layer 2 to Layer 1's current width instead of overwriting state.
      if (
        !syncedHorizontalSplitRef.current ||
        syncedHorizontalWidthRef.current !== containerSize.width
      ) {
        const synced = syncGroupTrackToPct({
          group: horizontalGroupRef.current,
          primaryId: leftTrackId,
          secondaryId: rightTrackId,
          syncFlagRef: isSyncingHorizontalRef,
          targetSecondaryPct: resolveSecondaryPctFromPx(
            sideWidthRef.current,
            bounds
          ),
        });
        syncedHorizontalWidthRef.current = containerSize.width;
        syncedHorizontalSplitRef.current = synced;
        return;
      }

      const nextWidth = resolveSecondaryPxFromPct(rightPct, bounds);
      if (nextWidth !== sideWidthRef.current) {
        onSideWidthChange(nextWidth);
      }
    },
    [
      containerSize.measured,
      containerSize.width,
      horizontalGroupRef,
      isSyncingHorizontalRef,
      leftTrackId,
      minMainWidth,
      minSideWidth,
      onSideWidthChange,
      rightTrackId,
      sideWidthRef,
    ]
  );

  const handleVerticalLayoutChange = useCallback(
    (layout: ResizableLayout) => {
      if (!containerSize.measured || isSyncingVerticalRef.current) {
        return;
      }

      const bottomPct = layout[bottomTrackId];
      if (bottomPct === undefined || !Number.isFinite(bottomPct)) {
        return;
      }

      const measuredHeight =
        verticalGroupElRef.current?.getBoundingClientRect().height ?? 0;
      if (
        measuredHeight > 0 &&
        Math.abs(measuredHeight - containerSize.height) > 1
      ) {
        return;
      }

      const bounds = resolveSplitAxisBounds(
        containerSize.height,
        WORKSPACE_PANES_DEFAULTS.fallbackContainerHeight,
        WORKSPACE_PANES_DEFAULTS.minMainHeight,
        minTerminalHeight
      );

      if (
        !syncedVerticalSplitRef.current ||
        syncedVerticalHeightRef.current !== containerSize.height
      ) {
        const synced = syncGroupTrackToPct({
          group: verticalGroupRef.current,
          primaryId: topTrackId,
          secondaryId: bottomTrackId,
          syncFlagRef: isSyncingVerticalRef,
          targetSecondaryPct: resolveSecondaryPctFromPx(
            terminalHeightRef.current,
            bounds
          ),
        });
        syncedVerticalHeightRef.current = containerSize.height;
        syncedVerticalSplitRef.current = synced;
        return;
      }

      const nextHeight = resolveSecondaryPxFromPct(bottomPct, bounds);
      if (nextHeight !== terminalHeightRef.current) {
        onTerminalHeightChange(nextHeight);
      }
    },
    [
      bottomTrackId,
      containerSize.height,
      containerSize.measured,
      isSyncingVerticalRef,
      minTerminalHeight,
      onTerminalHeightChange,
      terminalHeightRef,
      topTrackId,
      verticalGroupRef,
    ]
  );

  // Capture phase intercepts arrow keys before react-resizable-panels' native target listener
  // applies its default percentage jump, guaranteeing deterministic 8px keyboard stepping.
  const handleHorizontalKeyDownCapture = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") {
        return;
      }
      event.preventDefault();
      const deltaPx =
        event.key === "ArrowLeft"
          ? WORKSPACE_PANES_DEFAULTS.keyboardStepPx
          : -WORKSPACE_PANES_DEFAULTS.keyboardStepPx;
      const bounds = resolveSplitAxisBounds(
        containerSize.width,
        WORKSPACE_PANES_DEFAULTS.fallbackContainerWidth,
        minMainWidth,
        minSideWidth
      );
      const currentClamped = clampSideWidthPx(
        sideWidthRef.current,
        containerSize.width,
        minSideWidth,
        minMainWidth
      );
      const nextWidth = stepSideWidthPx({
        containerWidth: containerSize.width,
        currentPx: currentClamped,
        deltaPx,
        minMainWidth,
        minSideWidth,
      });
      onSideWidthChange(nextWidth);
      syncGroupTrackToPct({
        group: horizontalGroupRef.current,
        primaryId: leftTrackId,
        secondaryId: rightTrackId,
        syncFlagRef: isSyncingHorizontalRef,
        targetSecondaryPct: resolveSecondaryPctFromPx(nextWidth, bounds),
      });
    },
    [
      containerSize.width,
      horizontalGroupRef,
      isSyncingHorizontalRef,
      leftTrackId,
      minMainWidth,
      minSideWidth,
      onSideWidthChange,
      rightTrackId,
      sideWidthRef,
    ]
  );

  const handleVerticalKeyDownCapture = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      if (event.key !== "ArrowUp" && event.key !== "ArrowDown") {
        return;
      }
      event.preventDefault();
      const deltaPx =
        event.key === "ArrowUp"
          ? WORKSPACE_PANES_DEFAULTS.keyboardStepPx
          : -WORKSPACE_PANES_DEFAULTS.keyboardStepPx;
      const bounds = resolveSplitAxisBounds(
        containerSize.height,
        WORKSPACE_PANES_DEFAULTS.fallbackContainerHeight,
        WORKSPACE_PANES_DEFAULTS.minMainHeight,
        minTerminalHeight
      );
      const currentClamped = clampTerminalHeightPx(
        terminalHeightRef.current,
        containerSize.height,
        minTerminalHeight,
        WORKSPACE_PANES_DEFAULTS.minMainHeight
      );
      const nextHeight = stepTerminalHeightPx({
        containerHeight: containerSize.height,
        currentPx: currentClamped,
        deltaPx,
        minMainHeight: WORKSPACE_PANES_DEFAULTS.minMainHeight,
        minTerminalHeight,
      });
      onTerminalHeightChange(nextHeight);
      syncGroupTrackToPct({
        group: verticalGroupRef.current,
        primaryId: topTrackId,
        secondaryId: bottomTrackId,
        syncFlagRef: isSyncingVerticalRef,
        targetSecondaryPct: resolveSecondaryPctFromPx(nextHeight, bounds),
      });
    },
    [
      bottomTrackId,
      containerSize.height,
      isSyncingVerticalRef,
      minTerminalHeight,
      onTerminalHeightChange,
      terminalHeightRef,
      topTrackId,
      verticalGroupRef,
    ]
  );

  const handleHorizontalDoubleClick = useCallback(() => {
    const bounds = resolveSplitAxisBounds(
      containerSize.width,
      WORKSPACE_PANES_DEFAULTS.fallbackContainerWidth,
      minMainWidth,
      minSideWidth
    );
    const resetWidth = clampSideWidthPx(
      defaultSideWidth,
      containerSize.width,
      minSideWidth,
      minMainWidth
    );
    onSideWidthChange(resetWidth);
    syncGroupTrackToPct({
      group: horizontalGroupRef.current,
      primaryId: leftTrackId,
      secondaryId: rightTrackId,
      syncFlagRef: isSyncingHorizontalRef,
      targetSecondaryPct: resolveSecondaryPctFromPx(resetWidth, bounds),
    });
  }, [
    containerSize.width,
    defaultSideWidth,
    horizontalGroupRef,
    isSyncingHorizontalRef,
    leftTrackId,
    minMainWidth,
    minSideWidth,
    onSideWidthChange,
    rightTrackId,
  ]);

  const handleVerticalDoubleClick = useCallback(() => {
    const bounds = resolveSplitAxisBounds(
      containerSize.height,
      WORKSPACE_PANES_DEFAULTS.fallbackContainerHeight,
      WORKSPACE_PANES_DEFAULTS.minMainHeight,
      minTerminalHeight
    );
    const resetHeight = clampTerminalHeightPx(
      defaultTerminalHeight,
      containerSize.height,
      minTerminalHeight,
      WORKSPACE_PANES_DEFAULTS.minMainHeight
    );
    onTerminalHeightChange(resetHeight);
    syncGroupTrackToPct({
      group: verticalGroupRef.current,
      primaryId: topTrackId,
      secondaryId: bottomTrackId,
      syncFlagRef: isSyncingVerticalRef,
      targetSecondaryPct: resolveSecondaryPctFromPx(resetHeight, bounds),
    });
  }, [
    bottomTrackId,
    containerSize.height,
    defaultTerminalHeight,
    isSyncingVerticalRef,
    minTerminalHeight,
    onTerminalHeightChange,
    topTrackId,
    verticalGroupRef,
  ]);

  // Keep `defaultSize` independent of live drag width so react-resizable-panels never
  // unregisters/re-initializes panels mid-drag, while still staying strictly inside bounds.
  const defaultSideTrackPct = `${resolveSecondaryPctFromPx(
    defaultSideWidth,
    metrics.horizontalBounds
  )}%`;
  const defaultTerminalTrackPct = `${resolveSecondaryPctFromPx(
    defaultTerminalHeight,
    metrics.verticalBounds
  )}%`;

  return (
    <div
      className="pointer-events-none absolute inset-0 z-30"
      data-slot="workspace-panes-tracks"
    >
      <ResizablePanelGroup
        className="pointer-events-none size-full"
        elementRef={horizontalGroupElRef}
        groupRef={horizontalGroupRef}
        onLayoutChange={handleHorizontalLayoutChange}
        orientation="horizontal"
      >
        <ResizablePanel
          className="pointer-events-none"
          groupResizeBehavior="preserve-relative-size"
          id={leftTrackId}
          minSize={
            metrics.showHorizontalSplit ? `${hMinPrimaryPct}%` : undefined
          }
        >
          <ResizablePanelGroup
            className="pointer-events-none size-full"
            elementRef={verticalGroupElRef}
            groupRef={verticalGroupRef}
            onLayoutChange={handleVerticalLayoutChange}
            orientation="vertical"
          >
            <ResizablePanel
              className="pointer-events-none"
              groupResizeBehavior="preserve-relative-size"
              id={topTrackId}
              minSize={
                metrics.showVerticalSplit ? `${vMinPrimaryPct}%` : undefined
              }
            />
            {metrics.showVerticalSplit ? (
              <>
                <ResizableHandle
                  aria-label={
                    resizeHandleLabels?.vertical ??
                    DEFAULT_RESIZE_HANDLE_LABELS.vertical
                  }
                  className="pointer-events-auto z-30"
                  data-workspace-handle="vertical"
                  disableDoubleClick
                  onDoubleClick={handleVerticalDoubleClick}
                  onKeyDownCapture={handleVerticalKeyDownCapture}
                />
                <ResizablePanel
                  className="pointer-events-none"
                  defaultSize={defaultTerminalTrackPct}
                  groupResizeBehavior="preserve-pixel-size"
                  id={bottomTrackId}
                  maxSize={`${vMaxSecondaryPct}%`}
                  minSize={`${vMinSecondaryPct}%`}
                />
              </>
            ) : null}
          </ResizablePanelGroup>
        </ResizablePanel>

        {metrics.showHorizontalSplit ? (
          <>
            <ResizableHandle
              aria-label={
                resizeHandleLabels?.horizontal ??
                DEFAULT_RESIZE_HANDLE_LABELS.horizontal
              }
              className="pointer-events-auto z-30"
              data-workspace-handle="horizontal"
              disableDoubleClick
              onDoubleClick={handleHorizontalDoubleClick}
              onKeyDownCapture={handleHorizontalKeyDownCapture}
            />
            <ResizablePanel
              className="pointer-events-none"
              defaultSize={defaultSideTrackPct}
              groupResizeBehavior="preserve-pixel-size"
              id={rightTrackId}
              maxSize={`${hMaxSecondaryPct}%`}
              minSize={`${hMinSecondaryPct}%`}
            />
          </>
        ) : null}
      </ResizablePanelGroup>
    </div>
  );
};

interface ControlledPaneStateOptions {
  controlledSideState: WorkspaceSideState | undefined;
  defaultSideState: WorkspaceSideState;
  onSideStateChange: ((next: WorkspaceSideState) => void) | undefined;
  controlledSwapped: boolean | undefined;
  defaultSwapped: boolean;
  onSwappedChange: ((next: boolean) => void) | undefined;
  controlledTerminalOpen: boolean | undefined;
  defaultTerminalOpen: boolean;
  onTerminalOpenChange: ((next: boolean) => void) | undefined;
}

const useWorkspacePanesState = ({
  controlledSideState,
  defaultSideState,
  onSideStateChange,
  controlledSwapped,
  defaultSwapped,
  onSwappedChange,
  controlledTerminalOpen,
  defaultTerminalOpen,
  onTerminalOpenChange,
}: ControlledPaneStateOptions) => {
  const [uncontrolledSideState, setUncontrolledSideState] =
    useState<WorkspaceSideState>(defaultSideState);
  const [uncontrolledSwapped, setUncontrolledSwapped] =
    useState<boolean>(defaultSwapped);
  const [uncontrolledTerminalOpen, setUncontrolledTerminalOpen] =
    useState<boolean>(defaultTerminalOpen);

  const resolvedSideState = controlledSideState ?? uncontrolledSideState;
  const resolvedSwapped = controlledSwapped ?? uncontrolledSwapped;
  const resolvedTerminalOpen =
    controlledTerminalOpen ?? uncontrolledTerminalOpen;

  const stateRef = useRef<WorkspacePanesState>({
    sideState: resolvedSideState,
    swapped: resolvedSwapped,
    terminalOpen: resolvedTerminalOpen,
  });

  useEffect(() => {
    stateRef.current = {
      sideState: resolvedSideState,
      swapped: resolvedSwapped,
      terminalOpen: resolvedTerminalOpen,
    };
  }, [resolvedSideState, resolvedSwapped, resolvedTerminalOpen]);

  const commitStateTransition = useCallback(
    (transition: (current: WorkspacePanesState) => WorkspacePanesState) => {
      const { current } = stateRef;
      const next = transition(current);
      if (next === current) {
        return;
      }
      stateRef.current = next;

      if (next.sideState !== current.sideState) {
        if (controlledSideState === undefined) {
          setUncontrolledSideState(next.sideState);
        }
        onSideStateChange?.(next.sideState);
      }
      if (next.swapped !== current.swapped) {
        if (controlledSwapped === undefined) {
          setUncontrolledSwapped(next.swapped);
        }
        onSwappedChange?.(next.swapped);
      }
      if (next.terminalOpen !== current.terminalOpen) {
        if (controlledTerminalOpen === undefined) {
          setUncontrolledTerminalOpen(next.terminalOpen);
        }
        onTerminalOpenChange?.(next.terminalOpen);
      }
    },
    [
      controlledSideState,
      controlledSwapped,
      controlledTerminalOpen,
      onSideStateChange,
      onSwappedChange,
      onTerminalOpenChange,
    ]
  );

  return {
    commitStateTransition,
    sideState: resolvedSideState,
    swapped: resolvedSwapped,
    terminalOpen: resolvedTerminalOpen,
  };
};

/**
 * Pure-slot L4 multi-pane stage with true zero-unmount `Swap / Expand / Terminal` preservation.
 *
 * Uses a decoupled dual-layer architecture:
 * - **Layer 1 (Persistent Content Layer)**: Always renders `main`, `terminal`, and `side` in fixed
 *   DOM order with non-zero CSS custom-property boxes; hidden/occluded panes stay mounted behind
 *   opaque `bg-card` surfaces with `inert`, preserving uncontrolled drafts, `scrollTop`, and
 *   terminal geometry.
 * - **Layer 2 (Interactive Resizable Track Layer)**: Drives drag/keyboard geometry via L1
 *   `Resizable` primitives without wrapping content slots, so swapping `main` and `side` never
 *   remounts children and preserves LTR drag direction while keeping `terminal` docked under the
 *   wide left column (Plan A).
 */
export const WorkspacePanes = ({
  main,
  side,
  terminal,
  sideState: controlledSideState,
  defaultSideState = "split",
  onSideStateChange,
  swapped: controlledSwapped,
  defaultSwapped = false,
  onSwappedChange,
  terminalOpen: controlledTerminalOpen,
  defaultTerminalOpen = false,
  onTerminalOpenChange,
  defaultSideWidth = WORKSPACE_PANES_DEFAULTS.sideWidth,
  minSideWidth = WORKSPACE_PANES_DEFAULTS.minSideWidth,
  minMainWidth = WORKSPACE_PANES_DEFAULTS.minMainWidth,
  defaultTerminalHeight = WORKSPACE_PANES_DEFAULTS.terminalHeight,
  minTerminalHeight = WORKSPACE_PANES_DEFAULTS.minTerminalHeight,
  narrowBreakpoint = WORKSPACE_PANES_DEFAULTS.narrowBreakpoint,
  onNarrowChange,
  resizeHandleLabels,
  workspaceRef,
  className,
}: WorkspacePanesProps) => {
  const baseId = useId();
  const rootRef = useRef<HTMLDivElement | null>(null);
  const containerSize = useWorkspaceContainerSize(rootRef);

  const {
    commitStateTransition,
    sideState: resolvedSideState,
    swapped: resolvedSwapped,
    terminalOpen: resolvedTerminalOpen,
  } = useWorkspacePanesState({
    controlledSideState,
    controlledSwapped,
    controlledTerminalOpen,
    defaultSideState,
    defaultSwapped,
    defaultTerminalOpen,
    onSideStateChange,
    onSwappedChange,
    onTerminalOpenChange,
  });

  const [sideWidthPx, setSideWidthPx] = useState<number>(defaultSideWidth);
  const [terminalHeightPx, setTerminalHeightPx] = useState<number>(
    defaultTerminalHeight
  );

  const sideWidthRef = useRef<number>(defaultSideWidth);
  const terminalHeightRef = useRef<number>(defaultTerminalHeight);

  useEffect(() => {
    sideWidthRef.current = sideWidthPx;
  }, [sideWidthPx]);

  useEffect(() => {
    terminalHeightRef.current = terminalHeightPx;
  }, [terminalHeightPx]);

  const horizontalGroupRef = useGroupRef();
  const verticalGroupRef = useGroupRef();
  const isSyncingHorizontalRef = useRef<boolean>(false);
  const isSyncingVerticalRef = useRef<boolean>(false);

  const updateSideWidth = useCallback((nextWidth: number) => {
    sideWidthRef.current = nextWidth;
    setSideWidthPx(nextWidth);
  }, []);

  const updateTerminalHeight = useCallback((nextHeight: number) => {
    terminalHeightRef.current = nextHeight;
    setTerminalHeightPx(nextHeight);
  }, []);

  useImperativeHandle(
    workspaceRef,
    () => ({
      expandSide: () => {
        commitStateTransition(expandSide);
      },
      hideSide: () => {
        commitStateTransition(hideSide);
      },
      openInMain: () => {
        commitStateTransition(openInMain);
      },
      openInSide: () => {
        commitStateTransition(openInSide);
      },
      resetSideWidth: () => {
        const bounds = resolveSplitAxisBounds(
          containerSize.width,
          WORKSPACE_PANES_DEFAULTS.fallbackContainerWidth,
          minMainWidth,
          minSideWidth
        );
        const clamped = clampSideWidthPx(
          defaultSideWidth,
          containerSize.width,
          minSideWidth,
          minMainWidth
        );
        updateSideWidth(clamped);
        syncGroupTrackToPct({
          group: horizontalGroupRef.current,
          primaryId: `${baseId}-left`,
          secondaryId: `${baseId}-right`,
          syncFlagRef: isSyncingHorizontalRef,
          targetSecondaryPct: resolveSecondaryPctFromPx(clamped, bounds),
        });
      },
      resetTerminalHeight: () => {
        const bounds = resolveSplitAxisBounds(
          containerSize.height,
          WORKSPACE_PANES_DEFAULTS.fallbackContainerHeight,
          WORKSPACE_PANES_DEFAULTS.minMainHeight,
          minTerminalHeight
        );
        const clamped = clampTerminalHeightPx(
          defaultTerminalHeight,
          containerSize.height,
          minTerminalHeight,
          WORKSPACE_PANES_DEFAULTS.minMainHeight
        );
        updateTerminalHeight(clamped);
        syncGroupTrackToPct({
          group: verticalGroupRef.current,
          primaryId: `${baseId}-top`,
          secondaryId: `${baseId}-bottom`,
          syncFlagRef: isSyncingVerticalRef,
          targetSecondaryPct: resolveSecondaryPctFromPx(clamped, bounds),
        });
      },
      restoreSide: () => {
        commitStateTransition(restoreSide);
      },
      swapPanes: () => {
        commitStateTransition(swapPanes);
      },
      toggleTerminal: (nextOpen?: boolean) => {
        commitStateTransition((current) => toggleTerminal(current, nextOpen));
      },
    }),
    [
      baseId,
      commitStateTransition,
      containerSize.height,
      containerSize.width,
      defaultSideWidth,
      defaultTerminalHeight,
      horizontalGroupRef,
      minMainWidth,
      minSideWidth,
      minTerminalHeight,
      updateSideWidth,
      updateTerminalHeight,
      verticalGroupRef,
    ]
  );

  const metrics = computeWorkspacePaneMetrics({
    containerHeight: containerSize.height,
    containerWidth: containerSize.width,
    minMainHeight: WORKSPACE_PANES_DEFAULTS.minMainHeight,
    minMainWidth,
    minSideWidth,
    minTerminalHeight,
    narrowBreakpoint,
    sideState: resolvedSideState,
    sideWidthPx,
    swapped: resolvedSwapped,
    terminalHeightPx,
    terminalOpen: resolvedTerminalOpen,
  });

  const stageStyle = buildStageCssVars(metrics);

  useEffect(() => {
    onNarrowChange?.(metrics.isNarrow);
  }, [metrics.isNarrow, onNarrowChange]);

  return (
    <div
      className={cn(
        "bg-card relative size-full min-h-0 min-w-0 overflow-hidden",
        className
      )}
      data-narrow={toDataBool(metrics.isNarrow)}
      data-side-state={resolvedSideState}
      data-slot="workspace-panes"
      data-swapped={toDataBool(resolvedSwapped)}
      data-terminal-mode={metrics.terminalMode}
      ref={rootRef}
      style={stageStyle}
    >
      {/* Layer 1: Persistent Content Layer — fixed 3-child order, never unmounted or collapsed to 0x0. */}
      <div
        className={cn(
          "bg-card absolute min-h-0 min-w-0 overflow-hidden",
          metrics.main.visible
            ? resolveVisibleZClass(metrics.main)
            : "pointer-events-none invisible z-0"
        )}
        data-pane-visible={toDataBool(metrics.main.visible)}
        data-slot="workspace-pane-main"
        inert={metrics.main.inert || undefined}
        style={MAIN_PANE_STYLE}
      >
        {main}
      </div>

      <div
        className={cn(
          "bg-card absolute min-h-0 min-w-0 overflow-hidden",
          metrics.terminal.visible
            ? resolveVisibleZClass(metrics.terminal)
            : "pointer-events-none invisible z-0"
        )}
        data-pane-visible={toDataBool(metrics.terminal.visible)}
        data-slot="workspace-pane-terminal"
        data-terminal-surface="true"
        inert={metrics.terminal.inert || undefined}
        style={TERMINAL_PANE_STYLE}
      >
        {terminal}
      </div>

      <div
        className={cn(
          "bg-card absolute min-h-0 min-w-0 overflow-hidden",
          metrics.side.visible
            ? resolveVisibleZClass(metrics.side)
            : "pointer-events-none invisible z-0"
        )}
        data-pane-visible={toDataBool(metrics.side.visible)}
        data-slot="workspace-pane-side"
        inert={metrics.side.inert || undefined}
        style={SIDE_PANE_STYLE}
      >
        {side}
      </div>

      {/* Layer 2: Interactive Resizable Track Layer — geometry + 1px/10px handles only. */}
      <WorkspaceTrackLayer
        baseId={baseId}
        containerSize={containerSize}
        defaultSideWidth={defaultSideWidth}
        defaultTerminalHeight={defaultTerminalHeight}
        horizontalGroupRef={horizontalGroupRef}
        isSyncingHorizontalRef={isSyncingHorizontalRef}
        isSyncingVerticalRef={isSyncingVerticalRef}
        metrics={metrics}
        minMainWidth={minMainWidth}
        minSideWidth={minSideWidth}
        minTerminalHeight={minTerminalHeight}
        onSideWidthChange={updateSideWidth}
        onTerminalHeightChange={updateTerminalHeight}
        resizeHandleLabels={resizeHandleLabels}
        sideWidthRef={sideWidthRef}
        terminalHeightRef={terminalHeightRef}
        verticalGroupRef={verticalGroupRef}
      />
    </div>
  );
};

export {
  WORKSPACE_PANES_DEFAULTS,
  clampSideWidthPx,
  clampTerminalHeightPx,
  computeWorkspacePaneMetrics,
  createWorkspacePanesState,
  expandSide,
  hideSide,
  openInMain,
  openInSide,
  resolveSecondaryPctFromPx,
  resolveSecondaryPxFromPct,
  resolveSplitAxisBounds,
  resolveSplitAxisGeometry,
  restoreSide,
  stepSideWidthPx,
  stepTerminalHeightPx,
  swapPanes,
  toggleTerminal,
} from "./workspace-panes.state";
export type {
  WorkspacePaneRect,
  WorkspacePaneSlotLayout,
  WorkspacePaneZLayer,
  WorkspacePanesMetrics,
  WorkspacePanesMetricsInput,
  WorkspacePanesState,
  WorkspaceSideState,
  WorkspaceSplitAxisBounds,
  WorkspaceSplitAxisGeometry,
  WorkspaceTerminalMode,
} from "./workspace-panes.state";
