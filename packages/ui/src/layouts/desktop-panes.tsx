import type {
  CSSProperties,
  KeyboardEventHandler,
  PointerEventHandler,
  ReactNode,
} from "react";
import { useEffect, useRef, useState } from "react";

import { cn } from "../lib/utils";

const DEFAULT_INSPECT_WIDTH_PX = 320;
const MIN_INSPECT_WIDTH_PX = 260;
const MAX_INSPECT_WIDTH_PX = 640;
const MIN_PRIMARY_WIDTH_PX = 280;
const DEFAULT_TERMINAL_HEIGHT_PX = 234;
const MIN_TERMINAL_HEIGHT_PX = 140;
const MAX_TERMINAL_HEIGHT_PX = 480;
const MIN_MAIN_HEIGHT_PX = 160;
const KEYBOARD_STEP_PX = 16;

/** Props for the single-layer CSS Grid `DesktopPanes` workspace stage. */
export interface DesktopPanesProps {
  /** Primary workspace content (chat / task stage); never unmounts across swaps. */
  main: ReactNode;
  /** Optional flush `38pt` header mounted at `y = 0` inside the primary column (zero `border-b`). */
  mainHeader?: ReactNode;
  /** Optional secondary inspect pane (diff / review); never unmounts across swaps. */
  inspect?: ReactNode;
  /** Optional flush `38pt` header mounted at `y = 0` inside the inspect column (zero `border-b`). */
  inspectHeader?: ReactNode;
  inspectOpen?: boolean;
  /** Optional docked bottom terminal inside the primary column only (Terminal A). */
  terminal?: ReactNode;
  terminalOpen?: boolean;
  /** Swaps primary and inspect via CSS Grid `grid-column` placement with zero remounting. */
  swapped?: boolean;
  inspectWidth?: number;
  defaultInspectWidth?: number;
  minInspectWidth?: number;
  maxInspectWidth?: number;
  onInspectWidthChange?: (width: number) => void;
  terminalHeight?: number;
  defaultTerminalHeight?: number;
  minTerminalHeight?: number;
  maxTerminalHeight?: number;
  onTerminalHeightChange?: (height: number) => void;
  inspectResizeLabel?: string;
  terminalResizeLabel?: string;
  className?: string;
}

const clampPx = (value: number, min: number, max: number): number =>
  Math.min(Math.max(min, max), Math.max(min, Math.round(value)));

const hasNode = (node: ReactNode): boolean =>
  node !== undefined && node !== null && node !== false;

const useClampedPaneSize = (opts: {
  readonly containerRef: React.RefObject<HTMLDivElement | null>;
  readonly controlled?: number | undefined;
  readonly defaultSize: number;
  readonly dimension: "width" | "height";
  readonly maxSize: number;
  readonly minOppositeSize: number;
  readonly minSize: number;
  readonly onChange?: ((size: number) => void) | undefined;
}) => {
  const [uncontrolled, setUncontrolled] = useState(() =>
    clampPx(opts.defaultSize, opts.minSize, opts.maxSize)
  );
  const getMaxSize = (): number => {
    const extent =
      opts.containerRef.current?.getBoundingClientRect()[opts.dimension] ?? 0;
    return extent <= 0
      ? opts.maxSize
      : Math.min(
          opts.maxSize,
          Math.max(opts.minSize, Math.floor(extent - opts.minOppositeSize))
        );
  };
  const handleSizeChange = (next: number): void => {
    const clamped = clampPx(next, opts.minSize, getMaxSize());
    if (opts.controlled === undefined) {
      setUncontrolled(clamped);
    }
    opts.onChange?.(clamped);
  };
  return {
    getMaxSize,
    handleSizeChange,
    size: clampPx(opts.controlled ?? uncontrolled, opts.minSize, opts.maxSize),
  };
};

interface ResizablePaneSlotProps {
  readonly axis: "vertical" | "horizontal";
  readonly children: ReactNode;
  readonly defaultSize: number;
  readonly direction: 1 | -1;
  readonly getMaxSize: () => number;
  readonly minSize: number;
  readonly onSizeChange: (nextSize: number) => void;
  readonly paneSlot: string;
  readonly paneStyle: CSSProperties;
  readonly resizeLabel: string;
  readonly resizerSlot: string;
  readonly resizerStyle: CSSProperties;
  readonly size: number;
  readonly visible: boolean;
}

