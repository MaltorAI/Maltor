import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import type { ElectronApplication, Page } from "@playwright/test";
import { _electron as electron, expect, test } from "@playwright/test";

import type { DesktopThemeSource } from "../packages/contract/src/desktop-bridge";
import {
  DAEMON_CLI_PATH,
  DESKTOP_MAIN_PATH,
  isPidAlive,
  removeDirWithRetry,
  waitForPidDead,
  WEB_DIST_DIR,
} from "./helpers/daemon-process";

interface LockPayload {
  pid: number;
  daemonInstanceId: string;
}

const readDaemonLock = (lockPath: string): LockPayload => {
  const raw = fs.readFileSync(lockPath, "utf-8");
  const parsed: unknown = JSON.parse(raw);
  if (
    typeof parsed !== "object" ||
    parsed === null ||
    !("pid" in parsed) ||
    typeof parsed.pid !== "number" ||
    !("daemonInstanceId" in parsed) ||
    typeof parsed.daemonInstanceId !== "string"
  ) {
    throw new Error(`Invalid maltord.lock payload at ${lockPath}`);
  }
  return {
    pid: parsed.pid,
    daemonInstanceId: parsed.daemonInstanceId,
  };
};

const verifyTitlebarGeometryAndRegions = async (page: Page): Promise<void> => {
  const dragProbe = await page.evaluate(() => {
    const sidebarHeader = document.querySelector(
      '[data-slot="workspace-shell-sidebar-header"]'
    );
    const mainTitlebar = document.querySelector(
      '[data-slot="desktop-panes-main-header"] [data-slot="workspace-titlebar"]'
    );
    if (sidebarHeader === null || mainTitlebar === null) {
      throw new Error("Missing titlebar roots for drag probe");
    }

    const sidebarActions = sidebarHeader.querySelector(
      '[data-slot="workspace-shell-sidebar-header-actions"]'
    );
    const mainTitleHeading = mainTitlebar.querySelector(
      '[data-testid="workspace-header-title"]'
    );
    const mainActions = mainTitlebar.querySelector(
      '[data-slot="workspace-shell-header-actions"]'
    );
    if (
      sidebarActions === null ||
      mainTitleHeading === null ||
      mainActions === null
    ) {
      throw new Error("Missing titlebar slots for drag probe");
    }

    const sidebarRect = sidebarHeader.getBoundingClientRect();
    const sidebarActionsRect = sidebarActions.getBoundingClientRect();
    const sidebarBrand = sidebarHeader.querySelector("span");
    const sidebarLeftBound =
      sidebarBrand === null
        ? sidebarRect.left + 84
        : sidebarBrand.getBoundingClientRect().right + 8;
    const sidebarEmptyX = Math.max(
      sidebarLeftBound,
      Math.min(
        sidebarActionsRect.left - 8,
        (sidebarLeftBound + sidebarActionsRect.left) / 2
      )
    );
    const sidebarEmptyY = (sidebarRect.top + sidebarRect.bottom) / 2;
    const sidebarHit = document.elementFromPoint(sidebarEmptyX, sidebarEmptyY);

    const mainRect = mainTitlebar.getBoundingClientRect();
    const titleRect = mainTitleHeading.getBoundingClientRect();
    const mainActionsRect = mainActions.getBoundingClientRect();
    const mainEmptyX = (titleRect.right + mainActionsRect.left) / 2;
    const mainEmptyY = (mainRect.top + mainRect.bottom) / 2;
    const mainHit = document.elementFromPoint(mainEmptyX, mainEmptyY);

    const [sidebarEffective = "none", mainEffective = "none"] = [
      sidebarHit,
      mainHit,
    ].map((hit) => {
      let current: Element | null = hit;
      while (current !== null) {
        const style = window.getComputedStyle(current);
        const region =
          style.getPropertyValue("-webkit-app-region").trim() ||
          style.getPropertyValue("app-region").trim();
        if (region === "drag" || region === "no-drag") {
          return region;
        }
        current = current.parentElement;
      }
      return "none";
    });

    const buttonSelectors = [
      '[data-slot="workspace-shell-sidebar-trigger"]',
      '[data-testid="workspace-swap-panes"]',
      '[data-testid="workspace-toggle-inspect"]',
      '[data-testid="workspace-toggle-terminal"]',
    ];
    const buttonRegions = buttonSelectors.map((selector) => {
      const btn = document.querySelector(selector);
      const style = btn === null ? null : window.getComputedStyle(btn);
      const region =
        style === null
          ? ""
          : style.getPropertyValue("-webkit-app-region").trim() ||
            style.getPropertyValue("app-region").trim();
      return {
        selector,
        region,
      };
    });

    const dockedSidebar = document.querySelector(
      '[data-slot="workspace-shell-sidebar"]'
    );
    const borderWidths = {
      sidebarHeader: window.getComputedStyle(sidebarHeader).borderBottomWidth,
      sidebarRight:
        dockedSidebar === null
          ? "0px"
          : window.getComputedStyle(dockedSidebar).borderRightWidth,
      mainHeader: window.getComputedStyle(
        document.querySelector('[data-slot="desktop-panes-main-header"]') ??
          mainTitlebar
      ).borderBottomWidth,
      mainTitlebar: window.getComputedStyle(mainTitlebar).borderBottomWidth,
    };
    const sidebarWidth =
      dockedSidebar === null
        ? 0
        : Math.round(dockedSidebar.getBoundingClientRect().width);

    return {
      sidebarHitTag:
        sidebarHit instanceof HTMLElement
          ? `${sidebarHit.tagName}[data-slot=${sidebarHit.dataset.slot ?? ""}]`
          : (sidebarHit?.tagName ?? "null"),
      mainHitTag:
        mainHit instanceof HTMLElement
          ? `${mainHit.tagName}[data-slot=${mainHit.dataset.slot ?? ""}]`
          : (mainHit?.tagName ?? "null"),
      sidebarEffective,
      mainEffective,
      buttonRegions,
      borderWidths,
      sidebarWidth,
    };
  });

  expect(
    dragProbe.sidebarEffective,
    `sidebar hit ${dragProbe.sidebarHitTag}`
  ).toBe("drag");
  expect(dragProbe.mainEffective, `main hit ${dragProbe.mainHitTag}`).toBe(
    "drag"
  );
  for (const entry of dragProbe.buttonRegions) {
    expect(entry.region, `${entry.selector} must be no-drag`).toBe("no-drag");
  }
  expect(dragProbe.borderWidths).toStrictEqual({
    sidebarHeader: "0px",
    sidebarRight: "0px",
    mainHeader: "0px",
    mainTitlebar: "0px",
  });
  expect(dragProbe.sidebarWidth).toBe(248);
};

