import { Menu01Icon, SidebarLeftIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import type { ReactNode } from "react";
import {
  createContext,
  use,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { Button } from "../components/ui/button";
import { Kbd } from "../components/ui/kbd";
import { Sheet, SheetContent, SheetTitle } from "../components/ui/sheet";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "../components/ui/tooltip";
import { cn } from "../lib/utils";
import { PaneResizer } from "./pane-resizer";

const DEFAULT_SIDEBAR_WIDTH_PX = 248;
const MIN_SIDEBAR_WIDTH_PX = 216;
const MAX_SIDEBAR_WIDTH_PX = 400;
const COMPACT_BREAKPOINT_PX = 768;
const TABLET_OVERLAY_BREAKPOINT_PX = 1024;

/** Semantic titlebar window-control inset side (`"none" | "leading" | "trailing"`). Zero OS names in layout JSX. */
export type TitlebarInset = "none" | "leading" | "trailing";

/** Responsive shell layout mode driven by container width (or controlled override). */
export type ShellLayoutMode = "docked" | "drawer" | "compact";

/** Shell chrome & collapsed-sidebar state exposed to full-height stage headers via `useWorkspaceShellControls()`. */
export interface WorkspaceShellControls {
  readonly titlebarInset: TitlebarInset | undefined;
  readonly draggableTitlebar: boolean;
  readonly isFullscreen: boolean;
  readonly layoutMode: ShellLayoutMode;
  readonly isCompact: boolean;
  readonly isSidebarOverlay: boolean;
  readonly isSidebarDockedOpen: boolean;
  readonly sidebarOpen: boolean;
  readonly hasSidebar: boolean;
  readonly collapsedControls: ReactNode;
  readonly compactHeaderActions: ReactNode;
  readonly toggleSidebar: () => void;
}

const DEFAULT_SHELL_CONTROLS: WorkspaceShellControls = {
  collapsedControls: null,
  compactHeaderActions: null,
  draggableTitlebar: false,
  hasSidebar: false,
  isCompact: false,
  isFullscreen: false,
  isSidebarDockedOpen: true,
  isSidebarOverlay: false,
  layoutMode: "docked",
  sidebarOpen: true,
  titlebarInset: undefined,
  toggleSidebar: () => {
    // No-op outside WorkspaceShell.
  },
};

const WorkspaceShellControlsContext = createContext<WorkspaceShellControls>(
  DEFAULT_SHELL_CONTROLS
);

/** Reads current `WorkspaceShell` inset, drag, layout-mode, and collapsed-sidebar controls. */
export const useWorkspaceShellControls = (): WorkspaceShellControls =>
  use(WorkspaceShellControlsContext);

/** Props for the reusable flush titlebar row usable inside `WorkspaceShell` or `WorkspacePanes` column headers. */
export interface WorkspaceTitlebarProps {
  /** Root element tag (`"div"` default so nesting inside headers stays valid HTML). */
  readonly as?: "div" | "header";
  /** True on whichever stage column is currently leftmost (injects collapsed sidebar controls + left titlebar inset). */
  readonly leadingEdge?: boolean;
  /** True on whichever stage column is currently rightmost (injects right titlebar inset + compact actions). */
  readonly trailingEdge?: boolean;
  /** Interactive controls placed after collapsed sidebar controls (`data-tauri-drag-region="false"`). */
  readonly leading?: ReactNode;
  /** Display title content (stays inside the draggable region). */
  readonly title?: ReactNode;
  /** Right-aligned interactive actions (`data-tauri-drag-region="false"`). */
  readonly actions?: ReactNode;
  readonly className?: string;
  readonly "data-slot"?: string;
}

/** Props for the unified responsive `WorkspaceShell` supporting docked, drawer, and compact modes. */
export interface WorkspaceShellProps {
  /** Semantic window-control inset side; omits root attribute when undefined so CSS inherits from `html[data-titlebar-inset]`. */
  titlebarInset?: TitlebarInset;
  /** Enables Tauri v2 `data-tauri-drag-region="deep"` / `"false"` stamping on titlebar surfaces when not fullscreen. */
  draggableTitlebar?: boolean;
  /** Releases native titlebar inset reservations and disables drag regions when fullscreen. */
  isFullscreen?: boolean;
  /** Allows entering `"compact"` layout below 768px (falls back to `"drawer"` when `false`). */
  allowCompact?: boolean;
  /** Optional controlled override for responsive layout mode (useful for fixtures/tests). */
  layoutMode?: ShellLayoutMode;
  /** Fires whenever the resolved layout mode changes (`"docked" | "drawer" | "compact"`). */
  onLayoutModeChange?: (mode: ShellLayoutMode) => void;
  /**
   * Omits the spanning stage header so `children` (for example `WorkspacePanes` with `mainHeader` &
   * `inspectHeader`) spans `y = 0` to `100%` with full-height vertical dividers.
   */
  headlessStage?: boolean;
  sidebar?: ReactNode;
  sidebarHeader?: ReactNode;
  /** Sidebar-scoped header actions shown only on the right of the sidebar header when expanded. */
  sidebarHeaderActions?: ReactNode;
  /** High-frequency actions shown in the sidebar header when expanded and surfaced beside the toggle when collapsed. */
  collapsedSidebarActions?: ReactNode;
  sidebarLabel?: string;
  headerLeading?: ReactNode;
  headerTitle?: ReactNode;
  headerActions?: ReactNode;
  /** Actions appended on the trailing edge of `WorkspaceTitlebar` only in `"compact"` mode. */
  compactHeaderActions?: ReactNode;
  /** Optional sticky bottom bar rendered only in `"compact"` mode with safe-area padding. */
  bottomBar?: ReactNode;
  overlays?: ReactNode;
  sidebarOpen?: boolean;
  defaultSidebarOpen?: boolean;
  onSidebarOpenChange?: (open: boolean) => void;
  sidebarWidth?: number;
  defaultSidebarWidth?: number;
  minSidebarWidth?: number;
  maxSidebarWidth?: number;
  onSidebarWidthChange?: (width: number) => void;
  toggleSidebarLabel?: string;
  /** Optional formatted shortcut badge displayed in the sidebar toggle tooltip (e.g. `"⌘B"`). */
  toggleSidebarShortcut?: string;
  resizeSidebarLabel?: string;
  children: ReactNode;
  className?: string;
}

const clampWidth = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, Math.round(value)));

