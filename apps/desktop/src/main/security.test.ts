import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  clampDesktopZoomFactor,
  DESKTOP_TITLEBAR_HEIGHT,
  DesktopNotificationPayloadSchema,
  DesktopPlatformSchema,
  DesktopShellCommandSchema,
} from "@maltor/contract";
import type { MenuItemConstructorOptions } from "electron";
import { afterEach, describe, expect, it, vi } from "vitest";

import { IPC_ZOOM_CHANGE } from "./ipc";
import { buildApplicationMenuTemplate } from "./menu";
import {
  APP_ORIGIN,
  ensureRootBaseHref,
  isAllowedExternalUrl,
  isAllowedRendererOrigin,
  resolveRendererFilePath,
} from "./security";
import type { ZoomableWindow } from "./window";
import {
  applyWindowZoom,
  buildContextMenuTemplate,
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

describe("desktop shell security helpers", () => {
  afterEach(() => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir !== undefined) {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
  });

  it("allows http and https external URLs", () => {
    expect(isAllowedExternalUrl("https://maltor.ai/docs")).toBeTruthy();
    expect(isAllowedExternalUrl("http://127.0.0.1:4310/healthz")).toBeTruthy();
  });

  it("rejects non-http external URLs and malformed values", () => {
    const blockedScheme = "javascript";
    const scriptUrl = `${blockedScheme}:alert(1)`;
    const blocked = [
      "file:///etc/passwd",
      scriptUrl,
      "data:text/html,<h1>x</h1>",
      "smb://server/share",
      "app://maltor/",
      "not a url",
      "",
    ];

    expect(blocked.map((url) => isAllowedExternalUrl(url))).toStrictEqual(
      blocked.map(() => false)
    );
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
      expectedBackground: "#ffffff",
      expectedTitleBar: {
        titleBarStyle: "hiddenInset",
        trafficLightPosition: { x: 16, y: 11 },
      },
    },
    {
      platform: "darwin" as const,
      shouldUseDarkColors: true,
      expectedBackground: "#0a0a0a",
      expectedTitleBar: {
        titleBarStyle: "hiddenInset",
        trafficLightPosition: { x: 16, y: 11 },
      },
    },
    {
      platform: "win32" as const,
      shouldUseDarkColors: false,
      expectedBackground: "#ffffff",
      expectedTitleBar: {
        titleBarStyle: "hidden",
        autoHideMenuBar: true,
        titleBarOverlay: {
          color: "#01000000",
          symbolColor: "#171717",
          height: 38,
        },
      },
    },
    {
      platform: "win32" as const,
      shouldUseDarkColors: true,
      expectedBackground: "#0a0a0a",
      expectedTitleBar: {
        titleBarStyle: "hidden",
        autoHideMenuBar: true,
        titleBarOverlay: {
          color: "#01000000",
          symbolColor: "#fafafa",
          height: 38,
        },
      },
    },
    {
      platform: "linux" as const,
      shouldUseDarkColors: false,
      expectedBackground: "#ffffff",
      expectedTitleBar: {
        titleBarStyle: "hidden",
        autoHideMenuBar: true,
        titleBarOverlay: {
          color: "#01000000",
          symbolColor: "#171717",
          height: 38,
        },
      },
    },
    {
      platform: "linux" as const,
      shouldUseDarkColors: true,
      expectedBackground: "#0a0a0a",
      expectedTitleBar: {
        titleBarStyle: "hidden",
        autoHideMenuBar: true,
        titleBarOverlay: {
          color: "#01000000",
          symbolColor: "#fafafa",
          height: 38,
        },
      },
    },
  ])(
    "computes integrated window chrome options for $platform (dark=$shouldUseDarkColors)",
    ({
      platform,
      shouldUseDarkColors,
      expectedBackground,
      expectedTitleBar,
    }) => {
      expect(DESKTOP_TITLEBAR_HEIGHT).toBe(38);
      expect(getTrafficLightPosition()).toStrictEqual({ x: 16, y: 11 });
      expect(getWindowBackgroundColor(shouldUseDarkColors)).toBe(
        expectedBackground
      );
      expect(
        getWindowTitleBarOptions(shouldUseDarkColors, platform)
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
      invalidCommand: DesktopShellCommandSchema.safeParse("quit-now").success,
    }).toStrictEqual({
      darwin: true,
      win32: true,
      linux: true,
      invalidPlatform: false,
      openSettings: true,
      invalidCommand: false,
    });
  });

  it.each([
    { mode: "development" as const, platform: "darwin" as const },
    { mode: "production" as const, platform: "darwin" as const },
    { mode: "development" as const, platform: "win32" as const },
    { mode: "production" as const, platform: "linux" as const },
  ])(
    "builds application menu for $platform ($mode) with custom zoom, Settings shortcut, editMenu, and zero raw zoom roles",
    ({ mode, platform }) => {
      const onOpenSettings = vi.fn<() => void>();
      const onZoomIn = vi.fn<() => void>();
      const onZoomOut = vi.fn<() => void>();
      const onResetZoom = vi.fn<() => void>();

      const template = buildApplicationMenuTemplate({
        mode,
        platform,
        onOpenSettings,
        onZoomIn,
        onZoomOut,
        onResetZoom,
      });
      const allItems = flattenMenuItems(template);
      const roles = allItems.map((item) => item.role);

      const forbiddenRoles = new Set(["zoomIn", "zoomOut", "resetZoom"]);
      const hasForbiddenZoomRole = roles.some(
        (role) => role !== undefined && forbiddenRoles.has(role)
      );

      const settingsItem = allItems.find(
        (item) => item.accelerator === "CmdOrCtrl+,"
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
      invokeMenuClick(zoomInItem);
      invokeMenuClick(zoomOutItem);
      invokeMenuClick(resetZoomItem);

      expect({
        hasForbiddenZoomRole,
        hasEditMenu: roles.includes("editMenu"),
        hasWindowMenu: roles.includes("windowMenu"),
        hasDevTools: roles.includes("toggleDevTools"),
        hasReload: roles.includes("reload"),
        settingsLabel: settingsItem?.label,
        callbacksInvoked: [
          onOpenSettings.mock.calls.length,
          onZoomIn.mock.calls.length,
          onZoomOut.mock.calls.length,
          onResetZoom.mock.calls.length,
        ],
      }).toStrictEqual({
        hasForbiddenZoomRole: false,
        hasEditMenu: true,
        hasWindowMenu: true,
        hasDevTools: mode === "development",
        hasReload: mode === "development",
        settingsLabel: "Settings...",
        callbacksInvoked: [1, 1, 1, 1],
      });
    }
  );

  it("builds minimal native context menus for editable fields, text selections, and ignores empty areas", () => {
    const editableMenu = buildContextMenuTemplate({
      isEditable: true,
      selectionText: "",
      editFlags: {
        canUndo: false,
        canRedo: false,
        canCut: false,
        canCopy: false,
        canPaste: true,
        canDelete: false,
        canSelectAll: true,
        canEditRichly: false,
      },
    });

    const selectionMenu = buildContextMenuTemplate({
      isEditable: false,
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
    });

    const emptyMenu = buildContextMenuTemplate({
      isEditable: false,
      selectionText: "   ",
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
    });

    expect({
      editableRoles: editableMenu.map((item) => item.role ?? item.type),
      editablePasteEnabled: editableMenu.find((item) => item.role === "paste")
        ?.enabled,
      selectionRoles: selectionMenu.map((item) => item.role),
      emptyLength: emptyMenu.length,
    }).toStrictEqual({
      editableRoles: ["cut", "copy", "paste", "separator", "selectAll"],
      editablePasteEnabled: true,
      selectionRoles: ["copy", "selectAll"],
      emptyLength: 0,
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
      darwinTrafficLightCalls: [[{ x: 16, y: 11 }]],
    });
  });
});
