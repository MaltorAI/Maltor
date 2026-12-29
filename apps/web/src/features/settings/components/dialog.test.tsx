// @vitest-environment happy-dom

import { TooltipProvider } from "@maltor/ui/components/ui/tooltip";
import { themeStore } from "@maltor/ui/theme";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { i18n, setAppLanguage } from "@/i18n";

import { SettingsDialog } from "./dialog";

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);

const requireBodyEl = (selector: string): HTMLElement => {
  const el = document.body.querySelector(selector);
  if (!(el instanceof HTMLElement)) {
    throw new TypeError(`Expected HTMLElement matching "${selector}"`);
  }
  return el;
};

const setNativeInputValue = (input: HTMLInputElement, value: string): void => {
  const descriptor = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "value"
  );
  descriptor?.set?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
};

describe(SettingsDialog, () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(async () => {
    await setAppLanguage("en");
    themeStore.setTheme("system");
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    themeStore.setTheme("system");
    vi.restoreAllMocks();
  });

  const renderDialog = (
    props: Partial<Parameters<typeof SettingsDialog>[0]> = {}
  ) => {
    const onOpenChange = vi.fn<(open: boolean) => void>();
    const openHandler = props.onOpenChange ?? onOpenChange;
    act(() => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <TooltipProvider>
            <SettingsDialog
              hostsSlot={<div data-testid="custom-hosts-slot">Hosts Panel</div>}
              onOpenChange={openHandler}
              open
              {...props}
            />
          </TooltipProvider>
        </I18nextProvider>
      );
    });
    return { onOpenChange };
  };

  it("renders tabs, switches to hostsSlot and other categories, and updates theme preference", () => {
    renderDialog();

    expect({
      hasDialog:
        document.body.querySelector('[data-testid="settings-dialog"]') !== null,
      appearanceCurrent: requireBodyEl(
        '[data-testid="settings-tab-appearance"]'
      ).getAttribute("aria-current"),
    }).toStrictEqual({
      hasDialog: true,
      appearanceCurrent: "page",
    });

    // Theme interaction updates themeStore without crashing.
    const darkButton = requireBodyEl('[data-testid="settings-theme-dark"]');
    act(() => {
      darkButton.click();
    });
    expect(themeStore.getSnapshot().theme).toBe("dark");

    // Switch to Typography tab.
    act(() => {
      requireBodyEl('[data-testid="settings-tab-typography"]').click();
    });
    expect({
      typographyCurrent: requireBodyEl(
        '[data-testid="settings-tab-typography"]'
      ).getAttribute("aria-current"),
      hasLigatures:
        document.body.querySelector(
          '[data-testid="settings-code-ligatures"]'
        ) !== null,
    }).toStrictEqual({
      typographyCurrent: "page",
      hasLigatures: true,
    });

    // Switch to Hosts tab and verify hostsSlot renders.
    act(() => {
      requireBodyEl('[data-testid="settings-tab-hosts"]').click();
    });
    expect(requireBodyEl('[data-testid="custom-hosts-slot"]').textContent).toBe(
      "Hosts Panel"
    );

    // Switch to Keybindings tab.
    act(() => {
      requireBodyEl('[data-testid="settings-tab-keybindings"]').click();
    });
    expect(
      requireBodyEl('[data-testid="settings-tab-keybindings"]').getAttribute(
        "aria-current"
      )
    ).toBe("page");
  });

  it("filters categories with the search input and closes cleanly via the close button", () => {
    const { onOpenChange } = renderDialog();

    const searchInput = requireBodyEl('[data-testid="settings-search-input"]');
    if (!(searchInput instanceof HTMLInputElement)) {
      throw new TypeError("Expected settings search input");
    }

    act(() => {
      setNativeInputValue(searchInput, "daemon");
    });

    expect({
      hasHostsTab:
        document.body.querySelector('[data-testid="settings-tab-hosts"]') !==
        null,
      hasAppearanceTab:
        document.body.querySelector(
          '[data-testid="settings-tab-appearance"]'
        ) !== null,
      hostsSlotText: requireBodyEl('[data-testid="custom-hosts-slot"]')
        .textContent,
    }).toStrictEqual({
      hasHostsTab: true,
      hasAppearanceTab: false,
      hostsSlotText: "Hosts Panel",
    });

    // Close button requests dialog dismissal.
    act(() => {
      requireBodyEl('[data-testid="settings-close-button"]').click();
    });
    expect(onOpenChange).toHaveBeenCalledOnce();
    expect(onOpenChange.mock.calls[0]?.[0]).toBeFalsy();
  });
});