const hasNode = (node: ReactNode): boolean =>
  node !== undefined && node !== null && node !== false;

const resolveLayoutModeFromWidth = (
  width: number,
  allowCompact: boolean
): ShellLayoutMode => {
  if (allowCompact && width < COMPACT_BREAKPOINT_PX) {
    return "compact";
  }
  if (width < TABLET_OVERLAY_BREAKPOINT_PX) {
    return "drawer";
  }
  return "docked";
};

const resolveTitlebarInsetAttr = (
  titlebarInset: TitlebarInset | undefined,
  isFullscreen: boolean
): TitlebarInset | undefined => {
  if (titlebarInset === undefined) {
    return undefined;
  }
  return isFullscreen ? "none" : titlebarInset;
};

const getInitialLayoutMode = (allowCompact: boolean): ShellLayoutMode => {
  if (
    globalThis.window === undefined ||
    typeof globalThis.window.matchMedia !== "function"
  ) {
    return "docked";
  }
  if (
    allowCompact &&
    globalThis.window.matchMedia(`(max-width: ${COMPACT_BREAKPOINT_PX - 1}px)`)
      .matches
  ) {
    return "compact";
  }
  if (
    globalThis.window.matchMedia(
      `(max-width: ${TABLET_OVERLAY_BREAKPOINT_PX - 1}px)`
    ).matches
  ) {
    return "drawer";
  }
  return "docked";
};

/**
 * Flush, single-row titlebar using CSS inset tokens and Tauri v2 `data-tauri-drag-region="deep"`/`"false"`.
 * Middle `flex-1` title space stays draggable; interactive slot wrappers explicitly opt out.
 */
