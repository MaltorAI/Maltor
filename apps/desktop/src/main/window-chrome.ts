import {
  DESKTOP_TITLEBAR_HEIGHT,
  DESKTOP_WINDOW_BACKGROUND,
} from "@maltor/contract/desktop-bridge";
import type { BrowserWindow } from "electron";

const DARK_TITLEBAR_SYMBOL = "#fafafa";
const LIGHT_TITLEBAR_SYMBOL = "#171717";

/** Left coordinate locking the red macOS traffic light to the 16px SidebarRail redline. */
export const TRAFFIC_LIGHT_X = 16;

/** Native macOS AppKit traffic-light dot diameter in points. */
export const MAC_TRAFFIC_LIGHT_HEIGHT = 12;

/**
 * Empirical AppKit vertical inset compensation when `trafficLightPosition` is customized.
 * Calibrated on macOS 15.7.2 (Build 24G325) + Electron 45.x: custom `trafficLightPosition`
 * shifts the 12pt traffic-light group +2px lower than naive `(height - 12) / 2` centering.
 * Re-calibrate via live shell screenshot whenever upgrading major macOS or Electron versions.
 */
export const MAC_TRAFFIC_LIGHT_Y_INSET = 2;

export interface WindowTitleBarOverlayOptions {
  readonly color: string;
  readonly symbolColor: string;
  readonly height: number;
}

export type WindowTitleBarOptions =
  | {
      readonly titleBarStyle: "hiddenInset";
      readonly trafficLightPosition: { readonly x: number; readonly y: number };
    }
  | {
      readonly titleBarStyle: "hidden";
      readonly autoHideMenuBar: true;
      readonly titleBarOverlay: WindowTitleBarOverlayOptions;
    }
  | {
      readonly autoHideMenuBar: true;
    };

/** Computes physical macOS traffic-light coordinates centered vertically in `titlebarHeight`. */
export const getTrafficLightPosition = (
  titlebarHeight: number = DESKTOP_TITLEBAR_HEIGHT
): { x: number; y: number } => ({
  x: TRAFFIC_LIGHT_X,
  y:
    Math.round((titlebarHeight - MAC_TRAFFIC_LIGHT_HEIGHT) / 2) -
    MAC_TRAFFIC_LIGHT_Y_INSET,
});

export const getWindowBackgroundColor = (
  shouldUseDarkColors: boolean,
  customBackgroundColor?: string
): string =>
  customBackgroundColor ??
  (shouldUseDarkColors
    ? DESKTOP_WINDOW_BACKGROUND.dark
    : DESKTOP_WINDOW_BACKGROUND.light);

/**
 * Returns per-OS BrowserWindow titlebar options (WC-01, PC-06):
 * - macOS: hiddenInset + calibrated traffic lights (no titleBarOverlay to avoid resize jitter)
 * - Windows: hidden + native titleBarOverlay preserving Win11 Snap Layouts
 * - Linux: native WM decorations with autoHideMenuBar so GNOME/KDE button placement stays native
 */
export const getWindowTitleBarOptions = (
  shouldUseDarkColors: boolean,
  platform: NodeJS.Platform = process.platform,
  backgroundColor?: string
): WindowTitleBarOptions => {
  if (platform === "darwin") {
    return {
      titleBarStyle: "hiddenInset",
      trafficLightPosition: getTrafficLightPosition(),
    };
  }

  if (platform === "win32") {
    return {
      titleBarStyle: "hidden",
      autoHideMenuBar: true,
      titleBarOverlay: {
        color: getWindowBackgroundColor(shouldUseDarkColors, backgroundColor),
        symbolColor: shouldUseDarkColors
          ? DARK_TITLEBAR_SYMBOL
          : LIGHT_TITLEBAR_SYMBOL,
        height: DESKTOP_TITLEBAR_HEIGHT,
      },
    };
  }

  return {
    autoHideMenuBar: true,
  };
};

/** Updates the Windows `titleBarOverlay` colors when theme or ThemePack background changes. */
export const updateTitleBarOverlayTheme = (
  window: Pick<BrowserWindow, "isDestroyed" | "setTitleBarOverlay">,
  shouldUseDarkColors: boolean,
  platform: NodeJS.Platform = process.platform,
  backgroundColor?: string
): void => {
  if (window.isDestroyed()) {
    return;
  }
  const titleBarOptions = getWindowTitleBarOptions(
    shouldUseDarkColors,
    platform,
    backgroundColor
  );
  if (
    "titleBarOverlay" in titleBarOptions &&
    typeof window.setTitleBarOverlay === "function"
  ) {
    window.setTitleBarOverlay({ ...titleBarOptions.titleBarOverlay });
  }
};
