import {
  Menu01Icon,
  PanelLeftCloseIcon,
  PanelLeftOpenIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import type {
  ComponentProps,
  CSSProperties,
  KeyboardEvent,
  ReactNode,
  RefObject,
} from "react";
import {
  createContext,
  use,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";

import { Button } from "../components/ui/button";
import type { PanelSize } from "../components/ui/resizable";
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
  usePanelRef,
} from "../components/ui/resizable";
import { Sheet, SheetContent, SheetTitle } from "../components/ui/sheet";
import { cn } from "../lib/utils";
import type {
  MacTrafficLightPlacement,
  ShellBreakpoint,
  ShellPlatform,
  SidebarWidthClampOptions,
} from "./app-shell.state";
import {
  APP_SHELL_DEFAULTS,
  clampSidebarWidthPx,
  isShortShellWindow,
  resolveMacTrafficLightPlacement,
  resolveShellBreakpoint,
  stepSidebarWidthPx,
} from "./app-shell.state";

const FALLBACK_SHELL_WIDTH = 1280;
const FALLBACK_SHELL_HEIGHT = 820;

interface ShellViewportSize {
  height: number;
  width: number;
}

type ShellRootStyle = CSSProperties & {
  "--shell-keyboard-inset": string;
};

// Structural check avoids coupling @maltor/ui to @maltor/contract's global Window augmentation.
const detectMacDesktopShell = (): boolean =>
  globalThis.window !== undefined &&
  Reflect.get(globalThis.window, "__MALTOR_DESKTOP__") !== undefined &&
  /mac/iu.test(globalThis.navigator.userAgent);

const detectShellPlatform = (): ShellPlatform => {
  if (globalThis.window === undefined) {
    return "web";
  }
  if (Reflect.get(globalThis.window, "__MALTOR_DESKTOP__") === undefined) {
    return "web";
  }
  return /mac/iu.test(globalThis.navigator.userAgent)
    ? "mac-desktop"
    : "win-linux-desktop";
};

const getInitialViewportSize = (): ShellViewportSize => {
  if (
    globalThis.window !== undefined &&
    globalThis.window.innerWidth > 0 &&
    globalThis.window.innerHeight > 0
  ) {
    return {
      height: globalThis.window.innerHeight,
      width: globalThis.window.innerWidth,
    };
  }
  return {
    height: FALLBACK_SHELL_HEIGHT,
    width: FALLBACK_SHELL_WIDTH,
  };
};

const computeKeyboardInsetPx = (viewport: VisualViewport): number => {
  const { innerHeight } = globalThis.window;
  if (!Number.isFinite(innerHeight) || innerHeight <= 0) {
    return 0;
  }
  const rawInset = Math.round(
    innerHeight - viewport.height - viewport.offsetTop
  );
  return Math.max(rawInset, 0);
};

const toDataBool = (value: boolean): "true" | "false" =>
  value ? "true" : "false";

const hasRenderableNode = (node: ReactNode): boolean =>
  node !== undefined && node !== null && node !== false;

const useControllableBoolean = (
  controlledValue: boolean | undefined,
  defaultValue: boolean,
  onChange: ((next: boolean) => void) | undefined
): [boolean, (next: boolean) => void] => {
  const [uncontrolledValue, setUncontrolledValue] =
    useState<boolean>(defaultValue);
  const value = controlledValue ?? uncontrolledValue;

  const setValue = useCallback(
    (next: boolean) => {
      if (controlledValue === undefined) {
        setUncontrolledValue(next);
      }
      onChange?.(next);
    },
    [controlledValue, onChange]
  );

  return [value, setValue];
};

const useShellViewportSize = (
  rootRef: RefObject<HTMLDivElement | null>
): ShellViewportSize => {
  const [size, setSize] = useState<ShellViewportSize>(getInitialViewportSize);

  useEffect(() => {
    const rootNode = rootRef.current;
    if (rootNode === null) {
      return () => {
        // Root node unavailable before mount.
      };
    }

    const applyBox = (width: number, height: number): void => {
      if (width <= 0 || height <= 0) {
        return;
      }
      setSize((prev) =>
        prev.width === width && prev.height === height
          ? prev
          : { height, width }
      );
    };

    const initialRect = rootNode.getBoundingClientRect();
    applyBox(initialRect.width, initialRect.height);

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver((entries) => {
        const latest = entries.at(-1);
        if (latest === undefined) {
          return;
        }
        applyBox(latest.contentRect.width, latest.contentRect.height);
      });
      observer.observe(rootNode);
    }

    return () => {
      observer?.disconnect();
    };
  }, [rootRef]);

  return size;
};

const useVisualViewportKeyboardInset = (): number => {
  const [keyboardInsetPx, setKeyboardInsetPx] = useState<number>(0);

  useEffect(() => {
    if (globalThis.window === undefined) {
      return () => {
        // SSR has no VisualViewport.
      };
    }
    const viewport = globalThis.window.visualViewport;
    if (viewport === null || viewport === undefined) {
      return () => {
        // VisualViewport unavailable in this environment.
      };
    }

    const syncInset = (): void => {
      const next = computeKeyboardInsetPx(viewport);
      setKeyboardInsetPx((prev) => (prev === next ? prev : next));
    };

    syncInset();
    viewport.addEventListener("resize", syncInset);
    viewport.addEventListener("scroll", syncInset);

    return () => {
      viewport.removeEventListener("resize", syncInset);
      viewport.removeEventListener("scroll", syncInset);
    };
  }, []);

  return keyboardInsetPx;
};