export const WorkspaceTitlebar = ({
  as = "div",
  leadingEdge = false,
  trailingEdge = false,
  leading,
  title,
  actions,
  className,
  "data-slot": dataSlot = "workspace-titlebar",
}: WorkspaceTitlebarProps) => {
  const controls = useWorkspaceShellControls();
  const Root = as;
  const isDragEnabled = controls.draggableTitlebar && !controls.isFullscreen;
  const dragAttr = isDragEnabled ? "deep" : undefined;
  const noDragAttr = isDragEnabled ? "false" : undefined;

  let leftPadding = "pl-3";
  if (leadingEdge) {
    leftPadding = controls.isSidebarDockedOpen
      ? "pl-4"
      : "shell-titlebar-inset-left";
  }
  const rightPadding = trailingEdge ? "shell-titlebar-inset-right" : "pr-3";
  const showCompactActions =
    trailingEdge &&
    controls.isCompact &&
    hasNode(controls.compactHeaderActions);
  const showActions = hasNode(actions) || showCompactActions;

  return (
    <Root
      className={cn(
        "flex h-[var(--shell-titlebar-height)] w-full min-w-0 shrink-0 items-center gap-2 select-none",
        controls.isCompact ? "shell-safe-top" : undefined,
        leftPadding,
        rightPadding,
        className
      )}
      data-slot={dataSlot}
      data-tauri-drag-region={dragAttr}
    >
      {leadingEdge ? controls.collapsedControls : null}
      {hasNode(leading) ? (
        <div
          className="flex shrink-0 items-center gap-1"
          data-slot="workspace-shell-header-leading"
          data-tauri-drag-region={noDragAttr}
        >
          {leading}
        </div>
      ) : null}
      <div
        className="flex min-w-0 flex-1 items-center gap-2 leading-none"
        data-slot="workspace-shell-header-title"
      >
        {title}
      </div>
      {showActions ? (
        <div
          className="flex shrink-0 items-center gap-1"
          data-slot="workspace-shell-header-actions"
          data-tauri-drag-region={noDragAttr}
        >
          {showCompactActions ? controls.compactHeaderActions : null}
          {actions}
        </div>
      ) : null}
    </Root>
  );
};

const useContainerLayoutMode = (
  rootRef: React.RefObject<HTMLDivElement | null>,
  override: ShellLayoutMode | undefined,
  allowCompact: boolean
): ShellLayoutMode => {
  const [observedMode, setObservedMode] = useState<ShellLayoutMode>(() =>
    getInitialLayoutMode(allowCompact)
  );

  useEffect(() => {
    const node = rootRef.current;
    if (override !== undefined || node === null) {
      return () => {
        // Explicit override or unmounted ref skips measurement.
      };
    }
    const syncWidth = (width: number): void => {
      if (width > 0) {
        const next = resolveLayoutModeFromWidth(width, allowCompact);
        setObservedMode((prev) => (prev === next ? prev : next));
      }
    };
    syncWidth(node.getBoundingClientRect().width);
    if (typeof ResizeObserver === "undefined") {
      return () => {
        // ResizeObserver unavailable.
      };
    }
    const observer = new ResizeObserver((entries) => {
      const latest = entries.at(-1);
      if (latest !== undefined) {
        syncWidth(latest.contentRect.width);
      }
    });
    observer.observe(node);
    return () => {
      observer.disconnect();
    };
  }, [allowCompact, override, rootRef]);

  if (override !== undefined) {
    return override;
  }
  if (!allowCompact && observedMode === "compact") {
    return "drawer";
  }
  return observedMode;
};

const useSidebarState = (
  props: WorkspaceShellProps,
  initialLayoutMode: ShellLayoutMode
) => {
  const minWidth = props.minSidebarWidth ?? MIN_SIDEBAR_WIDTH_PX;
  const maxWidth = props.maxSidebarWidth ?? MAX_SIDEBAR_WIDTH_PX;
  const defaultWidth = props.defaultSidebarWidth ?? DEFAULT_SIDEBAR_WIDTH_PX;
  const { onSidebarOpenChange, onSidebarWidthChange, sidebarOpen } = props;
  const [uncontrolledOpen, setUncontrolledOpen] = useState(
    props.defaultSidebarOpen ?? initialLayoutMode === "docked"
  );
  const [uncontrolledWidth, setUncontrolledWidth] = useState(() =>
    clampWidth(defaultWidth, minWidth, maxWidth)
  );

  const handleOpenChange = useCallback(
    (nextOpen: boolean): void => {
      if (sidebarOpen === undefined) {
        setUncontrolledOpen(nextOpen);
      }
      onSidebarOpenChange?.(nextOpen);
    },
    [onSidebarOpenChange, sidebarOpen]
  );

  const handleWidthChange = useCallback(
    (nextWidth: number): void => {
      const clamped = clampWidth(nextWidth, minWidth, maxWidth);
      if (props.sidebarWidth === undefined) {
        setUncontrolledWidth(clamped);
      }
      onSidebarWidthChange?.(clamped);
    },
    [maxWidth, minWidth, onSidebarWidthChange, props.sidebarWidth]
  );

  return {
    defaultWidth,
    handleOpenChange,
    handleWidthChange,
    maxWidth,
    minWidth,
    open: sidebarOpen ?? uncontrolledOpen,
    width: clampWidth(
      props.sidebarWidth ?? uncontrolledWidth,
      minWidth,
      maxWidth
    ),
  };
};