const openSettingsForPlatform = async (
  electronApp: ElectronApplication,
  page: Page,
  expectedPlatform: "darwin" | "win32" | "linux",
  modKey: "Meta" | "Control"
): Promise<void> => {
  if (expectedPlatform === "darwin") {
    await electronApp.evaluate(({ Menu }) => {
      const appMenu = Menu.getApplicationMenu();
      const settingsItem = appMenu?.items
        .flatMap((top) => top.submenu?.items ?? [])
        .find((item) => item.label === "Settings…");
      if (settingsItem === undefined) {
        throw new Error("Missing macOS Settings… menu item");
      }
      Reflect.apply(settingsItem.click, settingsItem, []);
    });
    return;
  }
  await page.keyboard.press(`${modKey}+Comma`);
};

const verifyCenterlineAlignment = async (page: Page): Promise<void> => {
  const centerlineReport = await page.evaluate(() => {
    const headerSelectors = [
      '[data-slot="workspace-shell-sidebar-header"]',
      '[data-slot="desktop-panes-main-header"]',
      '[data-slot="desktop-panes-inspect-header"]',
    ];
    const violations: { header: string; element: string; delta: number }[] = [];
    let checkedCount = 0;

    for (const selector of headerSelectors) {
      const header = document.querySelector(selector);
      if (header === null) {
        continue;
      }
      const headerRect = header.getBoundingClientRect();
      if (headerRect.width <= 0 || headerRect.height <= 0) {
        continue;
      }
      const headerCenterY = (headerRect.top + headerRect.bottom) / 2;
      const items = header.querySelectorAll(
        'button, h1, [data-slot="segmented-control"], [data-slot="tabs-list"]'
      );
      for (const item of items) {
        if (
          item.tagName === "BUTTON" &&
          item.closest(
            '[data-slot="segmented-control"], [data-slot="tabs-list"]'
          ) !== null
        ) {
          continue;
        }
        const rect = item.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) {
          continue;
        }
        checkedCount += 1;
        const delta = Math.abs((rect.top + rect.bottom) / 2 - headerCenterY);
        if (delta > 0.5) {
          violations.push({
            header: selector,
            element:
              item instanceof HTMLElement
                ? (item.dataset.testid ?? item.dataset.slot ?? item.tagName)
                : item.tagName,
            delta,
          });
        }
      }
    }

    return { checkedCount, violations };
  });

  expect(centerlineReport.checkedCount).toBeGreaterThanOrEqual(6);
  expect(centerlineReport.violations).toStrictEqual([]);
};