interface SidebarPanelControllerOptions {
  containerWidth: number;
  defaultSidebarWidth: number;
  maxSidebarWidth: number;
  minSidebarWidth: number;
  onSidebarOpenChange: (nextOpen: boolean) => void;
  onSidebarWidthChange: ((widthPx: number) => void) | undefined;
  showDockedSidebar: boolean;
}

const useSidebarPanelController = ({
  containerWidth,
  defaultSidebarWidth,
  maxSidebarWidth,
  minSidebarWidth,
  onSidebarOpenChange,
  onSidebarWidthChange,
  showDockedSidebar,
}: SidebarPanelControllerOptions) => {
  const sidebarPanelRef = usePanelRef();
  const initialClampedWidth = clampSidebarWidthPx(
    defaultSidebarWidth,
    containerWidth,
    {
      maxSidebarWidth,
      minSidebarWidth,
      minWorkspaceWidth: APP_SHELL_DEFAULTS.minWorkspaceWidth,
    }
  );
  const [sidebarWidthPx, setSidebarWidthPx] =
    useState<number>(initialClampedWidth);
  const sidebarWidthRef = useRef<number>(initialClampedWidth);

  const maxAllowedByContainer = Math.max(1, Math.floor(containerWidth * 0.5));
  const clampedMaxSidebarWidth = clampSidebarWidthPx(
    maxSidebarWidth,
    containerWidth,
    {
      maxSidebarWidth,
      minSidebarWidth,
      minWorkspaceWidth: APP_SHELL_DEFAULTS.minWorkspaceWidth,
    }
  );
  const effectiveMinSidebarWidth = Math.min(
    minSidebarWidth,
    maxAllowedByContainer
  );
  const effectiveMaxSidebarWidth = Math.max(
    effectiveMinSidebarWidth,
    Math.min(clampedMaxSidebarWidth, containerWidth)
  );

  const commitSidebarWidth = useCallback(
    (nextWidth: number) => {
      if (nextWidth === sidebarWidthRef.current) {
        return;
      }
      sidebarWidthRef.current = nextWidth;
      setSidebarWidthPx(nextWidth);
      onSidebarWidthChange?.(nextWidth);
    },
    [onSidebarWidthChange]
  );

  // Sync collapsible ResizablePanel with `showDockedSidebar` while keeping the workspace panel mounted.
  useEffect(() => {
    const panel = sidebarPanelRef.current;
    if (panel === null) {
      return;
    }
    if (showDockedSidebar) {
      if (panel.isCollapsed()) {
        panel.expand();
        if (panel.getSize().inPixels < effectiveMinSidebarWidth) {
          panel.resize(sidebarWidthRef.current);
        }
      }
    } else if (!panel.isCollapsed()) {
      panel.collapse();
    }
  }, [effectiveMinSidebarWidth, showDockedSidebar, sidebarPanelRef]);

  const handleSidebarPanelResize = useCallback(
    (
      panelSize: PanelSize,
      _id: string | number | undefined,
      prevPanelSize: PanelSize | undefined
    ) => {
      if (!showDockedSidebar || prevPanelSize === undefined) {
        return;
      }
      if (panelSize.asPercentage <= 0 && prevPanelSize.asPercentage > 0) {
        onSidebarOpenChange(false);
        return;
      }
      if (!Number.isFinite(panelSize.inPixels) || panelSize.inPixels <= 0) {
        return;
      }
      const nextWidth = clampSidebarWidthPx(
        Math.round(panelSize.inPixels),
        containerWidth,
        {
          maxSidebarWidth,
          minSidebarWidth,
          minWorkspaceWidth: APP_SHELL_DEFAULTS.minWorkspaceWidth,
        }
      );
      commitSidebarWidth(nextWidth);
    },
    [
      commitSidebarWidth,
      containerWidth,
      maxSidebarWidth,
      minSidebarWidth,
      onSidebarOpenChange,
      showDockedSidebar,
    ]
  );

  // Capture phase intercepts arrow keys before react-resizable-panels applies its default
  // percentage jump, ensuring deterministic 8px keyboard stepping aligned with specs/LAYOUT.md §4.3.
  const handleSidebarKeyDownCapture = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") {
        return;
      }
      event.preventDefault();
      event.stopPropagation();

      const clampOptions: SidebarWidthClampOptions = {
        maxSidebarWidth,
        minSidebarWidth,
        minWorkspaceWidth: APP_SHELL_DEFAULTS.minWorkspaceWidth,
      };
      const deltaSteps = event.key === "ArrowRight" ? 1 : -1;
      const nextWidth = stepSidebarWidthPx(
        sidebarWidthRef.current,
        deltaSteps,
        containerWidth,
        clampOptions
      );
      commitSidebarWidth(nextWidth);
      sidebarPanelRef.current?.resize(nextWidth);
    },
    [
      commitSidebarWidth,
      containerWidth,
      maxSidebarWidth,
      minSidebarWidth,
      sidebarPanelRef,
    ]
  );

  const handleSidebarReset = useCallback(() => {
    const resetWidth = clampSidebarWidthPx(
      defaultSidebarWidth,
      containerWidth,
      {
        maxSidebarWidth,
        minSidebarWidth,
        minWorkspaceWidth: APP_SHELL_DEFAULTS.minWorkspaceWidth,
      }
    );
    commitSidebarWidth(resetWidth);
    sidebarPanelRef.current?.resize(resetWidth);
  }, [
    commitSidebarWidth,
    containerWidth,
    defaultSidebarWidth,
    maxSidebarWidth,
    minSidebarWidth,
    sidebarPanelRef,
  ]);

  return {
    effectiveMaxSidebarWidth,
    effectiveMinSidebarWidth,
    handleSidebarKeyDownCapture,
    handleSidebarPanelResize,
    handleSidebarReset,
    initialClampedWidth,
    sidebarPanelRef,
    sidebarWidthPx,
  };
};