const ResizablePaneSlot = ({
  axis,
  children,
  defaultSize,
  direction,
  getMaxSize,
  minSize,
  onSizeChange,
  paneSlot,
  paneStyle,
  resizeLabel,
  resizerSlot,
  resizerStyle,
  size,
  visible,
}: ResizablePaneSlotProps) => {
  const [dragging, setDragging] = useState(false);
  const cleanupRef = useRef<(() => void) | null>(null);

  useEffect(
    () => () => {
      cleanupRef.current?.();
    },
    []
  );

  const handlePointerDown: PointerEventHandler<HTMLButtonElement> = (event) => {
    if (event.button !== 0) {
      return;
    }
    event.preventDefault();
    const startCoord = axis === "vertical" ? event.clientX : event.clientY;
    const startSize = size;
    setDragging(true);
    const handleMove = (moveEvent: PointerEvent): void => {
      const coord = axis === "vertical" ? moveEvent.clientX : moveEvent.clientY;
      onSizeChange(startSize + (coord - startCoord) * direction);
    };
    const cleanup = (): void => {
      setDragging(false);
      globalThis.window.removeEventListener("pointermove", handleMove);
      globalThis.window.removeEventListener("pointerup", cleanup);
      globalThis.window.removeEventListener("pointercancel", cleanup);
      cleanupRef.current = null;
    };
    cleanupRef.current = cleanup;
    globalThis.window.addEventListener("pointermove", handleMove);
    globalThis.window.addEventListener("pointerup", cleanup);
    globalThis.window.addEventListener("pointercancel", cleanup);
  };

  const handleKeyDown: KeyboardEventHandler<HTMLButtonElement> = (event) => {
    const decKey = axis === "vertical" ? "ArrowLeft" : "ArrowUp";
    const incKey = axis === "vertical" ? "ArrowRight" : "ArrowDown";
    const keyMap: Record<string, number> = {
      "0": defaultSize,
      [decKey]: size - KEYBOARD_STEP_PX * direction,
      [incKey]: size + KEYBOARD_STEP_PX * direction,
      End: getMaxSize(),
      Enter: defaultSize,
      Home: minSize,
    };
    const next = keyMap[event.key];
    if (next !== undefined) {
      event.preventDefault();
      onSizeChange(next);
    }
  };

  return (
    <>
      <button
        aria-hidden={visible ? undefined : "true"}
        aria-label={`${resizeLabel} (${size}px)`}
        className={cn(
          "bg-border focus-ring hover:bg-foreground/20 relative z-10 border-0 p-0 transition-colors select-none",
          axis === "vertical"
            ? "cursor-col-resize after:absolute after:inset-y-0 after:left-1/2 after:w-2.5 after:-translate-x-1/2"
            : "cursor-row-resize after:absolute after:inset-x-0 after:top-1/2 after:h-2.5 after:-translate-y-1/2",
          dragging ? "bg-ring" : undefined,
          visible ? undefined : "hidden"
        )}
        data-dragging={String(dragging)}
        data-orientation={axis}
        data-slot={resizerSlot}
        data-value={size}
        onDoubleClick={() => {
          onSizeChange(defaultSize);
        }}
        onKeyDown={handleKeyDown}
        onPointerDown={handlePointerDown}
        style={visible ? resizerStyle : undefined}
        tabIndex={visible ? 0 : -1}
        type="button"
      />
      <div
        aria-hidden={visible ? undefined : "true"}
        className={cn(
          "bg-background flex min-h-0 min-w-0 flex-col overflow-hidden",
          visible ? undefined : "hidden"
        )}
        data-slot={paneSlot}
        style={visible ? paneStyle : undefined}
      >
        {children}
      </div>
    </>
  );
};

const resolveGridCols = (
  showInspect: boolean,
  swapped: boolean,
  width: number
): string => {
  if (!showInspect) {
    return "minmax(0, 1fr)";
  }
  return swapped
    ? `${width}px var(--hairline, 1px) minmax(0, 1fr)`
    : `minmax(0, 1fr) var(--hairline, 1px) ${width}px`;
};

const resolvePaneOpts = (props: DesktopPanesProps) => ({
  defaultInspectWidth: props.defaultInspectWidth ?? DEFAULT_INSPECT_WIDTH_PX,
  defaultTerminalHeight:
    props.defaultTerminalHeight ?? DEFAULT_TERMINAL_HEIGHT_PX,
  inspectResizeLabel: props.inspectResizeLabel ?? "Resize inspect pane",
  maxInspectWidth: props.maxInspectWidth ?? MAX_INSPECT_WIDTH_PX,
  maxTerminalHeight: props.maxTerminalHeight ?? MAX_TERMINAL_HEIGHT_PX,
  minInspectWidth: props.minInspectWidth ?? MIN_INSPECT_WIDTH_PX,
  minTerminalHeight: props.minTerminalHeight ?? MIN_TERMINAL_HEIGHT_PX,
  swapped: props.swapped ?? false,
  terminalOpen: props.terminalOpen ?? false,
  terminalResizeLabel: props.terminalResizeLabel ?? "Resize terminal pane",
});

/**
 * Single-layer CSS Grid multi-pane stage for Maltor desktop workspaces.
 *
 * Mounts primary (`mainHeader` + `main` + docked bottom `terminal`) and secondary
 * (`inspectHeader` + `inspect`) subtrees in fixed React child order so toggling `swapped`
 * only updates CSS `grid-column` placement, preserving scroll positions, composer drafts,
 * and live `@xterm/xterm` state with zero remounting while letting the vertical `--hairline`
 * divider span `y = 0` to `100%`.
 */
