import type {
  AriaAttributes,
  KeyboardEventHandler,
  MouseEventHandler,
  PointerEventHandler,
  ReactNode,
  RefObject,
} from "react";
import {
  createContext,
  Fragment,
  isValidElement,
  use,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { createPortal } from "react-dom";

import { Button } from "../components/ui/button";
import { ScrollArea } from "../components/ui/scroll-area";
import { cn } from "../lib/utils";

const SHORT_WINDOW_MAX_HEIGHT_PX = 600;
const SCROLL_FADE_EPSILON_PX = 1;
const COARSE_POINTER_MEDIA_QUERY = "(pointer: coarse)";
const DEFAULT_PREVIEW_OPEN_DELAY_MS = 600;
const DEFAULT_PREVIEW_CLOSE_DELAY_MS = 300;
const PREVIEW_OFFSET_PX = 8;

/** Row density setting for `SidebarRail` (`"auto"` tracks `(pointer: coarse)`). */
export type SidebarDensity = "desktop" | "touch" | "auto";

/** Resolved concrete row density (`desktop` = `32px`, `touch` = `44px`). */
export type ResolvedSidebarDensity = "desktop" | "touch";

interface SidebarRailContextValue {
  density: ResolvedSidebarDensity;
  isShortWindow: boolean;
}

const SidebarRailContext = createContext<SidebarRailContextValue>({
  density: "desktop",
  isShortWindow: false,
});

interface ScrollFadeState {
  bottom: boolean;
  top: boolean;
}

const toDataBool = (value: boolean): "true" | "false" =>
  value ? "true" : "false";

const hasRenderableNode = (node: ReactNode): boolean =>
  node !== undefined && node !== null && node !== false;

const detectCoarsePointer = (): boolean => {
  if (
    globalThis.window === undefined ||
    typeof globalThis.window.matchMedia !== "function"
  ) {
    return false;
  }
  return globalThis.window.matchMedia(COARSE_POINTER_MEDIA_QUERY).matches;
};

const computeScrollFadeState = (element: HTMLElement): ScrollFadeState => {
  const { clientHeight, scrollHeight, scrollTop } = element;
  if (scrollHeight <= clientHeight + SCROLL_FADE_EPSILON_PX) {
    return { bottom: false, top: false };
  }
  return {
    bottom: scrollTop + clientHeight < scrollHeight - SCROLL_FADE_EPSILON_PX,
    top: scrollTop > SCROLL_FADE_EPSILON_PX,
  };
};

const subscribeCoarsePointer = (onStoreChange: () => void): (() => void) => {
  if (
    globalThis.window === undefined ||
    typeof globalThis.window.matchMedia !== "function"
  ) {
    return () => {
      // SSR has no media query listener.
    };
  }
  const mediaQuery = globalThis.window.matchMedia(COARSE_POINTER_MEDIA_QUERY);
  mediaQuery.addEventListener("change", onStoreChange);
  return () => {
    mediaQuery.removeEventListener("change", onStoreChange);
  };
};

const getCoarsePointerServerSnapshot = (): boolean => false;

const useResolvedSidebarDensity = (
  density: SidebarDensity
): ResolvedSidebarDensity => {
  const isCoarsePointer = useSyncExternalStore(
    subscribeCoarsePointer,
    detectCoarsePointer,
    getCoarsePointerServerSnapshot
  );

  if (density === "auto") {
    return isCoarsePointer ? "touch" : "desktop";
  }
  return density;
};

const useShortWindowRail = (
  rootRef: RefObject<HTMLDivElement | null>,
  override: boolean | undefined
): boolean => {
  const [observedShort, setObservedShort] = useState<boolean>(false);

  useEffect(() => {
    if (override !== undefined) {
      return () => {
        // Controlled override bypasses ResizeObserver measurement.
      };
    }

    const rootNode = rootRef.current;
    if (rootNode === null) {
      return () => {
        // Rail root unavailable before mount.
      };
    }

    const applyHeight = (height: number): void => {
      if (height <= 0) {
        return;
      }
      const nextShort = height <= SHORT_WINDOW_MAX_HEIGHT_PX;
      setObservedShort((prev) => (prev === nextShort ? prev : nextShort));
    };

    applyHeight(rootNode.getBoundingClientRect().height);

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver((entries) => {
        const latest = entries.at(-1);
        if (latest === undefined) {
          return;
        }
        applyHeight(latest.contentRect.height);
      });
      observer.observe(rootNode);
    }

    return () => {
      observer?.disconnect();
    };
  }, [override, rootRef]);

  return override ?? observedShort;
};

