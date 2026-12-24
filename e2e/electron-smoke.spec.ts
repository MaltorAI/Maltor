import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import type { ElectronApplication } from "@playwright/test";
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

test.describe("Electron Desktop Real Smoke E2E", () => {
  test("launches real Electron 45 app://maltor shell, enforces preload bridge, runs Slice 1 workspace + diagnostics echo on utilityProcess maltord, and reaps child + lockfile on quit", async () => {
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

      // Verify strict preload bridge surface and renderer sandbox/contextIsolation.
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
        "getFullscreenState",
        "getLocalDaemonCredentials",
        "getZoomFactor",
        "onFullscreenChange",
        "openExternal",
        "pickDirectory",
        "platform",
        "setThemeSource",
        "setZoomFactor",
        "showNotification",
      ]);
      expect(securityProbe.requireType).toBe("undefined");
      expect(securityProbe.processType).toBe("undefined");

      // Verify platform, fullscreen state, and clamped zoom factor primitives.
      const expectedPlatform =
        process.platform === "darwin" || process.platform === "win32"
          ? process.platform
          : "linux";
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

      // Verify native Flush WorkspaceShell chrome matches OS platform.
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

      // Verify Slice 1 workspace thread creation and Electron Settings zoom controls.
      await page.getByTestId("new-thread-trigger").click();
      await page.getByTestId("new-thread-title-input").fill("Electron Thread");
      await page.getByTestId("new-thread-submit").click();
      await expect(page.getByTestId("workspace-header-title")).toHaveText(
        "Electron Thread"
      );

      await page.getByTestId("settings-trigger").click();
      await expect(page.getByTestId("settings-zoom-controls")).toBeVisible();
      await page.keyboard.press("Escape");

      // Navigate to Diagnostics route and verify utilityProcess daemon identity, capabilities, and echo.
      await page.getByTestId("diagnostics-nav-trigger").click();
      await expect(
        page.getByTestId("connection-status-banner")
      ).toHaveAttribute("data-connection-state", "connected", {
        timeout: 20_000,
      });
      await expect(page.getByTestId("daemon-instance-id")).toHaveText(
        lockInfo.daemonInstanceId
      );

      // Verify capabilities prove node:sqlite + node-pty + ACP/MCP loaded inside utilityProcess.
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

      // Execute system.echo through real oRPC over loopback to utilityProcess maltord.
      await page.getByTestId("echo-input").fill("electron-smoke-echo");
      await page.getByTestId("echo-submit").click();
      await expect(page.getByTestId("echo-result-message")).toHaveText(
        "electron-smoke-echo"
      );
      await expect(
        page.getByTestId("echo-result-daemon-instance-id")
      ).toContainText(lockInfo.daemonInstanceId);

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