/** Read-only responsive and chrome state exposed by `AppShellContext`. */
export interface AppShellState {
  readonly breakpoint: ShellBreakpoint;
  readonly isCompact: boolean;
  readonly isDesktop: boolean;
  readonly isMobileDrawerOpen: boolean;
  readonly isSidebarOpen: boolean;
  readonly showDockedSidebar: boolean;
  readonly sidebarWidthPx: number;
  readonly trafficLightPlacement: MacTrafficLightPlacement;
  readonly wcoReserved: boolean;
}

/** Imperative sidebar and drawer actions exposed by `AppShellContext`. */
export interface AppShellActions {
  readonly openMobileDrawer: () => void;
  readonly setMobileDrawerOpen: (open: boolean) => void;
  readonly setSidebarOpen: (open: boolean) => void;
  readonly toggleSidebar: () => void;
}

/** Accessible metadata exposed by `AppShellContext`. */
export interface AppShellMeta {
  readonly toggleSidebarLabel: string;
}

/** Structured `state / actions / meta` context interface for composable `AppShell` primitives. */
export interface AppShellContextValue {
  readonly actions: AppShellActions;
  readonly meta: AppShellMeta;
  readonly state: AppShellState;
}

const AppShellContext = createContext<AppShellContextValue | null>(null);

/** Reads live `{ state, actions, meta }` from the enclosing `AppShell`. */
export const useAppShell = (): AppShellContextValue => {
  const ctx = use(AppShellContext);
  if (ctx === null) {
    throw new Error("useAppShell must be used inside an <AppShell> component.");
  }
  return ctx;
};

/** Props for the composable `AppShellSidebarTrigger` button. */
export interface AppShellSidebarTriggerProps extends Omit<
  ComponentProps<typeof Button>,
  "size" | "type" | "variant"
> {
  /** Override accessible label; defaults to the enclosing `AppShell`'s `toggleSidebarLabel`. */
  "aria-label"?: string;
  /** Optional custom icon or label; defaults to collapse/expand/menu Hugeicons. */
  children?: ReactNode;
  /** Button size preset. Defaults to `"icon-sm"`. */
  size?: ComponentProps<typeof Button>["size"];
  /** Button variant preset. Defaults to `"ghost"`. */
  variant?: ComponentProps<typeof Button>["variant"];
}

/**
 * Composable sidebar collapse/expand & mobile drawer trigger bound to `AppShellContext`.
 * Compose freely inside `<AppShellTitlebar>`, `<AppShellTitlebarSidebar>`, or any child slot.
 */
export const AppShellSidebarTrigger = ({
  "aria-label": ariaLabel,
  children,
  className,
  onClick,
  size = "icon-sm",
  variant = "ghost",
  ...props
}: AppShellSidebarTriggerProps) => {
  const { actions, meta, state } = useAppShell();
  const label = ariaLabel ?? meta.toggleSidebarLabel;

  if (state.isDesktop) {
    return (
      <Button
        aria-label={label}
        aria-pressed={state.isSidebarOpen}
        className={cn("shrink-0", className)}
        data-slot="app-shell-sidebar-toggle"
        onClick={(event) => {
          onClick?.(event);
          if (!event.defaultPrevented) {
            actions.toggleSidebar();
          }
        }}
        size={size}
        type="button"
        variant={variant}
        {...props}
      >
        {children ?? (
          <HugeiconsIcon
            aria-hidden="true"
            icon={state.isSidebarOpen ? PanelLeftCloseIcon : PanelLeftOpenIcon}
            strokeWidth={1.75}
          />
        )}
      </Button>
    );
  }

  return (
    <Button
      aria-expanded={state.isMobileDrawerOpen}
      aria-label={label}
      className={cn("shrink-0", className)}
      data-slot="app-shell-drawer-trigger"
      onClick={(event) => {
        onClick?.(event);
        if (!event.defaultPrevented) {
          actions.openMobileDrawer();
        }
      }}
      size={size}
      type="button"
      variant={variant}
      {...props}
    >
      {children ?? (
        <HugeiconsIcon
          aria-hidden="true"
          icon={Menu01Icon}
          strokeWidth={1.75}
        />
      )}
    </Button>
  );
};

/** Props for the composable `AppShellTitlebar` header container. */
export interface AppShellTitlebarProps {
  /** Composed titlebar zones (e.g., `<AppShellTitlebarSidebar>` + `<AppShellTitlebarMain>`). */
  children: ReactNode;
  /** Optional class name merged onto the `<header>` element. */
  className?: string;
}

/**
 * Composable fused top titlebar container that handles safe-area top padding,
 * Windows/Linux WCO right-side avoidance, and window drag regions.
 */
