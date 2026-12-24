import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  clampDesktopZoomFactor,
  DESKTOP_TITLEBAR_HEIGHT,
  DesktopNotificationPayloadSchema,
  DesktopPlatformSchema,
} from "@maltor/contract";
import { afterEach, describe, expect, it } from "vitest";

import {
  APP_ORIGIN,
  ensureRootBaseHref,
  isAllowedExternalUrl,
  isAllowedRendererOrigin,
  resolveRendererFilePath,
} from "./security";
import {
  getWindowBackgroundColor,
  getWindowTitleBarOptions,
} from "./window-chrome";

const tempDirs: string[] = [];

const makeTempDir = (): string => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "maltor-desktop-sec-"));
  tempDirs.push(dir);
  return dir;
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
        trafficLightPosition: { x: 16, y: 13 },
      },
    },
    {
      platform: "darwin" as const,
      shouldUseDarkColors: true,
      expectedBackground: "#0a0a0a",
      expectedTitleBar: {
        titleBarStyle: "hiddenInset",
        trafficLightPosition: { x: 16, y: 13 },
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
      expect(getWindowBackgroundColor(shouldUseDarkColors)).toBe(
        expectedBackground
      );
      expect(
        getWindowTitleBarOptions(shouldUseDarkColors, platform)
      ).toStrictEqual(expectedTitleBar);
    }
  );

  it("clamps desktop zoom factors strictly to [0.75, 1.75] and falls back to 1 on non-finite values", () => {
    expect({
      belowMin: clampDesktopZoomFactor(0.2),
      atMin: clampDesktopZoomFactor(0.75),
      normal: clampDesktopZoomFactor(1.15),
      aboveMax: clampDesktopZoomFactor(2.5),
      nan: clampDesktopZoomFactor(Number.NaN),
      infinity: clampDesktopZoomFactor(Number.POSITIVE_INFINITY),
    }).toStrictEqual({
      belowMin: 0.75,
      atMin: 0.75,
      normal: 1.15,
      aboveMax: 1.75,
      nan: 1,
      infinity: 1,
    });
  });

  it("validates desktop notification payloads with strict length bounds and platform enum", () => {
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
      invalid: DesktopPlatformSchema.safeParse("freebsd").success,
    }).toStrictEqual({
      darwin: true,
      win32: true,
      linux: true,
      invalid: false,
    });
  });
});
