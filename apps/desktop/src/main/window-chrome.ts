import {
  DESKTOP_TITLEBAR_HEIGHT,
  DESKTOP_WINDOW_BACKGROUND,
} from "@maltor/contract";

const DARK_TITLEBAR_SYMBOL = "#fafafa";
const LIGHT_TITLEBAR_SYMBOL = "#171717";

// Near-transparent ARGB: #00000000 breaks transparency on Linux WCO titlebar overlays.
const TRANSPARENT_TITLEBAR_OVERLAY_COLOR = "#01000000";

/** Left coordinate locking the red macOS traffic light to the 16px SidebarRail redline. */
export const TRAFFIC_LIGHT_X = 16;

/**
 * AppKit wraps each 12pt macOS traffic light inside a 16pt button frame
 * (2pt top inset + 12pt dot + 2pt bottom inset), so the visual dot center is `y + 8`.
 */
export const TRAFFIC_LIGHT_CENTER_OFFSET = 8;

interface WindowTitleBarOverlayOptions {
  color: string;
  symbolColor: string;
  height: number;
}

type WindowTitleBarOptions =
  | {
      titleBarStyle: "hiddenInset";
      trafficLightPosition: { x: number; y: number };
    }
  | {
      titleBarStyle: "hidden";
      autoHideMenuBar: true;
      titleBarOverlay: WindowTitleBarOverlayOptions;
    };

/** Computes physical macOS traffic-light coordinates centered vertically in `titlebarHeight`. */
export const getTrafficLightPosition = (
  titlebarHeight: number = DESKTOP_TITLEBAR_HEIGHT
): { x: number; y: number } => ({
  x: TRAFFIC_LIGHT_X,
  y: Math.round(titlebarHeight / 2 - TRAFFIC_LIGHT_CENTER_OFFSET),
});

export const getWindowBackgroundColor = (
  shouldUseDarkColors: boolean
): string =>
  shouldUseDarkColors
    ? DESKTOP_WINDOW_BACKGROUND.dark
    : DESKTOP_WINDOW_BACKGROUND.light;

export const getWindowTitleBarOptions = (
  shouldUseDarkColors: boolean,
  platform: NodeJS.Platform = process.platform
): WindowTitleBarOptions => {
  if (platform === "darwin") {
    // Do not set titleBarOverlay on macOS to avoid Chromium/Electron 1-frame resize jitter.
    return {
      titleBarStyle: "hiddenInset",
      trafficLightPosition: getTrafficLightPosition(),
    };
  }

  return {
    titleBarStyle: "hidden",
    autoHideMenuBar: true,
    titleBarOverlay: {
      color: TRANSPARENT_TITLEBAR_OVERLAY_COLOR,
      symbolColor: shouldUseDarkColors
        ? DARK_TITLEBAR_SYMBOL
        : LIGHT_TITLEBAR_SYMBOL,
      height: DESKTOP_TITLEBAR_HEIGHT,
    },
  };
};
