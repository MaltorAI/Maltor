import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";

import type { ElectronApplication, Page } from "@playwright/test";
import { _electron as electron, expect, test } from "@playwright/test";

import {
  DESKTOP_MAIN_PATH,
  ensureMaltordBinary,
  isPidAlive,
  MALTORD_BIN_PATH,
  readDaemonLock,
  readRuntimeMetadata,
  removeDirWithRetry,
  REPO_ROOT,
  waitForPidDead,
  WEB_DIST_DIR,
} from "./helpers/daemon-process";

const resolveElectronExecutablePath = (): string => {
  const desktopRequire = createRequire(
    path.join(REPO_ROOT, "apps", "desktop", "package.json")
  );
  const resolved: unknown = desktopRequire("electron");
  if (typeof resolved !== "string" || resolved.length === 0) {
    throw new Error(
      "Failed to resolve Electron binary path from apps/desktop/package.json"
    );
  }
  return resolved;
};

const buildSanitizedLaunchEnv = (options: {
  readonly userDataDir: string;
  readonly dataDir: string;
}): Record<string, string> => {
  const strippedKeys = new Set([
    "electron_run_as_node",
    "maltor_dev_web_url",
    "maltor_dev_runtime_file",
    "maltor_auth_token",
    "maltor_host",
    "maltor_port",
    "maltor_allowed_origins",
    "maltor_desktop_mode",
    "maltor_desktop_user_data",
    "maltor_data_dir",
    "maltor_daemon_bin",
    "maltor_renderer_dir",
    "maltor_force_file_secrets",
    "maltor_headless_tray",
  ]);
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined && !strippedKeys.has(key.toLowerCase())) {
      env[key] = value;
    }
  }
  env.MALTOR_DESKTOP_MODE = "production";
  env.MALTOR_DESKTOP_USER_DATA = options.userDataDir;
  env.MALTOR_DATA_DIR = options.dataDir;
  env.MALTOR_PORT = "0";
  env.MALTOR_DAEMON_BIN = MALTORD_BIN_PATH;
  env.MALTOR_RENDERER_DIR = WEB_DIST_DIR;
  env.MALTOR_FORCE_FILE_SECRETS = "1";
  env.MALTOR_HEADLESS_TRAY = "1";
  return env;
};

const assertBuildPreconditions = (): void => {
  if (!fs.existsSync(DESKTOP_MAIN_PATH)) {
    throw new Error(
      `Missing Electron main bundle at ${DESKTOP_MAIN_PATH}. Run "pnpm build" first.`
    );
  }
  const webIndexPath = path.join(WEB_DIST_DIR, "index.html");
  if (!fs.existsSync(webIndexPath)) {
    throw new Error(
      `Missing web renderer bundle at ${webIndexPath}. Run "pnpm build" first.`
    );
  }
  ensureMaltordBinary();
};

const verifyVisiblePinnedSpacersNoDrag = async (
  page: Page,
  contextLabel: string
): Promise<void> => {
  const visibleSpacers = await page.evaluate(() => {
    const spacers = [
      ...document.querySelectorAll(
        '[data-slot="workspace-shell-pinned-spacer"]'
      ),
    ];
    return spacers
      .filter((element) => {
        const style = window.getComputedStyle(element);
        if (style.display === "none" || style.visibility === "hidden") {
          return false;
        }
        const rect = element.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0;
      })
      .map((element) => {
        const style = window.getComputedStyle(element);
        return {
          windowDrag:
            element instanceof HTMLElement
              ? element.dataset.windowDrag
              : undefined,
          computedRegion:
            style.getPropertyValue("-webkit-app-region").trim() ||
            style.getPropertyValue("app-region").trim(),
        };
      });
  });

  expect(
    visibleSpacers.length,
    `Expected at least one visible pinned spacer in ${contextLabel}`
  ).toBeGreaterThanOrEqual(1);
  for (const spacer of visibleSpacers) {
    expect(
      spacer.windowDrag,
      `Visible pinned spacer in ${contextLabel} must set data-window-drag="false"`
    ).toBe("false");
    expect(
      spacer.computedRegion,
      `Visible pinned spacer in ${contextLabel} must compute app-region: no-drag`
    ).toBe("no-drag");
  }
};

