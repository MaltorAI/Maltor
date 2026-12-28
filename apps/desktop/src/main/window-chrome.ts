import type { DesktopTitlebarInset } from "@maltor/contract/desktop-bridge";
import {
  DESKTOP_TITLEBAR_HEIGHT,
  DESKTOP_WINDOW_BACKGROUND,
} from "@maltor/contract/desktop-bridge";
import type { BrowserWindow } from "electron";

const DARK_TITLEBAR_SYMBOL = "#fafafa";
const LIGHT_TITLEBAR_SYMBOL = "#171717";
const HEX_COLOR_PATTERN =
  /^#(?<r>[0-9a-fA-F]{2})(?<g>[0-9a-fA-F]{2})(?<b>[0-9a-fA-F]{2})$/u;
// WCAG relative luminance equal-contrast crossover between dark and light foregrounds (~0.179).
const DARK_LUMINANCE_THRESHOLD = 0.179;

const srgbChannelToLinear = (channel: number): number => {
  const normalized = channel / 255;
  return normalized <= 0.04045
    ? normalized / 12.92
    : ((normalized + 0.055) / 1.055) ** 2.4;
};

/** Returns true when a `#rrggbb` hex color has dark WCAG relative luminance. */
export const isDarkHexColor = (hex: string): boolean => {
  const match = HEX_COLOR_PATTERN.exec(hex.trim());
  const groups = match?.groups;
  if (
    groups?.r === undefined ||
    groups.g === undefined ||
    groups.b === undefined
  ) {
    return false;
  }
  const r = Number.parseInt(groups.r, 16);
  const g = Number.parseInt(groups.g, 16);
  const b = Number.parseInt(groups.b, 16);
  const luminance =
    0.2126 * srgbChannelToLinear(r) +
    0.7152 * srgbChannelToLinear(g) +
    0.0722 * srgbChannelToLinear(b);
  return luminance < DARK_LUMINANCE_THRESHOLD;
};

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

/** Semantic titlebar window-control inset side reported to the renderer bridge. */
export const getTitlebarInset = (
  platform: NodeJS.Platform = process.platform
): DesktopTitlebarInset => (platform === "darwin" ? "leading" : "trailing");

/** All three desktop OSes use hidden titlebars with web drag regions. */
export const isDraggableTitlebar = (
  _platform: NodeJS.Platform = process.platform
): boolean => true;

/** Only macOS native menus own workspace Cmd+* accelerators so Win/Linux xterm PTY stays unblocked. */
export const getMenuOwnsWorkspaceShortcuts = (
  platform: NodeJS.Platform = process.platform
): boolean => platform === "darwin";

export const getWindowBackgroundColor = (
  shouldUseDarkColors: boolean,
  customBackgroundColor?: string
): string =>
  customBackgroundColor ??
  (shouldUseDarkColors
    ? DESKTOP_WINDOW_BACKGROUND.dark
    : DESKTOP_WINDOW_BACKGROUND.light);

/**
 * Returns unified hidden BrowserWindow titlebar options across all 3 desktop OSes (WC-01, ADR 006):
 * - macOS: hiddenInset + calibrated traffic lights (no titleBarOverlay to avoid resize jitter)
 * - Windows & Linux: hidden + autoHideMenuBar + native titleBarOverlay (preserves Win11 Snap Layouts and Linux WCO)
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

  const color = getWindowBackgroundColor(shouldUseDarkColors, backgroundColor);
  return {
    titleBarStyle: "hidden",
    autoHideMenuBar: true,
    titleBarOverlay: {
      color,
      symbolColor: isDarkHexColor(color)
        ? DARK_TITLEBAR_SYMBOL
        : LIGHT_TITLEBAR_SYMBOL,
      height: DESKTOP_TITLEBAR_HEIGHT,
    },
  };
};

/** Updates the Windows and Linux `titleBarOverlay` colors when theme or custom background changes. */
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