const WorkspaceSidebarSheet = ({
  collapsedSidebarActions,
  dragAttr,
  noDragAttr,
  onOpenChange,
  open,
  sidebar,
  sidebarHeader,
  sidebarHeaderActions,
  sidebarLabel,
  toggleButton,
}: {
  readonly collapsedSidebarActions: ReactNode;
  readonly dragAttr: "deep" | undefined;
  readonly noDragAttr: "false" | undefined;
  readonly onOpenChange: (open: boolean) => void;
  readonly open: boolean;
  readonly sidebar: ReactNode;
  readonly sidebarHeader: ReactNode;
  readonly sidebarHeaderActions: ReactNode;
  readonly sidebarLabel: string;
  readonly toggleButton: ReactNode;
}) => (
  <Sheet onOpenChange={onOpenChange} open={open}>
    <SheetContent
      className="bg-sidebar text-sidebar-foreground flex h-full w-64 max-w-[85vw] flex-col gap-0 border-0 p-0"
      data-slot="workspace-shell-drawer"
      showCloseButton={false}
      side="left"
    >
      <SheetTitle className="sr-only">{sidebarLabel}</SheetTitle>
      <div
        className="shell-titlebar-inset-left flex h-[var(--shell-titlebar-height)] shrink-0 items-center gap-2 pr-2 select-none"
        data-slot="workspace-shell-drawer-header"
        data-tauri-drag-region={dragAttr}
      >
        <div className="flex min-w-0 flex-1 items-center gap-2 leading-none">
          {sidebarHeader}
        </div>
        <div
          className="flex shrink-0 items-center gap-1"
          data-slot="workspace-shell-drawer-header-actions"
          data-tauri-drag-region={noDragAttr}
        >
          {collapsedSidebarActions}
          {sidebarHeaderActions}
          {toggleButton}
        </div>
      </div>
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        {sidebar}
      </div>
    </SheetContent>
  </Sheet>
);

const WorkspaceDockedSidebar = ({
  collapsedSidebarActions,
  defaultWidth,
  dragAttr,
  maxWidth,
  minWidth,
  noDragAttr,
  onWidthChange,
  resizeSidebarLabel,
  sidebar,
  sidebarHeader,
  sidebarHeaderActions,
  sidebarLabel,
  toggleButton,
  width,
}: {
  readonly collapsedSidebarActions: ReactNode;
  readonly defaultWidth: number;
  readonly dragAttr: "deep" | undefined;
  readonly maxWidth: number;
  readonly minWidth: number;
  readonly noDragAttr: "false" | undefined;
  readonly onWidthChange: (next: number) => void;
  readonly resizeSidebarLabel: string;
  readonly sidebar: ReactNode;
  readonly sidebarHeader: ReactNode;
  readonly sidebarHeaderActions: ReactNode;
  readonly sidebarLabel: string;
  readonly toggleButton: ReactNode;
  readonly width: number;
}) => (
  <aside
    aria-label={sidebarLabel}
    className="bg-sidebar text-sidebar-foreground relative flex h-full min-h-0 shrink-0 flex-col"
    data-slot="workspace-shell-sidebar"
    style={{ width: `${width}px` }}
  >
    <div
      className="shell-titlebar-inset-left flex h-[var(--shell-titlebar-height)] shrink-0 items-center gap-2 pr-2 select-none"
      data-slot="workspace-shell-sidebar-header"
      data-tauri-drag-region={dragAttr}
    >
      <div className="flex min-w-0 flex-1 items-center gap-2 leading-none">
        {sidebarHeader}
      </div>
      <div
        className="flex shrink-0 items-center gap-1"
        data-slot="workspace-shell-sidebar-header-actions"
        data-tauri-drag-region={noDragAttr}
      >
        {collapsedSidebarActions}
        {sidebarHeaderActions}
        {toggleButton}
      </div>
    </div>
    <div
      className="flex min-h-0 flex-1 flex-col overflow-hidden"
      data-slot="workspace-shell-sidebar-body"
    >
      {sidebar}
    </div>
    <PaneResizer
      axis="vertical"
      defaultSize={defaultWidth}
      direction={1}
      label={resizeSidebarLabel}
      maxSize={maxWidth}
      minSize={minWidth}
      onSizeChange={onWidthChange}
      size={width}
      slot="workspace-shell-resizer"
      variant="sidebar"
    />
  </aside>
);