const verifyTitlebarDragGeometry = async (page: Page): Promise<void> => {
  const dragProbe = await page.evaluate(() => {
    const sidebarHeader = document.querySelector(
      '[data-slot="workspace-shell-sidebar-header"]'
    );
    const mainTitlebar = document.querySelector(
      '[data-slot="workspace-panes-main-header"] [data-slot="workspace-titlebar"]'
    );
    if (sidebarHeader === null || mainTitlebar === null) {
      throw new Error("Missing titlebar roots for drag region probe");
    }

    const mainTitleHeading = mainTitlebar.querySelector(
      '[data-testid="workspace-header-title"]'
    );
    const mainActions = mainTitlebar.querySelector(
      '[data-slot="workspace-shell-header-actions"]'
    );
    if (mainTitleHeading === null || mainActions === null) {
      throw new Error("Missing main titlebar slots for drag region probe");
    }

    const sidebarRect = sidebarHeader.getBoundingClientRect();
    const sidebarTrigger = document.querySelector(
      '[data-slot="workspace-shell-sidebar-trigger"]'
    );
    const sidebarLeftBound =
      sidebarTrigger === null
        ? sidebarRect.left + 84
        : Math.max(
            sidebarRect.left + 84,
            sidebarTrigger.getBoundingClientRect().right + 12
          );
    const sidebarActions = sidebarHeader.querySelector(
      '[data-slot="workspace-shell-sidebar-header-actions"]'
    );
    const sidebarRightBound =
      sidebarActions === null
        ? sidebarRect.right - 12
        : sidebarActions.getBoundingClientRect().left - 8;
    const sidebarEmptyX = (sidebarLeftBound + sidebarRightBound) / 2;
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
      const btnStyle = btn === null ? null : window.getComputedStyle(btn);
      const computedRegion =
        btnStyle === null
          ? ""
          : btnStyle.getPropertyValue("-webkit-app-region").trim() ||
            btnStyle.getPropertyValue("app-region").trim();
      const rect = btn?.getBoundingClientRect() ?? null;
      let current: Element | null =
        rect === null || rect.width <= 0 || rect.height <= 0
          ? null
          : document.elementFromPoint(
              (rect.left + rect.right) / 2,
              (rect.top + rect.bottom) / 2
            );
      let hitEffectiveRegion = "none";
      while (current !== null) {
        const style = window.getComputedStyle(current);
        const region =
          style.getPropertyValue("-webkit-app-region").trim() ||
          style.getPropertyValue("app-region").trim();
        if (region === "drag" || region === "no-drag") {
          hitEffectiveRegion = region;
          break;
        }
        current = current.parentElement;
      }
      return {
        selector,
        computedRegion,
        hitEffectiveRegion,
      };
    });

    const pinnedControls = document.querySelector(
      '[data-slot="workspace-shell-pinned-controls"]'
    );
    const sidebarContainer = document.querySelector(
      '[data-slot="workspace-shell-sidebar"]'
    );
    const mainContainer = document.querySelector(
      '[data-slot="workspace-shell-main"]'
    );
    // Arithmetic bit check avoids no-bitwise while testing Node.DOCUMENT_POSITION_FOLLOWING.
    const followingFlag = Node.DOCUMENT_POSITION_FOLLOWING;
    const pinnedAfterSidebar =
      pinnedControls !== null && sidebarContainer !== null
        ? Math.floor(
            sidebarContainer.compareDocumentPosition(pinnedControls) /
              followingFlag
          ) %
            2 ===
          1
        : null;
    const pinnedAfterMain =
      pinnedControls !== null && mainContainer !== null
        ? Math.floor(
            mainContainer.compareDocumentPosition(pinnedControls) /
              followingFlag
          ) %
            2 ===
          1
        : false;

    return {
      sidebarDragAttr:
        sidebarHeader instanceof HTMLElement
          ? sidebarHeader.dataset.windowDrag
          : undefined,
      mainDragAttr:
        mainTitlebar instanceof HTMLElement
          ? mainTitlebar.dataset.windowDrag
          : undefined,
      sidebarEffective,
      mainEffective,
      buttonRegions,
      hasPinnedControls: pinnedControls !== null,
      hasSidebarContainer: sidebarContainer !== null,
      hasMainContainer: mainContainer !== null,
      pinnedAfterSidebar,
      pinnedAfterMain,
    };
  });

  expect(dragProbe.sidebarDragAttr).toBe("true");
  expect(dragProbe.mainDragAttr).toBe("true");
  expect(dragProbe.sidebarEffective).toBe("drag");
  expect(dragProbe.mainEffective).toBe("drag");
  for (const entry of dragProbe.buttonRegions) {
    expect(
      entry.computedRegion,
      `${entry.selector} computed app-region must be no-drag`
    ).toBe("no-drag");
    expect(
      entry.hitEffectiveRegion,
      `${entry.selector} hit-test effective app-region must be no-drag`
    ).toBe("no-drag");
  }

  // Blink accumulates draggable regions in DOM order, so pinned controls must follow titlebar containers.
  expect(dragProbe.hasPinnedControls).toBe(true);
  expect(dragProbe.hasMainContainer).toBe(true);
  if (dragProbe.hasSidebarContainer) {
    expect(
      dragProbe.pinnedAfterSidebar,
      "workspace-shell-pinned-controls must follow workspace-shell-sidebar in DOM order"
    ).toBe(true);
  }
  expect(
    dragProbe.pinnedAfterMain,
    "workspace-shell-pinned-controls must follow workspace-shell-main in DOM order"
  ).toBe(true);

  await verifyVisiblePinnedSpacersNoDrag(page, "expanded header");
};

