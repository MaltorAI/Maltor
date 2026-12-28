import {
  DESKTOP_TITLEBAR_HEIGHT,
  DESKTOP_WINDOW_BACKGROUND,
} from "@maltor/contract/desktop-bridge";
import { describe, expect, it, vi } from "vitest";

import {
  getMenuOwnsWorkspaceShortcuts,
  getTitlebarInset,
  getTrafficLightPosition,
  getWindowBackgroundColor,
  getWindowTitleBarOptions,
  isDarkHexColor,
  isDraggableTitlebar,
  MAC_TRAFFIC_LIGHT_HEIGHT,
  MAC_TRAFFIC_LIGHT_Y_INSET,
  TRAFFIC_LIGHT_X,
  updateTitleBarOverlayTheme,
} from "./window-chrome";

interface OverlayOptions {
  color?: string;
  symbolColor?: string;
  height?: number;
}

const createOverlayWindowMock = (isDestroyed = false) => {
  const setTitleBarOverlay = vi.fn<(options: OverlayOptions) => void>();
  return {
    window: { isDestroyed: () => isDestroyed, setTitleBarOverlay },
    setTitleBarOverlay,
  };
};

const expectHiddenOverlay = (color: string, symbolColor: string) => ({
  titleBarStyle: "hidden",
  autoHideMenuBar: true,
  titleBarOverlay: {
    color,
    symbolColor,
    height: DESKTOP_TITLEBAR_HEIGHT,
  },
});

describe("window-chrome", () => {
  it("calibrates macOS hiddenInset traffic light position and window options", () => {
    expect({
      height: MAC_TRAFFIC_LIGHT_HEIGHT,
      inset: MAC_TRAFFIC_LIGHT_Y_INSET,
      position: getTrafficLightPosition(44),
      titlebarInset: getTitlebarInset("darwin"),
      draggable: isDraggableTitlebar("darwin"),
      menuOwnsShortcuts: getMenuOwnsWorkspaceShortcuts("darwin"),
      titleBarOptions: getWindowTitleBarOptions(true, "darwin"),
      lightBg: getWindowBackgroundColor(false),
      darkBg: getWindowBackgroundColor(true),
      customBg: getWindowBackgroundColor(true, "#20222b"),
    }).toStrictEqual({
      height: 12,
      inset: 2,
      position: { x: TRAFFIC_LIGHT_X, y: 14 },
      titlebarInset: "leading",
      draggable: true,
      menuOwnsShortcuts: true,
      titleBarOptions: {
        titleBarStyle: "hiddenInset",
        trafficLightPosition: { x: 16, y: 14 },
      },
      lightBg: DESKTOP_WINDOW_BACKGROUND.light,
      darkBg: DESKTOP_WINDOW_BACKGROUND.dark,
      customBg: "#20222b",
    });
  });

  it.each(["win32", "linux"] as const)(
    "uses unified hidden titlebar with luminance-derived symbolColor on %s",
    (platform) => {
      const optionCases: readonly [
        isDark: boolean,
        customColor: string | undefined,
        expectedColor: string,
        expectedSymbol: string,
      ][] = [
        [true, undefined, DESKTOP_WINDOW_BACKGROUND.dark, "#fafafa"],
        [false, undefined, DESKTOP_WINDOW_BACKGROUND.light, "#171717"],
        [true, "#1a1b26", "#1a1b26", "#fafafa"],
        [true, "#fafafa", "#fafafa", "#171717"],
        [false, "#112233", "#112233", "#fafafa"],
      ];

      expect({
        titlebarInset: getTitlebarInset(platform),
        draggable: isDraggableTitlebar(platform),
        menuOwnsShortcuts: getMenuOwnsWorkspaceShortcuts(platform),
        options: optionCases.map(([isDark, custom]) =>
          getWindowTitleBarOptions(isDark, platform, custom)
        ),
      }).toStrictEqual({
        titlebarInset: "trailing",
        draggable: true,
        menuOwnsShortcuts: false,
        options: optionCases.map((entry) =>
          expectHiddenOverlay(entry[2], entry[3])
        ),
      });

      const overlayCases: readonly [
        isDark: boolean,
        customColor: string,
        expectedSymbol: string,
      ][] = [
        [true, "#112233", "#fafafa"],
        [true, "#f5f5f5", "#171717"],
        [false, "#112233", "#fafafa"],
      ];

      const { window, setTitleBarOverlay } = createOverlayWindowMock();
      for (const [isDark, color, symbolColor] of overlayCases) {
        updateTitleBarOverlayTheme(window, isDark, platform, color);
        expect(setTitleBarOverlay).toHaveBeenLastCalledWith({
          color,
          symbolColor,
          height: DESKTOP_TITLEBAR_HEIGHT,
        });
      }
      expect(setTitleBarOverlay).toHaveBeenCalledTimes(overlayCases.length);
    }
  );

  it("skips setTitleBarOverlay on darwin and destroyed windows", () => {
    const darwin = createOverlayWindowMock(false);
    const destroyed = createOverlayWindowMock(true);

    updateTitleBarOverlayTheme(darwin.window, true, "darwin");
    updateTitleBarOverlayTheme(destroyed.window, true, "win32");

    expect(darwin.setTitleBarOverlay).not.toHaveBeenCalled();
    expect(destroyed.setTitleBarOverlay).not.toHaveBeenCalled();
  });

  it("classifies #rrggbb luminance accurately via isDarkHexColor", () => {
    expect({
      black: isDarkHexColor("#000000"),
      darkSurface: isDarkHexColor("#171717"),
      darkCustom: isDarkHexColor("#1a1b26"),
      midDarkGray: isDarkHexColor("#737373"),
      midLightGray: isDarkHexColor("#808080"),
      lightGray: isDarkHexColor("#b0b0b0"),
      lightSurface: isDarkHexColor("#fafafa"),
      white: isDarkHexColor("#ffffff"),
      upperDark: isDarkHexColor("#112233"),
      upperLight: isDarkHexColor("#AABBCC"),
      invalid: isDarkHexColor("not-a-hex"),
    }).toStrictEqual({
      black: true,
      darkSurface: true,
      darkCustom: true,
      midDarkGray: true,
      midLightGray: false,
      lightGray: false,
      lightSurface: false,
      white: false,
      upperDark: true,
      upperLight: false,
      invalid: false,
    });
  });
});
