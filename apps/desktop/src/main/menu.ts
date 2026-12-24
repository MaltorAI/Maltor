import type { MenuItemConstructorOptions } from "electron";
import { Menu } from "electron";

import type { DesktopMode } from "./daemon-manager";

export interface ApplicationMenuOptions {
  readonly mode: DesktopMode;
  readonly platform?: NodeJS.Platform;
  readonly appName?: string;
  readonly onOpenSettings: () => void;
  readonly onZoomIn: () => void;
  readonly onZoomOut: () => void;
  readonly onResetZoom: () => void;
}

const buildViewSubmenu = (
  options: ApplicationMenuOptions
): MenuItemConstructorOptions[] => {
  // Never use raw zoomIn/zoomOut/resetZoom roles; route all zoom through applyWindowZoom so
  // physical titlebar lock, traffic-light alignment, and renderer zoom state stay synchronized.
  const items: MenuItemConstructorOptions[] = [
    {
      label: "Zoom In",
      accelerator: "CmdOrCtrl+=",
      click: () => {
        options.onZoomIn();
      },
    },
    {
      label: "Zoom In (Plus)",
      accelerator: "CmdOrCtrl+Plus",
      visible: false,
      click: () => {
        options.onZoomIn();
      },
    },
    {
      label: "Zoom In (Numpad)",
      accelerator: "CmdOrCtrl+numadd",
      visible: false,
      click: () => {
        options.onZoomIn();
      },
    },
    {
      label: "Zoom Out",
      accelerator: "CmdOrCtrl+-",
      click: () => {
        options.onZoomOut();
      },
    },
    {
      label: "Zoom Out (Numpad)",
      accelerator: "CmdOrCtrl+numsub",
      visible: false,
      click: () => {
        options.onZoomOut();
      },
    },
    {
      label: "Actual Size",
      accelerator: "CmdOrCtrl+0",
      click: () => {
        options.onResetZoom();
      },
    },
    {
      label: "Actual Size (Numpad)",
      accelerator: "CmdOrCtrl+num0",
      visible: false,
      click: () => {
        options.onResetZoom();
      },
    },
    { type: "separator" },
    { role: "togglefullscreen" },
  ];

  if (options.mode === "development") {
    items.push(
      { type: "separator" },
      { role: "reload" },
      { role: "forceReload" },
      { role: "toggleDevTools" }
    );
  }

  return items;
};

/** Builds the pure application menu template for macOS, Windows, and Linux. */
export const buildApplicationMenuTemplate = (
  options: ApplicationMenuOptions
): MenuItemConstructorOptions[] => {
  const platform = options.platform ?? process.platform;
  const appName = options.appName ?? "Maltor";
  const settingsItem: MenuItemConstructorOptions = {
    label: "Settings...",
    accelerator: "CmdOrCtrl+,",
    click: () => {
      options.onOpenSettings();
    },
  };

  if (platform === "darwin") {
    return [
      {
        label: appName,
        submenu: [
          { role: "about" },
          { type: "separator" },
          settingsItem,
          { type: "separator" },
          { role: "services" },
          { type: "separator" },
          { role: "hide" },
          { role: "hideOthers" },
          { role: "unhide" },
          { type: "separator" },
          { role: "quit" },
        ],
      },
      { role: "editMenu" },
      {
        label: "View",
        submenu: buildViewSubmenu(options),
      },
      { role: "windowMenu" },
    ];
  }

  return [
    {
      label: "File",
      submenu: [settingsItem, { type: "separator" }, { role: "quit" }],
    },
    { role: "editMenu" },
    {
      label: "View",
      submenu: buildViewSubmenu(options),
    },
    { role: "windowMenu" },
  ];
};

/** Creates the native Electron application menu backed by unified main-process shell actions. */
export const buildApplicationMenu = (options: ApplicationMenuOptions) =>
  Menu.buildFromTemplate(buildApplicationMenuTemplate(options));