export const AppShellTitlebar = ({
  children,
  className,
}: AppShellTitlebarProps) => {
  const { state } = useAppShell();

  return (
    <header
      className={cn(
        "bg-sidebar text-sidebar-foreground shrink-0",
        state.isCompact ? "shell-safe-top" : undefined,
        state.wcoReserved ? "shell-titlebar-wco-right" : "pr-3",
        className
      )}
      data-slot="app-shell-titlebar"
    >
      <div className="shell-titlebar-drag flex h-[var(--shell-titlebar-height)] items-center">
        {children}
      </div>
    </header>
  );
};

/** Props for the composable `AppShellTitlebarSidebar` left-column titlebar zone. */
export interface AppShellTitlebarSidebarProps {
  /** Content aligned above the docked sidebar (e.g., brand mark + `<AppShellSidebarTrigger />`). */
  children: ReactNode;
  /** Optional class name merged onto the sidebar titlebar zone. */
  className?: string;
}

/**
 * Sidebar-aligned titlebar zone that dynamically tracks `sidebarWidthPx` while the desktop
 * sidebar is docked open and collapses smoothly to natural width when hidden or on mobile.
 */
export const AppShellTitlebarSidebar = ({
  children,
  className,
}: AppShellTitlebarSidebarProps) => {
  const { state } = useAppShell();

  let paddingStartClass = "pl-20";
  if (state.trafficLightPlacement === "none") {
    if (state.wcoReserved) {
      paddingStartClass = "shell-titlebar-wco-left";
    } else {
      paddingStartClass = state.showDockedSidebar ? "pl-4" : "pl-3";
    }
  }

  return (
    <div
      className={cn(
        "shell-titlebar-no-drag flex shrink-0 items-center gap-1.5",
        paddingStartClass,
        state.showDockedSidebar ? "pr-2" : "pr-1.5",
        className
      )}
      data-slot="app-shell-titlebar-sidebar"
      style={
        state.showDockedSidebar ? { width: state.sidebarWidthPx } : undefined
      }
    >
      {children}
    </div>
  );
};

/** Props for the composable `AppShellTitlebarMain` workspace-aligned titlebar zone. */
export interface AppShellTitlebarMainProps {
  /** Content aligned above the rounded workspace canvas (e.g., breadcrumb + trailing controls). */
  children: ReactNode;
  /** Optional class name merged onto the workspace titlebar zone. */
  className?: string;
}

/** Workspace-aligned titlebar zone starting flush with the main canvas edge. */
export const AppShellTitlebarMain = ({
  children,
  className,
}: AppShellTitlebarMainProps) => (
  <div
    className={cn(
      "flex min-w-0 flex-1 items-center justify-between gap-2 pl-1.5",
      className
    )}
    data-slot="app-shell-titlebar-main"
  >
    {children}
  </div>
);

/** Canonical Γ-frame responsive props for the pure-slot `AppShell` L4 layout. */
export interface AppShellFrameProps {
  /** Pure-slot sidebar content rendered in the desktop Γ rail and medium/compact Sheet drawer. */
  sidebar?: ReactNode;
  /**
   * Fully custom composed titlebar (e.g., `<AppShellTitlebar>` + `<AppShellTitlebarSidebar>` +
   * `<AppShellTitlebarMain>` + `<AppShellSidebarTrigger />`). Pass `null` to omit the titlebar.
   * When omitted (`undefined`), `AppShell` renders the default titlebar using `titlebarLeading/Center/Trailing`.
   */
  titlebar?: ReactNode;
  /** Disallow mixing legacy `sidebarContent` prop with canonical `AppShellFrameProps`. */
  sidebarContent?: never;
  /** Controlled desktop sidebar open state. */
  sidebarOpen?: boolean;
  /** Initial uncontrolled desktop sidebar open state. Defaults to `true`. */
  defaultSidebarOpen?: boolean;
  /** Fired when the desktop sidebar open state changes. */
  onSidebarOpenChange?: (open: boolean) => void;
  /** Accessible label for the sidebar toggle / drawer trigger button. Defaults to `"Toggle sidebar"`. */
  toggleSidebarLabel?: string;
  /** Leading titlebar slot for the default titlebar (ignored when custom `titlebar` is passed). */
  titlebarLeading?: ReactNode;
  /** Center titlebar slot for the default titlebar (ignored when custom `titlebar` is passed). */
  titlebarCenter?: ReactNode;
  /** Trailing titlebar slot for the default titlebar (ignored when custom `titlebar` is passed). */
  titlebarTrailing?: ReactNode;
  /** Compact (`< 600px`) bottom primary navigation pure slot. */
  mobileNav?: ReactNode;
  /** Hides `mobileNav` on compact immersive screens (chat, terminal, diff). Defaults to `false`. */
  mobileImmersive?: boolean;
  /** Optional class name merged onto the medium/compact navigation `SheetContent` (defaults to `"w-60"`). */
  mobileDrawerClassName?: string;
  /** Visually-hidden accessible title for the medium/compact navigation Sheet. Defaults to `"Navigation"`. */
  mobileDrawerTitle?: string;
  /** Controlled open state for the medium/compact navigation Sheet drawer. */
  mobileDrawerOpen?: boolean;
  /** Initial uncontrolled open state for the medium/compact navigation Sheet drawer. Defaults to `false`. */
  defaultMobileDrawerOpen?: boolean;
  /** Fired when the medium/compact navigation Sheet drawer opens or closes. */
  onMobileDrawerOpenChange?: (open: boolean) => void;
  /** Optional compact fullscreen overlay rendered inside the shell body (marks `<main>` `inert`). */
  mobileFullscreenOverlay?: ReactNode;
  /** Global `z-50` overlay layer (e.g., Settings modal Dialog) rendered as a stable sibling outside the workspace frame. */
  overlays?: ReactNode;
  /** Host platform controlling native window-chrome reservations. Auto-detected when omitted. */
  platform?: ShellPlatform;
  /** Fullscreen window state; dynamically releases macOS traffic-light reservation when `true`. Defaults to `false`. */
  isFullscreen?: boolean;
  /** Default desktop sidebar width in pixels. Defaults to `240`. */
  defaultSidebarWidth?: number;
  /** Minimum desktop sidebar width in pixels. Defaults to `216`. */
  minSidebarWidth?: number;
  /** Maximum desktop sidebar width in pixels. Defaults to `400`. */
  maxSidebarWidth?: number;
  /** Fired when the desktop sidebar width changes via drag, keyboard step, or double-click reset. */
  onSidebarWidthChange?: (widthPx: number) => void;
  /** Fired when the responsive container breakpoint changes (`compact | medium | expanded | wide`). */
  onBreakpointChange?: (breakpoint: ShellBreakpoint) => void;
  /** Accessible label for the desktop sidebar resize handle. Defaults to `"Resize sidebar"`. */
  sidebarResizeLabel?: string;
  /** Main workspace content mounted inside the `S1` workspace frame. */
  children: ReactNode;
  /** Optional class name merged onto the root shell container. */
  className?: string;
}

