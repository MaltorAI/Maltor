// Tracked in FEAT-05: align TITLEBAR_HEIGHT (44px) with --shell-titlebar-height (38px / 2.375rem) and verify macOS/Win/Linux WCO overlays.
export const TITLEBAR_HEIGHT = 44;

const DARK_WINDOW_BACKGROUND = "#0a0a0a";
const LIGHT_WINDOW_BACKGROUND = "#ffffff";
const DARK_TITLEBAR_SYMBOL = "#fafafa";
const LIGHT_TITLEBAR_SYMBOL = "#171717";

// Near-transparent ARGB: #00000000 breaks transparency on Linux WCO titlebar overlays.
const TRANSPARENT_TITLEBAR_OVERLAY_COLOR = "#01000000";

const TRAFFIC_LIGHT_X = 16;
const TRAFFIC_LIGHT_HALF_HEIGHT = 6;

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

export const getWindowBackgroundColor = (
  shouldUseDarkColors: boolean
): string =>
  shouldUseDarkColors ? DARK_WINDOW_BACKGROUND : LIGHT_WINDOW_BACKGROUND;

export const getWindowTitleBarOptions = (
  shouldUseDarkColors: boolean,
  platform: NodeJS.Platform = process.platform
): WindowTitleBarOptions => {
  if (platform === "darwin") {
    // Do not set titleBarOverlay on macOS to avoid Chromium/Electron 1-frame resize jitter.
    return {
      titleBarStyle: "hiddenInset",
      trafficLightPosition: {
        x: TRAFFIC_LIGHT_X,
        y: Math.round(TITLEBAR_HEIGHT / 2 - TRAFFIC_LIGHT_HALF_HEIGHT),
      },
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
      height: TITLEBAR_HEIGHT,
    },
  };
};