const invokeApplicationMenuItem = async (
  electronApp: ElectronApplication,
  label: string
): Promise<void> => {
  const invoked = await electronApp.evaluate(
    ({ BrowserWindow, Menu }, targetLabel) => {
      const appMenu = Menu.getApplicationMenu();
      if (appMenu === null) {
        return false;
      }
      const queue = [...appMenu.items];
      while (queue.length > 0) {
        const item = queue.shift();
        if (item === undefined) {
          continue;
        }
        if (item.label === targetLabel) {
          const focusedWindow =
            BrowserWindow.getFocusedWindow() ??
            BrowserWindow.getAllWindows()[0];
          Reflect.apply(item.click, item, [
            {},
            focusedWindow,
            focusedWindow?.webContents,
          ]);
          return true;
        }
        const submenuItems = item.submenu?.items;
        if (submenuItems !== undefined) {
          queue.push(...submenuItems);
        }
      }
      return false;
    },
    label
  );
  expect(invoked, `Expected application menu item "${label}"`).toBe(true);
};

const clearActiveElementFocus = async (page: Page): Promise<void> => {
  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  });
};

const getNeutralMainCanvasPoint = async (
  page: Page
): Promise<{ readonly x: number; readonly y: number }> => {
  const mainBox = await page
    .locator('[data-slot="workspace-shell-main"]')
    .boundingBox();
  if (mainBox === null || mainBox.width <= 0 || mainBox.height <= 0) {
    throw new Error("Missing bounding box for workspace-shell-main");
  }
  return {
    x: mainBox.x + mainBox.width * 0.5,
    y: mainBox.y + mainBox.height * 0.6,
  };
};