/**
 * Legacy Phase 1 compatibility props preserving zero-diff `apps/web` integration.
 * Scheduled for removal in `FEAT-05` after `apps/web` migrates to `AppShellFrameProps`.
 */
export interface AppShellLegacyProps {
  sidebar?: never;
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
  toggleSidebarLabel: string;
  sidebarHeader: ReactNode;
  sidebarContent: ReactNode;
  mobileLeadingAction?: ReactNode;
  headerTitle: ReactNode;
  headerActions?: ReactNode;
  isMacDesktop?: boolean;
  children: ReactNode;
}

/** Props for the pure-slot `AppShell` L4 spatial layout. */
export type AppShellProps = AppShellFrameProps | AppShellLegacyProps;

const isLegacyAppShellProps = (
  props: AppShellProps
): props is AppShellLegacyProps =>
  "sidebarContent" in props && props.sidebarContent !== undefined;

interface DefaultAppShellTitlebarProps {
  hasSidebar: boolean;
  titlebarCenter: ReactNode;
  titlebarLeading: ReactNode;
  titlebarTrailing: ReactNode;
}

const DefaultAppShellTitlebar = ({
  hasSidebar,
  titlebarCenter,
  titlebarLeading,
  titlebarTrailing,
}: DefaultAppShellTitlebarProps) => {
  const { state } = useAppShell();

  let titlebarPaddingStartClass = "pl-20";
  if (state.trafficLightPlacement === "none") {
    titlebarPaddingStartClass = state.wcoReserved
      ? "shell-titlebar-wco-left"
      : "pl-3";
  }

  return (
    <AppShellTitlebar className={titlebarPaddingStartClass}>
      <div className="flex min-w-0 flex-1 items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          {hasSidebar ? (
            <div className="shell-titlebar-no-drag shrink-0">
              <AppShellSidebarTrigger />
            </div>
          ) : null}

          {hasRenderableNode(titlebarLeading) ? (
            <div
              className="shell-titlebar-no-drag flex min-w-0 items-center gap-1.5"
              data-slot="app-shell-titlebar-leading"
            >
              {titlebarLeading}
            </div>
          ) : null}
        </div>

        {hasRenderableNode(titlebarCenter) ? (
          <div
            className="flex min-w-0 flex-1 items-center justify-center px-2"
            data-slot="app-shell-titlebar-center"
          >
            <div className="shell-titlebar-no-drag flex min-w-0 items-center">
              {titlebarCenter}
            </div>
          </div>
        ) : null}

        {hasRenderableNode(titlebarTrailing) ? (
          <div
            className="shell-titlebar-no-drag flex shrink-0 items-center gap-1.5"
            data-slot="app-shell-titlebar-trailing"
          >
            {titlebarTrailing}
          </div>
        ) : null}
      </div>
    </AppShellTitlebar>
  );
};

interface AppShellBodyProps {
  baseId: string;
  children: ReactNode;
  effectiveMaxSidebarWidth: number;
  effectiveMinSidebarWidth: number;
  hasCompactOverlay: boolean;
  hasSidebar: boolean;
  initialSidebarWidth: number;
  isCompact: boolean;
  isDesktop: boolean;
  isSidebarOpen: boolean;
  mobileFullscreenOverlay: ReactNode;
  onSidebarKeyDownCapture: (event: KeyboardEvent<HTMLDivElement>) => void;
  onSidebarPanelResize: (
    panelSize: PanelSize,
    id: string | number | undefined,
    prevPanelSize: PanelSize | undefined
  ) => void;
  onSidebarReset: () => void;
  showDockedSidebar: boolean;
  sidebar: ReactNode;
  sidebarPanelRef: ReturnType<typeof usePanelRef>;
  sidebarResizeLabel: string;
}

