import { SidebarLeftIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import type {
  KeyboardEventHandler,
  PointerEventHandler,
  ReactNode,
} from "react";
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

const DEFAULT_SIDEBAR_WIDTH_PX = 248;
const MIN_SIDEBAR_WIDTH_PX = 216;
const MAX_SIDEBAR_WIDTH_PX = 400;
const KEYBOARD_STEP_PX = 8;
const TABLET_OVERLAY_BREAKPOINT_PX = 1024;

/** Explicit host window-chrome mode injected by the consuming app shell. */
export type ShellChrome =
  | "mac-desktop"
  | "windows-desktop"
  | "linux-desktop"
  | "web";

/** Shell chrome & collapsed-sidebar state exposed to full-height stage headers via `useWorkspaceShellControls()`. */
export interface WorkspaceShellControls {
  readonly chrome: ShellChrome;
  readonly isFullscreen: boolean;
  readonly hasSidebar: boolean;
  readonly sidebarOpen: boolean;
  readonly isSidebarDockedOpen: boolean;
  readonly isSidebarOverlay: boolean;
  readonly toggleSidebar: () => void;
  /** Ready-to-render `[SidebarLeftIcon]` + `collapsedSidebarActions` group when sidebar is not docked open. */
  readonly collapsedControls: ReactNode;
  /** Left titlebar chrome inset for the leftmost stage column (`shell-titlebar-mac-left`, `shell-titlebar-wco-left`, or `pl-3`). */
  readonly stageLeftClassName: string;
  /** Right titlebar chrome inset for the rightmost stage column (`shell-titlebar-wco-right` or `pr-3`). */
  readonly stageRightClassName: string;
}

const DEFAULT_SHELL_CONTROLS: WorkspaceShellControls = {
  chrome: "web",
  collapsedControls: null,
  hasSidebar: false,
  isFullscreen: false,
  isSidebarDockedOpen: true,
  isSidebarOverlay: false,
  sidebarOpen: true,
  stageLeftClassName: "pl-3",
  stageRightClassName: "pr-3",
  toggleSidebar: () => {
    // No-op outside WorkspaceShell.
  },
};

const WorkspaceShellControlsContext = createContext<WorkspaceShellControls>(
  DEFAULT_SHELL_CONTROLS
);

/** Reads current `WorkspaceShell` chrome padding and collapsed-sidebar controls for headless full-height column headers. */
export const useWorkspaceShellControls = (): WorkspaceShellControls =>
  use(WorkspaceShellControlsContext);

/** Props for the reusable flush titlebar row usable inside `WorkspaceShell` or `DesktopPanes` column headers. */
export interface WorkspaceTitlebarProps {
  /** Root element tag (`"div"` default so nesting inside `DesktopPanes` `<header>` stays valid HTML). */
  readonly as?: "div" | "header";
  /** True on whichever stage column is currently leftmost (injects collapsed sidebar controls + left OS chrome inset). */
  readonly leadingEdge?: boolean;
  /** True on whichever stage column is currently rightmost (injects right OS WCO inset on Windows). */
  readonly trailingEdge?: boolean;
  /** Interactive controls placed after collapsed sidebar controls (`no-drag`). */
  readonly leading?: ReactNode;
  /** Display title content (stays inside the `drag` region; never wrapped in `no-drag`). */
  readonly title?: ReactNode;
  /** Right-aligned interactive actions (`no-drag`). */
  readonly actions?: ReactNode;
  readonly className?: string;
  readonly "data-slot"?: string;
}

/** Props for the flush desktop/tablet `WorkspaceShell` (`>= 768px`). */
export interface WorkspaceShellProps {
  /** Native window-control chrome mode (`"web"` default; never inferred inside `@maltor/ui`). */
  chrome?: ShellChrome;
  /** Releases native traffic-light / WCO reservations when fullscreen. */
  isFullscreen?: boolean;
  /**
   * Omits the spanning stage header so `children` (for example `DesktopPanes` with `mainHeader` &
   * `inspectHeader`) spans `y = 0` to `100%` with full-height vertical dividers.
   */
  headlessStage?: boolean;
  sidebar?: ReactNode;
  /** Identity slot rendered at `x = 78px` beside macOS traffic lights, or `x = 16px` (`pl-4`) on Win/Linux/Web/fullscreen. */
  sidebarHeader?: ReactNode;
  /** Sidebar-scoped header actions shown ONLY on the right of the sidebar header when expanded (hidden on collapse). */
  sidebarHeaderActions?: ReactNode;
  /** High-frequency actions shown in the sidebar header when expanded AND automatically surfaced beside `[SidebarLeftIcon]` when collapsed. */
  collapsedSidebarActions?: ReactNode;
  sidebarLabel?: string;
  headerLeading?: ReactNode;
  headerTitle?: ReactNode;
  headerActions?: ReactNode;
  children: ReactNode;
  overlays?: ReactNode;
  sidebarOpen?: boolean;
  defaultSidebarOpen?: boolean;
  onSidebarOpenChange?: (open: boolean) => void;
  sidebarWidth?: number;
  defaultSidebarWidth?: number;
  minSidebarWidth?: number;
  maxSidebarWidth?: number;
  onSidebarWidthChange?: (width: number) => void;
  /** Optional override for tablet overlay drawer mode; auto-measures `< 1024px` when omitted. */
  sidebarOverlay?: boolean;
  toggleSidebarLabel?: string;
  /** Optional formatted shortcut badge displayed in the sidebar toggle tooltip (e.g. `"⌘B"`). */
  toggleSidebarShortcut?: string;
  resizeSidebarLabel?: string;
  className?: string;
}

const clampWidth = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, Math.round(value)));

