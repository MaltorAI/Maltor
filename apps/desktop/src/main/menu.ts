import type { DesktopShellCommand } from "@maltor/contract/desktop-bridge";
import type { MenuItemConstructorOptions } from "electron";
import { Menu } from "electron";

import type { DesktopMode } from "./daemon-manager";

export interface ApplicationMenuOptions {
  readonly mode: DesktopMode;
  readonly isPackaged?: boolean;
  readonly platform?: NodeJS.Platform;
  readonly appName?: string;
  readonly onShellCommand: (command: DesktopShellCommand) => void;
  readonly onZoomIn: () => void;
  readonly onZoomOut: () => void;
  readonly onResetZoom: () => void;
  readonly onQuit: () => void;
  readonly onOpenDocumentation: () => void;
}

const buildEditSubmenu = (): MenuItemConstructorOptions[] => [
  // Explicit standard Edit roles guarantee Cmd/Ctrl+C/V/X/A/Z never break in custom menus (NM-01).
  { role: "undo" },
  { role: "redo" },
  { type: "separator" },
  { role: "cut" },
  { role: "copy" },
  { role: "paste" },
  { role: "pasteAndMatchStyle" },
  { role: "delete" },
  { type: "separator" },
  { role: "selectAll" },
];

const buildViewSubmenu = (
  options: ApplicationMenuOptions,
  isDarwin: boolean
): MenuItemConstructorOptions[] => {
  // On macOS, native View menu items own workspace Cmd+* accelerators matching apps/web/src/lib/shortcuts.ts.
  // On Win/Linux, leave Ctrl+* accelerators unassigned so focus-scoped hotkeys yield to xterm PTY.
  // Never use raw zoomIn/zoomOut/resetZoom roles; route zoom through applyWindowZoom to keep titlebar alignment locked.
  const items: MenuItemConstructorOptions[] = [
    {
      label: "Toggle Sidebar",
      ...(isDarwin ? { accelerator: "Cmd+B" } : {}),
      click: () => {
        options.onShellCommand("toggle-sidebar");
      },
    },
    {
      label: "Toggle Inspector",
      ...(isDarwin ? { accelerator: "Cmd+Alt+B" } : {}),
      click: () => {
        options.onShellCommand("toggle-inspect");
      },
    },
    {
      label: "Toggle Terminal",
      ...(isDarwin ? { accelerator: "Cmd+J" } : {}),
      click: () => {
        options.onShellCommand("toggle-terminal");
      },
    },
    {
      label: "Swap Panes",
      ...(isDarwin ? { accelerator: "Cmd+Shift+S" } : {}),
      click: () => {
        options.onShellCommand("swap-panes");
      },
    },
    { type: "separator" },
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

  const showDevToolsItems =
    options.isPackaged === undefined
      ? options.mode === "development"
      : !options.isPackaged;

  if (showDevToolsItems) {
    items.push(
      { type: "separator" },
      { role: "reload" },
      { role: "forceReload" },
      { role: "toggleDevTools" }
    );
  }

  return items;
};

const buildHelpMenu = (
  options: ApplicationMenuOptions
): MenuItemConstructorOptions => ({
  label: "Help",
  role: "help",
  submenu: [
    {
      label: "Maltor Documentation",
      click: () => {
        options.onOpenDocumentation();
      },
    },
  ],
});

/** Builds the pure application menu template for macOS, Windows, and Linux. */
export const buildApplicationMenuTemplate = (
  options: ApplicationMenuOptions
): MenuItemConstructorOptions[] => {
  const platform = options.platform ?? process.platform;
  const appName = options.appName ?? "Maltor";
  const isDarwin = platform === "darwin";

  if (isDarwin) {
    return [
      {
        label: appName,
        submenu: [
          { role: "about" },
          { type: "separator" },
          {
            label: "Settings…",
            accelerator: "Cmd+,",
            click: () => {
              options.onShellCommand("open-settings");
            },
          },
          { type: "separator" },
          { role: "services" },
          { type: "separator" },
          { role: "hide" },
          { role: "hideOthers" },
          { role: "unhide" },
          { type: "separator" },
          {
            // Custom Quit item routes Cmd+Q through the unified quit coordinator (DI-03).
            label: `Quit ${appName}`,
            accelerator: "Cmd+Q",
            click: () => {
              options.onQuit();
            },
          },
        ],
      },
      {
        label: "File",
        submenu: [
          {
            label: "New Thread",
            accelerator: "Cmd+N",
            click: () => {
              options.onShellCommand("new-thread");
            },
          },
          { type: "separator" },
          { role: "close" },
        ],
      },
      {
        label: "Edit",
        submenu: buildEditSubmenu(),
      },
      {
        label: "View",
        submenu: buildViewSubmenu(options, true),
      },
      {
        label: "Window",
        role: "windowMenu",
        submenu: [
          { role: "minimize" },
          { role: "zoom" },
          { type: "separator" },
          { role: "front" },
        ],
      },
      buildHelpMenu(options),
    ];
  }

  // Leave Ctrl+, unassigned in Win/Linux native menu so the focus-scoped in-app hotkey manager
  // remains the single shortcut owner without double-firing or stealing terminal input.
  return [
    {
      label: "File",
      submenu: [
        {
          label: "New Thread",
          click: () => {
            options.onShellCommand("new-thread");
          },
        },
        { type: "separator" },
        {
          label: "Settings",
          click: () => {
            options.onShellCommand("open-settings");
          },
        },
        { type: "separator" },
        {
          label: "Quit",
          click: () => {
            options.onQuit();
          },
        },
      ],
    },
    {
      label: "Edit",
      submenu: buildEditSubmenu(),
    },
    {
      label: "View",
      submenu: buildViewSubmenu(options, false),
    },
    {
      label: "Window",
      role: "windowMenu",
      submenu: [{ role: "minimize" }, { role: "close" }],
    },
    buildHelpMenu(options),
  ];
};

/** Creates the native Electron application menu backed by unified main-process shell actions. */
export const buildApplicationMenu = (options: ApplicationMenuOptions) =>
  Menu.buildFromTemplate(buildApplicationMenuTemplate(options));