const AppShellBody = ({
  baseId,
  children,
  effectiveMaxSidebarWidth,
  effectiveMinSidebarWidth,
  hasCompactOverlay,
  hasSidebar,
  initialSidebarWidth,
  isCompact,
  isDesktop,
  isSidebarOpen,
  mobileFullscreenOverlay,
  onSidebarKeyDownCapture,
  onSidebarPanelResize,
  onSidebarReset,
  showDockedSidebar,
  sidebar,
  sidebarPanelRef,
  sidebarResizeLabel,
}: AppShellBodyProps) => {
  const frameInsetClass = isCompact
    ? undefined
    : cn("pr-1.5 pb-1.5", showDockedSidebar ? undefined : "pl-1.5");

  return (
    <div
      className="relative flex min-h-0 flex-1 overflow-hidden"
      data-slot="app-shell-body"
    >
      <ResizablePanelGroup className="min-h-0 flex-1" orientation="horizontal">
        {hasSidebar ? (
          <>
            <ResizablePanel
              collapsedSize={0}
              collapsible
              defaultSize={showDockedSidebar ? initialSidebarWidth : 0}
              groupResizeBehavior="preserve-pixel-size"
              id={`${baseId}-sidebar`}
              key="sidebar"
              maxSize={effectiveMaxSidebarWidth}
              minSize={effectiveMinSidebarWidth}
              onResize={onSidebarPanelResize}
              panelRef={sidebarPanelRef}
            >
              {isDesktop ? (
                <aside
                  aria-hidden={!isSidebarOpen}
                  className="bg-sidebar text-sidebar-foreground flex h-full min-h-0 min-w-0 flex-col overflow-hidden"
                  data-slot="app-shell-sidebar"
                  inert={!isSidebarOpen || undefined}
                >
                  {sidebar}
                </aside>
              ) : null}
            </ResizablePanel>

            <ResizableHandle
              appearance="seamless"
              aria-label={sidebarResizeLabel}
              className={showDockedSidebar ? undefined : "hidden"}
              disableDoubleClick
              disabled={!showDockedSidebar}
              onDoubleClick={onSidebarReset}
              onKeyDownCapture={onSidebarKeyDownCapture}
            />
          </>
        ) : null}

        <ResizablePanel
          groupResizeBehavior="preserve-relative-size"
          id={`${baseId}-workspace`}
          key="workspace"
        >
          <div
            className={cn(
              "flex h-full min-h-0 min-w-0 flex-1 flex-col",
              frameInsetClass
            )}
            data-slot="app-shell-workspace-frame"
          >
            <main
              className={cn(
                "bg-background text-foreground flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden",
                isCompact
                  ? undefined
                  : "border-hairline rounded-[var(--shell-radius)] border"
              )}
              data-slot="app-shell-workspace"
              inert={hasCompactOverlay || undefined}
            >
              {children}
            </main>
          </div>
        </ResizablePanel>
      </ResizablePanelGroup>

      {hasCompactOverlay ? (
        <div
          className="bg-background text-foreground absolute inset-0 z-20 flex min-h-0 flex-col overflow-hidden"
          data-slot="app-shell-mobile-overlay"
        >
          {mobileFullscreenOverlay}
        </div>
      ) : null}
    </div>
  );
};

const AppShellLegacy = ({
  sidebarOpen,
  onToggleSidebar,
  toggleSidebarLabel,
  sidebarHeader,
  sidebarContent,
  mobileLeadingAction,
  headerTitle,
  headerActions,
  isMacDesktop,
  children,
}: AppShellLegacyProps) => {
  const resolvedMacDesktop = isMacDesktop ?? detectMacDesktopShell();
  let legacyHeaderPaddingStartClass = "pl-4";
  if (!sidebarOpen) {
    legacyHeaderPaddingStartClass = resolvedMacDesktop
      ? "pl-4 md:pl-21"
      : "shell-titlebar-wco-left";
  }

  return (
    <div className="bg-background text-foreground flex min-h-dvh">
      {sidebarOpen ? (
        <aside className="border-sidebar-border bg-sidebar text-sidebar-foreground hidden w-72 shrink-0 flex-col border-r md:flex">
          <div
            className={cn(
              "border-sidebar-border shell-titlebar-drag flex min-h-11 items-center justify-between gap-2 border-b pr-3 md:h-11",
              resolvedMacDesktop ? "pl-21" : "shell-titlebar-wco-left"
            )}
          >
            {sidebarHeader}
          </div>
          <div className="flex flex-1 flex-col gap-3 overflow-y-auto p-3">
            {sidebarContent}
          </div>
        </aside>
      ) : null}

      <div className="flex min-w-0 flex-1 flex-col">
        <header
          className={cn(
            "border-border bg-card shell-titlebar-drag shell-titlebar-wco-right flex min-h-11 flex-wrap items-center justify-between gap-x-2 gap-y-1.5 border-b py-1.5 md:h-11 md:flex-nowrap md:py-0",
            legacyHeaderPaddingStartClass
          )}
        >
          <div className="flex min-w-0 items-center gap-2">
            <div className="shell-titlebar-no-drag hidden md:inline-flex">
              <Button
                aria-label={toggleSidebarLabel}
                onClick={onToggleSidebar}
                size="icon-sm"
                type="button"
                variant="ghost"
              >
                {sidebarOpen ? (
                  <HugeiconsIcon
                    aria-hidden="true"
                    icon={PanelLeftCloseIcon}
                    strokeWidth={2}
                  />
                ) : (
                  <HugeiconsIcon
                    aria-hidden="true"
                    icon={PanelLeftOpenIcon}
                    strokeWidth={2}
                  />
                )}
              </Button>
            </div>
            {mobileLeadingAction === undefined ? null : (
              <div className="shell-titlebar-no-drag md:hidden">
                {mobileLeadingAction}
              </div>
            )}
            <div className="flex min-w-0 flex-col leading-tight">
              {headerTitle}
            </div>
          </div>

          {headerActions === undefined ? null : (
            <div className="shell-titlebar-no-drag flex flex-wrap items-center gap-2 md:shrink-0 md:flex-nowrap">
              {headerActions}
            </div>
          )}
        </header>

        <main className="flex-1 overflow-y-auto p-4">{children}</main>
      </div>
    </div>
  );
};

