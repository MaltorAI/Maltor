import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";

import type { DaemonProcessHandle } from "./helpers/daemon-process";
import {
  isPidAlive,
  spawnDaemon,
  WEB_DIST_DIR,
} from "./helpers/daemon-process";

test.use({
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
});

const assertNoHorizontalOverflow = async (page: Page): Promise<void> => {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.innerWidth);
};

const assertVisibleInputsPreventIosZoom = async (page: Page): Promise<void> => {
  const fontSizes = await page.evaluate(() => {
    const inputs = [...document.querySelectorAll("input, textarea")];
    const sizes: number[] = [];
    for (const input of inputs) {
      if (input.getAttribute("aria-hidden") === "true") {
        continue;
      }
      const rect = input.getBoundingClientRect();
      if (rect.width > 1 && rect.height > 1) {
        const computed = window.getComputedStyle(input);
        sizes.push(Number(computed.fontSize.replace(/px$/u, "")));
      }
    }
    return sizes;
  });

  expect(fontSizes.length).toBeGreaterThan(0);
  for (const fontSize of fontSizes) {
    expect(fontSize).toBeGreaterThanOrEqual(16);
  }
};

test.describe("Mobile Responsive Web Shell Real E2E", () => {
  const spawnedDaemons: DaemonProcessHandle[] = [];

  test.afterEach(async () => {
    const toStop = spawnedDaemons.splice(0);
    await Promise.all(
      toStop.map(async (daemon) => {
        await daemon.stop({ cleanupDataDir: true });
      })
    );
    for (const daemon of toStop) {
      expect(isPidAlive(daemon.pid)).toBe(false);
    }
  });

  test("renders mobile CompactShell drawer & inspect sheet, creates thread, switches detail density & settings, toggles EN/zh-CN, verifies echo, and keeps inputs >= 16px without overflow", async ({
    page,
  }) => {
    const daemon = await spawnDaemon({
      webDir: WEB_DIST_DIR,
    });
    spawnedDaemons.push(daemon);

    await page.goto(daemon.baseUrl);
    await expect(page.locator('[data-slot="compact-shell"]')).toBeVisible();
    await assertNoHorizontalOverflow(page);

    // Connect real maltord host from workspace empty state via Add Host Dialog.
    await page.getByTestId("add-host-trigger").first().click();

    // Verify all visible Add Host inputs are >= 16px to prevent iOS Safari auto-zoom.
    await assertVisibleInputsPreventIosZoom(page);

    await page.getByTestId("add-host-label-input").fill("Mobile Local");
    await page.getByTestId("add-host-url-input").fill(daemon.baseUrl);
    await page.getByTestId("add-host-token-input").fill(daemon.token);
    await page.getByTestId("add-host-submit").click();

    // Open mobile drawer and verify connected badge + create a real Thread.
    await page.locator('[data-slot="compact-shell-nav-trigger"]').click();
    await expect(
      page.locator('[data-slot="compact-shell-nav-sheet"]')
    ).toBeVisible();
    await expect(page.getByTestId("connection-status-badge")).toHaveAttribute(
      "data-state",
      "connected",
      { timeout: 15_000 }
    );

    await page.getByTestId("new-thread-trigger").click();
    await assertVisibleInputsPreventIosZoom(page);
    await page.getByTestId("new-thread-title-input").fill("Mobile Thread");
    await page.getByTestId("new-thread-submit").click();

    await expect(page.getByTestId("workspace-header-title")).toHaveText(
      "Mobile Thread"
    );
    await assertVisibleInputsPreventIosZoom(page);
    await assertNoHorizontalOverflow(page);

    // Switch 3-level detail density on mobile with zero overflow.
    await page.getByTestId("workspace-detail-level-verbose").click();
    await page.getByTestId("workspace-detail-level-compact").click();
    await assertNoHorizontalOverflow(page);

    // Open & close mobile Inspect sheet cleanly.
    await page.locator('[data-slot="compact-shell-inspect-trigger"]').click();
    await expect(
      page.locator('[data-slot="compact-shell-inspect-sheet"]')
    ).toBeVisible();
    await expect(page.getByTestId("workspace-inspect-pane")).toBeVisible();
    await assertNoHorizontalOverflow(page);
    await page.locator('[data-slot="compact-shell-inspect-close"]').click();
    await expect(
      page.locator('[data-slot="compact-shell-inspect-sheet"]')
    ).toHaveCount(0);

    // Open Settings modal on mobile and toggle Appearance + Accent swatch.
    await page.getByTestId("mobile-settings-trigger").click();
    await expect(page.getByTestId("settings-dialog")).toBeVisible();
    await page.getByTestId("settings-theme-dark").click();
    await page.getByTestId("settings-accent-emerald").click();
    await expect(page.locator("html")).toHaveClass(/\bdark\b/u);
    await expect(page.locator("html")).toHaveAttribute(
      "data-accent",
      "emerald"
    );
    await page.keyboard.press("Escape");

    // Navigate to Diagnostics from mobile drawer and verify real system.echo + EN/zh-CN toggle.
    await page.locator('[data-slot="compact-shell-nav-trigger"]').click();
    await page.getByTestId("diagnostics-nav-trigger").click();

    await expect(page.getByTestId("connection-status-banner")).toHaveAttribute(
      "data-connection-state",
      "connected",
      { timeout: 15_000 }
    );
    await expect(page.getByTestId("daemon-instance-id")).toHaveText(
      daemon.daemonInstanceId
    );

    await assertVisibleInputsPreventIosZoom(page);
    await page.getByTestId("echo-input").fill("mobile-echo-check");
    await page.getByTestId("echo-submit").click();
    await expect(page.getByTestId("echo-result-message")).toHaveText(
      "mobile-echo-check"
    );
    await expect(
      page.getByTestId("echo-result-daemon-instance-id")
    ).toContainText(daemon.daemonInstanceId);
    await assertNoHorizontalOverflow(page);

    // Toggle language EN -> 中文 and verify translated UI renders cleanly without overflow.
    const languageToggle = page.getByTestId("language-toggle");
    await expect(languageToggle).toContainText("EN");
    await languageToggle.click();
    await expect(languageToggle).toContainText("中文");
    await expect(page.getByTestId("echo-submit")).toHaveText("发送回显");
    await assertNoHorizontalOverflow(page);

    // Toggle language back 中文 -> EN.
    await languageToggle.click();
    await expect(languageToggle).toContainText("EN");
    await expect(page.getByTestId("echo-submit")).toHaveText("Send Echo");
    await assertNoHorizontalOverflow(page);
  });
});