const verifySidebarToggleAndTooltips = async (
  electronApp: ElectronApplication,
  page: Page
): Promise<void> => {
  const shell = page.locator('[data-slot="workspace-shell"]');
  const sidebarTrigger = page.locator(
    '[data-slot="workspace-shell-sidebar-trigger"]'
  );
  const openTooltips = page.locator('[data-slot="tooltip-content"][data-open]');

  // Real click: expand -> collapse -> expand (no force, no synthetic dispatchEvent).
  await expect(shell).toHaveAttribute("data-sidebar-open", "true");
  await sidebarTrigger.click();
  await expect(shell).toHaveAttribute("data-sidebar-open", "false");
  await expect(sidebarTrigger).toBeVisible();
  await verifyVisiblePinnedSpacersNoDrag(page, "collapsed header");

  await sidebarTrigger.click();
  await expect(shell).toHaveAttribute("data-sidebar-open", "true");

  // Native menu / platform shortcut check (Cmd+B owned by menu on macOS; Ctrl+B unassigned on Win/Linux).
  const menuToggleInfo = await electronApp.evaluate(({ Menu }) => {
    const appMenu = Menu.getApplicationMenu();
    if (appMenu === null) {
      return { found: false as const, accelerator: null };
    }
    const queue = [...appMenu.items];
    while (queue.length > 0) {
      const item = queue.shift();
      if (item === undefined) {
        continue;
      }
      if (item.label === "Toggle Sidebar") {
        return {
          found: true as const,
          accelerator:
            typeof item.accelerator === "string" && item.accelerator.length > 0
              ? item.accelerator
              : null,
        };
      }
      const submenuItems = item.submenu?.items;
      if (submenuItems !== undefined) {
        queue.push(...submenuItems);
      }
    }
    return { found: false as const, accelerator: null };
  });
  expect(menuToggleInfo.found).toBe(true);

  const neutralPoint = await getNeutralMainCanvasPoint(page);
  if (process.platform === "darwin") {
    expect(menuToggleInfo.accelerator).toBe("Cmd+B");
    await invokeApplicationMenuItem(electronApp, "Toggle Sidebar");
    await expect(shell).toHaveAttribute("data-sidebar-open", "false");
    await invokeApplicationMenuItem(electronApp, "Toggle Sidebar");
  } else {
    expect(menuToggleInfo.accelerator).toBeNull();
    await clearActiveElementFocus(page);
    await page.mouse.click(neutralPoint.x, neutralPoint.y);
    await page.keyboard.press("Control+b");
    await expect(shell).toHaveAttribute("data-sidebar-open", "false");
    await page.keyboard.press("Control+b");
  }
  await expect(shell).toHaveAttribute("data-sidebar-open", "true");

  // Titlebar tooltip hover open/dismiss checks.
  await clearActiveElementFocus(page);
  await page.mouse.move(neutralPoint.x, neutralPoint.y);
  await expect(openTooltips).toHaveCount(0);

  await sidebarTrigger.hover();
  await expect(openTooltips).toHaveCount(1);
  await expect(openTooltips.first()).toBeVisible();
  const sidebarTooltipText = await openTooltips.first().textContent();
  expect((sidebarTooltipText ?? "").trim().length).toBeGreaterThan(0);

  await page.mouse.move(neutralPoint.x, neutralPoint.y);
  await expect(openTooltips).toHaveCount(0);

  await page.getByTestId("workspace-toggle-inspect").hover();
  await expect(openTooltips).toHaveCount(1);
  await expect(openTooltips.first()).toBeVisible();

  await page.mouse.move(neutralPoint.x, neutralPoint.y);
  await expect(openTooltips).toHaveCount(0);
};