interface AppShellMobileDrawerProps {
  drawerClassName: string | undefined;
  mobileDrawerTitle: string;
  onOpenChange: (open: boolean) => void;
  open: boolean;
  sidebar: ReactNode;
}

const AppShellMobileDrawer = ({
  drawerClassName,
  mobileDrawerTitle,
  onOpenChange,
  open,
  sidebar,
}: AppShellMobileDrawerProps) => (
  <Sheet onOpenChange={onOpenChange} open={open}>
    <SheetContent
      className={cn("w-60", drawerClassName)}
      showCloseButton={false}
      side="left"
    >
      <SheetTitle className="sr-only">{mobileDrawerTitle}</SheetTitle>
      <div
        className="bg-sidebar text-sidebar-foreground flex h-full min-h-0 flex-col overscroll-contain"
        data-slot="app-shell-drawer-body"
      >
        {sidebar}
      </div>
    </SheetContent>
  </Sheet>
);

const resolveNormalizedFrameConfig = (props: AppShellFrameProps) => ({
  defaultMobileDrawerOpen: props.defaultMobileDrawerOpen ?? false,
  defaultSidebarOpen: props.defaultSidebarOpen ?? true,
  defaultSidebarWidth:
    props.defaultSidebarWidth ?? APP_SHELL_DEFAULTS.sidebarWidth,
  isFullscreen: props.isFullscreen ?? false,
  maxSidebarWidth: props.maxSidebarWidth ?? APP_SHELL_DEFAULTS.sidebarMaxWidth,
  minSidebarWidth: props.minSidebarWidth ?? APP_SHELL_DEFAULTS.sidebarMinWidth,
  mobileDrawerClassName: props.mobileDrawerClassName,
  mobileDrawerTitle: props.mobileDrawerTitle ?? "Navigation",
  mobileImmersive: props.mobileImmersive ?? false,
  platform: props.platform ?? detectShellPlatform(),
  sidebarResizeLabel: props.sidebarResizeLabel ?? "Resize sidebar",
  toggleSidebarLabel: props.toggleSidebarLabel ?? "Toggle sidebar",
});