const useScrollEdgeFades = (
  scrollRootRef: RefObject<HTMLDivElement | null>,
  contentRef: RefObject<HTMLDivElement | null>
): ScrollFadeState => {
  const [fadeState, setFadeState] = useState<ScrollFadeState>({
    bottom: false,
    top: false,
  });

  useEffect(() => {
    const scrollNode =
      scrollRootRef.current?.querySelector<HTMLElement>(
        '[data-slot="scroll-area-viewport"]'
      ) ?? null;
    if (scrollNode === null) {
      return () => {
        // Scroll container unavailable before mount.
      };
    }

    const syncFades = (): void => {
      const next = computeScrollFadeState(scrollNode);
      setFadeState((prev) =>
        prev.top === next.top && prev.bottom === next.bottom ? prev : next
      );
    };

    syncFades();
    scrollNode.addEventListener("scroll", syncFades, { passive: true });

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(syncFades);
      observer.observe(scrollNode);
      if (contentRef.current !== null) {
        observer.observe(contentRef.current);
      }
    }

    return () => {
      scrollNode.removeEventListener("scroll", syncFades);
      observer?.disconnect();
    };
  }, [contentRef, scrollRootRef]);

  return fadeState;
};

const ROVING_TRIGGER_SELECTOR =
  '[data-slot="sidebar-item-trigger"]:not([disabled]):not([aria-disabled="true"]), [data-slot="sidebar-group-toggle"]:not([disabled]):not([aria-disabled="true"])';

const getRovingTriggers = (railContent: Element): HTMLElement[] => [
  ...railContent.querySelectorAll<HTMLElement>(ROVING_TRIGGER_SELECTOR),
];

const syncRovingTabIndex = (
  railContent: Element,
  preferred: HTMLElement | null
): void => {
  const triggers = getRovingTriggers(railContent);
  if (triggers.length === 0) {
    return;
  }
  const activeTarget =
    (preferred !== null && triggers.includes(preferred) ? preferred : null) ??
    triggers.find((el) => el.dataset.active === "true") ??
    triggers[0] ??
    null;

  for (const trigger of triggers) {
    trigger.tabIndex = trigger === activeTarget ? 0 : -1;
  }
};

const useRovingTabIndex = (contentRef: RefObject<HTMLDivElement | null>) => {
  const lastFocusedRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const contentNode = contentRef.current;
    if (contentNode === null) {
      return () => {
        // Content container unavailable before mount.
      };
    }

    syncRovingTabIndex(contentNode, null);

    const handleTargetActivation = (event: Event): void => {
      if (!(event.target instanceof Element)) {
        return;
      }
      const trigger = event.target.closest<HTMLElement>(
        ROVING_TRIGGER_SELECTOR
      );
      if (trigger === null || !contentNode.contains(trigger)) {
        return;
      }
      lastFocusedRef.current = trigger;
      syncRovingTabIndex(contentNode, trigger);
    };

    contentNode.addEventListener("focusin", handleTargetActivation);
    contentNode.addEventListener("click", handleTargetActivation);

    let observer: MutationObserver | null = null;
    if (typeof MutationObserver !== "undefined") {
      observer = new MutationObserver((mutations) => {
        const focusInside =
          document.activeElement instanceof HTMLElement &&
          contentNode.contains(document.activeElement);
        const activeMutated = mutations.some(
          (m) => m.type === "attributes" && m.attributeName === "data-active"
        );
        if (activeMutated && !focusInside) {
          lastFocusedRef.current = null;
        }
        const preferred =
          focusInside && document.activeElement instanceof HTMLElement
            ? document.activeElement
            : lastFocusedRef.current;
        syncRovingTabIndex(contentNode, preferred);
      });
      // `tabindex` is excluded from `attributeFilter` so syncing never loops.
      observer.observe(contentNode, {
        attributeFilter: ["aria-disabled", "data-active", "disabled"],
        attributes: true,
        childList: true,
        subtree: true,
      });
    }

    return () => {
      contentNode.removeEventListener("focusin", handleTargetActivation);
      contentNode.removeEventListener("click", handleTargetActivation);
      observer?.disconnect();
    };
  }, [contentRef]);
};