const WorkspaceSidebarToggle = ({
  isCompact,
  isOpen,
  label,
  onToggle,
  shortcut,
}: {
  readonly isCompact: boolean;
  readonly isOpen: boolean;
  readonly label: string;
  readonly onToggle: () => void;
  readonly shortcut: string | undefined;
}) => (
  <Tooltip>
    <TooltipTrigger
      data-slot="workspace-shell-sidebar-trigger"
      render={
        <Button
          aria-expanded={isOpen}
          aria-label={label}
          className="text-muted-foreground hover:text-foreground shrink-0"
          onClick={onToggle}
          size="icon-sm"
          type="button"
          variant="ghost"
        >
          <HugeiconsIcon
            aria-hidden="true"
            icon={isCompact ? Menu01Icon : SidebarLeftIcon}
            strokeWidth={1.75}
          />
        </Button>
      }
    />
    <TooltipContent side="bottom">
      <span>{label}</span>
      {shortcut !== undefined && shortcut.length > 0 ? (
        <Kbd>{shortcut}</Kbd>
      ) : null}
    </TooltipContent>
  </Tooltip>
);

const resolveShellDefaults = (props: WorkspaceShellProps) => ({
  allowCompact: props.allowCompact ?? true,
  compactHeaderActions: props.compactHeaderActions ?? null,
  draggableTitlebar: props.draggableTitlebar ?? false,
  headlessStage: props.headlessStage ?? false,
  isFullscreen: props.isFullscreen ?? false,
  resizeSidebarLabel: props.resizeSidebarLabel ?? "Resize sidebar",
  sidebarLabel: props.sidebarLabel ?? "Sidebar",
  toggleSidebarLabel: props.toggleSidebarLabel ?? "Toggle sidebar",
});

/**
 * Unified responsive workspace shell across docked desktop, tablet drawer, and compact mobile viewports.
 *
 * Keeps `<main data-slot="workspace-shell-canvas">{children}</main>` mounted in the exact same tree
 * position across all layout modes so state, scroll positions, and live terminals never unmount.
 */