const AppShellFrame = (props: AppShellFrameProps) => {
  const {
    children,
    className,
    mobileDrawerOpen: controlledMobileDrawerOpen,
    mobileFullscreenOverlay,
    mobileNav,
    onBreakpointChange,
    onMobileDrawerOpenChange,
    onSidebarOpenChange,
    onSidebarWidthChange,
    overlays,
    sidebar,
    sidebarOpen: controlledSidebarOpen,
    titlebar,
    titlebarCenter,
    titlebarLeading,
    titlebarTrailing,
  } = props;
  const config = resolveNormalizedFrameConfig(props);

  const baseId = useId();
  const rootRef = useRef<HTMLDivElement | null>(null);

  const viewportSize = useShellViewportSize(rootRef);
  const keyboardInsetPx = useVisualViewportKeyboardInset();

  const [isSidebarOpen, setSidebarOpen] = useControllableBoolean(
    controlledSidebarOpen,
    config.defaultSidebarOpen,
    onSidebarOpenChange
  );
  const [isMobileDrawerOpen, setMobileDrawerOpen] = useControllableBoolean(
    controlledMobileDrawerOpen,
    config.defaultMobileDrawerOpen,
    onMobileDrawerOpenChange
  );

  const hasSidebar = sidebar !== undefined;
  const breakpoint: ShellBreakpoint = resolveShellBreakpoint(
    viewportSize.width
  );

  useEffect(() => {
    onBreakpointChange?.(breakpoint);
  }, [breakpoint, onBreakpointChange]);
  const isDesktop = breakpoint === "expanded" || breakpoint === "wide";
  const isCompact = breakpoint === "compact";
  const shortWindow = isShortShellWindow(viewportSize.height);
  const showDockedSidebar = isDesktop && hasSidebar && isSidebarOpen;
  const trafficLightPlacement = resolveMacTrafficLightPlacement(
    config.platform,
    breakpoint,
    hasSidebar && isSidebarOpen,
    config.isFullscreen
  );
  const wcoReserved =
    !isCompact &&
    config.platform === "win-linux-desktop" &&
    !config.isFullscreen;
  const hasCompactOverlay =
    isCompact && hasRenderableNode(mobileFullscreenOverlay);
  const showMobileNav =
    isCompact && !config.mobileImmersive && hasRenderableNode(mobileNav);

  const sidebarController = useSidebarPanelController({
    containerWidth: viewportSize.width,
    defaultSidebarWidth: config.defaultSidebarWidth,
    maxSidebarWidth: config.maxSidebarWidth,
    minSidebarWidth: config.minSidebarWidth,
    onSidebarOpenChange: setSidebarOpen,
    onSidebarWidthChange,
    showDockedSidebar,
  });

  const handleToggleSidebar = useCallback(() => {
    setSidebarOpen(!isSidebarOpen);
  }, [isSidebarOpen, setSidebarOpen]);

  const handleOpenMobileDrawer = useCallback(() => {
    setMobileDrawerOpen(true);
  }, [setMobileDrawerOpen]);

  const rootStyle: ShellRootStyle = {
    "--shell-keyboard-inset": `${isCompact ? keyboardInsetPx : 0}px`,
  };

  const { toggleSidebarLabel } = config;
  const { sidebarWidthPx } = sidebarController;

  const contextValue = useMemo<AppShellContextValue>(
    () => ({
      actions: {
        openMobileDrawer: handleOpenMobileDrawer,
        setMobileDrawerOpen,
        setSidebarOpen,
        toggleSidebar: handleToggleSidebar,
      },
      meta: {
        toggleSidebarLabel,
      },
      state: {
        breakpoint,
        isCompact,
        isDesktop,
        isMobileDrawerOpen: !isDesktop && isMobileDrawerOpen,
        isSidebarOpen,
        showDockedSidebar,
        sidebarWidthPx,
        trafficLightPlacement,
        wcoReserved,
      },
    }),
    [
      breakpoint,
      handleOpenMobileDrawer,
      handleToggleSidebar,
      isCompact,
      isDesktop,
      isMobileDrawerOpen,
      isSidebarOpen,
      setMobileDrawerOpen,
      setSidebarOpen,
      showDockedSidebar,
      sidebarWidthPx,
      toggleSidebarLabel,
      trafficLightPlacement,
      wcoReserved,
    ]
  );

  return (
    <AppShellContext value={contextValue}>
      <div
        className={cn(
          "bg-sidebar text-sidebar-foreground flex h-dvh min-h-0 flex-col overflow-hidden",
          className
        )}
        data-breakpoint={breakpoint}
        data-platform={config.platform}
        data-short-window={toDataBool(shortWindow)}
        data-sidebar-open={toDataBool(isSidebarOpen)}
        data-sidebar-width={sidebarController.sidebarWidthPx}
        data-slot="app-shell"
        data-traffic-lights={trafficLightPlacement}
        data-wco-reserved={toDataBool(wcoReserved)}
        ref={rootRef}
        style={rootStyle}
      >
        {titlebar === undefined ? (
          <DefaultAppShellTitlebar
            hasSidebar={hasSidebar}
            titlebarCenter={titlebarCenter}
            titlebarLeading={titlebarLeading}
            titlebarTrailing={titlebarTrailing}
          />
        ) : (
          titlebar
        )}

        <AppShellBody
          baseId={baseId}
          effectiveMaxSidebarWidth={sidebarController.effectiveMaxSidebarWidth}
          effectiveMinSidebarWidth={sidebarController.effectiveMinSidebarWidth}
          hasCompactOverlay={hasCompactOverlay}
          hasSidebar={hasSidebar}
          initialSidebarWidth={sidebarController.initialClampedWidth}
          isCompact={isCompact}
          isDesktop={isDesktop}
          isSidebarOpen={isSidebarOpen}
          mobileFullscreenOverlay={mobileFullscreenOverlay}
          onSidebarKeyDownCapture={
            sidebarController.handleSidebarKeyDownCapture
          }
          onSidebarPanelResize={sidebarController.handleSidebarPanelResize}
          onSidebarReset={sidebarController.handleSidebarReset}
          showDockedSidebar={showDockedSidebar}
          sidebar={sidebar}
          sidebarPanelRef={sidebarController.sidebarPanelRef}
          sidebarResizeLabel={config.sidebarResizeLabel}
        >
          {children}
        </AppShellBody>

        {showMobileNav ? (
          <nav
            className="border-hairline bg-sidebar text-sidebar-foreground shell-safe-bottom shrink-0 border-t"
            data-slot="app-shell-mobile-nav"
          >
            {mobileNav}
          </nav>
        ) : null}

        {!isDesktop && hasSidebar ? (
          <AppShellMobileDrawer
            drawerClassName={config.mobileDrawerClassName}
            mobileDrawerTitle={config.mobileDrawerTitle}
            onOpenChange={setMobileDrawerOpen}
            open={isMobileDrawerOpen}
            sidebar={sidebar}
          />
        ) : null}
      </div>

      {overlays}
    </AppShellContext>
  );
};

/**
 * Pure-slot responsive Γ-frame application shell (`L4`).
 *
 * Supports desktop resizable sidebar (`216–400px`, `8px` keyboard step, double-click reset),
 * medium Sheet drawer, compact mobile stack (`VisualViewport` keyboard inset + `mobileNav` +
 * `mobileFullscreenOverlay`), platform window-chrome reservations, and stable sibling `overlays`
 * without unmounting workspace `children`.
 */
export const AppShell = (props: AppShellProps) => {
  if (isLegacyAppShellProps(props)) {
    return <AppShellLegacy {...props} />;
  }
  return <AppShellFrame {...props} />;
};

export {
  APP_SHELL_DEFAULTS,
  clampSidebarWidthPx,
  isShortShellWindow,
  resolveMacTrafficLightPlacement,
  resolveShellBreakpoint,
  stepSidebarWidthPx,
} from "./app-shell.state";
export type {
  MacTrafficLightPlacement,
  ShellBreakpoint,
  ShellPlatform,
  SidebarStepOptions,
  SidebarWidthClampOptions,
} from "./app-shell.state";
