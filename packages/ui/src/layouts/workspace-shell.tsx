import { SidebarLeft01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import type {
  KeyboardEventHandler,
  PointerEventHandler,
  ReactNode,
} from "react";
import { useEffect, useRef, useState } from "react";

import { Button } from "../components/ui/button";
import { Sheet, SheetContent, SheetTitle } from "../components/ui/sheet";
import { cn } from "../lib/utils";

const DEFAULT_SIDEBAR_WIDTH_PX = 240;
const MIN_SIDEBAR_WIDTH_PX = 216;
const MAX_SIDEBAR_WIDTH_PX = 400;
const KEYBOARD_STEP_PX = 8;
const TABLET_OVERLAY_BREAKPOINT_PX = 1024;

/** Explicit host window-chrome mode injected by the consuming app shell. */
export type ShellChrome = "mac-desktop" | "win-linux-desktop" | "web";

/** Props for the flush desktop/tablet `WorkspaceShell` (`>= 768px`). */
export interface WorkspaceShellProps {
  /** Native window-control chrome mode (`"web"` default; never inferred inside `@maltor/ui`). */
  chrome?: ShellChrome;
  /** Releases native traffic-light / WCO reservations when fullscreen. */
  isFullscreen?: boolean;
  sidebar?: ReactNode;
  sidebarHeader?: ReactNode;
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
  const reserveWco = chrome === "win-linux-desktop" && !isFullscreen;
  let sidebarHeader = "px-3";
  if (reserveMac) {
    sidebarHeader = "pl-[76px] pr-2";
  } else if (reserveWco) {
    sidebarHeader = "shell-titlebar-wco-left pr-2";
  }
  let mainLeft = "pl-3";
  if (!isDockedOpen && reserveMac) {
    mainLeft = "pl-[76px]";
  } else if (!isDockedOpen && reserveWco) {
    mainLeft = "shell-titlebar-wco-left";
  }
  return {
    mainLeft,
    mainRight: reserveWco ? "shell-titlebar-wco-right" : "pr-3",
    sidebarHeader,
  };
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
  const [uncontrolledOpen, setUncontrolledOpen] = useState(
    props.defaultSidebarOpen ?? true
  );
  const [uncontrolledWidth, setUncontrolledWidth] = useState(() =>
    clampWidth(defaultWidth, minWidth, maxWidth)
  );

  const handleOpenChange = (nextOpen: boolean): void => {
    if (props.sidebarOpen === undefined) {
      setUncontrolledOpen(nextOpen);
    }
    props.onSidebarOpenChange?.(nextOpen);
  };

  const handleWidthChange = (nextWidth: number): void => {
    const clamped = clampWidth(nextWidth, minWidth, maxWidth);
    if (props.sidebarWidth === undefined) {
      setUncontrolledWidth(clamped);
    }
    props.onSidebarWidthChange?.(clamped);
  };

  return {
    defaultWidth,
    handleOpenChange,
    handleWidthChange,
    maxWidth,
    minWidth,
    open: props.sidebarOpen ?? uncontrolledOpen,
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
      className={cn(
        "focus-ring hover:bg-foreground/20 relative z-20 -ml-px w-px shrink-0 cursor-col-resize border-0 bg-transparent p-0 transition-colors select-none after:absolute after:inset-y-0 after:left-1/2 after:w-2.5 after:-translate-x-1/2",
        dragging ? "bg-ring" : undefined
      )}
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
    />
  );
};

/**
 * Flush edge-to-edge workspace shell for Desktop Electron, Desktop Web, and Tablet (`>= 768px`).
 *
 * Separates the collapsible resizable sidebar (`--sidebar`, `216–400px`) and main canvas
 * (`--background`) with Retina `--hairline` borders, honors explicit `chrome` insets, and
 * collapses the sidebar into an overlay drawer below `1024px` for tablets.
 */
export const WorkspaceShell = (props: WorkspaceShellProps) => {
  const {
    chrome = "web",
    isFullscreen = false,
    sidebar,
    sidebarHeader,
    sidebarLabel = "Sidebar",
    headerLeading,
    headerTitle,
    headerActions,
    children,
    overlays,
    sidebarOverlay,
    toggleSidebarLabel = "Toggle sidebar",
    resizeSidebarLabel = "Resize sidebar",
    className,
  } = props;
  const rootRef = useRef<HTMLDivElement | null>(null);
  const hasSidebar = hasNode(sidebar);
  const isOverlay = useContainerOverlayMode(rootRef, sidebarOverlay);
  const state = useSidebarState(props);
  const isOpen = hasSidebar && state.open;
  const isDockedOpen = isOpen && !isOverlay;
  const padding = resolveChromePadding(chrome, isFullscreen, isDockedOpen);

  const toggleButton = hasSidebar ? (
    <Button
      aria-expanded={isOpen}
      aria-label={toggleSidebarLabel}
      className="shell-titlebar-no-drag shrink-0"
      data-slot="workspace-shell-sidebar-trigger"
      onClick={() => {
        state.handleOpenChange(!isOpen);
      }}
      size="icon-sm"
      type="button"
      variant="ghost"
    >
      <HugeiconsIcon
        aria-hidden="true"
        icon={SidebarLeft01Icon}
        strokeWidth={1.75}
      />
    </Button>
  ) : null;

  return (
    <div
      className={cn(
        "bg-background text-foreground flex h-dvh min-h-0 w-full overflow-hidden",
        className
      )}
      data-chrome={chrome}
      data-fullscreen={String(isFullscreen)}
      data-sidebar-open={String(isOpen)}
      data-sidebar-overlay={String(isOverlay)}
      data-slot="workspace-shell"
      ref={rootRef}
    >
      {isDockedOpen ? (
        <>
          <aside
            aria-label={sidebarLabel}
            className="bg-sidebar text-sidebar-foreground border-sidebar-border flex h-full min-h-0 shrink-0 flex-col border-r"
            data-slot="workspace-shell-sidebar"
            style={{ width: `${state.width}px` }}
          >
            <div
              className={cn(
                "border-sidebar-border shell-titlebar-drag flex h-[var(--shell-titlebar-height)] shrink-0 items-center justify-between gap-2 border-b",
                padding.sidebarHeader
              )}
              data-slot="workspace-shell-sidebar-header"
            >
              <div className="shell-titlebar-no-drag flex min-w-0 flex-1 items-center gap-2">
                {sidebarHeader}
              </div>
              {toggleButton}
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
            className="bg-sidebar text-sidebar-foreground border-sidebar-border flex h-full w-64 max-w-[85vw] flex-col gap-0 border-r p-0"
            data-slot="workspace-shell-drawer"
            showCloseButton={false}
            side="left"
          >
            <SheetTitle className="sr-only">{sidebarLabel}</SheetTitle>
            <div className="border-sidebar-border flex h-[var(--shell-titlebar-height)] shrink-0 items-center justify-between gap-2 border-b px-3">
              <div className="flex min-w-0 flex-1 items-center gap-2">
                {sidebarHeader}
              </div>
              {toggleButton}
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
        <header
          className={cn(
            "border-border bg-background shell-titlebar-drag flex h-[var(--shell-titlebar-height)] shrink-0 items-center justify-between gap-2 border-b",
            padding.mainLeft,
            padding.mainRight
          )}
          data-slot="workspace-shell-header"
        >
          <div className="shell-titlebar-no-drag flex min-w-0 flex-1 items-center gap-2">
            {isDockedOpen ? null : toggleButton}
            {headerLeading}
            <div className="flex min-w-0 items-center gap-2">{headerTitle}</div>
          </div>
          {hasNode(headerActions) ? (
            <div
              className="shell-titlebar-no-drag flex shrink-0 items-center gap-1.5"
              data-slot="workspace-shell-header-actions"
            >
              {headerActions}
            </div>
          ) : null}
        </header>

        <main
          className="bg-background relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
          data-slot="workspace-shell-canvas"
        >
          {children}
        </main>
      </div>

      {overlays}
    </div>
  );
};
