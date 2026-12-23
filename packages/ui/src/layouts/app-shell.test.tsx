// @vitest-environment happy-dom

import { act, useEffect, useState } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "../components/ui/dialog";
import {
  AppShell,
  AppShellSidebarTrigger,
  AppShellTitlebar,
  AppShellTitlebarMain,
  AppShellTitlebarSidebar,
} from "./app-shell";
import {
  APP_SHELL_DEFAULTS,
  clampSidebarWidthPx,
  isShortShellWindow,
  resolveMacTrafficLightPlacement,
  resolveShellBreakpoint,
  stepSidebarWidthPx,
} from "./app-shell.state";

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);

interface MockObserverRecord {
  notify: ResizeObserverCallback;
  observer: ResizeObserver;
  targets: Set<Element>;
}

const observerRecords: MockObserverRecord[] = [];
const OriginalResizeObserver = globalThis.ResizeObserver;

let mockedViewportWidth = 1280;
let mockedViewportHeight = 820;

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

interface MockVisualViewport {
  height: number;
  offsetTop: number;
  addEventListener: (type: string, listener: EventListener) => void;
  removeEventListener: (type: string, listener: EventListener) => void;
  dispatch: (type: string) => void;
}

const createMockVisualViewport = (
  initialHeight: number
): MockVisualViewport => {
  const listeners = new Map<string, Set<EventListener>>();

  return {
    addEventListener: (type, listener) => {
      let bucket = listeners.get(type);
      if (bucket === undefined) {
        bucket = new Set();
        listeners.set(type, bucket);
      }
      bucket.add(listener);
    },
    dispatch: (type) => {
      const bucket = listeners.get(type);
      if (bucket === undefined) {
        return;
      }
      const event = new Event(type);
      for (const listener of bucket) {
        listener(event);
      }
    },
    height: initialHeight,
    offsetTop: 0,
    removeEventListener: (type, listener) => {
      listeners.get(type)?.delete(listener);
    },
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

const emitShellResize = (
  target: Element,
  width: number,
  height: number
): void => {
  mockedViewportWidth = width;
  mockedViewportHeight = height;
  Object.defineProperty(globalThis.window, "innerWidth", {
    configurable: true,
    value: width,
  });
  Object.defineProperty(globalThis.window, "innerHeight", {
    configurable: true,
    value: height,
  });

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

const requireTextArea = (
  root: ParentNode,
  selector: string
): HTMLTextAreaElement => {
  const el = root.querySelector(selector);
  if (!(el instanceof HTMLTextAreaElement)) {
    throw new TypeError(`Expected HTMLTextAreaElement matching "${selector}"`);
  }
  return el;
};

const isElementInert = (el: HTMLElement): boolean =>
  el.hasAttribute("inert") || el.inert;

interface ProbeLifecycleCounters {
  mounts: number;
  unmounts: number;
}

const probeCountersById = new Map<string, ProbeLifecycleCounters>();

const getProbeCounters = (id: string): ProbeLifecycleCounters => {
  const existing = probeCountersById.get(id);
  if (existing !== undefined) {
    return existing;
  }
  const created: ProbeLifecycleCounters = { mounts: 0, unmounts: 0 };
  probeCountersById.set(id, created);
  return created;
};

const WorkspaceDraftProbe = ({ id }: { id: string }) => {
  useEffect(() => {
    const entry = getProbeCounters(id);
    entry.mounts += 1;
    return () => {
      entry.unmounts += 1;
    };
  }, [id]);

  return (
    <textarea
      aria-label="Workspace draft"
      data-testid="workspace-draft"
      defaultValue="initial"
    />
  );
};

const OverlayToggleHarness = ({
  overlayOpen,
  probeId,
  sidebarOpen,
}: {
  overlayOpen: boolean;
  probeId: string;
  sidebarOpen: boolean;
}) => (
  <AppShell
    overlays={
      <Dialog open={overlayOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Global Settings</DialogTitle>
            <DialogDescription>Shell-level settings</DialogDescription>
          </DialogHeader>
        </DialogContent>
      </Dialog>
    }
    platform="mac-desktop"
    sidebar={<div>Sidebar</div>}
    sidebarOpen={sidebarOpen}
  >
    <WorkspaceDraftProbe id={probeId} />
  </AppShell>
);

const renderResponsiveShell = (
  targetRoot: Root,
  options: {
    mobileImmersive?: boolean;
    mobileFullscreenOverlay?: boolean;
  }
) => {
  act(() => {
    targetRoot.render(
      <AppShell
        mobileDrawerTitle="Workspace navigation"
        mobileFullscreenOverlay={
          options.mobileFullscreenOverlay === true ? (
            <div data-testid="compact-overlay">Terminal Takeover</div>
          ) : undefined
        }
        mobileImmersive={options.mobileImmersive ?? false}
        mobileNav={<div data-testid="mobile-nav-items">Tabs</div>}
        platform="web"
        sidebar={<div data-testid="sidebar-slot">Rail Content</div>}
      >
        <div data-testid="workspace-body">Main Stage</div>
      </AppShell>
    );
  });
};

const LegacyAppShellHarness = () => {
  const [open, setOpen] = useState(true);
  return (
    <AppShell
      headerActions={<span data-testid="legacy-actions">EN</span>}
      headerTitle={<h1 data-testid="legacy-title">Local Daemon</h1>}
      isMacDesktop={false}
      mobileLeadingAction={<span data-testid="legacy-mobile">Hosts</span>}
      onToggleSidebar={() => {
        setOpen((prev) => !prev);
      }}
      sidebarContent={<div data-testid="legacy-content">Host list</div>}
      sidebarHeader={<span data-testid="legacy-header">Maltor</span>}
      sidebarOpen={open}
      toggleSidebarLabel={open ? "Collapse sidebar" : "Expand sidebar"}
    >
      <div data-testid="legacy-outlet">Diagnostics Outlet</div>
    </AppShell>
  );
};

describe("app-shell.state", () => {
  it("resolves all four responsive breakpoints and short-window threshold", () => {
    expect({
      bp599: resolveShellBreakpoint(599),
      bp600: resolveShellBreakpoint(600),
      bp767: resolveShellBreakpoint(767),
      bp768: resolveShellBreakpoint(768),
      bp1199: resolveShellBreakpoint(1199),
      bp1200: resolveShellBreakpoint(1200),
      short599: isShortShellWindow(599),
      short600: isShortShellWindow(600),
      short601: isShortShellWindow(601),
    }).toStrictEqual({
      bp599: "compact",
      bp600: "medium",
      bp767: "medium",
      bp768: "expanded",
      bp1199: "expanded",
      bp1200: "wide",
      short599: true,
      short600: true,
      short601: false,
    });
  });

  it("clamps sidebar widths within [216..400] and workspace min budget, and steps by 8px", () => {
    expect({
      clampedAboveMax: clampSidebarWidthPx(520, 1280),
      clampedBelowMin: clampSidebarWidthPx(140, 1280),
      clampedByWorkspace: clampSidebarWidthPx(400, 680),
      clampedInRange: clampSidebarWidthPx(280, 1280),
      defaults: APP_SHELL_DEFAULTS,
      stepAtMax: stepSidebarWidthPx(396, 1, 1280),
      stepAtMin: stepSidebarWidthPx(220, -1, 1280),
      stepDown: stepSidebarWidthPx(240, -1, 1280),
      stepUp: stepSidebarWidthPx(240, 1, 1280),
    }).toStrictEqual({
      clampedAboveMax: 400,
      clampedBelowMin: 216,
      clampedByWorkspace: 320,
      clampedInRange: 280,
      defaults: {
        inset: 6,
        minWorkspaceWidth: 360,
        radius: 12,
        shortWindowMaxHeight: 600,
        sidebarMaxWidth: 400,
        sidebarMinWidth: 216,
        sidebarStepPx: 8,
        sidebarWidth: 240,
        titlebarHeight: 38,
      },
      stepAtMax: 400,
      stepAtMin: 216,
      stepDown: 232,
      stepUp: 248,
    });
  });

  it("resolves macOS traffic-light placement across platforms, breakpoints, sidebar, and fullscreen", () => {
    expect({
      macCompact: resolveMacTrafficLightPlacement(
        "mac-desktop",
        "compact",
        true,
        false
      ),
      macDesktopClosed: resolveMacTrafficLightPlacement(
        "mac-desktop",
        "wide",
        false,
        false
      ),
      macDesktopFullscreen: resolveMacTrafficLightPlacement(
        "mac-desktop",
        "wide",
        true,
        true
      ),
      macDesktopOpen: resolveMacTrafficLightPlacement(
        "mac-desktop",
        "wide",
        true,
        false
      ),
      macExpandedOpen: resolveMacTrafficLightPlacement(
        "mac-desktop",
        "expanded",
        true,
        false
      ),
      macMedium: resolveMacTrafficLightPlacement(
        "mac-desktop",
        "medium",
        true,
        false
      ),
      webOpen: resolveMacTrafficLightPlacement("web", "wide", true, false),
      winLinuxOpen: resolveMacTrafficLightPlacement(
        "win-linux-desktop",
        "wide",
        true,
        false
      ),
    }).toStrictEqual({
      macCompact: "titlebar",
      macDesktopClosed: "titlebar",
      macDesktopFullscreen: "none",
      macDesktopOpen: "sidebar",
      macExpandedOpen: "sidebar",
      macMedium: "titlebar",
      webOpen: "none",
      winLinuxOpen: "none",
    });
  });
});

describe("AppShell DOM behavior", () => {
  let host: HTMLDivElement;
  let root: Root;
  let visualViewportMock: MockVisualViewport;
  let originalVisualViewportDescriptor: PropertyDescriptor | undefined;

  beforeEach(() => {
    observerRecords.length = 0;
    probeCountersById.clear();
    mockedViewportWidth = 1280;
    mockedViewportHeight = 820;

    Object.defineProperty(globalThis.window, "innerWidth", {
      configurable: true,
      value: mockedViewportWidth,
    });
    Object.defineProperty(globalThis.window, "innerHeight", {
      configurable: true,
      value: mockedViewportHeight,
    });

    originalVisualViewportDescriptor = Object.getOwnPropertyDescriptor(
      globalThis.window,
      "visualViewport"
    );
    visualViewportMock = createMockVisualViewport(mockedViewportHeight);
    Object.defineProperty(globalThis.window, "visualViewport", {
      configurable: true,
      value: visualViewportMock,
    });

    globalThis.ResizeObserver = MockResizeObserver;
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(
      function mockRect(this: Element): DOMRect {
        if (
          this instanceof HTMLElement &&
          this.dataset.slot === "resizable-handle"
        ) {
          return createRect(1, mockedViewportHeight - 38);
        }
        return createRect(mockedViewportWidth, mockedViewportHeight);
      }
    );

    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    host.remove();
    globalThis.ResizeObserver = OriginalResizeObserver;
    if (originalVisualViewportDescriptor !== undefined) {
      Object.defineProperty(
        globalThis.window,
        "visualViewport",
        originalVisualViewportDescriptor
      );
    }
    vi.restoreAllMocks();
  });

  it("renders Γ-frame metrics, dynamic macOS fullscreen release, WCO avoidance, zero titlebar divider, and S1 workspace radius", () => {
    act(() => {
      root.render(
        <AppShell
          isFullscreen={false}
          platform="mac-desktop"
          sidebar={<div>Sidebar Nav</div>}
          titlebarCenter={<span>Maltor / Workspace</span>}
          titlebarTrailing={<span>Actions</span>}
        >
          <div>Workspace Stage</div>
        </AppShell>
      );
    });

    const shell = requireHtmlElement(host, '[data-slot="app-shell"]');
    const titlebar = requireHtmlElement(
      host,
      '[data-slot="app-shell-titlebar"]'
    );
    const sidebar = requireHtmlElement(host, '[data-slot="app-shell-sidebar"]');
    const sidebarToggle = requireHtmlElement(
      host,
      '[data-slot="app-shell-sidebar-toggle"]'
    );
    const resizeHandle = requireHtmlElement(
      host,
      '[data-slot="resizable-handle"]'
    );
    const workspace = requireHtmlElement(
      host,
      '[data-slot="app-shell-workspace"]'
    );

    const macWindowedSnapshot = {
      breakpoint: shell.dataset.breakpoint,
      handleAppearance: resizeHandle.dataset.appearance,
      hasPl20: titlebar.classList.contains("pl-20"),
      hasWcoLeft: titlebar.classList.contains("shell-titlebar-wco-left"),
      hasWcoRight: titlebar.classList.contains("shell-titlebar-wco-right"),
      shortWindow: shell.dataset.shortWindow,
      sidebarHasTopBorder: sidebar.classList.contains("border-t"),
      sidebarToggleAriaExpanded: sidebarToggle.getAttribute("aria-expanded"),
      sidebarToggleAriaPressed: sidebarToggle.getAttribute("aria-pressed"),
      titlebarHasBottomBorder: titlebar.classList.contains("border-b"),
      trafficLights: shell.dataset.trafficLights,
      wcoReserved: shell.dataset.wcoReserved,
      workspaceHasShellRadius: workspace.classList.contains(
        "rounded-[var(--shell-radius)]"
      ),
    };

    // Dynamically release macOS traffic-light reservation in fullscreen.
    act(() => {
      root.render(
        <AppShell
          isFullscreen
          platform="mac-desktop"
          sidebar={<div>Sidebar Nav</div>}
          titlebarCenter={<span>Maltor / Workspace</span>}
        >
          <div>Workspace Stage</div>
        </AppShell>
      );
    });
    const macFullscreenSnapshot = {
      hasPl20: titlebar.classList.contains("pl-20"),
      trafficLights: shell.dataset.trafficLights,
      wcoReserved: shell.dataset.wcoReserved,
    };

    // Windows/Linux WCO right avoidance in windowed mode.
    act(() => {
      root.render(
        <AppShell
          isFullscreen={false}
          platform="win-linux-desktop"
          sidebar={<div>Sidebar Nav</div>}
          titlebarCenter={<span>Maltor / Workspace</span>}
        >
          <div>Workspace Stage</div>
        </AppShell>
      );
    });
    const winLinuxSnapshot = {
      hasPl20: titlebar.classList.contains("pl-20"),
      hasPl3: titlebar.classList.contains("pl-3"),
      hasPr3: titlebar.classList.contains("pr-3"),
      hasWcoLeft: titlebar.classList.contains("shell-titlebar-wco-left"),
      hasWcoRight: titlebar.classList.contains("shell-titlebar-wco-right"),
      platform: shell.dataset.platform,
      trafficLights: shell.dataset.trafficLights,
      wcoReserved: shell.dataset.wcoReserved,
    };

    // Windows/Linux dynamically releases WCO reservation when fullscreen.
    act(() => {
      root.render(
        <AppShell
          isFullscreen
          platform="win-linux-desktop"
          sidebar={<div>Sidebar Nav</div>}
          titlebarCenter={<span>Maltor / Workspace</span>}
        >
          <div>Workspace Stage</div>
        </AppShell>
      );
    });
    const winLinuxFullscreenSnapshot = {
      hasPl3: titlebar.classList.contains("pl-3"),
      hasPr3: titlebar.classList.contains("pr-3"),
      hasWcoLeft: titlebar.classList.contains("shell-titlebar-wco-left"),
      hasWcoRight: titlebar.classList.contains("shell-titlebar-wco-right"),
      wcoReserved: shell.dataset.wcoReserved,
    };

    expect({
      macFullscreenSnapshot,
      macWindowedSnapshot,
      winLinuxFullscreenSnapshot,
      winLinuxSnapshot,
    }).toStrictEqual({
      macFullscreenSnapshot: {
        hasPl20: false,
        trafficLights: "none",
        wcoReserved: "false",
      },
      macWindowedSnapshot: {
        breakpoint: "wide",
        handleAppearance: "seamless",
        hasPl20: true,
        hasWcoLeft: false,
        hasWcoRight: false,
        shortWindow: "false",
        sidebarHasTopBorder: false,
        sidebarToggleAriaExpanded: null,
        sidebarToggleAriaPressed: "true",
        titlebarHasBottomBorder: false,
        trafficLights: "sidebar",
        wcoReserved: "false",
        workspaceHasShellRadius: true,
      },
      winLinuxFullscreenSnapshot: {
        hasPl3: true,
        hasPr3: true,
        hasWcoLeft: false,
        hasWcoRight: false,
        wcoReserved: "false",
      },
      winLinuxSnapshot: {
        hasPl20: false,
        hasPl3: false,
        hasPr3: false,
        hasWcoLeft: true,
        hasWcoRight: true,
        platform: "win-linux-desktop",
        trafficLights: "none",
        wcoReserved: "true",
      },
    });
  });

  it("never unmounts children when toggling sidebarOpen or opening/closing a global Dialog overlay", () => {
    const probeId = "workspace-draft-probe";

    act(() => {
      root.render(
        <OverlayToggleHarness
          overlayOpen={false}
          probeId={probeId}
          sidebarOpen
        />
      );
    });

    const draft = requireTextArea(host, '[data-testid="workspace-draft"]');
    draft.value = "unsent prompt must survive sidebar & modal toggles";

    // Toggle sidebar true -> false -> true
    act(() => {
      root.render(
        <OverlayToggleHarness
          overlayOpen={false}
          probeId={probeId}
          sidebarOpen={false}
        />
      );
    });
    const shell = requireHtmlElement(host, '[data-slot="app-shell"]');
    const collapsedState = {
      sidebarOpen: shell.dataset.sidebarOpen,
      trafficLights: shell.dataset.trafficLights,
    };

    act(() => {
      root.render(
        <OverlayToggleHarness
          overlayOpen={false}
          probeId={probeId}
          sidebarOpen
        />
      );
    });

    // Open and close Global Settings Dialog overlay
    act(() => {
      root.render(
        <OverlayToggleHarness overlayOpen probeId={probeId} sidebarOpen />
      );
    });
    const dialogVisibleWhileOpen =
      document.body.querySelector('[data-slot="dialog-content"]') !== null;

    act(() => {
      root.render(
        <OverlayToggleHarness
          overlayOpen={false}
          probeId={probeId}
          sidebarOpen
        />
      );
    });

    const counters = getProbeCounters(probeId);
    expect({
      collapsedState,
      dialogVisibleWhileOpen,
      draftValue: draft.value,
      mountCount: counters.mounts,
      unmountCount: counters.unmounts,
    }).toStrictEqual({
      collapsedState: {
        sidebarOpen: "false",
        trafficLights: "titlebar",
      },
      dialogVisibleWhileOpen: true,
      draftValue: "unsent prompt must survive sidebar & modal toggles",
      mountCount: 1,
      unmountCount: 0,
    });
  });

  it("adapts across wide -> expanded(short) -> medium(Sheet) -> compact(mobileNav, immersive, visualViewport, overlay inert)", () => {
    renderResponsiveShell(root, {});

    const shell = requireHtmlElement(host, '[data-slot="app-shell"]');
    const workspace = requireHtmlElement(
      host,
      '[data-slot="app-shell-workspace"]'
    );

    // 1. 1280x820 -> wide
    act(() => {
      emitShellResize(shell, 1280, 820);
    });
    const wideSnapshot = {
      breakpoint: shell.dataset.breakpoint,
      hasMobileNav:
        host.querySelector('[data-slot="app-shell-mobile-nav"]') !== null,
      shortWindow: shell.dataset.shortWindow,
    };

    // 2. 900x600 -> expanded + shortWindow
    act(() => {
      emitShellResize(shell, 900, 600);
    });
    const expandedShortSnapshot = {
      breakpoint: shell.dataset.breakpoint,
      shortWindow: shell.dataset.shortWindow,
    };

    // 3. 680x800 -> medium + Sheet drawer trigger
    act(() => {
      emitShellResize(shell, 680, 800);
    });
    const drawerTrigger = requireHtmlElement(
      host,
      '[data-slot="app-shell-drawer-trigger"]'
    );
    act(() => {
      drawerTrigger.click();
    });
    const mediumSheetOpen =
      document.body.querySelector('[data-slot="sheet-content"]') !== null &&
      document.body.querySelector('[data-slot="app-shell-drawer-body"]') !==
        null;

    // 4. 390x844 -> compact + mobileNav visible + visualViewport keyboard inset
    act(() => {
      emitShellResize(shell, 390, 844);
    });
    visualViewportMock.height = 544;
    visualViewportMock.offsetTop = 0;
    act(() => {
      visualViewportMock.dispatch("resize");
    });

    const compactDefaultSnapshot = {
      breakpoint: shell.dataset.breakpoint,
      hasMobileNav:
        host.querySelector('[data-slot="app-shell-mobile-nav"]') !== null,
      keyboardInset: shell.style.getPropertyValue("--shell-keyboard-inset"),
      workspaceFullBleed: !workspace.classList.contains(
        "rounded-[var(--shell-radius)]"
      ),
      workspaceInert: isElementInert(workspace),
    };

    // 5. mobileImmersive hides mobileNav + mobileFullscreenOverlay marks workspace inert
    renderResponsiveShell(root, {
      mobileFullscreenOverlay: true,
      mobileImmersive: true,
    });
    const compactImmersiveOverlaySnapshot = {
      hasMobileNav:
        host.querySelector('[data-slot="app-shell-mobile-nav"]') !== null,
      overlayPresent:
        host.querySelector('[data-slot="app-shell-mobile-overlay"]') !== null,
      workspaceInert: isElementInert(workspace),
    };

    expect({
      compactDefaultSnapshot,
      compactImmersiveOverlaySnapshot,
      expandedShortSnapshot,
      mediumSheetOpen,
      wideSnapshot,
    }).toStrictEqual({
      compactDefaultSnapshot: {
        breakpoint: "compact",
        hasMobileNav: true,
        keyboardInset: "300px",
        workspaceFullBleed: true,
        workspaceInert: false,
      },
      compactImmersiveOverlaySnapshot: {
        hasMobileNav: false,
        overlayPresent: true,
        workspaceInert: true,
      },
      expandedShortSnapshot: {
        breakpoint: "expanded",
        shortWindow: "true",
      },
      mediumSheetOpen: true,
      wideSnapshot: {
        breakpoint: "wide",
        hasMobileNav: false,
        shortWindow: "false",
      },
    });
  });

  it("supports keyboard 8px ArrowLeft/ArrowRight sidebar resize and double-click reset to 240px", () => {
    const widths: number[] = [];

    act(() => {
      root.render(
        <AppShell
          defaultSidebarWidth={240}
          maxSidebarWidth={400}
          minSidebarWidth={216}
          onSidebarWidthChange={(nextWidth) => {
            widths.push(nextWidth);
          }}
          platform="web"
          sidebar={<div>Sidebar</div>}
          sidebarResizeLabel="Resize navigation sidebar"
        >
          <div>Workspace</div>
        </AppShell>
      );
    });

    const shell = requireHtmlElement(host, '[data-slot="app-shell"]');
    const handle = requireHtmlElement(host, '[data-slot="resizable-handle"]');

    act(() => {
      emitShellResize(shell, 1280, 820);
    });

    act(() => {
      handle.dispatchEvent(
        new KeyboardEvent("keydown", {
          bubbles: true,
          cancelable: true,
          key: "ArrowRight",
        })
      );
    });
    const widthAfterRight = Number(shell.dataset.sidebarWidth);

    act(() => {
      handle.dispatchEvent(
        new KeyboardEvent("keydown", {
          bubbles: true,
          cancelable: true,
          key: "ArrowLeft",
        })
      );
      handle.dispatchEvent(
        new KeyboardEvent("keydown", {
          bubbles: true,
          cancelable: true,
          key: "ArrowLeft",
        })
      );
    });
    const widthAfterTwoLefts = Number(shell.dataset.sidebarWidth);

    act(() => {
      handle.dispatchEvent(
        new MouseEvent("dblclick", { bubbles: true, cancelable: true })
      );
    });
    const widthAfterReset = Number(shell.dataset.sidebarWidth);

    expect({
      ariaLabel: handle.getAttribute("aria-label"),
      recordedTail: widths.slice(-4),
      widthAfterReset,
      widthAfterRight,
      widthAfterTwoLefts,
    }).toStrictEqual({
      ariaLabel: "Resize navigation sidebar",
      recordedTail: [248, 240, 232, 240],
      widthAfterReset: 240,
      widthAfterRight: 248,
      widthAfterTwoLefts: 232,
    });
  });

  it("composes custom titlebar building blocks aligned to sidebarWidthPx without boolean trigger flags", () => {
    act(() => {
      root.render(
        <AppShell
          defaultSidebarWidth={228}
          platform="web"
          sidebar={<div>Sidebar Nav</div>}
          titlebar={
            <AppShellTitlebar>
              <AppShellTitlebarSidebar>
                <div className="flex w-full items-center justify-between gap-2">
                  <span data-testid="brand-mark">Maltor</span>
                  <AppShellSidebarTrigger data-testid="custom-sidebar-trigger" />
                </div>
              </AppShellTitlebarSidebar>
              <AppShellTitlebarMain>
                <span data-testid="workspace-path">colors</span>
                <span data-testid="toolbar">Actions</span>
              </AppShellTitlebarMain>
            </AppShellTitlebar>
          }
        >
          <div>Workspace</div>
        </AppShell>
      );
    });

    const titlebarSidebar = requireHtmlElement(
      host,
      '[data-slot="app-shell-titlebar-sidebar"]'
    );
    const titlebarMain = requireHtmlElement(
      host,
      '[data-slot="app-shell-titlebar-main"]'
    );
    const trigger = requireHtmlElement(
      titlebarSidebar,
      '[data-testid="custom-sidebar-trigger"]'
    );
    const sidebarTestIds = [
      ...titlebarSidebar.querySelectorAll("[data-testid]"),
    ].map((node) => (node instanceof HTMLElement ? node.dataset.testid : null));
    const pathInMain = titlebarMain.querySelector(
      '[data-testid="workspace-path"]'
    );
    const toggleButtonsBefore = host.querySelectorAll(
      '[data-slot="app-shell-sidebar-toggle"]'
    ).length;

    const expandedSnapshot = {
      brandPrecedesTrigger:
        sidebarTestIds.indexOf("brand-mark") === 0 &&
        sidebarTestIds.indexOf("custom-sidebar-trigger") === 1,
      pathInsideMainTitlebar: pathInMain !== null,
      sidebarHeaderWidth: titlebarSidebar.style.width,
      singleToggleButton: toggleButtonsBefore === 1,
      triggerPressed: trigger.getAttribute("aria-pressed"),
    };

    act(() => {
      trigger.click();
    });

    const collapsedSnapshot = {
      sidebarHeaderWidth: titlebarSidebar.style.width,
      triggerPressed: trigger.getAttribute("aria-pressed"),
    };

    expect({ collapsedSnapshot, expandedSnapshot }).toStrictEqual({
      collapsedSnapshot: {
        sidebarHeaderWidth: "",
        triggerPressed: "false",
      },
      expandedSnapshot: {
        brandPrecedesTrigger: true,
        pathInsideMainTitlebar: true,
        sidebarHeaderWidth: "228px",
        singleToggleButton: true,
        triggerPressed: "true",
      },
    });
  });

  it("preserves exact apps/web legacy AppShell prop compatibility and toggling", () => {
    act(() => {
      root.render(<LegacyAppShellHarness />);
    });

    const initialSidebarHeader = requireHtmlElement(host, "aside > div");
    const initialMainHeader = requireHtmlElement(host, "header");
    const initialVisible = {
      actions: host.querySelector('[data-testid="legacy-actions"]') !== null,
      content: host.querySelector('[data-testid="legacy-content"]') !== null,
      header: host.querySelector('[data-testid="legacy-header"]') !== null,
      mainHeaderHasWcoLeft: initialMainHeader.classList.contains(
        "shell-titlebar-wco-left"
      ),
      mainHeaderHasWcoRight: initialMainHeader.classList.contains(
        "shell-titlebar-wco-right"
      ),
      outlet: host.querySelector('[data-testid="legacy-outlet"]') !== null,
      sidebarHeaderHasWcoLeft: initialSidebarHeader.classList.contains(
        "shell-titlebar-wco-left"
      ),
      title: host.querySelector('[data-testid="legacy-title"]') !== null,
    };

    const toggleButton = requireHtmlElement(
      host,
      'button[aria-label="Collapse sidebar"]'
    );
    act(() => {
      toggleButton.click();
    });

    const collapsedMainHeader = requireHtmlElement(host, "header");
    const afterCollapse = {
      contentPresent:
        host.querySelector('[data-testid="legacy-content"]') !== null,
      expandButtonPresent:
        host.querySelector('button[aria-label="Expand sidebar"]') !== null,
      mainHeaderHasWcoLeft: collapsedMainHeader.classList.contains(
        "shell-titlebar-wco-left"
      ),
      mainHeaderHasWcoRight: collapsedMainHeader.classList.contains(
        "shell-titlebar-wco-right"
      ),
    };

    expect({ afterCollapse, initialVisible }).toStrictEqual({
      afterCollapse: {
        contentPresent: false,
        expandButtonPresent: true,
        mainHeaderHasWcoLeft: true,
        mainHeaderHasWcoRight: true,
      },
      initialVisible: {
        actions: true,
        content: true,
        header: true,
        mainHeaderHasWcoLeft: false,
        mainHeaderHasWcoRight: true,
        outlet: true,
        sidebarHeaderHasWcoLeft: true,
        title: true,
      },
    });
  });
});