const handleSidebarItemKeyDown: KeyboardEventHandler<HTMLElement> = (event) => {
  if (
    event.key !== "ArrowDown" &&
    event.key !== "ArrowUp" &&
    event.key !== "Home" &&
    event.key !== "End"
  ) {
    return;
  }
  const railContent = event.currentTarget.closest(
    '[data-slot="sidebar-rail-scroll-content"]'
  );
  if (railContent === null) {
    return;
  }
  const triggers = getRovingTriggers(railContent);
  const currentIndex = triggers.indexOf(event.currentTarget);
  if (currentIndex === -1 || triggers.length === 0) {
    return;
  }
  event.preventDefault();
  let nextIndex = currentIndex;
  if (event.key === "ArrowDown") {
    nextIndex = (currentIndex + 1) % triggers.length;
  } else if (event.key === "ArrowUp") {
    nextIndex = (currentIndex - 1 + triggers.length) % triggers.length;
  } else if (event.key === "Home") {
    nextIndex = 0;
  } else if (event.key === "End") {
    nextIndex = triggers.length - 1;
  }
  const nextTrigger = triggers[nextIndex];
  if (nextTrigger !== undefined) {
    syncRovingTabIndex(railContent, nextTrigger);
    nextTrigger.focus();
  }
};

/** Props for the pure-slot three-zone `SidebarRail` layout. */
export interface SidebarRailProps {
  /** Row density mode (`"desktop"` = 32px, `"touch"` = 44px, `"auto"` tracks `(pointer: coarse)`). Defaults to `"auto"`. */
  density?: SidebarDensity;
  /** Optional override for short-window (`<= 600px`) top-zone compaction; auto-measured via `ResizeObserver` when omitted. */
  shortWindow?: boolean;
  /** Zone 1 fixed header / quick-entry region that auto-compacts on short windows. */
  top?: ReactNode;
  /** Zone 2 scrollable navigation region with dynamic top/bottom edge-fade masks. */
  children: ReactNode;
  /** Zone 3 borderless fixed footer region (`min-h-[var(--shell-sidebar-footer-height)]`). */
  bottom?: ReactNode;
  /** Optional class name merged onto the root rail container. */
  className?: string;
}

/**
 * Pure-slot three-zone left navigation rail reusable across desktop `WorkspaceShell` and mobile `CompactShell` drawers.
 *
 * Implements Zone 1 (`top`, short-window compactable), Zone 2 (`children`, scroll-tracked
 * edge fades), and Zone 3 (`bottom`, borderless 48px footer).
 */
export const SidebarRail = ({
  density = "auto",
  shortWindow,
  top,
  children,
  bottom,
  className,
}: SidebarRailProps) => {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);

  const resolvedDensity = useResolvedSidebarDensity(density);
  const isShortWindow = useShortWindowRail(rootRef, shortWindow);
  const fadeState = useScrollEdgeFades(scrollRef, contentRef);
  useRovingTabIndex(contentRef);

  const contextValue = useMemo<SidebarRailContextValue>(
    () => ({
      density: resolvedDensity,
      isShortWindow,
    }),
    [isShortWindow, resolvedDensity]
  );

  return (
    <SidebarRailContext value={contextValue}>
      <div
        className={cn(
          "bg-sidebar text-sidebar-foreground flex h-full min-h-0 flex-col overflow-hidden",
          className
        )}
        data-density={resolvedDensity}
        data-short-window={toDataBool(isShortWindow)}
        data-slot="sidebar-rail"
        ref={rootRef}
      >
        {hasRenderableNode(top) ? (
          <div
            className={cn(
              "flex shrink-0 flex-col",
              isShortWindow ? "gap-0.5 py-1" : "gap-1.5 py-2"
            )}
            data-compact-top={toDataBool(isShortWindow)}
            data-slot="sidebar-rail-top"
          >
            {top}
          </div>
        ) : null}

        <div
          className="flex min-h-0 flex-1 flex-col overflow-hidden"
          data-fade-bottom={toDataBool(fadeState.bottom)}
          data-fade-top={toDataBool(fadeState.top)}
          data-focus-tier="ambient"
          data-slot="sidebar-rail-scroll"
        >
          <ScrollArea
            className="min-h-0 flex-1 overscroll-contain [&_[data-slot=scroll-area-viewport]]:overscroll-contain"
            data-edge-fade="vertical"
            ref={scrollRef}
          >
            <div
              className="flex flex-col gap-3 py-1"
              data-slot="sidebar-rail-scroll-content"
              ref={contentRef}
            >
              {children}
            </div>
          </ScrollArea>
        </div>

        {/* Footer intentionally omits any top border/divider per specs/UI.md. */}
        {hasRenderableNode(bottom) ? (
          <div
            className="flex min-h-[var(--shell-sidebar-footer-height)] shrink-0 items-center px-4 py-2"
            data-slot="sidebar-rail-bottom"
          >
            {bottom}
          </div>
        ) : null}
      </div>
    </SidebarRailContext>
  );
};