export const DesktopPanes = (props: DesktopPanesProps) => {
  const opts = resolvePaneOpts(props);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const primaryRef = useRef<HTMLDivElement | null>(null);
  const hasInspect = hasNode(props.inspect);
  const hasTerminal = hasNode(props.terminal);
  const hasMainHeader = hasNode(props.mainHeader);
  const hasInspectHeader = hasNode(props.inspectHeader);
  const showInspect = hasInspect && (props.inspectOpen ?? true);
  const showTerminal = hasTerminal && opts.terminalOpen;

  const inspectPane = useClampedPaneSize({
    containerRef: rootRef,
    controlled: props.inspectWidth,
    defaultSize: opts.defaultInspectWidth,
    dimension: "width",
    maxSize: opts.maxInspectWidth,
    minOppositeSize: MIN_PRIMARY_WIDTH_PX,
    minSize: opts.minInspectWidth,
    onChange: props.onInspectWidthChange,
  });

  const terminalPane = useClampedPaneSize({
    containerRef: primaryRef,
    controlled: props.terminalHeight,
    defaultSize: opts.defaultTerminalHeight,
    dimension: "height",
    maxSize: opts.maxTerminalHeight,
    minOppositeSize: MIN_MAIN_HEIGHT_PX,
    minSize: opts.minTerminalHeight,
    onChange: props.onTerminalHeightChange,
  });

  return (
    <div
      className={cn(
        "bg-background grid size-full min-h-0 min-w-0 overflow-hidden",
        props.className
      )}
      data-inspect-open={String(showInspect)}
      data-slot="desktop-panes"
      data-swapped={String(opts.swapped)}
      data-terminal-open={String(showTerminal)}
      ref={rootRef}
      style={{
        gridTemplateColumns: resolveGridCols(
          showInspect,
          opts.swapped,
          inspectPane.size
        ),
      }}
    >
      {/* Keep primary and inspect at fixed React child positions so swapping only mutates CSS Grid placement. */}
      <div
        className="grid min-h-0 min-w-0 overflow-hidden"
        data-slot="desktop-panes-primary"
        ref={primaryRef}
        style={{
          gridColumn: showInspect && opts.swapped ? 3 : 1,
          gridRow: 1,
          gridTemplateRows: showTerminal
            ? `minmax(0, 1fr) var(--hairline, 1px) ${terminalPane.size}px`
            : "minmax(0, 1fr)",
        }}
      >
        <div
          className="flex min-h-0 min-w-0 flex-col overflow-hidden"
          data-slot="desktop-panes-main"
          style={{ gridRow: 1 }}
        >
          {hasMainHeader ? (
            <header
              className="bg-background shell-titlebar-drag flex h-[var(--shell-titlebar-height)] shrink-0 items-center justify-between gap-2"
              data-slot="desktop-panes-main-header"
            >
              {props.mainHeader}
            </header>
          ) : null}
          <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
            {props.main}
          </div>
        </div>
        {hasTerminal ? (
          <ResizablePaneSlot
            axis="horizontal"
            defaultSize={opts.defaultTerminalHeight}
            direction={-1}
            getMaxSize={terminalPane.getMaxSize}
            minSize={opts.minTerminalHeight}
            onSizeChange={terminalPane.handleSizeChange}
            paneSlot="desktop-panes-terminal"
            paneStyle={{ gridRow: 3 }}
            resizeLabel={opts.terminalResizeLabel}
            resizerSlot="desktop-panes-terminal-resizer"
            resizerStyle={{ gridRow: 2 }}
            size={terminalPane.size}
            visible={showTerminal}
          >
            {props.terminal}
          </ResizablePaneSlot>
        ) : null}
      </div>

      {hasInspect ? (
        <ResizablePaneSlot
          axis="vertical"
          defaultSize={opts.defaultInspectWidth}
          direction={opts.swapped ? 1 : -1}
          getMaxSize={inspectPane.getMaxSize}
          minSize={opts.minInspectWidth}
          onSizeChange={inspectPane.handleSizeChange}
          paneSlot="desktop-panes-inspect"
          paneStyle={{ gridColumn: opts.swapped ? 1 : 3, gridRow: 1 }}
          resizeLabel={opts.inspectResizeLabel}
          resizerSlot="desktop-panes-inspect-resizer"
          resizerStyle={{ gridColumn: 2, gridRow: 1 }}
          size={inspectPane.size}
          visible={showInspect}
        >
          {hasInspectHeader ? (
            <header
              className="bg-background shell-titlebar-drag flex h-[var(--shell-titlebar-height)] shrink-0 items-center justify-between gap-2"
              data-slot="desktop-panes-inspect-header"
            >
              {props.inspectHeader}
            </header>
          ) : null}
          <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
            {props.inspect}
          </div>
        </ResizablePaneSlot>
      ) : null}
    </div>
  );
};