const hasNode = (node: ReactNode): boolean =>
  node !== undefined && node !== null && node !== false;

const resolveChromePadding = (
  chrome: ShellChrome,
  isFullscreen: boolean,
  isDockedOpen: boolean
) => {
  const reserveMac = chrome === "mac-desktop" && !isFullscreen;
  const reserveWco = chrome === "windows-desktop" && !isFullscreen;

  let sidebarHeader = "pl-4 pr-2";
  if (reserveMac) {
    sidebarHeader = "shell-titlebar-mac-left pr-2";
  } else if (reserveWco) {
    sidebarHeader = "shell-titlebar-wco-left pr-2";
  }

  let mainLeft = "pl-4";
  if (!isDockedOpen && reserveMac) {
    mainLeft = "shell-titlebar-mac-left";
  } else if (!isDockedOpen && reserveWco) {
    mainLeft = "shell-titlebar-wco-left";
  }

  return {
    mainLeft,
    mainRight: reserveWco ? "shell-titlebar-wco-right" : "pr-3",
    sidebarHeader,
  };
};

/**
 * Flush, single-row `44px` titlebar bar with proper Electron drag/no-drag boundaries.
 * Middle `flex-1` title space stays draggable; only interactive slots carry `shell-titlebar-no-drag`.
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
  const leftPadding = leadingEdge ? controls.stageLeftClassName : "pl-3";
  const rightPadding = trailingEdge ? controls.stageRightClassName : "pr-3";

  return (
    <Root
      className={cn(
        "shell-titlebar-drag flex h-[var(--shell-titlebar-height)] w-full min-w-0 shrink-0 items-center gap-2",
        leftPadding,
        rightPadding,
        className
      )}
      data-slot={dataSlot}
    >
      {leadingEdge ? controls.collapsedControls : null}
      {hasNode(leading) ? (
        <div
          className="shell-titlebar-no-drag flex shrink-0 items-center gap-1"
          data-slot="workspace-shell-header-leading"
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
      {hasNode(actions) ? (
        <div
          className="shell-titlebar-no-drag flex shrink-0 items-center gap-1"
          data-slot="workspace-shell-header-actions"
        >
          {actions}
        </div>
      ) : null}
    </Root>
  );
};

const useContainerOverlayMode = (
  rootRef: React.RefObject<HTMLDivElement | null>,
  override: boolean | undefined
): boolean => {
  const [observedOverlay, setObservedOverlay] = useState(false);

  useEffect(() => {
    const node = rootRef.current;
    if (override !== undefined || node === null) {
      return () => {
        // Explicit override or unmounted ref skips measurement.
      };
    }
    const syncWidth = (width: number): void => {
      if (width > 0) {
        const next = width < TABLET_OVERLAY_BREAKPOINT_PX;
        setObservedOverlay((prev) => (prev === next ? prev : next));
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
  }, [override, rootRef]);

  return override ?? observedOverlay;
};

const useSidebarState = (props: WorkspaceShellProps) => {
  const minWidth = props.minSidebarWidth ?? MIN_SIDEBAR_WIDTH_PX;
  const maxWidth = props.maxSidebarWidth ?? MAX_SIDEBAR_WIDTH_PX;
  const defaultWidth = props.defaultSidebarWidth ?? DEFAULT_SIDEBAR_WIDTH_PX;
  const { onSidebarOpenChange, onSidebarWidthChange, sidebarOpen } = props;
  const [uncontrolledOpen, setUncontrolledOpen] = useState(
    props.defaultSidebarOpen ?? true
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

const SidebarResizer = ({
  defaultWidth,
  label,
  maxWidth,
  minWidth,
  onWidthChange,
  width,
}: {
  readonly defaultWidth: number;
  readonly label: string;
  readonly maxWidth: number;
  readonly minWidth: number;
  readonly onWidthChange: (nextWidth: number) => void;
  readonly width: number;
}) => {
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
    const startX = event.clientX;
    const startWidth = width;
    setDragging(true);
    const handleMove = (moveEvent: PointerEvent): void => {
      onWidthChange(startWidth + (moveEvent.clientX - startX));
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
    const keyMap: Record<string, number> = {
      "0": defaultWidth,
      ArrowLeft: width - KEYBOARD_STEP_PX,
      ArrowRight: width + KEYBOARD_STEP_PX,
      End: maxWidth,
      Enter: defaultWidth,
      Home: minWidth,
    };
    const next = keyMap[event.key];
    if (next !== undefined) {
      event.preventDefault();
      onWidthChange(next);
    }
  };

  return (
    <button
      aria-label={`${label} (${width}px)`}
      className="group relative z-20 -mx-1 flex w-2 shrink-0 cursor-col-resize justify-center border-0 bg-transparent p-0 select-none"
      data-dragging={String(dragging)}
      data-orientation="vertical"
      data-slot="workspace-shell-resizer"
      data-value={width}
      onDoubleClick={() => {
        onWidthChange(defaultWidth);
      }}
      onKeyDown={handleKeyDown}
      onPointerDown={handlePointerDown}
      type="button"
    >
      <span
        aria-hidden="true"
        className={cn(
          "h-full transition-[width,background-color]",
          dragging
            ? "bg-foreground/35 w-[1.5px]"
            : "group-hover:bg-foreground/20 w-[var(--hairline)] bg-transparent"
        )}
      />
    </button>
  );
};

/**
 * Flush edge-to-edge workspace shell for Desktop Electron, Desktop Web, and Tablet (`>= 768px`).
 *
 * Uses zero horizontal titlebar dividers (`border-b`), keeps drag/no-drag boundaries clean,
 * aligns sidebar headers to `x = 16px`, surfaces `collapsedSidebarActions` on collapse, and
 * supports `headlessStage` so full-height multi-column panes reach `y = 0`.
 */
