import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { inflateSync } from "node:zlib";

import type { DesktopShellCommand } from "@maltor/contract/desktop-bridge";
import {
  clampDesktopZoomFactor,
  DESKTOP_TITLEBAR_HEIGHT,
  DesktopNotificationPayloadSchema,
  DesktopPlatformSchema,
  DesktopShellCommandSchema,
} from "@maltor/contract/desktop-bridge";
import type { MenuItemConstructorOptions } from "electron";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  buildConfirmDialogMessageBoxOptions,
  formatNonMacDocumentTitle,
  IPC_ZOOM_CHANGE,
  isLoginItemSupported,
  resolveElectronProgressBarArgs,
} from "./ipc";
import { buildApplicationMenuTemplate } from "./menu";
import {
  createOpenTargetQueue,
  extractOpenTargetsFromArgv,
} from "./open-targets";
import {
  APP_ORIGIN,
  ensureRootBaseHref,
  isAllowedDeepLinkUrl,
  isAllowedExternalUrl,
  isAllowedRendererOrigin,
  resolveRendererFilePath,
  sanitizeAllowedExternalUrl,
} from "./security";
import {
  buildBadgeOverlayPngBuffer,
  buildTrayMenuTemplate,
  buildTrayPngBuffer,
} from "./tray";
import type { ContextMenuInput, ZoomableWindow } from "./window";
import {
  applyWindowZoom,
  buildContextMenuTemplate,
  shouldBlockBrowserInput,
  syncTrafficLights,
} from "./window";
import {
  getTrafficLightPosition,
  getWindowBackgroundColor,
  getWindowTitleBarOptions,
} from "./window-chrome";

vi.mock(import("electron"), () => ({}));

const invokeMenuClick = (
  item: MenuItemConstructorOptions | undefined
): void => {
  if (typeof item?.click === "function") {
    Reflect.apply(item.click, undefined, []);
  }
};

const tempDirs: string[] = [];

const makeTempDir = (): string => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "maltor-desktop-sec-"));
  tempDirs.push(dir);
  return dir;
};

const flattenMenuItems = (
  items: readonly MenuItemConstructorOptions[]
): MenuItemConstructorOptions[] => {
  const flattened: MenuItemConstructorOptions[] = [];
  for (const item of items) {
    flattened.push(item);
    if (Array.isArray(item.submenu)) {
      flattened.push(...flattenMenuItems(item.submenu));
    }
  }
  return flattened;
};

const makeBrowserInput = (
  key: string,
  mods: Partial<{
    type: string;
    code: string;
    control: boolean;
    meta: boolean;
    alt: boolean;
    shift: boolean;
  }> = {}
) => ({
  type: mods.type ?? "keyDown",
  key,
  ...(mods.code === undefined ? {} : { code: mods.code }),
  control: mods.control ?? false,
  meta: mods.meta ?? false,
  alt: mods.alt ?? false,
  shift: mods.shift ?? false,
});

const createBaseContextMenuParams = (
  overrides: Partial<ContextMenuInput> = {}
): ContextMenuInput => ({
  isEditable: false,
  selectionText: "",
  linkURL: "",
  misspelledWord: "",
  dictionarySuggestions: [],
  x: 120,
  y: 240,
  editFlags: {
    canUndo: false,
    canRedo: false,
    canCut: false,
    canCopy: false,
    canPaste: false,
    canDelete: false,
    canSelectAll: false,
    canEditRichly: false,
  },
  ...overrides,
});

