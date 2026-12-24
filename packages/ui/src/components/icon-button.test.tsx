// @vitest-environment happy-dom

import { PanelRightIcon, SidebarLeftIcon } from "@hugeicons/core-free-icons";
import { act, createRef } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { IconButton } from "./icon-button";
import { TooltipProvider } from "./ui/tooltip";

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);

const requireEl = (root: ParentNode, selector: string): HTMLElement => {
  const el = root.querySelector(selector);
  if (!(el instanceof HTMLElement)) {
    throw new TypeError(`Expected HTMLElement matching "${selector}"`);
  }
  return el;
};

describe("icon-button", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    vi.restoreAllMocks();
  });

  it("renders a single ghost button with accessible label, ink-only active prominence, and optional titlebar no-drag", () => {
    const onClick = vi.fn<() => void>();
    const ref = createRef<HTMLButtonElement>();

    act(() => {
      root.render(
        <TooltipProvider delay={0}>
          <IconButton
            active
            data-testid="inspect-btn"
            icon={PanelRightIcon}
            label="Toggle inspect"
            onClick={onClick}
            ref={ref}
            shortcut="⌘."
            titlebar
          />
          <IconButton
            active={false}
            data-testid="inactive-btn"
            icon={SidebarLeftIcon}
            label="Toggle sidebar"
          />
        </TooltipProvider>
      );
    });

    const activeBtn = requireEl(container, '[data-testid="inspect-btn"]');
    const inactiveBtn = requireEl(container, '[data-testid="inactive-btn"]');

    act(() => {
      activeBtn.click();
    });

    expect({
      buttonCount: container.querySelectorAll("button").length,
      refAttached: ref.current === activeBtn,
      activeLabel: activeBtn.getAttribute("aria-label"),
      activePressed: activeBtn.getAttribute("aria-pressed"),
      activeSlot: activeBtn.dataset.slot,
      activeHasInkForeground: activeBtn.classList.contains("text-foreground"),
      activeHasNoSecondaryBox: !activeBtn.classList.contains("bg-secondary"),
      activeHasNoDrag: activeBtn.classList.contains("shell-titlebar-no-drag"),
      inactivePressed: inactiveBtn.getAttribute("aria-pressed"),
      inactiveHasMutedInk: inactiveBtn.classList.contains(
        "text-muted-foreground"
      ),
      inactiveHasNoDrag: inactiveBtn.classList.contains(
        "shell-titlebar-no-drag"
      ),
      clickCount: onClick.mock.calls.length,
    }).toStrictEqual({
      buttonCount: 2,
      refAttached: true,
      activeLabel: "Toggle inspect",
      activePressed: "true",
      activeSlot: "icon-button",
      activeHasInkForeground: true,
      activeHasNoSecondaryBox: true,
      activeHasNoDrag: true,
      inactivePressed: "false",
      inactiveHasMutedInk: true,
      inactiveHasNoDrag: false,
      clickCount: 1,
    });
  });

  it("opens tooltip with label and shortcut badge on focus and defaults titlebar tooltip side to bottom", () => {
    act(() => {
      root.render(
        <TooltipProvider delay={0}>
          <IconButton
            data-testid="sidebar-btn"
            icon={SidebarLeftIcon}
            label="Toggle sidebar"
            shortcut="⌘B"
            titlebar
          />
        </TooltipProvider>
      );
    });

    const btn = requireEl(container, '[data-testid="sidebar-btn"]');
    act(() => {
      btn.focus();
    });

    const tooltip = document.body.querySelector(
      '[data-slot="tooltip-content"]'
    );
    const kbd = tooltip?.querySelector('[data-slot="kbd"]');

    expect({
      tooltipRendered: tooltip instanceof HTMLElement,
      tooltipText: tooltip?.textContent,
      tooltipSide:
        tooltip instanceof HTMLElement ? tooltip.dataset.side : undefined,
      kbdText: kbd?.textContent,
    }).toStrictEqual({
      tooltipRendered: true,
      tooltipText: "Toggle sidebar⌘B",
      tooltipSide: "bottom",
      kbdText: "⌘B",
    });
  });
});