const verifyNavigationBlocking = async (
  electronApp: ElectronApplication,
  page: Page
): Promise<void> => {
  const hostileUrls = {
    fileUrl: "file:///etc/passwd",
    jsUrl: ["javascript", "alert(1)"].join(":"),
  };
  const popupResults = await page.evaluate(
    ({ fileUrl, jsUrl }) => ({
      filePopupNull: window.open(fileUrl) === null,
      jsPopupNull: window.open(jsUrl) === null,
    }),
    hostileUrls
  );
  expect(popupResults.filePopupNull).toBe(true);
  expect(popupResults.jsPopupNull).toBe(true);
  expect(electronApp.windows()).toHaveLength(1);
  expect(page.url()).toMatch(/^app:\/\/maltor\//u);
  await expect(page.getByTestId("workspace-page")).toBeVisible();
};

test.describe("Electron Desktop Real Smoke E2E", () => {
  test("boots real Electron shell on app://maltor, enforces bridge/titlebar drag geometry, connects to real Rust maltord sidecar, blocks hostile popups, and reaps sidecar + runtime files on quit", async () => {
    assertBuildPreconditions();

    const tempRoot = fs.mkdtempSync(
      path.join(os.tmpdir(), "maltor-e2e-electron-")
    );
    const tempDataDir = path.join(tempRoot, "data");
    const tempUserDataDir = path.join(tempRoot, "user-data");
    fs.mkdirSync(tempDataDir, { recursive: true });

    const lockPath = path.join(tempDataDir, "maltord.lock");
    const runtimePath = path.join(tempDataDir, "runtime.json");

    const launchEnv = buildSanitizedLaunchEnv({
      userDataDir: tempUserDataDir,
      dataDir: tempDataDir,
    });
    const launchArgs = [
      ...(process.platform === "linux" ? ["--no-sandbox"] : []),
      DESKTOP_MAIN_PATH,
    ];

    let electronApp: ElectronApplication | null = null;
    let recordedDaemonPid: number | null = null;

    try {
      electronApp = await electron.launch({
        executablePath: resolveElectronExecutablePath(),
        args: launchArgs,
        env: launchEnv,
      });
      const activeApp = electronApp;
      const page = await activeApp.firstWindow();

      await test.step("boot shell on app://maltor and verify frozen preload bridge", async () => {
        await expect
          .poll(() => page.url(), { timeout: 20_000 })
          .toMatch(/^app:\/\/maltor\//u);

        await expect(page.getByTestId("workspace-page")).toBeVisible({
          timeout: 20_000,
        });

        // GitHub Actions windows-2025 defaults to a 1024x768 virtual monitor, clamping the
        // BrowserWindow content width below 1024px (drawer breakpoint). Override the CDP viewport
        // and reload cleanly so docked sidebar geometry is deterministic across all 3 CI OSes.
        const initialViewportWidth = await page.evaluate(
          () => window.innerWidth
        );
        if (initialViewportWidth < 1024) {
          await page.setViewportSize({ width: 1280, height: 820 });
          await page.reload({ waitUntil: "domcontentloaded" });
          await expect(page.getByTestId("workspace-page")).toBeVisible({
            timeout: 20_000,
          });
          await expect(
            page.locator('[data-slot="workspace-shell-sidebar-header"]')
          ).toBeVisible({ timeout: 10_000 });
        }

        await expect
          .poll(
            async () =>
              await activeApp.evaluate(
                ({ BrowserWindow }) =>
                  BrowserWindow.getAllWindows()[0]?.isVisible() ?? false
              ),
            { timeout: 10_000 }
          )
          .toBe(true);

        const expectedPlatform =
          process.platform === "darwin" || process.platform === "win32"
            ? process.platform
            : "linux";
        const expectedInset =
          expectedPlatform === "darwin" ? "leading" : "trailing";

        const bridgeAndDataset = await page.evaluate(() => {
          const bridge: unknown = Reflect.get(window, "__MALTOR_DESKTOP__");
          const isObj = typeof bridge === "object" && bridge !== null;
          const bridgePlatform: unknown = isObj
            ? Reflect.get(bridge, "platform")
            : undefined;
          const bridgeDraggableTitlebar: unknown = isObj
            ? Reflect.get(bridge, "draggableTitlebar")
            : undefined;
          const bridgeTitlebarInset: unknown = isObj
            ? Reflect.get(bridge, "titlebarInset")
            : undefined;
          return {
            datasetHost: document.documentElement.dataset.host,
            datasetPlatform: document.documentElement.dataset.platform,
            datasetTitlebarInset:
              document.documentElement.dataset.titlebarInset,
            bridgeFrozen: isObj && Object.isFrozen(bridge),
            bridgePlatform,
            bridgeDraggableTitlebar,
            bridgeTitlebarInset,
            requireType: typeof Reflect.get(globalThis, "require"),
            processType: typeof Reflect.get(globalThis, "process"),
          };
        });

        expect(bridgeAndDataset).toStrictEqual({
          datasetHost: "desktop",
          datasetPlatform: expectedPlatform,
          datasetTitlebarInset: expectedInset,
          bridgeFrozen: true,
          bridgePlatform: expectedPlatform,
          bridgeDraggableTitlebar: true,
          bridgeTitlebarInset: expectedInset,
          requireType: "undefined",
          processType: "undefined",
        });
      });

      await test.step("verify unified titlebar drag geometry", async () => {
        await verifyTitlebarDragGeometry(page);
      });

      await test.step("toggle sidebar via real click, native menu / shortcut, and verify titlebar tooltips", async () => {
        await verifySidebarToggleAndTooltips(activeApp, page);
      });

      await test.step("connect to real Rust maltord sidecar and verify echo", async () => {
        await expect
          .poll(() => fs.existsSync(lockPath) && fs.existsSync(runtimePath), {
            timeout: 15_000,
          })
          .toBe(true);

        if (process.platform !== "win32") {
          // Modulo 0o1000 extracts POSIX rwxrwxrwx permission bits cleanly without bitwise lint noise.
          const runtimeMode = fs.statSync(runtimePath).mode % 0o1000;
          expect(runtimeMode).toBe(0o600);
        }

        const lockInfo = readDaemonLock(lockPath);
        const runtimeInfo = readRuntimeMetadata(runtimePath);
        recordedDaemonPid = lockInfo.pid;

        expect(isPidAlive(recordedDaemonPid)).toBe(true);
        expect(runtimeInfo.pid).toBe(lockInfo.pid);
        expect(runtimeInfo.daemonInstanceId).toBe(lockInfo.daemonInstanceId);
        expect(runtimeInfo.baseUrl).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/u);

        const bridgeCredentials = await page.evaluate(async () => {
          const bridge: unknown = Reflect.get(window, "__MALTOR_DESKTOP__");
          if (typeof bridge !== "object" || bridge === null) {
            throw new Error("Missing __MALTOR_DESKTOP__ bridge");
          }
          const getter: unknown = Reflect.get(
            bridge,
            "getLocalDaemonCredentials"
          );
          if (typeof getter !== "function") {
            throw new TypeError("Missing getLocalDaemonCredentials on bridge");
          }
          const raw: unknown = await Reflect.apply(getter, bridge, []);
          if (typeof raw !== "object" || raw === null) {
            throw new Error("Invalid credentials returned from bridge");
          }
          const baseUrl: unknown = Reflect.get(raw, "baseUrl");
          const token: unknown = Reflect.get(raw, "token");
          const daemonInstanceId: unknown = Reflect.get(
            raw,
            "daemonInstanceId"
          );
          return {
            baseUrl,
            token,
            daemonInstanceId,
          };
        });

        expect(bridgeCredentials).toStrictEqual({
          baseUrl: runtimeInfo.baseUrl,
          token: runtimeInfo.token,
          daemonInstanceId: lockInfo.daemonInstanceId,
        });

        // Verify apps/web auto-connected to the real Rust maltord sidecar and passes system.echo.
        await expect(
          page.getByTestId("connection-status-badge")
        ).toHaveAttribute("data-state", "connected", { timeout: 20_000 });

        await page.getByTestId("connection-status-badge").click();
        await expect(page.getByTestId("settings-dialog")).toBeVisible();
        await expect(
          page.getByTestId("connection-status-banner")
        ).toHaveAttribute("data-connection-state", "connected", {
          timeout: 15_000,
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
        // `capabilities.pty` stays false until FEAT-PTY-HOST lands the full PTY control plane.
        await expect(page.getByTestId("capability-pty")).toHaveAttribute(
          "data-enabled",
          "false"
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
      });

      await test.step("block hostile window.open popup schemes", async () => {
        await verifyNavigationBlocking(activeApp, page);
      });

      await test.step("quit cleanly and reap sidecar plus runtime files", async () => {
        // Explicit app.quit() bypasses close-to-tray hide so cleanup runs deterministically.
        const closedPromise = activeApp.waitForEvent("close");
        await activeApp.evaluate(({ app }) => {
          setTimeout(() => {
            app.quit();
          }, 0);
        });
        await closedPromise;
        electronApp = null;

        if (recordedDaemonPid === null) {
          throw new Error("Expected recordedDaemonPid to be captured");
        }
        const daemonExited = await waitForPidDead(recordedDaemonPid, 10_000);
        expect(daemonExited).toBe(true);
        expect(isPidAlive(recordedDaemonPid)).toBe(false);

        await expect
          .poll(() => fs.existsSync(lockPath), { timeout: 5000 })
          .toBe(false);
        await expect
          .poll(() => fs.existsSync(runtimePath), { timeout: 5000 })
          .toBe(false);
      });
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
      await removeDirWithRetry(tempRoot);
    }
  });
});