describe("desktop shell security helpers", () => {
  afterEach(() => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir !== undefined) {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
  });

  it("allows http, https, and non-empty mailto external URLs and returns trimmed sanitized strings", () => {
    expect({
      https: isAllowedExternalUrl("https://maltor.ai/docs"),
      http: isAllowedExternalUrl("http://127.0.0.1:4310/healthz"),
      mailtoWithQuery: isAllowedExternalUrl(
        "mailto:support@maltor.ai?subject=Help"
      ),
      mailtoOps: isAllowedExternalUrl("mailto:ops@maltor.dev"),
      trimmed: sanitizeAllowedExternalUrl("  https://maltor.ai/docs  "),
      rejectedCrlf: sanitizeAllowedExternalUrl(
        "mailto:a@b.com\r\nBcc:evil@x.com"
      ),
    }).toStrictEqual({
      https: true,
      http: true,
      mailtoWithQuery: true,
      mailtoOps: true,
      trimmed: "https://maltor.ai/docs",
      rejectedCrlf: null,
    });
  });

  it("rejects non-http/mailto external URLs, empty or malformed mailto, control chars, and overlong values", () => {
    const blockedScheme = "javascript";
    const scriptUrl = `${blockedScheme}:alert(1)`;
    const blocked = [
      "file:///etc/passwd",
      scriptUrl,
      "data:text/html,<h1>x</h1>",
      "smb://server/share",
      "app://maltor/",
      "mailto:",
      "mailto:   ",
      "mailto:/",
      "mailto://evil",
      "mailto:a@b.com\r\nBcc:evil@x.com",
      "\u0000https://example.com",
      "https://example.com/\tpath",
      "https://example.com/\u007Fpath",
      `https://maltor.ai/${"a".repeat(4096)}`,
      "not a url",
      "",
    ];

    expect(blocked.map((url) => isAllowedExternalUrl(url))).toStrictEqual(
      blocked.map(() => false)
    );
  });

  it("validates maltor: deep-link URLs strictly", () => {
    expect({
      validThread: isAllowedDeepLinkUrl("maltor://thread/abc"),
      validSettings: isAllowedDeepLinkUrl("maltor://settings"),
      httpsBlocked: isAllowedDeepLinkUrl("https://maltor.ai"),
      fileBlocked: isAllowedDeepLinkUrl("file:///etc/passwd"),
      bareSchemeBlocked: isAllowedDeepLinkUrl("maltor:"),
      emptyHostBlocked: isAllowedDeepLinkUrl("maltor://"),
      emptyPathBlocked: isAllowedDeepLinkUrl("maltor:///"),
      crlfBlocked: isAllowedDeepLinkUrl("maltor://x\r\ny"),
      nullByteBlocked: isAllowedDeepLinkUrl("\u0000maltor://thread/abc"),
      overlongBlocked: isAllowedDeepLinkUrl(
        `maltor://thread/${"a".repeat(4096)}`
      ),
      emptyBlocked: isAllowedDeepLinkUrl(""),
    }).toStrictEqual({
      validThread: true,
      validSettings: true,
      httpsBlocked: false,
      fileBlocked: false,
      bareSchemeBlocked: false,
      emptyHostBlocked: false,
      emptyPathBlocked: false,
      crlfBlocked: false,
      nullByteBlocked: false,
      overlongBlocked: false,
      emptyBlocked: false,
    });
  });

  it("validates renderer origins strictly against app://maltor", () => {
    expect(isAllowedRendererOrigin(`${APP_ORIGIN}/`)).toBeTruthy();
    expect(isAllowedRendererOrigin(`${APP_ORIGIN}/settings`)).toBeTruthy();
    expect(isAllowedRendererOrigin("app://evil/")).toBeFalsy();
    expect(isAllowedRendererOrigin("https://evil.example/")).toBeFalsy();
    expect(isAllowedRendererOrigin(undefined)).toBeFalsy();
  });

  it("validates dev renderer origins strictly against configured devOrigin", () => {
    expect(
      isAllowedRendererOrigin(
        "http://127.0.0.1:5173/hosts/local",
        "http://127.0.0.1:5173"
      )
    ).toBeTruthy();
    expect(
      isAllowedRendererOrigin(
        "http://localhost:5173/hosts/local",
        "http://127.0.0.1:5173"
      )
    ).toBeFalsy();
    expect(
      isAllowedRendererOrigin("file:///index.html", "http://127.0.0.1:5173")
    ).toBeFalsy();
  });

  it("resolves renderer files safely and falls back to index.html for SPA routes", () => {
    const rootDir = makeTempDir();
    const assetsDir = path.join(rootDir, "assets");
    fs.mkdirSync(assetsDir, { recursive: true });

    const indexPath = path.join(rootDir, "index.html");
    const jsPath = path.join(assetsDir, "app.js");
    fs.writeFileSync(indexPath, "<!doctype html><div id='root'></div>");
    fs.writeFileSync(jsPath, "console.log('ok');");

    const realIndex = fs.realpathSync(indexPath);
    const realJs = fs.realpathSync(jsPath);

    expect(resolveRendererFilePath(rootDir, "/")).toStrictEqual({
      ok: true,
      filePath: realIndex,
    });
    expect(resolveRendererFilePath(rootDir, "/assets/app.js")).toStrictEqual({
      ok: true,
      filePath: realJs,
    });
    expect(
      resolveRendererFilePath(rootDir, "/hosts/local/terminal")
    ).toStrictEqual({
      ok: true,
      filePath: realIndex,
    });
    expect(
      resolveRendererFilePath(rootDir, "/assets/missing.js")
    ).toStrictEqual({
      ok: false,
      status: 404,
    });
  });

  it("blocks path traversal, encoded traversal, null bytes, backslashes, and symlink escapes", () => {
    const rootDir = makeTempDir();
    const outsideDir = makeTempDir();
    const indexPath = path.join(rootDir, "index.html");
    const secretPath = path.join(outsideDir, "secret.txt");

    fs.writeFileSync(indexPath, "<!doctype html><div id='root'></div>");
    fs.writeFileSync(secretPath, "top-secret");
    fs.symlinkSync(secretPath, path.join(rootDir, "escape.txt"));

    const forbiddenPaths = [
      "/../secret.txt",
      "/%2e%2e/secret.txt",
      "/index.html%00.png",
      "/assets\\app.js",
      "/escape.txt",
    ];

    expect(
      forbiddenPaths.map((reqPath) => resolveRendererFilePath(rootDir, reqPath))
    ).toStrictEqual(forbiddenPaths.map(() => ({ ok: false, status: 403 })));
  });

  it("injects root base href defensively when HTML head lacks a base tag", () => {
    const htmlWithoutBase =
      '<!doctype html><html><head><meta charset="UTF-8" /></head><body></body></html>';
    expect(ensureRootBaseHref(htmlWithoutBase)).toBe(
      '<!doctype html><html><head><base href="/" /><meta charset="UTF-8" /></head><body></body></html>'
    );

    const htmlWithBase =
      '<!doctype html><html><head><base href="/custom/" /><meta charset="UTF-8" /></head></html>';
    expect(ensureRootBaseHref(htmlWithBase)).toBe(htmlWithBase);
  });

  it("resolves built web dist index.html assets to /assets/... from nested SPA routes", () => {
    const webDistDir = path.resolve(
      import.meta.dirname,
      "..",
      "..",
      "..",
      "web",
      "dist"
    );
    const indexHtmlPath = path.join(webDistDir, "index.html");
    const indexHtml = fs.readFileSync(indexHtmlPath, "utf-8");

    const assetRefs = [
      ...indexHtml.matchAll(
        /<(?:script|link)\b[^>]*(?:src|href)=["'](?<asset>[^"']+\.(?:js|css))["']/giu
      ),
    ].map((match) => match.groups?.asset ?? "");

    expect(assetRefs.length).toBeGreaterThan(0);

    for (const assetRef of assetRefs) {
      const resolvedUrl = new URL(
        assetRef,
        `${APP_ORIGIN}/hosts/local/terminal`
      );
      expect(resolvedUrl.href.startsWith(`${APP_ORIGIN}/assets/`)).toBeTruthy();
      expect(
        resolveRendererFilePath(webDistDir, resolvedUrl.pathname)
      ).toMatchObject({
        ok: true,
      });
    }
  });

  it.each([
    {
      platform: "darwin" as const,
      shouldUseDarkColors: false,
      customBackground: undefined,
      expectedBackground: "#ffffff",
      expectedTitleBar: {
        titleBarStyle: "hiddenInset",
        trafficLightPosition: { x: 16, y: 14 },
      },
    },
    {
      platform: "darwin" as const,
      shouldUseDarkColors: true,
      customBackground: "#1a1b26",
      expectedBackground: "#1a1b26",
      expectedTitleBar: {
        titleBarStyle: "hiddenInset",
        trafficLightPosition: { x: 16, y: 14 },
      },
    },
    {
      platform: "win32" as const,
      shouldUseDarkColors: false,
      customBackground: undefined,
      expectedBackground: "#ffffff",
      expectedTitleBar: {
        titleBarStyle: "hidden",
        autoHideMenuBar: true,
        titleBarOverlay: {
          color: "#ffffff",
          symbolColor: "#171717",
          height: 44,
        },
      },
    },
    {
      platform: "win32" as const,
      shouldUseDarkColors: true,
      customBackground: "#1a1b26",
      expectedBackground: "#1a1b26",
      expectedTitleBar: {
        titleBarStyle: "hidden",
        autoHideMenuBar: true,
        titleBarOverlay: {
          color: "#1a1b26",
          symbolColor: "#fafafa",
          height: 44,
        },
      },
    },
    {
      platform: "linux" as const,
      shouldUseDarkColors: false,
      customBackground: undefined,
      expectedBackground: "#ffffff",
      expectedTitleBar: {
        autoHideMenuBar: true,
      },
    },
    {
      platform: "linux" as const,
      shouldUseDarkColors: true,
      customBackground: undefined,
      expectedBackground: "#121215",
      expectedTitleBar: {
        autoHideMenuBar: true,
      },
    },
  ])(
    "computes per-OS window chrome options for $platform (dark=$shouldUseDarkColors, bg=$customBackground)",
    ({
      platform,
      shouldUseDarkColors,
      customBackground,
      expectedBackground,
      expectedTitleBar,
    }) => {
      expect(DESKTOP_TITLEBAR_HEIGHT).toBe(44);
      expect(getTrafficLightPosition(44)).toStrictEqual({ x: 16, y: 14 });
      expect(getTrafficLightPosition(36)).toStrictEqual({ x: 16, y: 10 });
      expect(
        getWindowBackgroundColor(shouldUseDarkColors, customBackground)
      ).toBe(expectedBackground);
      expect(
        getWindowTitleBarOptions(
          shouldUseDarkColors,
          platform,
          customBackground
        )
      ).toStrictEqual(expectedTitleBar);
    }
  );

  it("clamps desktop zoom factors strictly to [0.75, 1.75], rounds 2 decimals, and falls back to 1 on non-finite values", () => {
    expect({
      belowMin: clampDesktopZoomFactor(0.2),
      atMin: clampDesktopZoomFactor(0.75),
      normal: clampDesktopZoomFactor(1.15),
      floatStepOne: clampDesktopZoomFactor(0.9 + 0.1),
      floatStepTwo: clampDesktopZoomFactor(1.1 + 0.1),
      aboveMax: clampDesktopZoomFactor(2.5),
      nan: clampDesktopZoomFactor(Number.NaN),
      infinity: clampDesktopZoomFactor(Number.POSITIVE_INFINITY),
    }).toStrictEqual({
      belowMin: 0.75,
      atMin: 0.75,
      normal: 1.15,
      floatStepOne: 1,
      floatStepTwo: 1.2,
      aboveMax: 1.75,
      nan: 1,
      infinity: 1,
    });
  });

  it("validates desktop notification payloads, platform enum, and shell command enum", () => {
    expect(
      DesktopNotificationPayloadSchema.safeParse({
        title: "Approval required",
        body: "Bash tool wants to run pnpm test",
        route: "/threads/123",
      }).success
    ).toBeTruthy();

    expect(
      DesktopNotificationPayloadSchema.safeParse({
        title: "   ",
        body: "Empty title rejected",
      }).success
    ).toBeFalsy();

    expect(
      DesktopNotificationPayloadSchema.safeParse({
        title: "x".repeat(121),
        body: "Overlong title rejected",
      }).success
    ).toBeFalsy();

    expect(
      DesktopNotificationPayloadSchema.safeParse({
        title: "Valid title",
        body: "y".repeat(501),
      }).success
    ).toBeFalsy();

    expect({
      darwin: DesktopPlatformSchema.safeParse("darwin").success,
      win32: DesktopPlatformSchema.safeParse("win32").success,
      linux: DesktopPlatformSchema.safeParse("linux").success,
      invalidPlatform: DesktopPlatformSchema.safeParse("freebsd").success,
      openSettings:
        DesktopShellCommandSchema.safeParse("open-settings").success,
      newThread: DesktopShellCommandSchema.safeParse("new-thread").success,
      toggleSidebar:
        DesktopShellCommandSchema.safeParse("toggle-sidebar").success,
      invalidCommand: DesktopShellCommandSchema.safeParse("quit-now").success,
    }).toStrictEqual({
      darwin: true,
      win32: true,
      linux: true,
      invalidPlatform: false,
      openSettings: true,
      newThread: true,
      toggleSidebar: true,
      invalidCommand: false,
    });
  });

  it("blocks browser reload/DevTools/print/view-source shortcuts in packaged mode only with single-platform modifiers", () => {
    expect({
      devAllowsReload: shouldBlockBrowserInput(
        makeBrowserInput("r", { meta: true }),
        "darwin",
        false
      ),
      devAllowsF12: shouldBlockBrowserInput(
        makeBrowserInput("F12"),
        "win32",
        false
      ),
      keyUpIgnored: shouldBlockBrowserInput(
        makeBrowserInput("r", { type: "keyUp", meta: true }),
        "darwin",
        true
      ),
      packagedF5: shouldBlockBrowserInput(
        makeBrowserInput("F5"),
        "darwin",
        true
      ),
      packagedF12: shouldBlockBrowserInput(
        makeBrowserInput("F12"),
        "linux",
        true
      ),
      macCmdR: shouldBlockBrowserInput(
        makeBrowserInput("r", { meta: true }),
        "darwin",
        true
      ),
      macCmdShiftR: shouldBlockBrowserInput(
        makeBrowserInput("R", { meta: true, shift: true }),
        "darwin",
        true
      ),
      macCtrlRAllowed: shouldBlockBrowserInput(
        makeBrowserInput("r", { control: true }),
        "darwin",
        true
      ),
      winCtrlR: shouldBlockBrowserInput(
        makeBrowserInput("r", { control: true }),
        "win32",
        true
      ),
      winMetaRAllowed: shouldBlockBrowserInput(
        makeBrowserInput("r", { meta: true }),
        "win32",
        true
      ),
      macDevTools: shouldBlockBrowserInput(
        makeBrowserInput("Dead", { code: "KeyI", meta: true, alt: true }),
        "darwin",
        true
      ),
      macDevToolsConsole: shouldBlockBrowserInput(
        makeBrowserInput("∆", { code: "KeyJ", meta: true, alt: true }),
        "darwin",
        true
      ),
      macCmdJTerminalAllowed: shouldBlockBrowserInput(
        makeBrowserInput("j", { code: "KeyJ", meta: true }),
        "darwin",
        true
      ),
      winDevTools: shouldBlockBrowserInput(
        makeBrowserInput("I", { code: "KeyI", control: true, shift: true }),
        "win32",
        true
      ),
      winDevToolsConsole: shouldBlockBrowserInput(
        makeBrowserInput("J", { code: "KeyJ", control: true, shift: true }),
        "win32",
        true
      ),
      nonLatinReloadBlocked: shouldBlockBrowserInput(
        makeBrowserInput("к", { code: "KeyR", control: true }),
        "win32",
        true
      ),
      nonLatinViewSourceBlocked: shouldBlockBrowserInput(
        makeBrowserInput("г", { code: "KeyU", control: true }),
        "linux",
        true
      ),
      nonLatinPrintBlocked: shouldBlockBrowserInput(
        makeBrowserInput("з", { code: "KeyP", meta: true }),
        "darwin",
        true
      ),
      macPrintBlocked: shouldBlockBrowserInput(
        makeBrowserInput("p", { meta: true }),
        "darwin",
        true
      ),
      macCmdShiftPAllowed: shouldBlockBrowserInput(
        makeBrowserInput("p", { meta: true, shift: true }),
        "darwin",
        true
      ),
      winViewSourceBlocked: shouldBlockBrowserInput(
        makeBrowserInput("u", { control: true }),
        "win32",
        true
      ),
      macInspectShortcutAllowed: shouldBlockBrowserInput(
        makeBrowserInput("b", { meta: true, alt: true }),
        "darwin",
        true
      ),
    }).toStrictEqual({
      devAllowsReload: false,
      devAllowsF12: false,
      keyUpIgnored: false,
      packagedF5: true,
      packagedF12: true,
      macCmdR: true,
      macCmdShiftR: true,
      macCtrlRAllowed: false,
      winCtrlR: true,
      winMetaRAllowed: false,
      macDevTools: true,
      macDevToolsConsole: true,
      macCmdJTerminalAllowed: false,
      winDevTools: true,
      winDevToolsConsole: true,
      nonLatinReloadBlocked: true,
      nonLatinViewSourceBlocked: true,
      nonLatinPrintBlocked: true,
      macPrintBlocked: true,
      macCmdShiftPAllowed: false,
      winViewSourceBlocked: true,
      macInspectShortcutAllowed: false,
    });
  });

  it.each([
    {
      mode: "development" as const,
      isPackaged: false,
      platform: "darwin" as const,
    },
    {
      mode: "production" as const,
      isPackaged: true,
      platform: "darwin" as const,
    },
    {
      mode: "development" as const,
      isPackaged: false,
      platform: "win32" as const,
    },
    {
      mode: "production" as const,
      isPackaged: true,
      platform: "linux" as const,
    },
  ])(
    "builds application menu for $platform (packaged=$isPackaged) with explicit Edit roles, unified Quit, View commands, and zero raw zoom roles",
    ({ mode, isPackaged, platform }) => {
      const commands: DesktopShellCommand[] = [];
      const onZoomIn = vi.fn<() => void>();
      const onZoomOut = vi.fn<() => void>();
      const onResetZoom = vi.fn<() => void>();
      const onQuit = vi.fn<() => void>();
      const onOpenDocumentation = vi.fn<() => void>();

      const template = buildApplicationMenuTemplate({
        mode,
        isPackaged,
        platform,
        onShellCommand: (cmd) => {
          commands.push(cmd);
        },
        onZoomIn,
        onZoomOut,
        onResetZoom,
        onQuit,
        onOpenDocumentation,
      });
      const allItems = flattenMenuItems(template);
      const roles = allItems.map((item) => item.role);

      const forbiddenRoles = new Set(["zoomIn", "zoomOut", "resetZoom"]);
      const hasForbiddenZoomRole = roles.some(
        (role) => role !== undefined && forbiddenRoles.has(role)
      );

      const requiredEditRoles = [
        "undo",
        "redo",
        "cut",
        "copy",
        "paste",
        "pasteAndMatchStyle",
        "delete",
        "selectAll",
      ] as const;
      const hasAllEditRoles = requiredEditRoles.every((role) =>
        roles.includes(role)
      );

      const settingsItem = allItems.find(
        (item) => item.label === "Settings…" || item.label === "Settings"
      );
      const newThreadItem = allItems.find(
        (item) => item.label === "New Thread"
      );
      const toggleSidebarItem = allItems.find(
        (item) => item.label === "Toggle Sidebar"
      );
      const toggleInspectorItem = allItems.find(
        (item) => item.label === "Toggle Inspector"
      );
      const toggleTerminalItem = allItems.find(
        (item) => item.label === "Toggle Terminal"
      );
      const swapPanesItem = allItems.find(
        (item) => item.label === "Swap Panes"
      );
      const quitItem = allItems.find(
        (item) => item.label === "Quit Maltor" || item.label === "Quit"
      );
      const docsItem = allItems.find(
        (item) => item.label === "Maltor Documentation"
      );
      const zoomInItem = allItems.find(
        (item) => item.accelerator === "CmdOrCtrl+="
      );
      const zoomOutItem = allItems.find(
        (item) => item.accelerator === "CmdOrCtrl+-"
      );
      const resetZoomItem = allItems.find(
        (item) => item.accelerator === "CmdOrCtrl+0"
      );

      invokeMenuClick(settingsItem);
      invokeMenuClick(newThreadItem);
      invokeMenuClick(toggleSidebarItem);
      invokeMenuClick(toggleInspectorItem);
      invokeMenuClick(toggleTerminalItem);
      invokeMenuClick(swapPanesItem);
      invokeMenuClick(quitItem);
      invokeMenuClick(docsItem);
      invokeMenuClick(zoomInItem);
      invokeMenuClick(zoomOutItem);
      invokeMenuClick(resetZoomItem);

      expect({
        hasForbiddenZoomRole,
        hasRawQuitRole: roles.includes("quit"),
        hasAllEditRoles,
        hasWindowMenu: roles.includes("windowMenu"),
        hasHelpMenu: roles.includes("help"),
        hasDevTools: roles.includes("toggleDevTools"),
        hasReload: roles.includes("reload"),
        settingsLabel: settingsItem?.label,
        settingsAccelerator: settingsItem?.accelerator,
        newThreadAccelerator: newThreadItem?.accelerator,
        toggleSidebarAccelerator: toggleSidebarItem?.accelerator,
        toggleInspectorAccelerator: toggleInspectorItem?.accelerator,
        toggleTerminalAccelerator: toggleTerminalItem?.accelerator,
        swapPanesAccelerator: swapPanesItem?.accelerator,
        quitAccelerator: quitItem?.accelerator,
        commands,
        callbacksInvoked: [
          onQuit.mock.calls.length,
          onOpenDocumentation.mock.calls.length,
          onZoomIn.mock.calls.length,
          onZoomOut.mock.calls.length,
          onResetZoom.mock.calls.length,
        ],
      }).toStrictEqual({
        hasForbiddenZoomRole: false,
        hasRawQuitRole: false,
        hasAllEditRoles: true,
        hasWindowMenu: true,
        hasHelpMenu: true,
        hasDevTools: !isPackaged,
        hasReload: !isPackaged,
        settingsLabel: platform === "darwin" ? "Settings…" : "Settings",
        settingsAccelerator: platform === "darwin" ? "Cmd+," : undefined,
        newThreadAccelerator: platform === "darwin" ? "Cmd+N" : undefined,
        toggleSidebarAccelerator: platform === "darwin" ? "Cmd+B" : undefined,
        toggleInspectorAccelerator:
          platform === "darwin" ? "Cmd+Alt+B" : undefined,
        toggleTerminalAccelerator: platform === "darwin" ? "Cmd+J" : undefined,
        swapPanesAccelerator: platform === "darwin" ? "Cmd+Shift+S" : undefined,
        quitAccelerator: platform === "darwin" ? "Cmd+Q" : undefined,
        commands: [
          "open-settings",
          "new-thread",
          "toggle-sidebar",
          "toggle-inspect",
          "toggle-terminal",
          "swap-panes",
        ],
        callbacksInvoked: [1, 1, 1, 1, 1],
      });
    }
  );

  it("builds native context menus for editable fields with spellcheck, external links, selections, and suppresses empty production chrome", () => {
    const replaced: string[] = [];
    const addedWords: string[] = [];
    const openedUrls: string[] = [];
    const copiedLinks: string[] = [];
    const inspected: [number, number][] = [];

    const editableMenu = buildContextMenuTemplate(
      createBaseContextMenuParams({
        isEditable: true,
        misspelledWord: "maltorr",
        dictionarySuggestions: ["maltor", "malted"],
        editFlags: {
          canUndo: true,
          canRedo: false,
          canCut: false,
          canCopy: false,
          canPaste: true,
          canDelete: false,
          canSelectAll: true,
          canEditRichly: false,
        },
      }),
      {
        isPackaged: true,
        onReplaceMisspelling: (word) => {
          replaced.push(word);
        },
        onAddWordToDictionary: (word) => {
          addedWords.push(word);
        },
      }
    );

    invokeMenuClick(editableMenu.find((item) => item.label === "maltor"));
    invokeMenuClick(
      editableMenu.find((item) => item.label === "Add to Dictionary")
    );

    const linkMenu = buildContextMenuTemplate(
      createBaseContextMenuParams({
        linkURL: "https://maltor.ai/docs",
      }),
      {
        isPackaged: true,
        onOpenExternal: (url) => {
          openedUrls.push(url);
        },
        onCopyLink: (url) => {
          copiedLinks.push(url);
        },
      }
    );
    invokeMenuClick(linkMenu.find((item) => item.label === "Open in Browser"));
    invokeMenuClick(linkMenu.find((item) => item.label === "Copy Link"));

    const unsafeLinkMenu = buildContextMenuTemplate(
      createBaseContextMenuParams({
        linkURL: "file:///etc/passwd",
      }),
      { isPackaged: true }
    );

    const selectionMenu = buildContextMenuTemplate(
      createBaseContextMenuParams({
        selectionText: "  hello world  ",
        editFlags: {
          canUndo: false,
          canRedo: false,
          canCut: false,
          canCopy: true,
          canPaste: false,
          canDelete: false,
          canSelectAll: true,
          canEditRichly: false,
        },
      }),
      { isPackaged: true }
    );

    const packagedEmptyMenu = buildContextMenuTemplate(
      createBaseContextMenuParams({ selectionText: "   " }),
      { isPackaged: true }
    );

    const devEmptyMenu = buildContextMenuTemplate(
      createBaseContextMenuParams({ selectionText: "   ", x: 50, y: 75 }),
      {
        isPackaged: false,
        onInspectElement: (x, y) => {
          inspected.push([x, y]);
        },
      }
    );
    invokeMenuClick(
      devEmptyMenu.find((item) => item.label === "Inspect Element")
    );

    expect({
      editableStructure: editableMenu.map(
        (item) => item.label ?? item.role ?? item.type
      ),
      replaced,
      addedWords,
      linkLabels: linkMenu.map((item) => item.label),
      openedUrls,
      copiedLinks,
      unsafeLinkLength: unsafeLinkMenu.length,
      selectionRoles: selectionMenu.map((item) => item.role),
      packagedEmptyLength: packagedEmptyMenu.length,
      devEmptyLabels: devEmptyMenu.map((item) => item.label),
      inspected,
    }).toStrictEqual({
      editableStructure: [
        "maltor",
        "malted",
        "separator",
        "Add to Dictionary",
        "separator",
        "undo",
        "redo",
        "separator",
        "cut",
        "copy",
        "paste",
        "pasteAndMatchStyle",
        "separator",
        "selectAll",
      ],
      replaced: ["maltor"],
      addedWords: ["maltorr"],
      linkLabels: ["Open in Browser", "Copy Link"],
      openedUrls: ["https://maltor.ai/docs"],
      copiedLinks: ["https://maltor.ai/docs"],
      unsafeLinkLength: 0,
      selectionRoles: ["copy", "selectAll"],
      packagedEmptyLength: 0,
      devEmptyLabels: ["Inspect Element"],
      inspected: [[50, 75]],
    });
  });

  it("routes window zoom through applyWindowZoom to clamp, lock traffic lights, and broadcast IPC_ZOOM_CHANGE", () => {
    const setZoomFactor = vi.fn<(factor: number) => void>();
    const send = vi.fn<(channel: string, ...args: unknown[]) => void>();
    const setWindowButtonPosition =
      vi.fn<(pos: { x: number; y: number } | null) => void>();

    const fakeWindow: ZoomableWindow = {
      isDestroyed: () => false,
      isFullScreen: () => false,
      setWindowButtonPosition,
      webContents: {
        isDestroyed: () => false,
        setZoomFactor,
        send,
      },
    };

    const applied = applyWindowZoom(fakeWindow, 0.9 + 0.1);
    const clampedHigh = applyWindowZoom(fakeWindow, 2.5);
    setWindowButtonPosition.mockClear();
    syncTrafficLights(fakeWindow, "darwin");
    syncTrafficLights(fakeWindow, "win32");

    expect({
      applied,
      clampedHigh,
      zoomCalls: setZoomFactor.mock.calls,
      broadcastCalls: send.mock.calls,
      darwinTrafficLightCalls: setWindowButtonPosition.mock.calls,
    }).toStrictEqual({
      applied: 1,
      clampedHigh: 1.75,
      zoomCalls: [[1], [1.75]],
      broadcastCalls: [
        [IPC_ZOOM_CHANGE, 1],
        [IPC_ZOOM_CHANGE, 1.75],
      ],
      darwinTrafficLightCalls: [[{ x: 16, y: 14 }]],
    });
  });

  it("encodes valid 1x (16x16) and 2x (32x32) monochrome RGBA PNG buffers for template tray icons and tray menu", () => {
    const inspected = [16, 32].map((size) => {
      const png = buildTrayPngBuffer(size, [0, 0, 0]);
      const idatLength = png.readUInt32BE(33);
      const raw = inflateSync(png.subarray(41, 41 + idatLength));
      let opaquePixels = 0;
      let transparentPixels = 0;
      for (let y = 0; y < size; y += 1) {
        const rowStart = y * (1 + size * 4);
        for (let x = 0; x < size; x += 1) {
          const alpha = raw[rowStart + 1 + x * 4 + 3] ?? 0;
          if (alpha > 0) {
            opaquePixels += 1;
          } else {
            transparentPixels += 1;
          }
        }
      }
      return {
        signature: [...png.subarray(0, 8)],
        ihdrTag: png.subarray(12, 16).toString("ascii"),
        width: png.readUInt32BE(16),
        height: png.readUInt32BE(20),
        idatTag: png.subarray(37, 41).toString("ascii"),
        rawByteLength: raw.length,
        hasOpaqueGlyph: opaquePixels > 0,
        hasTransparentMask: transparentPixels > 0,
      };
    });

    const onShowWindow = vi.fn<() => void>();
    const onOpenSettings = vi.fn<() => void>();
    const onQuit = vi.fn<() => void>();
    const trayMenu = buildTrayMenuTemplate({
      onShowWindow,
      onOpenSettings,
      onQuit,
    });
    invokeMenuClick(trayMenu.find((item) => item.label === "Show Window"));
    invokeMenuClick(trayMenu.find((item) => item.label === "Settings…"));
    invokeMenuClick(trayMenu.find((item) => item.label === "Quit"));

    expect({
      inspected,
      trayLabels: trayMenu.map((item) => item.label ?? item.type),
      trayCalls: [
        onShowWindow.mock.calls.length,
        onOpenSettings.mock.calls.length,
        onQuit.mock.calls.length,
      ],
    }).toStrictEqual({
      inspected: [
        {
          signature: [137, 80, 78, 71, 13, 10, 26, 10],
          ihdrTag: "IHDR",
          width: 16,
          height: 16,
          idatTag: "IDAT",
          rawByteLength: 16 * (1 + 16 * 4),
          hasOpaqueGlyph: true,
          hasTransparentMask: true,
        },
        {
          signature: [137, 80, 78, 71, 13, 10, 26, 10],
          ihdrTag: "IHDR",
          width: 32,
          height: 32,
          idatTag: "IDAT",
          rawByteLength: 32 * (1 + 32 * 4),
          hasOpaqueGlyph: true,
          hasTransparentMask: true,
        },
      ],
      trayLabels: ["Show Window", "Settings…", "separator", "Quit"],
      trayCalls: [1, 1, 1],
    });
  });

  it("encodes valid 16x16 and 32x32 red badge overlay PNGs with white digits for Windows taskbar counts", () => {
    const results = [
      { count: 3, size: 16 as const },
      { count: 42, size: 32 as const },
      { count: 150, size: 16 as const },
    ].map(({ count, size }) => {
      const png = buildBadgeOverlayPngBuffer(count, size);
      const idatLength = png.readUInt32BE(33);
      const raw = inflateSync(png.subarray(41, 41 + idatLength));
      let redPixels = 0;
      let whitePixels = 0;
      let transparentPixels = 0;
      for (let y = 0; y < size; y += 1) {
        const rowStart = y * (1 + size * 4);
        for (let x = 0; x < size; x += 1) {
          const base = rowStart + 1 + x * 4;
          const r = raw[base] ?? 0;
          const g = raw[base + 1] ?? 0;
          const b = raw[base + 2] ?? 0;
          const a = raw[base + 3] ?? 0;
          if (a === 0) {
            transparentPixels += 1;
          } else if (r === 255 && g === 255 && b === 255) {
            whitePixels += 1;
          } else if (r > 180 && g < 80 && b < 80) {
            redPixels += 1;
          }
        }
      }
      return {
        width: png.readUInt32BE(16),
        height: png.readUInt32BE(20),
        hasRedCircle: redPixels > 0,
        hasWhiteDigits: whitePixels > 0,
        hasTransparentCorners: transparentPixels > 0,
      };
    });

    expect(results).toStrictEqual([
      {
        width: 16,
        height: 16,
        hasRedCircle: true,
        hasWhiteDigits: true,
        hasTransparentCorners: true,
      },
      {
        width: 32,
        height: 32,
        hasRedCircle: true,
        hasWhiteDigits: true,
        hasTransparentCorners: true,
      },
      {
        width: 16,
        height: 16,
        hasRedCircle: true,
        hasWhiteDigits: true,
        hasTransparentCorners: true,
      },
    ]);
  });

  it.each([
    {
      platform: "darwin" as const,
      destructive: true,
      expectedType: "warning" as const,
      expectedButtons: ["Delete", "Cancel"],
      expectedConfirmResponseIndex: 0,
      expectedCancelId: 1,
      expectedDefaultId: 1,
    },
    {
      platform: "darwin" as const,
      destructive: false,
      expectedType: "question" as const,
      expectedButtons: ["Delete", "Cancel"],
      expectedConfirmResponseIndex: 0,
      expectedCancelId: 1,
      expectedDefaultId: 0,
    },
    {
      platform: "win32" as const,
      destructive: true,
      expectedType: "warning" as const,
      expectedButtons: ["Delete", "Cancel"],
      expectedConfirmResponseIndex: 0,
      expectedCancelId: 1,
      expectedDefaultId: 1,
    },
    {
      platform: "win32" as const,
      destructive: false,
      expectedType: "question" as const,
      expectedButtons: ["Delete", "Cancel"],
      expectedConfirmResponseIndex: 0,
      expectedCancelId: 1,
      expectedDefaultId: 0,
    },
    {
      platform: "linux" as const,
      destructive: true,
      expectedType: "warning" as const,
      expectedButtons: ["Cancel", "Delete"],
      expectedConfirmResponseIndex: 1,
      expectedCancelId: 0,
      expectedDefaultId: 0,
    },
    {
      platform: "linux" as const,
      destructive: false,
      expectedType: "question" as const,
      expectedButtons: ["Cancel", "Delete"],
      expectedConfirmResponseIndex: 1,
      expectedCancelId: 0,
      expectedDefaultId: 1,
    },
  ])(
    "builds OS-native confirm dialog button order on $platform (destructive=$destructive)",
    ({
      platform,
      destructive,
      expectedType,
      expectedButtons,
      expectedConfirmResponseIndex,
      expectedCancelId,
      expectedDefaultId,
    }) => {
      const built = buildConfirmDialogMessageBoxOptions(
        {
          title: "Delete Project",
          message: "Delete this project?",
          detail: "This cannot be undone.",
          confirmLabel: "Delete",
          cancelLabel: "Cancel",
          destructive,
        },
        platform
      );

      expect({
        type: built.messageBoxOptions.type,
        buttons: built.messageBoxOptions.buttons,
        confirmResponseIndex: built.confirmResponseIndex,
        cancelId: built.messageBoxOptions.cancelId,
        defaultId: built.messageBoxOptions.defaultId,
        noLink: built.messageBoxOptions.noLink,
      }).toStrictEqual({
        type: expectedType,
        buttons: expectedButtons,
        confirmResponseIndex: expectedConfirmResponseIndex,
        cancelId: expectedCancelId,
        defaultId: expectedDefaultId,
        noLink: true,
      });
    }
  );

  it("maps progress bar states, document titles, and login item support accurately", () => {
    expect({
      progressNone: resolveElectronProgressBarArgs({ mode: "none" }),
      progressIndeterminate: resolveElectronProgressBarArgs({
        mode: "indeterminate",
      }),
      progressNormal: resolveElectronProgressBarArgs({
        mode: "normal",
        progress: 0.45,
      }),
      progressError: resolveElectronProgressBarArgs({
        mode: "error",
        progress: 0.9,
      }),
      nonMacTitles: {
        empty: formatNonMacDocumentTitle({}),
        file: formatNonMacDocumentTitle({
          representedFilename: "/workspace/report.md",
          documentEdited: false,
        }),
        editedFile: formatNonMacDocumentTitle({
          representedFilename: "/workspace/report.md",
          documentEdited: true,
        }),
      },
      loginSupport: {
        darwin: isLoginItemSupported("darwin"),
        win32: isLoginItemSupported("win32"),
        linux: isLoginItemSupported("linux"),
      },
    }).toStrictEqual({
      progressNone: { value: -1, options: { mode: "none" } },
      progressIndeterminate: { value: 2, options: { mode: "indeterminate" } },
      progressNormal: { value: 0.45, options: { mode: "normal" } },
      progressError: { value: 0.9, options: { mode: "error" } },
      nonMacTitles: {
        empty: "Maltor",
        file: "report.md - Maltor",
        editedFile: "*report.md - Maltor",
      },
      loginSupport: {
        darwin: true,
        win32: true,
        linux: false,
      },
    });
  });

  it("extracts deep-link and file targets from argv safely and buffers across ready/not-ready transitions", () => {
    const dir = makeTempDir();
    const realFile = path.join(dir, "workspace.txt");
    const entryScript = path.join(dir, "index.mjs");
    fs.writeFileSync(realFile, "ok");
    fs.writeFileSync(entryScript, "export {};");

    const unpackagedTargets = extractOpenTargetsFromArgv(
      [
        "electron",
        "--no-sandbox",
        entryScript,
        "maltor://thread/42",
        "workspace.txt",
        "--original-process-start-time=123",
        "https://evil.example",
      ],
      {
        isPackaged: false,
        workingDirectory: dir,
        mainScriptPath: entryScript,
      }
    );

    const packagedTargets = extractOpenTargetsFromArgv(
      ["Maltor.exe", realFile, "maltor://settings", "/nonexistent/file.txt"],
      {
        isPackaged: true,
        workingDirectory: dir,
      }
    );

    const queue = createOpenTargetQueue();
    for (const target of unpackagedTargets) {
      queue.enqueue(target);
    }
    const pendingBeforeReady = queue.pendingCount();

    const delivered: unknown[] = [];
    queue.markRendererReady((target) => {
      delivered.push(target);
    });
    queue.enqueue({ kind: "url", url: "maltor://thread/99" });

    // Unsubscribe (e.g. StrictMode unmount): subsequent targets must re-buffer until re-subscribed.
    queue.markRendererNotReady();
    queue.enqueue({ kind: "url", url: "maltor://thread/100" });
    queue.enqueue({ kind: "path", filePath: realFile });
    const pendingAfterNotReady = queue.pendingCount();

    const deliveredAfterResubscribe: unknown[] = [];
    queue.markRendererReady((target) => {
      deliveredAfterResubscribe.push(target);
    });

    expect({
      unpackagedTargets,
      packagedTargets,
      pendingBeforeReady,
      pendingAfterNotReady,
      pendingAfterResubscribe: queue.pendingCount(),
      delivered,
      deliveredAfterResubscribe,
    }).toStrictEqual({
      unpackagedTargets: [
        { kind: "url", url: "maltor://thread/42" },
        { kind: "path", filePath: realFile },
      ],
      packagedTargets: [
        { kind: "path", filePath: realFile },
        { kind: "url", url: "maltor://settings" },
      ],
      pendingBeforeReady: 2,
      pendingAfterNotReady: 2,
      pendingAfterResubscribe: 0,
      delivered: [
        { kind: "url", url: "maltor://thread/42" },
        { kind: "path", filePath: realFile },
        { kind: "url", url: "maltor://thread/99" },
      ],
      deliveredAfterResubscribe: [
        { kind: "url", url: "maltor://thread/100" },
        { kind: "path", filePath: realFile },
      ],
    });
  });
});