export const WorkspaceShell = (props: WorkspaceShellProps) => {
  const {
    chrome = "web",
    isFullscreen = false,
    headlessStage = false,
    sidebar,
    sidebarHeader,
    sidebarHeaderActions,
    collapsedSidebarActions,
    sidebarLabel = "Sidebar",
    headerLeading,
    headerTitle,
    headerActions,
    children,
    overlays,
    sidebarOverlay,
    toggleSidebarLabel = "Toggle sidebar",
    toggleSidebarShortcut,
    resizeSidebarLabel = "Resize sidebar",
    className,
  } = props;
  const rootRef = useRef<HTMLDivElement | null>(null);
  const hasSidebar = hasNode(sidebar);
  const isOverlay = useContainerOverlayMode(rootRef, sidebarOverlay);
  const state = useSidebarState(props);
  const isOpen = hasSidebar && state.open;
  const isDockedOpen = isOpen && !isOverlay;
  const isOverlayOpen = isOpen && isOverlay;
  const padding = resolveChromePadding(chrome, isFullscreen, isDockedOpen);
  const { handleOpenChange } = state;

  const toggleSidebar = useCallback(() => {
    handleOpenChange(!isOpen);
  }, [handleOpenChange, isOpen]);

  const toggleButton = useMemo(
    () =>
      hasSidebar ? (
        <Tooltip>
          <TooltipTrigger
            data-slot="workspace-shell-sidebar-trigger"
            render={
              <Button
                aria-expanded={isOpen}
                aria-label={toggleSidebarLabel}
                className="text-muted-foreground hover:text-foreground shrink-0"
                onClick={toggleSidebar}
                size="icon-sm"
                type="button"
                variant="ghost"
              >
                <HugeiconsIcon
                  aria-hidden="true"
                  icon={SidebarLeftIcon}
                  strokeWidth={1.75}
                />
              </Button>
            }
          />
          <TooltipContent side="bottom">
            <span>{toggleSidebarLabel}</span>
            {toggleSidebarShortcut !== undefined &&
            toggleSidebarShortcut.length > 0 ? (
              <Kbd>{toggleSidebarShortcut}</Kbd>
            ) : null}
          </TooltipContent>
        </Tooltip>
      ) : null,
    [
      hasSidebar,
      isOpen,
      toggleSidebar,
      toggleSidebarLabel,
      toggleSidebarShortcut,
    ]
  );

  const showCollapsedActionsInStage =
    !isDockedOpen && !isOverlayOpen && hasNode(collapsedSidebarActions);

  const collapsedControls = useMemo(() => {
    if (isDockedOpen) {
      return null;
    }
    if (!hasSidebar && !showCollapsedActionsInStage) {
      return null;
    }
    return (
      <div
        className="shell-titlebar-no-drag flex shrink-0 items-center gap-1"
        data-slot="workspace-shell-collapsed-controls"
      >
        {toggleButton}
        {showCollapsedActionsInStage ? collapsedSidebarActions : null}
      </div>
    );
  }, [
    collapsedSidebarActions,
    hasSidebar,
    isDockedOpen,
    showCollapsedActionsInStage,
    toggleButton,
  ]);

  const controlsValue = useMemo<WorkspaceShellControls>(
    () => ({
      chrome,
      collapsedControls,
      hasSidebar,
      isFullscreen,
      isSidebarDockedOpen: isDockedOpen,
      isSidebarOverlay: isOverlay,
      sidebarOpen: isOpen,
      stageLeftClassName: padding.mainLeft,
      stageRightClassName: padding.mainRight,
      toggleSidebar,
    }),
    [
      chrome,
      collapsedControls,
      hasSidebar,
      isDockedOpen,
      isFullscreen,
      isOpen,
      isOverlay,
      padding.mainLeft,
      padding.mainRight,
      toggleSidebar,
    ]
  );

  return (
    <WorkspaceShellControlsContext value={controlsValue}>
      <div
        className={cn(
          "bg-background text-foreground flex h-dvh min-h-0 w-full overflow-hidden",
          className
        )}
        data-chrome={chrome}
        data-fullscreen={String(isFullscreen)}
        data-headless-stage={String(headlessStage)}
        data-sidebar-open={String(isOpen)}
        data-sidebar-overlay={String(isOverlay)}
        data-slot="workspace-shell"
        ref={rootRef}
      >
        {isDockedOpen ? (
          <>
            <aside
              aria-label={sidebarLabel}
              className="bg-sidebar text-sidebar-foreground flex h-full min-h-0 shrink-0 flex-col"
              data-slot="workspace-shell-sidebar"
              style={{ width: `${state.width}px` }}
            >
              <div
                className={cn(
                  "shell-titlebar-drag flex h-[var(--shell-titlebar-height)] shrink-0 items-center gap-2",
                  padding.sidebarHeader
                )}
                data-slot="workspace-shell-sidebar-header"
              >
                <div className="flex min-w-0 flex-1 items-center gap-2 leading-none">
                  {sidebarHeader}
                </div>
                <div
                  className="shell-titlebar-no-drag flex shrink-0 items-center gap-1"
                  data-slot="workspace-shell-sidebar-header-actions"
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
            </aside>
            <SidebarResizer
              defaultWidth={state.defaultWidth}
              label={resizeSidebarLabel}
              maxWidth={state.maxWidth}
              minWidth={state.minWidth}
              onWidthChange={state.handleWidthChange}
              width={state.width}
            />
          </>
        ) : null}

        {hasSidebar && isOverlay ? (
          <Sheet onOpenChange={state.handleOpenChange} open={isOpen}>
            <SheetContent
              className="bg-sidebar text-sidebar-foreground flex h-full w-64 max-w-[85vw] flex-col gap-0 border-0 p-0"
              data-slot="workspace-shell-drawer"
              showCloseButton={false}
              side="left"
            >
              <SheetTitle className="sr-only">{sidebarLabel}</SheetTitle>
              <div
                className="flex h-[var(--shell-titlebar-height)] shrink-0 items-center gap-2 pr-2 pl-4"
                data-slot="workspace-shell-drawer-header"
              >
                <div className="flex min-w-0 flex-1 items-center gap-2 leading-none">
                  {sidebarHeader}
                </div>
                <div className="flex shrink-0 items-center gap-1">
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
        ) : null}

        <div
          className="bg-background flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
          data-slot="workspace-shell-main"
        >
          {headlessStage ? null : (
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
        </div>

        {overlays}
      </div>
    </WorkspaceShellControlsContext>
  );
};
