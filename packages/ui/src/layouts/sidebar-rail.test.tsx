// @vitest-environment happy-dom

import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Button } from "../components/ui/button";
import {
  SidebarBranch,
  SidebarChildItem,
  SidebarGroup,
  SidebarItem,
  SidebarRail,
} from "./sidebar-rail";

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);

interface MockObserverRecord {
  notify: ResizeObserverCallback;
  observer: ResizeObserver;
  targets: Set<Element>;
}

const observerRecords: MockObserverRecord[] = [];
const OriginalResizeObserver = globalThis.ResizeObserver;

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

interface MockMediaQueryList {
  addEventListener: (type: string, listener: EventListener) => void;
  readonly matches: boolean;
  readonly media: string;
  removeEventListener: (type: string, listener: EventListener) => void;
}

interface MockMediaQueryController {
  dispatchChange: (matches: boolean) => void;
  list: MockMediaQueryList;
}

const createMockMediaQuery = (
  query: string,
  initialMatches: boolean
): MockMediaQueryController => {
  let currentMatches = initialMatches;
  const listeners = new Set<EventListener>();

  const list: MockMediaQueryList = {
    addEventListener: (type, listener) => {
      if (type === "change") {
        listeners.add(listener);
      }
    },
    get matches(): boolean {
      return currentMatches;
    },
    media: query,
    removeEventListener: (type, listener) => {
      if (type === "change") {
        listeners.delete(listener);
      }
    },
  };

  return {
    dispatchChange: (matches: boolean) => {
      currentMatches = matches;
      const event = new Event("change");
      for (const listener of listeners) {
        listener(event);
      }
    },
    list,
  };
};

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