test.describe("Electron Desktop Real Smoke E2E", () => {
  test("launches real Electron 45 app://maltor shell, enforces preload bridge, 44px physical titlebar midline, Route A zoom, left-right Settings, and child reaping", async () => {
    const tempDataDir = fs.mkdtempSync(
      path.join(os.tmpdir(), "maltor-e2e-electron-")
    );
    const lockPath = path.join(tempDataDir, "maltord.lock");

    const launchEnv: Record<string, string> = {};
    for (const [key, value] of Object.entries(process.env)) {
      if (value !== undefined && key !== "ELECTRON_RUN_AS_NODE") {
        launchEnv[key] = value;
      }
    }
    launchEnv.MALTOR_DESKTOP_MODE = "production";
    launchEnv.MALTOR_DAEMON_ENTRY = DAEMON_CLI_PATH;
    launchEnv.MALTOR_RENDERER_DIR = WEB_DIST_DIR;
    launchEnv.MALTOR_DAEMON_PORT = "0";
    launchEnv.MALTOR_DATA_DIR = tempDataDir;
    launchEnv.MALTOR_DESKTOP_USER_DATA = path.join(
      tempDataDir,
      "electron-user-data"
    );
    launchEnv.MALTOR_HEADLESS_TRAY = "1";

    const launchArgs = [
      ...(process.platform === "linux" ? ["--no-sandbox"] : []),
      DESKTOP_MAIN_PATH,
    ];

    let electronApp: ElectronApplication | null = null;
    let recordedDaemonPid: number | null = null;

    try {
      electronApp = await electron.launch({
        args: launchArgs,
        env: launchEnv,
      });

      const page = await electronApp.firstWindow();

      await expect
        .poll(() => page.url(), { timeout: 20_000 })
        .toMatch(/^app:\/\/maltor\//u);

      // 1. Verify strict preload bridge surface and sandbox isolation.
      const securityProbe = await page.evaluate(() => {
        const win = globalThis as Record<string, unknown>;
        const bridge = win.__MALTOR_DESKTOP__;
        const bridgeKeys =
          typeof bridge === "object" && bridge !== null
            ? Object.keys(bridge).toSorted()
            : [];
        return {
          bridgeKeys,
          requireType: typeof win.require,
          processType: typeof win.process,
        };
      });

      expect(securityProbe.bridgeKeys).toStrictEqual([
        "confirmDialog",
        "getFullscreenState",
        "getLocalDaemonCredentials",
        "getLoginItemSettings",
        "getNativeThemeShouldUseDark",
        "getZoomFactor",
        "isPackaged",
        "isWindowFocused",
        "onFullscreenChange",
        "onNativeThemeChange",
        "onNotificationClick",
        "onOpenTarget",
        "onShellCommand",
        "onWindowFocusChange",
        "onZoomChange",
        "openExternal",
        "pickDirectory",
        "platform",
        "reportBeforeQuitStatus",
        "setBadgeCount",
        "setDocumentState",
        "setLoginItemSettings",
        "setProgressBar",
        "setThemeSource",
        "setZoomFactor",
        "showNotification",
      ]);
      expect(securityProbe.requireType).toBe("undefined");
      expect(securityProbe.processType).toBe("undefined");

      const expectedPlatform =
        process.platform === "darwin" || process.platform === "win32"
          ? process.platform
          : "linux";
      const modKey = expectedPlatform === "darwin" ? "Meta" : "Control";

      const bridgeRuntimeProbe = await page.evaluate(async () => {
        const bridge = window.__MALTOR_DESKTOP__;
        if (bridge === undefined) {
          throw new Error("Missing __MALTOR_DESKTOP__ bridge");
        }
        const fullscreen = await bridge.getFullscreenState();
        const clampedLow = bridge.setZoomFactor(0.25);
        const clampedHigh = bridge.setZoomFactor(3);
        const resetZoom = bridge.setZoomFactor(1);
        const currentZoom = bridge.getZoomFactor();
        return {
          platform: bridge.platform,
          fullscreen,
          clampedLow,
          clampedHigh,
          resetZoom,
          currentZoom,
        };
      });

      expect(bridgeRuntimeProbe).toStrictEqual({
        platform: expectedPlatform,
        fullscreen: false,
        clampedLow: 0.75,
        clampedHigh: 1.75,
        resetZoom: 1,
        currentZoom: 1,
      });

      await expect
        .poll(
          async () =>
            await page.evaluate(() =>
              window
                .getComputedStyle(document.documentElement)
                .getPropertyValue("--desktop-zoom")
                .trim()
            )
        )
        .toBe("1");

      await expect(
        page.locator('[data-slot="workspace-shell"]')
      ).toHaveAttribute(
        "data-chrome",
        expectedPlatform === "darwin" ? "mac-desktop" : "win-linux-desktop"
      );

      // Verify setThemeSource IPC round-trip updates Electron nativeTheme.themeSource cleanly.
      const setDesktopTheme = async (theme: DesktopThemeSource) => {
        await page.evaluate(async (nextTheme) => {
          const bridge = window.__MALTOR_DESKTOP__;
          if (bridge === undefined) {
            throw new Error("Missing __MALTOR_DESKTOP__ bridge");
          }
          await bridge.setThemeSource(nextTheme);
        }, theme);
      };

      await setDesktopTheme("dark");
      expect(
        await electronApp.evaluate(({ nativeTheme }) => nativeTheme.themeSource)
      ).toBe("dark");
      await setDesktopTheme("system");
      expect(
        await electronApp.evaluate(({ nativeTheme }) => nativeTheme.themeSource)
      ).toBe("system");

      // Verify automatic bootstrap via window.__MALTOR_DESKTOP__.getLocalDaemonCredentials().
      await expect(page.getByTestId("connection-status-badge")).toHaveAttribute(
        "data-state",
        "connected",
        { timeout: 20_000 }
      );

      await expect.poll(() => fs.existsSync(lockPath)).toBe(true);
      const lockInfo = readDaemonLock(lockPath);
      recordedDaemonPid = lockInfo.pid;
      expect(isPidAlive(recordedDaemonPid)).toBe(true);

      // 2. Drag Region Multi-Point Probe + 3a. Borderless 248px Recessed Sidebar & Flush Zero Horizontal Dividers.
      await verifyTitlebarGeometryAndRegions(page);

      // 3b. Open Inspect pane and assert full-height vertical divider reaches y = 0 (top <= 1px) with zero border-b.
      await page.getByTestId("workspace-toggle-inspect").click();
      await expect(page.getByTestId("workspace-inspect-pane")).toBeVisible();
      const inspectHeaderBorderBottom = await page.evaluate(() => {
        const inspectHeader = document.querySelector(
          '[data-slot="desktop-panes-inspect-header"]'
        );
        return inspectHeader === null
          ? null
          : window.getComputedStyle(inspectHeader).borderBottomWidth;
      });
      expect(inspectHeaderBorderBottom).toBe("0px");

      const inspectResizer = page.locator(
        '[data-slot="desktop-panes-inspect-resizer"]'
      );
      await expect(inspectResizer).toBeVisible();
      const inspectResizerTop = await inspectResizer.evaluate(
        (el) => el.getBoundingClientRect().top
      );
      expect(inspectResizerTop).toBeLessThanOrEqual(1);

      // 4a. Titlebar centerline alignment (<= 0.5px) across sidebar, main, and inspect headers at 100% zoom.
      await verifyCenterlineAlignment(page);

      // 4b. Route A 44px physical zoom stability + live --desktop-zoom sync + toast + left-right split Settings dialog.
      await page.evaluate(() => {
        const bridge = window.__MALTOR_DESKTOP__;
        if (bridge === undefined) {
          throw new Error("Missing __MALTOR_DESKTOP__ bridge");
        }
        bridge.setZoomFactor(0.8);
      });

      await expect
        .poll(
          async () =>
            await page.evaluate(() =>
              window
                .getComputedStyle(document.documentElement)
                .getPropertyValue("--desktop-zoom")
                .trim()
            )
        )
        .toBe("0.8");

      const physicalHeaderHeight = await page.evaluate(() => {
        const header = document.querySelector(
          '[data-slot="desktop-panes-main-header"]'
        );
        if (header === null) {
          throw new Error("Missing main header");
        }
        return header.getBoundingClientRect().height * 0.8;
      });
      expect(physicalHeaderHeight).toBeGreaterThanOrEqual(43);
      expect(physicalHeaderHeight).toBeLessThanOrEqual(45);
      await verifyCenterlineAlignment(page);

      await expect(
        page.locator('[data-slot="toast"]', { hasText: "80%" })
      ).toBeVisible();

      // Open left-right split Settings via single platform shortcut owner and verify Zoom + utilityProcess Host telemetry.
      await openSettingsForPlatform(
        electronApp,
        page,
        expectedPlatform,
        modKey
      );
      await expect(page.getByTestId("settings-dialog")).toBeVisible();
      await expect(page.getByTestId("settings-zoom-controls")).toBeVisible();
      await expect(page.getByTestId("settings-zoom-value")).toHaveText("80%");

      // Switch to Hosts category inside Settings and verify utilityProcess daemon identity, capabilities, and echo.
      await page.getByTestId("settings-tab-hosts").click();
      await expect(
        page.getByTestId("connection-status-banner")
      ).toHaveAttribute("data-connection-state", "connected", {
        timeout: 20_000,
      });
      await expect(page.getByTestId("daemon-instance-id")).toHaveText(
        lockInfo.daemonInstanceId
      );
      await expect(page.getByTestId("capability-acpV1")).toHaveAttribute(
        "data-enabled",
        "true"
      );
      await expect(
        page.getByTestId("capability-mcpStreamableHttp")
      ).toHaveAttribute("data-enabled", "true");
      await expect(page.getByTestId("capability-pty")).toHaveAttribute(
        "data-enabled",
        "true"
      );

      await page.getByTestId("echo-input").fill("electron-smoke-echo");
      await page.getByTestId("echo-submit").click();
      await expect(page.getByTestId("echo-result-message")).toHaveText(
        "electron-smoke-echo"
      );
      await expect(
        page.getByTestId("echo-result-daemon-instance-id")
      ).toContainText(lockInfo.daemonInstanceId);

      await page.keyboard.press("Escape");
      await expect(page.getByTestId("settings-dialog")).toHaveCount(0);

      // Reset zoom back to 100%.
      await page.evaluate(() => {
        const bridge = window.__MALTOR_DESKTOP__;
        if (bridge === undefined) {
          throw new Error("Missing __MALTOR_DESKTOP__ bridge");
        }
        bridge.setZoomFactor(1);
      });
      await expect
        .poll(
          async () =>
            await page.evaluate(() =>
              window
                .getComputedStyle(document.documentElement)
                .getPropertyValue("--desktop-zoom")
                .trim()
            )
        )
        .toBe("1");

      // 5. Platform shortcut (Mod+B) & collapsed sidebar trigger surfacing into main header.
      await page.keyboard.press(`${modKey}+b`);
      await expect(
        page.locator('[data-slot="workspace-shell"]')
      ).toHaveAttribute("data-sidebar-open", "false");
      await expect(
        page
          .locator('[data-slot="desktop-panes-main-header"]')
          .locator('[data-slot="workspace-shell-sidebar-trigger"]')
      ).toBeVisible();

      await page.keyboard.press(`${modKey}+b`);
      await expect(
        page.locator('[data-slot="workspace-shell"]')
      ).toHaveAttribute("data-sidebar-open", "true");
      await expect(
        page
          .locator('[data-slot="workspace-shell-sidebar-header"]')
          .locator('[data-slot="workspace-shell-sidebar-trigger"]')
      ).toBeVisible();

      // 6. Tooltip pit-of-success guard on titlebar buttons (click neutral canvas first to clear restored keyboard focus).
      await page.mouse.click(10, 400);
      await expect(
        page.locator('[data-slot="tooltip-content"][data-open]')
      ).toHaveCount(0);

      await page
        .locator('[data-slot="workspace-shell-sidebar-trigger"]')
        .hover();
      await expect(
        page.locator('[data-slot="tooltip-content"][data-open]')
      ).toBeVisible();

      await page.mouse.move(10, 400);
      await expect(
        page.locator('[data-slot="tooltip-content"][data-open]')
      ).toHaveCount(0);

      await page.getByTestId("workspace-toggle-inspect").hover();
      await expect(
        page.locator('[data-slot="tooltip-content"][data-open]')
      ).toBeVisible();
      await page.mouse.move(10, 400);

      // Close Electron cleanly and verify utilityProcess maltord + lockfile are reaped.
      await electronApp.close();
      electronApp = null;

      const daemonExited = await waitForPidDead(recordedDaemonPid, 10_000);
      expect(daemonExited).toBe(true);
      expect(isPidAlive(recordedDaemonPid)).toBe(false);
      await expect
        .poll(() => fs.existsSync(lockPath), { timeout: 5000 })
        .toBe(false);
    } finally {
      if (electronApp !== null) {
        try {
          await electronApp.close();
        } catch {
          // Best-effort close on failure.
        }
      }
      if (recordedDaemonPid !== null && isPidAlive(recordedDaemonPid)) {
        try {
          process.kill(recordedDaemonPid, "SIGKILL");
        } catch {
          // Ignore ESRCH.
        }
        await waitForPidDead(recordedDaemonPid, 3000);
      }
      await removeDirWithRetry(tempDataDir);
    }
  });
});
