import { IconX } from "@tabler/icons-react";
import type { ReactNode } from "react";
import { useLayoutEffect, useRef, useState } from "react";

import { Button } from "../components/ui/button";
import { Sheet, SheetContent, SheetTitle } from "../components/ui/sheet";
import { cn } from "../lib/utils";
import { PaneResizer } from "./pane-resizer";
import { useWorkspaceShellControls } from "./workspace-shell";

const DEFAULT_INSPECT_WIDTH_PX = 320;
const MIN_INSPECT_WIDTH_PX = 260;
const MAX_INSPECT_WIDTH_PX = 640;
const MIN_PRIMARY_WIDTH_PX = 280;
const DEFAULT_TERMINAL_HEIGHT_PX = 234;
const MIN_TERMINAL_HEIGHT_PX = 140;
const MAX_TERMINAL_HEIGHT_PX = 480;
const MIN_MAIN_HEIGHT_PX = 160;

/** Props for the unified single-layer CSS Grid `WorkspacePanes` stage (with compact inspect Sheet). */
export interface WorkspacePanesProps {
  /** Primary workspace content (chat / task stage); never unmounts across swaps or compact transitions. */
  main: ReactNode;
  /** Optional header slot rendered inside the primary column (wrap with `WorkspaceTitlebar` to own `<header>`). */
  mainHeader?: ReactNode;
  /** Optional secondary inspect pane (diff / review); never unmounts across docked swaps. */
  inspect?: ReactNode;
  /** Optional header slot rendered inside the inspect column. */
  inspectHeader?: ReactNode;
  inspectTitle?: string;
  inspectOpen?: boolean;
  onInspectOpenChange?: (open: boolean) => void;
  /** Optional docked bottom terminal inside the primary column only (Terminal A). */
  terminal?: ReactNode;
  terminalOpen?: boolean;
  /** Swaps primary and inspect via CSS Grid `grid-column` placement with zero remounting. */
  swapped?: boolean;
  /** Renders inspect inside a right-side `Sheet` instead of a docked grid column (defaults to `useWorkspaceShellControls().isCompact`). */
  compact?: boolean;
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
  closeInspectLabel?: string;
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

const resolveGridCols = (
  hasDockedInspectSlot: boolean,
  showDockedInspect: boolean,
  swapped: boolean,
  width: number
): string => {
  if (!hasDockedInspectSlot) {
    return "minmax(0, 1fr)";
  }
  if (!showDockedInspect) {
    return swapped ? "0px 0px minmax(0, 1fr)" : "minmax(0, 1fr) 0px 0px";
  }
  return swapped
    ? `${width}px var(--hairline, 0.5px) minmax(0, 1fr)`
    : `minmax(0, 1fr) var(--hairline, 0.5px) ${width}px`;
};

const resolvePrimaryRows = (
  hasTerminal: boolean,
  showTerminal: boolean,
  height: number
): string => {
  if (!hasTerminal) {
    return "minmax(0, 1fr)";
  }
  return showTerminal
    ? `minmax(0, 1fr) var(--hairline, 0.5px) ${height}px`
    : "minmax(0, 1fr) 0px 0px";
};

const resolvePanelDurationClass = (open: boolean): string =>
  open
    ? "duration-[var(--motion-panel-in)]"
    : "duration-[var(--motion-panel-out)]";

const resolveDockedPaneClass = (open: boolean): string =>
  cn(
    "bg-background ease-drawer flex min-h-0 min-w-0 flex-col overflow-hidden transition-[visibility]",
    resolvePanelDurationClass(open),
    open ? "visible" : "pointer-events-none invisible"
  );

const resolvePaneOpts = (props: WorkspacePanesProps) => ({
  closeInspectLabel: props.closeInspectLabel ?? "Close inspector",
  defaultInspectWidth: props.defaultInspectWidth ?? DEFAULT_INSPECT_WIDTH_PX,
  defaultTerminalHeight:
    props.defaultTerminalHeight ?? DEFAULT_TERMINAL_HEIGHT_PX,
  inspectResizeLabel: props.inspectResizeLabel ?? "Resize inspect pane",
  inspectTitle: props.inspectTitle ?? "Inspect",
  maxInspectWidth: props.maxInspectWidth ?? MAX_INSPECT_WIDTH_PX,
  maxTerminalHeight: props.maxTerminalHeight ?? MAX_TERMINAL_HEIGHT_PX,
  minInspectWidth: props.minInspectWidth ?? MIN_INSPECT_WIDTH_PX,
  minTerminalHeight: props.minTerminalHeight ?? MIN_TERMINAL_HEIGHT_PX,
  swapped: props.swapped ?? false,
  terminalOpen: props.terminalOpen ?? false,
  terminalResizeLabel: props.terminalResizeLabel ?? "Resize terminal pane",
});

const CompactInspectSheet = ({
  closeInspectLabel,
  hasInspectHeader,
  inspect,
  inspectHeader,
  inspectTitle,
  onOpenChange,
  open,
}: {
  readonly closeInspectLabel: string;
  readonly hasInspectHeader: boolean;
  readonly inspect: ReactNode;
  readonly inspectHeader: ReactNode;
  readonly inspectTitle: string;
  readonly onOpenChange?: ((open: boolean) => void) | undefined;
  readonly open: boolean;
}) => (
  <Sheet onOpenChange={onOpenChange} open={open}>
    <SheetContent
      className="bg-background text-foreground shell-safe-top shell-safe-bottom flex size-full max-w-[min(100vw,28rem)] flex-col gap-0 border-l p-0"
      data-slot="workspace-panes-inspect-sheet"
      showCloseButton={false}
      side="right"
    >
      <div className="border-border flex h-[var(--shell-titlebar-height)] shrink-0 items-center justify-between gap-2 border-b px-3">
        {hasInspectHeader ? (
          <div
            className="flex min-w-0 flex-1 items-center"
            data-slot="workspace-panes-inspect-header"
          >
            <SheetTitle className="sr-only">{inspectTitle}</SheetTitle>
            {inspectHeader}
          </div>
        ) : (
          <SheetTitle className="text-foreground truncate text-sm font-semibold">
            {inspectTitle}
          </SheetTitle>
        )}
        <Button
          aria-label={closeInspectLabel}
          className="shrink-0"
          data-slot="workspace-panes-inspect-close"
          onClick={() => {
            onOpenChange?.(false);
          }}
          size="icon-sm"
          type="button"
          variant="ghost"
        >
          <IconX aria-hidden="true" stroke={1.75} />
        </Button>
      </div>
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden overscroll-contain">
        {inspect}
      </div>
    </SheetContent>
  </Sheet>
);

const DockedInspectPane = ({
  defaultWidth,
  getMaxSize,
  hasInspectHeader,
  inspect,
  inspectHeader,
  minWidth,
  onSizeChange,
  resizeLabel,
  showInspect,
  size,
  swapped,
}: {
  readonly defaultWidth: number;
  readonly getMaxSize: () => number;
  readonly hasInspectHeader: boolean;
  readonly inspect: ReactNode;
  readonly inspectHeader: ReactNode;
  readonly minWidth: number;
  readonly onSizeChange: (next: number) => void;
  readonly resizeLabel: string;
  readonly showInspect: boolean;
  readonly size: number;
  readonly swapped: boolean;
}) => (
  <>
    <PaneResizer
      axis="vertical"
      defaultSize={defaultWidth}
      direction={swapped ? 1 : -1}
      getMaxSize={getMaxSize}
      label={resizeLabel}
      minSize={minWidth}
      onSizeChange={onSizeChange}
      size={size}
      slot="workspace-panes-inspect-resizer"
      style={{ gridColumn: 2, gridRow: 1 }}
      visible={showInspect}
    />
    <div
      aria-hidden={showInspect ? undefined : "true"}
      className={resolveDockedPaneClass(showInspect)}
      data-slot="workspace-panes-inspect"
      data-state={showInspect ? "open" : "closed"}
      inert={showInspect ? undefined : true}
      style={{ gridColumn: swapped ? 1 : 3, gridRow: 1 }}
    >
      <div
        className="flex h-full min-h-0 shrink-0 flex-col"
        style={{ width: `${size}px` }}
      >
        {hasInspectHeader ? (
          <div className="shrink-0" data-slot="workspace-panes-inspect-header">
            {inspectHeader}
          </div>
        ) : null}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          {inspect}
        </div>
      </div>
    </div>
  </>
);

const DockedTerminalPane = ({
  defaultHeight,
  getMaxSize,
  minHeight,
  onSizeChange,
  resizeLabel,
  showTerminal,
  size,
  terminal,
}: {
  readonly defaultHeight: number;
  readonly getMaxSize: () => number;
  readonly minHeight: number;
  readonly onSizeChange: (next: number) => void;
  readonly resizeLabel: string;
  readonly showTerminal: boolean;
  readonly size: number;
  readonly terminal: ReactNode;
}) => (
  <>
    <PaneResizer
      axis="horizontal"
      defaultSize={defaultHeight}
      direction={-1}
      getMaxSize={getMaxSize}
      label={resizeLabel}
      minSize={minHeight}
      onSizeChange={onSizeChange}
      size={size}
      slot="workspace-panes-terminal-resizer"
      style={{ gridRow: 2 }}
      visible={showTerminal}
    />
    <div
      aria-hidden={showTerminal ? undefined : "true"}
      className={resolveDockedPaneClass(showTerminal)}
      data-slot="workspace-panes-terminal"
      data-state={showTerminal ? "open" : "closed"}
      inert={showTerminal ? undefined : true}
      style={{ gridRow: 3 }}
    >
      <div
        className="flex w-full min-w-0 shrink-0 flex-col"
        style={{ height: `${size}px` }}
      >
        {terminal}
      </div>
    </div>
  </>
);

const useInstantSwapFlush = (
  rootRef: React.RefObject<HTMLDivElement | null>,
  swapped: boolean
): void => {
  const lastSwappedRef = useRef<boolean | null>(null);

  useLayoutEffect(() => {
    const prev = lastSwappedRef.current;
    lastSwappedRef.current = swapped;
    if (prev === null || prev === swapped) {
      return;
    }
    const node = rootRef.current;
    if (node === null) {
      return;
    }
    node.dataset.swapping = "true";
    // Force one layout flush while transitions are disabled so column swaps settle at 0ms before paint.
    void node.getBoundingClientRect();
    delete node.dataset.swapping;
  }, [rootRef, swapped]);
};

/**
 * Unified single-layer CSS Grid multi-pane stage for Maltor workspaces.
 *
 * Mounts primary (`mainHeader` + `main` + docked bottom `terminal`) at a fixed child position
 * so neither `swapped` nor `compact` transitions unmount `main`. In compact mode, `inspect`
 * renders inside a right-side `Sheet` while keeping header `<header>` semantics owned by callers.
 */
export const WorkspacePanes = (props: WorkspacePanesProps) => {
  const shellControls = useWorkspaceShellControls();
  const opts = resolvePaneOpts(props);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const primaryRef = useRef<HTMLDivElement | null>(null);
  const hasInspect = hasNode(props.inspect);
  const hasTerminal = hasNode(props.terminal);
  const hasMainHeader = hasNode(props.mainHeader);
  const hasInspectHeader = hasNode(props.inspectHeader);
  const resolvedCompact = props.compact ?? shellControls.isCompact;
  const hasDockedInspectSlot = hasInspect && !resolvedCompact;
  const showInspect = hasInspect && (props.inspectOpen ?? true);
  const showDockedInspect = !resolvedCompact && showInspect;
  const showTerminal = hasTerminal && opts.terminalOpen;
  const { swapped } = opts;
  useInstantSwapFlush(rootRef, swapped);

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

  let inspectNode: ReactNode = null;
  if (hasInspect) {
    inspectNode = resolvedCompact ? (
      <CompactInspectSheet
        closeInspectLabel={opts.closeInspectLabel}
        hasInspectHeader={hasInspectHeader}
        inspect={props.inspect}
        inspectHeader={props.inspectHeader}
        inspectTitle={opts.inspectTitle}
        onOpenChange={props.onInspectOpenChange}
        open={showInspect}
      />
    ) : (
      <DockedInspectPane
        defaultWidth={opts.defaultInspectWidth}
        getMaxSize={inspectPane.getMaxSize}
        hasInspectHeader={hasInspectHeader}
        inspect={props.inspect}
        inspectHeader={props.inspectHeader}
        minWidth={opts.minInspectWidth}
        onSizeChange={inspectPane.handleSizeChange}
        resizeLabel={opts.inspectResizeLabel}
        showInspect={showInspect}
        size={inspectPane.size}
        swapped={opts.swapped}
      />
    );
  }

  return (
    <div
      className={cn(
        "bg-background grid size-full min-h-0 min-w-0 overflow-hidden",
        hasDockedInspectSlot
          ? cn(
              "ease-drawer transition-[grid-template-columns]",
              resolvePanelDurationClass(showDockedInspect)
            )
          : undefined,
        props.className
      )}
      data-compact={String(resolvedCompact)}
      data-inspect-open={String(showInspect)}
      data-slot="workspace-panes"
      data-swapped={String(opts.swapped)}
      data-terminal-open={String(showTerminal)}
      ref={rootRef}
      style={{
        gridTemplateColumns: resolveGridCols(
          hasDockedInspectSlot,
          showDockedInspect,
          opts.swapped,
          inspectPane.size
        ),
      }}
    >
      {/* Keep primary and inspect at fixed React child positions so swapping only mutates CSS Grid placement. */}
      <div
        className={cn(
          "grid min-h-0 min-w-0 overflow-hidden",
          hasTerminal
            ? cn(
                "ease-drawer transition-[grid-template-rows]",
                resolvePanelDurationClass(showTerminal)
              )
            : undefined
        )}
        data-slot="workspace-panes-primary"
        ref={primaryRef}
        style={{
          gridColumn: hasDockedInspectSlot && opts.swapped ? 3 : 1,
          gridRow: 1,
          gridTemplateRows: resolvePrimaryRows(
            hasTerminal,
            showTerminal,
            terminalPane.size
          ),
        }}
      >
        <div
          className="flex min-h-0 min-w-0 flex-col overflow-hidden"
          data-slot="workspace-panes-main"
          style={{ gridRow: 1 }}
        >
          {hasMainHeader ? (
            <div className="shrink-0" data-slot="workspace-panes-main-header">
              {props.mainHeader}
            </div>
          ) : null}
          <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
            {props.main}
          </div>
        </div>
        {hasTerminal ? (
          <DockedTerminalPane
            defaultHeight={opts.defaultTerminalHeight}
            getMaxSize={terminalPane.getMaxSize}
            minHeight={opts.minTerminalHeight}
            onSizeChange={terminalPane.handleSizeChange}
            resizeLabel={opts.terminalResizeLabel}
            showTerminal={showTerminal}
            size={terminalPane.size}
            terminal={props.terminal}
          />
        ) : null}
      </div>

      {inspectNode}
    </div>
  );
};
