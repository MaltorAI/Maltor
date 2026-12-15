import { Menu, nativeImage, Tray } from "electron";

import type { DesktopLogger } from "./logger";

export interface DesktopTrayOptions {
  onShowWindow: () => void;
  onQuit: () => void;
  logger: DesktopLogger;
}

export interface DesktopTrayHandle {
  destroy: () => void;
}

export const createDesktopTray = (
  options: DesktopTrayOptions
): DesktopTrayHandle | null => {
  if (process.env.MALTOR_HEADLESS_TRAY === "1") {
    return null;
  }

  try {
    const icon = nativeImage.createEmpty();
    const tray = new Tray(icon);
    tray.setToolTip("Maltor");
    if (process.platform === "darwin") {
      tray.setTitle("Maltor");
    }

    const menu = Menu.buildFromTemplate([
      {
        label: "Show Window",
        click: () => {
          options.onShowWindow();
        },
      },
      { type: "separator" },
      {
        label: "Quit",
        click: () => {
          options.onQuit();
        },
      },
    ]);

    tray.setContextMenu(menu);
    tray.on("click", () => {
      options.onShowWindow();
    });

    return {
      destroy: () => {
        if (!tray.isDestroyed()) {
          tray.destroy();
        }
      },
    };
  } catch (error) {
    options.logger.warn(
      "System tray could not be initialized in this environment",
      error
    );
    return null;
  }
};