/** Props for `SidebarGroup`, anchoring horizontal redlines at `x = 16px` (`px-4`). */
export interface SidebarGroupProps {
  /** Optional group header label aligned at `x = 16px`. */
  label?: ReactNode;
  /** Optional trailing header slot (e.g., count badge or quick-add trigger). */
  trailing?: ReactNode;
  /** Group navigation items and nested `SidebarBranch` containers. */
  children: ReactNode;
  /** Optional maximum visible rows before truncating with a toggle button (e.g. `5`), always keeping any active row visible. */
  maxVisible?: number;
  /** Controlled expanded state when `maxVisible` is set. */
  expanded?: boolean;
  /** Initial expanded state in uncontrolled truncation mode. Defaults to `false`. */
  defaultExpanded?: boolean;
  /** Called when the user toggles truncated rows open or closed. */
  onExpandedChange?: (expanded: boolean) => void;
  /** Custom label builder for the "Show more" trigger when truncated. */
  showMoreLabel?: (hiddenCount: number) => ReactNode;
  /** Custom label for the "Show less" trigger when expanded. */
  showLessLabel?: ReactNode;
  /** Optional accessible label for the group container. */
  "aria-label"?: string;
  /** Optional class name merged onto the group root (`px-4`). */
  className?: string;
}

const defaultShowMoreLabel = (hiddenCount: number): ReactNode =>
  `Show more (${hiddenCount})`;

const isNodeArray = (value: ReactNode): value is readonly ReactNode[] =>
  Array.isArray(value);

const flattenRenderableNodes = (node: ReactNode): ReactNode[] => {
  if (node === null || node === undefined || typeof node === "boolean") {
    return [];
  }
  if (isNodeArray(node)) {
    const out: ReactNode[] = [];
    for (const item of node) {
      out.push(...flattenRenderableNodes(item));
    }
    return out;
  }
  if (
    isValidElement<{ children?: ReactNode }>(node) &&
    node.type === Fragment
  ) {
    return flattenRenderableNodes(node.props.children);
  }
  return [node];
};

const isActiveRowElement = (node: ReactNode): boolean => {
  if (!isValidElement<{ active?: boolean; children?: ReactNode }>(node)) {
    return false;
  }
  if (node.props.active === true) {
    return true;
  }
  return flattenRenderableNodes(node.props.children).some((child) =>
    isActiveRowElement(child)
  );
};

/**
 * Horizontal redline container (`px-4` = `16px`) with `2px` (`gap-0.5`) vertical row spacing
 * and optional active-preserving row truncation (`maxVisible`, e.g., `5` rows + "Show more").
 */