const emitElementResize = (
  target: Element,
  width: number,
  height: number
): void => {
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

const setScrollMetrics = (
  element: HTMLElement,
  metrics: { clientHeight: number; scrollHeight: number; scrollTop: number }
): void => {
  Object.defineProperty(element, "clientHeight", {
    configurable: true,
    value: metrics.clientHeight,
  });
  Object.defineProperty(element, "scrollHeight", {
    configurable: true,
    value: metrics.scrollHeight,
  });
  Object.defineProperty(element, "scrollTop", {
    configurable: true,
    value: metrics.scrollTop,
    writable: true,
  });
};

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

describe("sidebar-rail", () => {
  let container: HTMLDivElement;
  let root: Root;
  let originalMatchMedia: typeof window.matchMedia;
  let coarsePointerQuery: MockMediaQueryController;

  beforeEach(() => {
    observerRecords.length = 0;
    globalThis.ResizeObserver = MockResizeObserver;

    originalMatchMedia = globalThis.window.matchMedia;
    coarsePointerQuery = createMockMediaQuery("(pointer: coarse)", false);
    Object.defineProperty(globalThis.window, "matchMedia", {
      configurable: true,
      value: vi.fn<(query: string) => MockMediaQueryList>((query: string) => {
        if (query === "(pointer: coarse)") {
          return coarsePointerQuery.list;
        }
        return createMockMediaQuery(query, false).list;
      }),
    });

    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    globalThis.ResizeObserver = OriginalResizeObserver;
    Object.defineProperty(globalThis.window, "matchMedia", {
      configurable: true,
      value: originalMatchMedia,
    });
    vi.restoreAllMocks();
  });

  it("renders three zones in order, keeps footer borderless, and compacts top zone at <= 600px", () => {
    act(() => {
      root.render(
        <SidebarRail
          bottom={<span data-testid="footer-slot">Settings · Online</span>}
          top={<span data-testid="top-slot">Quick Entries</span>}
        >
          <span data-testid="scroll-slot">Projects</span>
        </SidebarRail>
      );
    });

    const rail = requireHtmlElement(container, '[data-slot="sidebar-rail"]');
    const topZone = requireHtmlElement(
      container,
      '[data-slot="sidebar-rail-top"]'
    );
    const scrollZone = requireHtmlElement(
      container,
      '[data-slot="sidebar-rail-scroll"]'
    );
    const scrollArea = requireHtmlElement(
      scrollZone,
      '[data-slot="scroll-area"]'
    );
    const scrollViewport = requireHtmlElement(
      scrollArea,
      '[data-slot="scroll-area-viewport"]'
    );
    const bottomZone = requireHtmlElement(
      container,
      '[data-slot="sidebar-rail-bottom"]'
    );

    const directZoneSlots = [...rail.children].map((child) =>
      child instanceof HTMLElement ? (child.dataset.slot ?? null) : null
    );

    expect({
      bottomHasBorderT: bottomZone.className.split(/\s+/u).includes("border-t"),
      bottomHasMinHeightToken: bottomZone.className.includes(
        "min-h-[var(--shell-sidebar-footer-height)]"
      ),
      bottomHasPx4: bottomZone.className.split(/\s+/u).includes("px-4"),
      directZoneSlots,
      initialCompactTop: topZone.dataset.compactTop,
      scrollZoneUsesRawOverflow: scrollZone.className
        .split(/\s+/u)
        .includes("overflow-y-auto"),
      viewportEdgeFade: scrollViewport.dataset.edgeFade,
      viewportFocusRingInset:
        scrollViewport.className.split(/\s+/u).includes("focus-ring") &&
        scrollViewport.dataset.focusRing === "inset" &&
        !scrollViewport.className
          .split(/\s+/u)
          .includes("focus-visible:ring-[3px]"),
      viewportHasEdgeFadeClass: scrollViewport.className
        .split(/\s+/u)
        .includes("scroll-area-edge-fade-y"),
      viewportOverscroll: scrollViewport.className
        .split(/\s+/u)
        .includes("overscroll-contain"),
    }).toStrictEqual({
      bottomHasBorderT: false,
      bottomHasMinHeightToken: true,
      bottomHasPx4: true,
      directZoneSlots: [
        "sidebar-rail-top",
        "sidebar-rail-scroll",
        "sidebar-rail-bottom",
      ],
      initialCompactTop: "false",
      scrollZoneUsesRawOverflow: false,
      viewportEdgeFade: "vertical",
      viewportFocusRingInset: true,
      viewportHasEdgeFadeClass: true,
      viewportOverscroll: true,
    });

    act(() => {
      emitElementResize(rail, 240, 580);
    });
    const compactAt580 = topZone.dataset.compactTop;
    const shortAttrAt580 = rail.dataset.shortWindow;

    act(() => {
      emitElementResize(rail, 240, 720);
    });
    const compactAt720 = topZone.dataset.compactTop;
    const shortAttrAt720 = rail.dataset.shortWindow;

    act(() => {
      root.render(
        <SidebarRail
          bottom={<span>Footer</span>}
          shortWindow
          top={<span>Top</span>}
        >
          <span>Body</span>
        </SidebarRail>
      );
    });

    expect({
      compactAt580,
      compactAt720,
      overrideCompact: requireHtmlElement(
        container,
        '[data-slot="sidebar-rail-top"]'
      ).dataset.compactTop,
      shortAttrAt580,
      shortAttrAt720,
    }).toStrictEqual({
      compactAt580: "true",
      compactAt720: "false",
      overrideCompact: "true",
      shortAttrAt580: "true",
      shortAttrAt720: "false",
    });
  });

  it("toggles top and bottom scroll edge-fade attributes across scroll positions and non-overflow", () => {
    act(() => {
      root.render(
        <SidebarRail>
          <div>Scrollable content</div>
        </SidebarRail>
      );
    });

    const scrollZone = requireHtmlElement(
      container,
      '[data-slot="sidebar-rail-scroll"]'
    );
    const scrollViewport = requireHtmlElement(
      scrollZone,
      '[data-slot="scroll-area-viewport"]'
    );
    const scrollContent = requireHtmlElement(
      container,
      '[data-slot="sidebar-rail-scroll-content"]'
    );

    const readFades = () => ({
      bottom: scrollZone.dataset.fadeBottom,
      top: scrollZone.dataset.fadeTop,
    });

    // Overflowing at scrollTop = 0: bottom fade only.
    setScrollMetrics(scrollViewport, {
      clientHeight: 200,
      scrollHeight: 600,
      scrollTop: 0,
    });
    act(() => {
      emitElementResize(scrollContent, 240, 600);
    });
    const atTop = readFades();

    // Scrolled to middle (scrollTop = 100): both fades active.
    scrollViewport.scrollTop = 100;
    act(() => {
      scrollViewport.dispatchEvent(new Event("scroll"));
    });
    const atMiddle = readFades();

    // Scrolled to bottom (scrollTop = 400): top fade only.
    scrollViewport.scrollTop = 400;
    act(() => {
      scrollViewport.dispatchEvent(new Event("scroll"));
    });
    const atBottom = readFades();

    // Non-overflowing (scrollHeight = 180): neither fade active.
    setScrollMetrics(scrollViewport, {
      clientHeight: 200,
      scrollHeight: 180,
      scrollTop: 0,
    });
    act(() => {
      emitElementResize(scrollViewport, 240, 200);
    });
    const noOverflow = readFades();

    expect({ atBottom, atMiddle, atTop, noOverflow }).toStrictEqual({
      atBottom: { bottom: "false", top: "true" },
      atMiddle: { bottom: "true", top: "true" },
      atTop: { bottom: "true", top: "false" },
      noOverflow: { bottom: "false", top: "false" },
    });
  });

  it("applies desktop (h-8), touch (h-11), and reactive auto density from coarse pointer media query", () => {
    const onSelect = vi.fn<() => void>();

    act(() => {
      root.render(
        <SidebarRail density="desktop">
          <SidebarGroup label="Global">
            <SidebarItem onClick={onSelect}>Inbox</SidebarItem>
          </SidebarGroup>
        </SidebarRail>
      );
    });

    const desktopButton = requireHtmlElement(
      container,
      '[data-slot="sidebar-item-trigger"]'
    );
    const desktopHasH8 = desktopButton.className.split(/\s+/u).includes("h-8");

    act(() => {
      root.render(
        <SidebarRail density="touch">
          <SidebarGroup label="Global">
            <SidebarItem onClick={onSelect}>Inbox</SidebarItem>
          </SidebarGroup>
        </SidebarRail>
      );
    });

    const touchButton = requireHtmlElement(
      container,
      '[data-slot="sidebar-item-trigger"]'
    );
    const touchHasH11 = touchButton.className.split(/\s+/u).includes("h-11");

    act(() => {
      root.render(
        <SidebarRail density="auto">
          <SidebarGroup label="Global">
            <SidebarItem onClick={onSelect}>Inbox</SidebarItem>
          </SidebarGroup>
        </SidebarRail>
      );
    });

    const autoInitialClasses = requireHtmlElement(
      container,
      '[data-slot="sidebar-item-trigger"]'
    ).className.split(/\s+/u);

    act(() => {
      coarsePointerQuery.dispatchChange(true);
    });

    const autoTouchClasses = requireHtmlElement(
      container,
      '[data-slot="sidebar-item-trigger"]'
    ).className.split(/\s+/u);

    act(() => {
      coarsePointerQuery.dispatchChange(false);
    });

    const autoBackToDesktopClasses = requireHtmlElement(
      container,
      '[data-slot="sidebar-item-trigger"]'
    ).className.split(/\s+/u);

    expect({
      autoBackToDesktopHasH8: autoBackToDesktopClasses.includes("h-8"),
      autoInitialHasH8: autoInitialClasses.includes("h-8"),
      autoTouchHasH11: autoTouchClasses.includes("h-11"),
      desktopHasH8,
      touchHasH11,
    }).toStrictEqual({
      autoBackToDesktopHasH8: true,
      autoInitialHasH8: true,
      autoTouchHasH11: true,
      desktopHasH8: true,
      touchHasH11: true,
    });
  });

  it("enforces x=8/16/40 primary alignment, zero nested buttons, and link/button/static item modes", () => {
    const onItemClick = vi.fn<() => void>();
    const onMoreClick = vi.fn<() => void>();

    act(() => {
      root.render(
        <SidebarRail density="desktop">
          <SidebarGroup
            label="Projects"
            trailing={<span data-testid="group-count">3</span>}
          >
            <SidebarItem
              active
              badge={<span data-testid="item-badge">+2</span>}
              icon={<svg aria-hidden="true" data-testid="item-icon" />}
              onClick={onItemClick}
              trailing={<span data-testid="item-meta">2m</span>}
              trailingAction={
                <Button
                  aria-label="More actions"
                  data-testid="item-more-btn"
                  onClick={onMoreClick}
                  size="icon-xs"
                  type="button"
                  variant="ghost"
                >
                  ...
                </Button>
              }
            >
              Maltor Architecture Session
            </SidebarItem>

            <SidebarItem
              href="/settings"
              icon={<svg aria-hidden="true" data-testid="link-icon" />}
            >
              Documentation Link
            </SidebarItem>

            <SidebarItem icon={<svg aria-hidden="true" />}>
              Static Entry
            </SidebarItem>
          </SidebarGroup>
        </SidebarRail>
      );
    });

    const group = requireHtmlElement(container, '[data-slot="sidebar-group"]');
    const list = requireHtmlElement(
      container,
      '[data-slot="sidebar-group-list"]'
    );
    const items = [...container.querySelectorAll('[data-slot="sidebar-item"]')];
    const [buttonItem, linkItem, staticItem] = items;
    if (
      !(buttonItem instanceof HTMLElement) ||
      !(linkItem instanceof HTMLElement) ||
      !(staticItem instanceof HTMLElement)
    ) {
      throw new TypeError("Expected three rendered SidebarItem elements");
    }

    const triggerButton = requireHtmlElement(
      buttonItem,
      '[data-slot="sidebar-item-trigger"]'
    );
    const moreButton = requireHtmlElement(
      buttonItem,
      '[data-testid="item-more-btn"]'
    );
    const iconSlot = requireHtmlElement(
      buttonItem,
      '[data-slot="sidebar-item-icon"]'
    );
    const labelSlot = requireHtmlElement(
      buttonItem,
      '[data-slot="sidebar-item-label"]'
    );
    const linkTrigger = requireHtmlElement(
      linkItem,
      '[data-slot="sidebar-item-trigger"]'
    );
    const staticSurface = requireHtmlElement(
      staticItem,
      '[data-slot="sidebar-item-surface"]'
    );

    act(() => {
      triggerButton.click();
      moreButton.click();
    });

    const buttonItemClasses = buttonItem.className.split(/\s+/u);
    const triggerButtonClasses = triggerButton.className.split(/\s+/u);
    const linkTriggerClasses = linkTrigger.className.split(/\s+/u);
    const staticSurfaceClasses = staticSurface.className.split(/\s+/u);

    expect({
      activeAriaCurrent: triggerButton.getAttribute("aria-current"),
      activeAttr: triggerButton.dataset.active,
      badgeRendered:
        buttonItem.querySelector('[data-slot="sidebar-item-badge"]') !== null,
      buttonUsesUnifiedFocusRing: triggerButtonClasses.includes("focus-ring"),
      buttonZeroBorderAndFullPillClip:
        triggerButtonClasses.includes("border-0") &&
        !triggerButtonClasses.includes("border") &&
        triggerButtonClasses.includes("bg-clip-border") &&
        !triggerButtonClasses.includes("bg-clip-padding"),
      groupHasPx4: group.className.split(/\s+/u).includes("px-4"),
      iconHasSize4: iconSlot.className.split(/\s+/u).includes("size-4"),
      itemHasMinusMx2: buttonItemClasses.includes("-mx-2"),
      itemHasNoWFull: !buttonItemClasses.includes("w-full"),
      labelHasMinW0AndTruncate:
        labelSlot.className.split(/\s+/u).includes("min-w-0") &&
        labelSlot.className.split(/\s+/u).includes("truncate"),
      linkHref: linkTrigger.getAttribute("href"),
      linkTagName: linkTrigger.tagName,
      linkUsesUnifiedFocusRing:
        linkTriggerClasses.includes("focus-ring") &&
        !linkTriggerClasses.includes("focus-visible:ring-ring/30"),
      linkZeroBorderOffset:
        linkTriggerClasses.includes("border-0") &&
        !linkTriggerClasses.includes("border"),
      listHasGap05: list.className.split(/\s+/u).includes("gap-0.5"),
      moreButtonNotNestedInTrigger:
        !triggerButton.contains(moreButton) &&
        triggerButton.querySelector("button") === null,
      onItemClickCount: onItemClick.mock.calls.length,
      onMoreClickCount: onMoreClick.mock.calls.length,
      staticTagName: staticSurface.tagName,
      staticZeroBorderOffset:
        staticSurfaceClasses.includes("border-0") &&
        !staticSurfaceClasses.includes("border"),
      trailingRendered:
        buttonItem.querySelector('[data-slot="sidebar-item-trailing"]') !==
        null,
      triggerTagName: triggerButton.tagName,
    }).toStrictEqual({
      activeAriaCurrent: "page",
      activeAttr: "true",
      badgeRendered: true,
      buttonUsesUnifiedFocusRing: true,
      buttonZeroBorderAndFullPillClip: true,
      groupHasPx4: true,
      iconHasSize4: true,
      itemHasMinusMx2: true,
      itemHasNoWFull: true,
      labelHasMinW0AndTruncate: true,
      linkHref: "/settings",
      linkTagName: "A",
      linkUsesUnifiedFocusRing: true,
      linkZeroBorderOffset: true,
      listHasGap05: true,
      moreButtonNotNestedInTrigger: true,
      onItemClickCount: 1,
      onMoreClickCount: 1,
      staticTagName: "DIV",
      staticZeroBorderOffset: true,
      trailingRendered: true,
      triggerTagName: "BUTTON",
    });
  });

  it("omits empty icon spacer when SidebarItem has no icon", () => {
    const onSelect = vi.fn<() => void>();

    act(() => {
      root.render(
        <SidebarRail density="desktop">
          <SidebarGroup label="Foundations">
            <SidebarItem active onClick={onSelect}>
              colors
            </SidebarItem>
          </SidebarGroup>
        </SidebarRail>
      );
    });

    const trigger = requireHtmlElement(
      container,
      '[data-slot="sidebar-item-trigger"]'
    );
    const childSlots = [...trigger.children].map((node) =>
      node instanceof HTMLElement ? (node.dataset.slot ?? null) : null
    );

    expect(childSlots).toStrictEqual(["sidebar-item-label"]);
  });

  it("renders SidebarBranch and SidebarChildItem with x=24 connector, isLast termination, and x=40/64 alignment", () => {
    const onChildClick = vi.fn<() => void>();
    const onChildMore = vi.fn<() => void>();
    const onParentClick = vi.fn<() => void>();

    act(() => {
      root.render(
        <SidebarRail density="desktop">
          <SidebarGroup label="Workspace">
            <SidebarItem onClick={onParentClick}>Parent Thread</SidebarItem>
            <SidebarBranch>
              <SidebarChildItem
                badge={<span>Running</span>}
                icon={<svg aria-hidden="true" />}
                onClick={onChildClick}
                trailingAction={
                  <Button
                    aria-label="Child actions"
                    data-testid="child-more-btn"
                    onClick={onChildMore}
                    size="icon-xs"
                    type="button"
                    variant="ghost"
                  >
                    ...
                  </Button>
                }
              >
                First Sub-agent
              </SidebarChildItem>
              <SidebarChildItem
                active
                href="/threads/sub-2"
                icon={<svg aria-hidden="true" />}
                isLast
              >
                Last Sub-agent
              </SidebarChildItem>
            </SidebarBranch>
          </SidebarGroup>
        </SidebarRail>
      );
    });

    const branch = requireHtmlElement(
      container,
      '[data-slot="sidebar-branch"]'
    );
    const childItems = [
      ...branch.querySelectorAll('[data-slot="sidebar-child-item"]'),
    ];
    const [firstChild, lastChild] = childItems;
    if (
      !(firstChild instanceof HTMLElement) ||
      !(lastChild instanceof HTMLElement)
    ) {
      throw new TypeError("Expected two SidebarChildItem elements");
    }

    const firstConnector = requireHtmlElement(
      firstChild,
      '[data-slot="sidebar-branch-connector"]'
    );
    const firstTrunk = firstChild.querySelector(
      '[data-slot="sidebar-branch-trunk"]'
    );
    const firstElbow = requireHtmlElement(
      firstChild,
      '[data-slot="sidebar-branch-elbow"]'
    );
    const firstRow = requireHtmlElement(
      firstChild,
      '[data-slot="sidebar-child-row"]'
    );
    const firstTrigger = requireHtmlElement(
      firstChild,
      '[data-slot="sidebar-item-trigger"]'
    );
    const firstSpacer = requireHtmlElement(
      firstChild,
      '[data-slot="sidebar-child-spacer"]'
    );
    const firstMoreBtn = requireHtmlElement(
      firstChild,
      '[data-testid="child-more-btn"]'
    );

    const lastTrunk = lastChild.querySelector(
      '[data-slot="sidebar-branch-trunk"]'
    );
    const lastElbow = requireHtmlElement(
      lastChild,
      '[data-slot="sidebar-branch-elbow"]'
    );
    const lastTrigger = requireHtmlElement(
      lastChild,
      '[data-slot="sidebar-item-trigger"]'
    );

    const firstTriggerChildren = [...firstTrigger.children].map((node) =>
      node instanceof HTMLElement ? (node.dataset.slot ?? null) : null
    );

    expect({
      connectorAriaHidden: firstConnector.getAttribute("aria-hidden"),
      connectorHasLeft2AndW3:
        firstConnector.className.split(/\s+/u).includes("left-2") &&
        firstConnector.className.split(/\s+/u).includes("w-3"),
      connectorPointerEventsNone: firstConnector.className
        .split(/\s+/u)
        .includes("pointer-events-none"),
      firstChildHasTrunk: firstTrunk !== null,
      firstElbowHasTokenRadius: firstElbow.className.includes(
        "rounded-bl-[var(--shell-branch-elbow-radius)]"
      ),
      firstMoreNotNested: !firstTrigger.contains(firstMoreBtn),
      firstRowHasMinusMx2: firstRow.className.split(/\s+/u).includes("-mx-2"),
      firstSpacerHasW4: firstSpacer.className.split(/\s+/u).includes("w-4"),
      firstTriggerChildren,
      lastActiveAttr: lastTrigger.dataset.active,
      lastChildHasNoTrunk: lastTrunk === null,
      lastElbowTerminatesAtHalf: lastElbow.className
        .split(/\s+/u)
        .includes("h-1/2"),
      lastIsAnchor: lastTrigger.tagName === "A",
    }).toStrictEqual({
      connectorAriaHidden: "true",
      connectorHasLeft2AndW3: true,
      connectorPointerEventsNone: true,
      firstChildHasTrunk: true,
      firstElbowHasTokenRadius: true,
      firstMoreNotNested: true,
      firstRowHasMinusMx2: true,
      firstSpacerHasW4: true,
      firstTriggerChildren: [
        "sidebar-child-spacer",
        "sidebar-item-icon",
        "sidebar-item-label",
        "sidebar-item-badge",
      ],
      lastActiveAttr: "true",
      lastChildHasNoTrunk: true,
      lastElbowTerminatesAtHalf: true,
      lastIsAnchor: true,
    });
  });

  it("truncates SidebarGroup at maxVisible=5 while keeping active overflow item deduplicated and expandable", () => {
    const items = Array.from({ length: 8 }, (_, idx) => ({
      active: idx === 6,
      id: `session-${idx + 1}`,
      label: `Session ${idx + 1}`,
    }));

    act(() => {
      root.render(
        <SidebarRail density="desktop">
          <SidebarGroup label="Recent" maxVisible={5}>
            {items.map((item) => (
              <SidebarItem active={item.active} key={item.id}>
                {item.label}
              </SidebarItem>
            ))}
          </SidebarGroup>
        </SidebarRail>
      );
    });

    const initialLabels = [
      ...container.querySelectorAll('[data-slot="sidebar-item-label"]'),
    ].map((node) => node.textContent);
    const toggleBtn = requireHtmlElement(
      container,
      '[data-slot="sidebar-group-toggle"]'
    );
    const initialToggleText = toggleBtn.textContent;

    act(() => {
      toggleBtn.click();
    });

    const expandedLabels = [
      ...container.querySelectorAll('[data-slot="sidebar-item-label"]'),
    ].map((node) => node.textContent);
    const expandedToggleText = toggleBtn.textContent;

    expect({
      expandedCount: expandedLabels.length,
      expandedToggleText,
      initialLabels,
      initialToggleText,
    }).toStrictEqual({
      expandedCount: 8,
      expandedToggleText: "Show less",
      initialLabels: [
        "Session 1",
        "Session 2",
        "Session 3",
        "Session 4",
        "Session 5",
        "Session 7",
      ],
      initialToggleText: "Show more (2)",
    });
  });

  it("opens read-only hover preview after 600ms, closes after 300ms or Escape, and skips touch density", () => {
    vi.useFakeTimers();
    try {
      const onSelect = vi.fn<() => void>();

      act(() => {
        root.render(
          <SidebarRail density="desktop">
            <SidebarGroup label="Sessions">
              <SidebarItem
                onClick={onSelect}
                preview={
                  <span data-testid="preview-body">Read-only summary</span>
                }
              >
                Hover Target
              </SidebarItem>
            </SidebarGroup>
          </SidebarRail>
        );
      });

      const item = requireHtmlElement(container, '[data-slot="sidebar-item"]');

      act(() => {
        item.dispatchEvent(
          new PointerEvent("pointerover", {
            bubbles: true,
            pointerType: "mouse",
          })
        );
        vi.advanceTimersByTime(599);
      });
      const openAt599 =
        document.querySelector('[data-slot="sidebar-item-preview"]') !== null;

      act(() => {
        vi.advanceTimersByTime(1);
      });
      const openAt600 =
        document.querySelector('[data-testid="preview-body"]') !== null;

      act(() => {
        item.dispatchEvent(
          new PointerEvent("pointerout", {
            bubbles: true,
            pointerType: "mouse",
          })
        );
        vi.advanceTimersByTime(299);
      });
      const stillOpenAt299 =
        document.querySelector('[data-slot="sidebar-item-preview"]') !== null;

      act(() => {
        vi.advanceTimersByTime(1);
      });
      const closedAt300 =
        document.querySelector('[data-slot="sidebar-item-preview"]') === null;

      // Escape closes immediately.
      act(() => {
        item.dispatchEvent(
          new PointerEvent("pointerover", {
            bubbles: true,
            pointerType: "mouse",
          })
        );
        vi.advanceTimersByTime(600);
      });
      act(() => {
        window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
      });
      const closedOnEscape =
        document.querySelector('[data-slot="sidebar-item-preview"]') === null;

      // Touch density never opens hover preview.
      act(() => {
        root.render(
          <SidebarRail density="touch">
            <SidebarGroup label="Sessions">
              <SidebarItem
                onClick={onSelect}
                preview={
                  <span data-testid="preview-body">Read-only summary</span>
                }
              >
                Touch Target
              </SidebarItem>
            </SidebarGroup>
          </SidebarRail>
        );
      });
      const touchItem = requireHtmlElement(
        container,
        '[data-slot="sidebar-item"]'
      );
      act(() => {
        touchItem.dispatchEvent(
          new PointerEvent("pointerover", {
            bubbles: true,
            pointerType: "mouse",
          })
        );
        vi.advanceTimersByTime(700);
      });
      const openOnTouch =
        document.querySelector('[data-slot="sidebar-item-preview"]') !== null;

      expect({
        closedAt300,
        closedOnEscape,
        onSelectCalls: onSelect.mock.calls.length,
        openAt599,
        openAt600,
        openOnTouch,
        stillOpenAt299,
      }).toStrictEqual({
        closedAt300: true,
        closedOnEscape: true,
        onSelectCalls: 0,
        openAt599: false,
        openAt600: true,
        openOnTouch: false,
        stillOpenAt299: true,
      });
    } finally {
      vi.useRealTimers();
    }
  });
});