export const WorkspaceShell = (props: WorkspaceShellProps) => {
  const defaults = resolveShellDefaults(props);
  const {
    titlebarInset,
    layoutMode,
    onLayoutModeChange,
    sidebar,
    sidebarHeader,
    sidebarHeaderActions,
    collapsedSidebarActions,
    headerLeading,
    headerTitle,
    headerActions,
    bottomBar,
    children,
    overlays,
    toggleSidebarShortcut,
    className,
  } = props;
  const rootRef = useRef<HTMLDivElement | null>(null);
  const hasSidebar = hasNode(sidebar);
  const resolvedMode = useContainerLayoutMode(
    rootRef,
    layoutMode,
    defaults.allowCompact
  );
  const prevLayoutModeRef = useRef<ShellLayoutMode>(resolvedMode);
  useEffect(() => {
    if (prevLayoutModeRef.current !== resolvedMode) {
      prevLayoutModeRef.current = resolvedMode;
      onLayoutModeChange?.(resolvedMode);
    }
  }, [onLayoutModeChange, resolvedMode]);
  const state = useSidebarState(props, resolvedMode);
  const isCompact = resolvedMode === "compact";
  const isOverlay = resolvedMode !== "docked";
  const isOpen = hasSidebar && state.open;
  const isDockedOpen = isOpen && !isOverlay;
  const isDragEnabled = defaults.draggableTitlebar && !defaults.isFullscreen;
  const dragAttr = isDragEnabled ? "deep" : undefined;
  const noDragAttr = isDragEnabled ? "false" : undefined;
  const hasBottomBar = isCompact && hasNode(bottomBar);
  const { handleOpenChange } = state;

  const toggleSidebar = useCallback(() => {
    handleOpenChange(!isOpen);
  }, [handleOpenChange, isOpen]);

  const toggleButton = useMemo(
    () =>
      hasSidebar ? (
        <WorkspaceSidebarToggle
          isCompact={isCompact}
          isOpen={isOpen}
          label={defaults.toggleSidebarLabel}
          onToggle={toggleSidebar}
          shortcut={toggleSidebarShortcut}
        />
      ) : null,
    [
      defaults.toggleSidebarLabel,
      hasSidebar,
      isCompact,
      isOpen,
      toggleSidebar,
      toggleSidebarShortcut,
    ]
  );

  const showCollapsedActionsInStage =
    !isDockedOpen && !isOpen && hasNode(collapsedSidebarActions);

  const collapsedControls = useMemo(() => {
    if (isDockedOpen || (!hasSidebar && !showCollapsedActionsInStage)) {
      return null;
    }
    return (
      <div
        className="flex shrink-0 items-center gap-1"
        data-slot="workspace-shell-collapsed-controls"
        data-tauri-drag-region={noDragAttr}
      >
        {toggleButton}
        {showCollapsedActionsInStage ? collapsedSidebarActions : null}
      </div>
    );
  }, [
    collapsedSidebarActions,
    hasSidebar,
    isDockedOpen,
    noDragAttr,
    showCollapsedActionsInStage,
    toggleButton,
  ]);

  const controlsValue = useMemo<WorkspaceShellControls>(
    () => ({
      collapsedControls,
      compactHeaderActions: defaults.compactHeaderActions,
      draggableTitlebar: defaults.draggableTitlebar,
      hasSidebar,
      isCompact,
      isFullscreen: defaults.isFullscreen,
      isSidebarDockedOpen: isDockedOpen,
      isSidebarOverlay: isOverlay,
      layoutMode: resolvedMode,
      sidebarOpen: isOpen,
      titlebarInset,
      toggleSidebar,
    }),
    [
      collapsedControls,
      defaults.compactHeaderActions,
      defaults.draggableTitlebar,
      defaults.isFullscreen,
      hasSidebar,
      isCompact,
      isDockedOpen,
      isOpen,
      isOverlay,
      resolvedMode,
      titlebarInset,
      toggleSidebar,
    ]
  );

  const resolvedTitlebarInsetAttr = resolveTitlebarInsetAttr(
    titlebarInset,
    defaults.isFullscreen
  );

  return (
    <WorkspaceShellControlsContext value={controlsValue}>
      <div
        className={cn(
          "bg-background text-foreground flex h-dvh min-h-0 w-full overflow-hidden",
          isCompact && !hasBottomBar ? "shell-safe-bottom" : undefined,
          className
        )}
        data-compact={String(isCompact)}
        data-fullscreen={String(defaults.isFullscreen)}
        data-headless-stage={String(defaults.headlessStage)}
        data-layout-mode={resolvedMode}
        data-sidebar-open={String(isOpen)}
        data-sidebar-overlay={String(isOverlay)}
        data-slot="workspace-shell"
        data-titlebar-inset={resolvedTitlebarInsetAttr}
        ref={rootRef}
      >
        {isDockedOpen ? (
          <WorkspaceDockedSidebar
            collapsedSidebarActions={collapsedSidebarActions}
            defaultWidth={state.defaultWidth}
            dragAttr={dragAttr}
            maxWidth={state.maxWidth}
            minWidth={state.minWidth}
            noDragAttr={noDragAttr}
            onWidthChange={state.handleWidthChange}
            resizeSidebarLabel={defaults.resizeSidebarLabel}
            sidebar={sidebar}
            sidebarHeader={sidebarHeader}
            sidebarHeaderActions={sidebarHeaderActions}
            sidebarLabel={defaults.sidebarLabel}
            toggleButton={toggleButton}
            width={state.width}
          />
        ) : null}

        {hasSidebar && isOverlay ? (
          <WorkspaceSidebarSheet
            collapsedSidebarActions={collapsedSidebarActions}
            dragAttr={dragAttr}
            noDragAttr={noDragAttr}
            onOpenChange={state.handleOpenChange}
            open={isOpen}
            sidebar={sidebar}
            sidebarHeader={sidebarHeader}
            sidebarHeaderActions={sidebarHeaderActions}
            sidebarLabel={defaults.sidebarLabel}
            toggleButton={toggleButton}
          />
        ) : null}

        <div
          className="bg-background flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
          data-slot="workspace-shell-main"
        >
          {defaults.headlessStage ? null : (
            <WorkspaceTitlebar
              actions={headerActions}
              as="header"
              className="bg-background"
              data-slot="workspace-shell-header"
              leading={headerLeading}
              leadingEdge
              title={headerTitle}
              trailingEdge
            />
          )}

          <main
            className="bg-background relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
            data-slot="workspace-shell-canvas"
          >
            {children}
          </main>

          {hasBottomBar ? (
            <div
              className="border-border bg-background shell-safe-bottom shrink-0 border-t"
              data-slot="workspace-shell-bottom"
            >
              {bottomBar}
            </div>
          ) : null}
        </div>

        {overlays}
      </div>
    </WorkspaceShellControlsContext>
  );
};