export const SidebarGroup = ({
  label,
  trailing,
  children,
  maxVisible,
  expanded,
  defaultExpanded = false,
  onExpandedChange,
  showMoreLabel = defaultShowMoreLabel,
  showLessLabel = "Show less",
  "aria-label": ariaLabel,
  className,
}: SidebarGroupProps) => {
  const railContext = use(SidebarRailContext);
  const [uncontrolledExpanded, setUncontrolledExpanded] =
    useState(defaultExpanded);

  const hasHeader = hasRenderableNode(label) || hasRenderableNode(trailing);
  const isExpanded = expanded ?? uncontrolledExpanded;

  const setExpanded = (next: boolean): void => {
    if (expanded === undefined) {
      setUncontrolledExpanded(next);
    }
    onExpandedChange?.(next);
  };

  let renderedChildren: ReactNode = children;
  let toggleLabel: ReactNode = null;

  if (maxVisible !== undefined && maxVisible > 0) {
    const items = flattenRenderableNodes(children);
    if (items.length > maxVisible) {
      if (isExpanded) {
        renderedChildren = items;
        toggleLabel = showLessLabel;
      } else {
        const visible = items.slice(0, maxVisible);
        const overflowActive = items
          .slice(maxVisible)
          .filter((item) => isActiveRowElement(item));
        const combined = [...visible, ...overflowActive];
        const hiddenCount = items.length - combined.length;
        renderedChildren = combined;
        toggleLabel = hiddenCount > 0 ? showMoreLabel(hiddenCount) : null;
      }
    }
  }

  return (
    <section
      aria-label={ariaLabel}
      className={cn("px-4", className)}
      data-slot="sidebar-group"
    >
      {hasHeader ? (
        <div
          className="text-muted-foreground flex items-center justify-between gap-2 pb-1 text-xs font-medium"
          data-slot="sidebar-group-header"
        >
          <div className="min-w-0 flex-1 truncate">{label}</div>
          {hasRenderableNode(trailing) ? (
            <div
              className="flex shrink-0 items-center gap-1"
              data-slot="sidebar-group-trailing"
            >
              {trailing}
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="flex flex-col gap-0.5" data-slot="sidebar-group-list">
        {renderedChildren}
        {hasRenderableNode(toggleLabel) ? (
          <div className="-mx-2 flex min-w-0 items-center">
            <Button
              aria-expanded={isExpanded}
              className={cn(
                "text-muted-foreground hover:bg-sidebar-hover hover:text-sidebar-foreground min-w-0 flex-1 justify-start gap-2 rounded-md border-0 bg-clip-border px-2 text-xs font-normal",
                railContext.density === "touch" ? "h-11" : "h-8"
              )}
              data-slot="sidebar-group-toggle"
              onClick={() => {
                setExpanded(!isExpanded);
              }}
              onKeyDown={(event) => {
                if (event.key === "ArrowLeft" && isExpanded) {
                  event.preventDefault();
                  setExpanded(false);
                  return;
                }
                if (event.key === "ArrowRight" && !isExpanded) {
                  event.preventDefault();
                  setExpanded(true);
                  return;
                }
                handleSidebarItemKeyDown(event);
              }}
              type="button"
              variant="ghost"
            >
              {toggleLabel}
            </Button>
          </div>
        ) : null}
      </div>
    </section>
  );
};

/** Shared props for interactive, linked, or static sidebar navigation rows. */
export interface SidebarItemProps {
  /** Primary label rendered starting at `x = 40px` (or `x = 64px` in `SidebarChildItem`). */
  children: ReactNode;
  /** Leading 16px icon slot anchored at `x = 16px` (`x = 40px` in `SidebarChildItem`). */
  icon?: ReactNode;
  /** Inline micro-badge placed immediately after the label (e.g., collapsed child `+N`). */
  badge?: ReactNode;
  /** Non-interactive trailing metadata/status slot inside the trigger surface. */
  trailing?: ReactNode;
  /** Interactive trailing action (e.g., `···` button) rendered as a sibling to avoid nested `<button>`. */
  trailingAction?: ReactNode;
  /** Optional strictly read-only hover preview shown after `previewOpenDelay` on fine pointers (skipped on touch). */
  preview?: ReactNode;
  /** Hover delay before opening read-only `preview` in ms. Defaults to `600`. */
  previewOpenDelay?: number;
  /** Leave delay before closing read-only `preview` in ms. Defaults to `300`. */
  previewCloseDelay?: number;
  /** Marks the row as active/selected. */
  active?: boolean;
  /** Optional per-item density override; defaults to the enclosing `SidebarRail` density. */
  density?: ResolvedSidebarDensity;
  /** Disables button or link interaction when `true`. */
  disabled?: boolean;
  /** Renders a native `<a>` navigation link when provided. */
  href?: string;
  /** Link target attribute when `href` is provided. */
  target?: string;
  /** Link rel attribute when `href` is provided. */
  rel?: string;
  /** Click handler; renders a borderless `<Button variant="ghost">` row when set without `href`. */
  onClick?: MouseEventHandler<HTMLElement>;
  /** Optional accessible label for the row trigger. */
  "aria-label"?: string;
  /** Optional `aria-expanded` state for collapsible parent items with nested `SidebarBranch` rows. */
  "aria-expanded"?: AriaAttributes["aria-expanded"];
  /** Optional `aria-current` override; defaults to `"page"` when `active` is `true`. */
  "aria-current"?: AriaAttributes["aria-current"];
  /** Optional class name merged onto the row container. */
  className?: string;
}

interface SidebarRowInteractiveProps {
  active: boolean;
  ariaCurrent: AriaAttributes["aria-current"];
  ariaExpanded?: AriaAttributes["aria-expanded"];
  ariaLabel: string | undefined;
  badge: ReactNode;
  children: ReactNode;
  density: ResolvedSidebarDensity;
  disabled: boolean;
  href: string | undefined;
  icon: ReactNode;
  leadingSpacer: boolean;
  onClick: MouseEventHandler<HTMLElement> | undefined;
  rel: string | undefined;
  target: string | undefined;
  trailing: ReactNode;
}

const SidebarRowTrigger = ({
  active,
  ariaCurrent,
  ariaExpanded,
  ariaLabel,
  badge,
  children,
  density,
  disabled,
  href,
  icon,
  leadingSpacer,
  onClick,
  rel,
  target,
  trailing,
}: SidebarRowInteractiveProps) => {
  const heightClass = density === "touch" ? "h-11" : "h-8";
  const resolvedAriaCurrent = ariaCurrent ?? (active ? "page" : undefined);

  const rowContent = (
    <>
      {leadingSpacer ? (
        <span
          aria-hidden="true"
          className="w-4 shrink-0"
          data-slot="sidebar-child-spacer"
        />
      ) : null}
      {hasRenderableNode(icon) ? (
        <span
          aria-hidden="true"
          className="inline-flex size-4 shrink-0 items-center justify-center"
          data-slot="sidebar-item-icon"
        >
          {icon}
        </span>
      ) : null}
      <span
        className="min-w-0 flex-1 truncate text-left"
        data-slot="sidebar-item-label"
      >
        {children}
      </span>
      {hasRenderableNode(badge) ? (
        <span
          className="inline-flex shrink-0 items-center gap-1"
          data-slot="sidebar-item-badge"
        >
          {badge}
        </span>
      ) : null}
      {hasRenderableNode(trailing) ? (
        <span
          className="text-muted-foreground inline-flex shrink-0 items-center gap-1 text-xs"
          data-slot="sidebar-item-trailing"
        >
          {trailing}
        </span>
      ) : null}
    </>
  );

  if (href !== undefined) {
    return (
      <a
        aria-current={resolvedAriaCurrent}
        aria-disabled={disabled ? "true" : undefined}
        aria-expanded={ariaExpanded}
        aria-label={ariaLabel}
        className={cn(
          "text-sidebar-foreground hover:bg-sidebar-hover hover:text-sidebar-foreground data-[active=true]:bg-sidebar-accent data-[active=true]:hover:bg-sidebar-accent data-[active=true]:text-sidebar-accent-foreground inline-flex min-w-0 flex-1 cursor-default items-center justify-start gap-2 rounded-md border-0 px-2 text-sm font-normal whitespace-nowrap transition-colors outline-none select-none data-[active=true]:font-medium",
          heightClass,
          disabled ? "pointer-events-none opacity-50" : undefined
        )}
        data-active={active ? "true" : undefined}
        data-slot="sidebar-item-trigger"
        href={href}
        onClick={onClick}
        onKeyDown={handleSidebarItemKeyDown}
        rel={rel}
        tabIndex={disabled ? -1 : undefined}
        target={target}
      >
        {rowContent}
      </a>
    );
  }

  if (onClick !== undefined) {
    return (
      <Button
        aria-current={resolvedAriaCurrent}
        aria-expanded={ariaExpanded}
        aria-label={ariaLabel}
        className={cn(
          "text-sidebar-foreground hover:bg-sidebar-hover hover:text-sidebar-foreground data-[active=true]:bg-sidebar-accent data-[active=true]:hover:bg-sidebar-accent data-[active=true]:text-sidebar-accent-foreground min-w-0 flex-1 justify-start gap-2 rounded-md border-0 bg-clip-border px-2 text-sm font-normal data-[active=true]:font-medium",
          heightClass
        )}
        data-active={active ? "true" : undefined}
        data-slot="sidebar-item-trigger"
        disabled={disabled}
        onClick={onClick}
        onKeyDown={handleSidebarItemKeyDown}
        tabIndex={disabled ? -1 : undefined}
        type="button"
        variant="ghost"
      >
        {rowContent}
      </Button>
    );
  }

  return (
    <div
      className={cn(
        "text-sidebar-foreground data-[active=true]:bg-sidebar-accent data-[active=true]:text-sidebar-accent-foreground inline-flex min-w-0 flex-1 items-center justify-start gap-2 rounded-md border-0 px-2 text-sm font-normal whitespace-nowrap select-none data-[active=true]:font-medium",
        heightClass
      )}
      data-active={active ? "true" : undefined}
      data-slot="sidebar-item-surface"
    >
      {rowContent}
    </div>
  );
};

interface HoverPreviewState {
  open: boolean;
  position: { left: number; top: number };
  closeImmediately: () => void;
  handlePointerEnter: PointerEventHandler<HTMLElement>;
  handlePointerLeave: PointerEventHandler<HTMLElement>;
}

const useHoverPreview = (
  anchorRef: RefObject<HTMLDivElement | null>,
  enabled: boolean,
  openDelay: number,
  closeDelay: number
): HoverPreviewState => {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<{ left: number; top: number }>({
    left: 0,
    top: 0,
  });
  const openTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const cancelTimers = useCallback((): void => {
    if (openTimerRef.current !== null) {
      clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
    if (closeTimerRef.current !== null) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const closeImmediately = useCallback((): void => {
    cancelTimers();
    setOpen(false);
  }, [cancelTimers]);

  useEffect(() => {
    if (!enabled) {
      cancelTimers();
    }
    return cancelTimers;
  }, [cancelTimers, enabled]);

  const effectiveOpen = enabled && open;

  useEffect(() => {
    if (!effectiveOpen || globalThis.window === undefined) {
      return () => {
        // No Escape listener needed while closed.
      };
    }
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        closeImmediately();
      }
    };
    globalThis.window.addEventListener("keydown", handleKeyDown);
    return () => {
      globalThis.window.removeEventListener("keydown", handleKeyDown);
    };
  }, [closeImmediately, effectiveOpen]);

  const handlePointerEnter: PointerEventHandler<HTMLElement> = (event) => {
    if (!enabled || event.pointerType === "touch") {
      return;
    }
    if (closeTimerRef.current !== null) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    if (effectiveOpen || openTimerRef.current !== null) {
      return;
    }
    openTimerRef.current = setTimeout(() => {
      openTimerRef.current = null;
      const rect = anchorRef.current?.getBoundingClientRect();
      if (rect !== undefined) {
        setPosition({ left: rect.right + PREVIEW_OFFSET_PX, top: rect.top });
      }
      setOpen(true);
    }, openDelay);
  };

  const handlePointerLeave: PointerEventHandler<HTMLElement> = (event) => {
    if (!enabled || event.pointerType === "touch") {
      return;
    }
    if (openTimerRef.current !== null) {
      clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
    if (!effectiveOpen) {
      return;
    }
    closeTimerRef.current = setTimeout(() => {
      closeTimerRef.current = null;
      setOpen(false);
    }, closeDelay);
  };

  return {
    closeImmediately,
    handlePointerEnter,
    handlePointerLeave,
    open: effectiveOpen,
    position,
  };
};

/**
 * Primary navigation row aligned to `x = 8px` pill (`-mx-2`), `x = 16px` icon (`size-4`, center `24px`),
 * and `x = 40px` label (`16 + 16 + 8`).
 *
 * Sibling `trailingAction` is mounted outside the primary trigger to guarantee zero nested `<button>` elements.
 * Optional `preview` renders a strictly read-only floating card (`600ms` open / `300ms` close) on fine pointers.
 */
export const SidebarItem = ({
  children,
  icon,
  badge,
  trailing,
  trailingAction,
  preview,
  previewOpenDelay = DEFAULT_PREVIEW_OPEN_DELAY_MS,
  previewCloseDelay = DEFAULT_PREVIEW_CLOSE_DELAY_MS,
  active = false,
  density,
  disabled = false,
  href,
  target,
  rel,
  onClick,
  "aria-label": ariaLabel,
  "aria-expanded": ariaExpanded,
  "aria-current": ariaCurrent,
  className,
}: SidebarItemProps) => {
  const railContext = use(SidebarRailContext);
  const rowRef = useRef<HTMLDivElement | null>(null);
  const resolvedDensity = density ?? railContext.density;
  const hasTrailingAction = hasRenderableNode(trailingAction);
  const previewEnabled =
    hasRenderableNode(preview) && resolvedDensity !== "touch";

  const hoverPreview = useHoverPreview(
    rowRef,
    previewEnabled,
    previewOpenDelay,
    previewCloseDelay
  );

  const handleRowClick: MouseEventHandler<HTMLElement> | undefined =
    onClick === undefined
      ? undefined
      : (event) => {
          hoverPreview.closeImmediately();
          onClick(event);
        };

  return (
    <>
      {/* Never combine `-mx-2` with `w-full`; flex stretch keeps the 8px outset exact inside `px-4` groups. */}
      <div
        className={cn(
          "group/sidebar-item relative -mx-2 flex min-w-0 items-center rounded-md",
          hasTrailingAction
            ? "hover:bg-sidebar-hover data-[active=true]:bg-sidebar-accent data-[active=true]:hover:bg-sidebar-accent"
            : undefined,
          className
        )}
        data-active={active ? "true" : undefined}
        data-density={resolvedDensity}
        data-slot="sidebar-item"
        onPointerEnter={hoverPreview.handlePointerEnter}
        onPointerLeave={hoverPreview.handlePointerLeave}
        ref={rowRef}
      >
        <SidebarRowTrigger
          active={active}
          ariaCurrent={ariaCurrent}
          ariaExpanded={ariaExpanded}
          ariaLabel={ariaLabel}
          badge={badge}
          density={resolvedDensity}
          disabled={disabled}
          href={href}
          icon={icon}
          leadingSpacer={false}
          onClick={handleRowClick}
          rel={rel}
          target={target}
          trailing={trailing}
        >
          {children}
        </SidebarRowTrigger>

        {hasTrailingAction ? (
          <div
            className="flex shrink-0 items-center pr-1"
            data-slot="sidebar-item-action"
            onPointerDown={() => {
              hoverPreview.closeImmediately();
            }}
          >
            {trailingAction}
          </div>
        ) : null}
      </div>

      {previewEnabled && hoverPreview.open && globalThis.document !== undefined
        ? createPortal(
            <div
              className="bg-popover text-popover-foreground border-border fixed z-50 w-72 rounded-lg border p-3 text-xs shadow-md"
              data-slot="sidebar-item-preview"
              onPointerEnter={hoverPreview.handlePointerEnter}
              onPointerLeave={hoverPreview.handlePointerLeave}
              role="tooltip"
              style={{
                left: `${hoverPreview.position.left}px`,
                top: `${hoverPreview.position.top}px`,
              }}
            >
              {preview}
            </div>,
            globalThis.document.body
          )
        : null}
    </>
  );
};

/** Props for `SidebarBranch`, grouping nested `SidebarChildItem` rows under a parent row. */
export interface SidebarBranchProps {
  /** Nested `SidebarChildItem` rows. */
  children: ReactNode;
  /** Optional class name merged onto the branch wrapper. */
  className?: string;
}

/**
 * Container for nested child rows inside a `SidebarGroup`, preserving `gap-0.5` (`2px`) rhythm
 * and anchoring `left-2` branch connectors at `x = 24px`.
 */
export const SidebarBranch = ({ children, className }: SidebarBranchProps) => (
  <div
    className={cn("relative flex flex-col gap-0.5", className)}
    data-slot="sidebar-branch"
  >
    {children}
  </div>
);

/** Props for `SidebarChildItem`, extending `SidebarItemProps` with branch termination control. */
export interface SidebarChildItemProps extends SidebarItemProps {
  /** Terminates the `x = 24px` vertical branch trunk cleanly at vertical midpoint (`h-1/2`). Defaults to `false`. */
  isLast?: boolean;
}

/**
 * Nested child navigation row aligned to `x = 8px` pill (`-mx-2`), `x = 24px` branch connector (`left-2`),
 * `x = 40px` child icon (`8 + 8 + 16 + 8`), and `x = 64px` child label (`40 + 16 + 8`).
 */
export const SidebarChildItem = ({
  children,
  icon,
  badge,
  trailing,
  trailingAction,
  active = false,
  density,
  disabled = false,
  href,
  target,
  rel,
  onClick,
  isLast = false,
  "aria-label": ariaLabel,
  "aria-current": ariaCurrent,
  className,
}: SidebarChildItemProps) => {
  const railContext = use(SidebarRailContext);
  const resolvedDensity = density ?? railContext.density;
  const hasTrailingAction = hasRenderableNode(trailingAction);

  return (
    <div
      className={cn("relative", className)}
      data-active={active ? "true" : undefined}
      data-density={resolvedDensity}
      data-last={toDataBool(isLast)}
      data-slot="sidebar-child-item"
    >
      <div
        className={cn(
          "group/sidebar-child-row relative -mx-2 flex min-w-0 items-center rounded-md",
          hasTrailingAction
            ? "hover:bg-sidebar-hover data-[active=true]:bg-sidebar-accent data-[active=true]:hover:bg-sidebar-accent"
            : undefined
        )}
        data-active={active ? "true" : undefined}
        data-slot="sidebar-child-row"
      >
        <SidebarRowTrigger
          active={active}
          ariaCurrent={ariaCurrent}
          ariaLabel={ariaLabel}
          badge={badge}
          density={resolvedDensity}
          disabled={disabled}
          href={href}
          icon={icon}
          leadingSpacer
          onClick={onClick}
          rel={rel}
          target={target}
          trailing={trailing}
        >
          {children}
        </SidebarRowTrigger>

        {hasTrailingAction ? (
          <div
            className="flex shrink-0 items-center pr-1"
            data-slot="sidebar-item-action"
          >
            {trailingAction}
          </div>
        ) : null}
      </div>

      {/* Anchored at `left-2` inside `px-4` group (16 + 8 = 24px) to drop directly from parent icon center. */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 left-2 w-3"
        data-last={toDataBool(isLast)}
        data-slot="sidebar-branch-connector"
      >
        {isLast ? (
          <span
            className="border-foreground/20 absolute top-0 left-0 h-1/2 w-full rounded-bl-[var(--shell-branch-elbow-radius)] border-b border-l"
            data-slot="sidebar-branch-elbow"
          />
        ) : (
          <>
            <span
              className="border-foreground/20 absolute top-0 -bottom-0.5 left-0 border-l"
              data-slot="sidebar-branch-trunk"
            />
            <span
              className="border-foreground/20 absolute top-1/4 left-0 h-1/4 w-full rounded-bl-[var(--shell-branch-elbow-radius)] border-b border-l"
              data-slot="sidebar-branch-elbow"
            />
          </>
        )}
      </span>
    </div>
  );
};
