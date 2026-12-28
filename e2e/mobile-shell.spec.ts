import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";

import { assertNoSeriousA11yViolations } from "./helpers/a11y";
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

  test("renders mobile WorkspaceShell compact skeleton drawer & inspect sheet, connects host in responsive Settings, toggles EN/zh-CN, verifies echo, and keeps inputs >= 16px without overflow", async ({
    page,
  }) => {
    const daemon = await spawnDaemon({
      webDir: WEB_DIST_DIR,
    });
    spawnedDaemons.push(daemon);

    await page.goto(daemon.baseUrl);
    const shell = page.locator('[data-slot="workspace-shell"]');
    await expect(shell).toBeVisible();
    await expect(shell).toHaveAttribute("data-layout-mode", "compact");
    await expect(shell).toHaveAttribute("data-compact", "true");
    await assertNoHorizontalOverflow(page);
    await assertNoSeriousA11yViolations(page, "mobile compact workspace shell");

    // Open responsive Settings modal on mobile and verify filter input is >= 16px.
    await page.getByTestId("mobile-settings-trigger").click();
    await expect(page.getByTestId("settings-dialog")).toBeVisible();
    await assertVisibleInputsPreventIosZoom(page);
    await assertNoHorizontalOverflow(page);
    await assertNoSeriousA11yViolations(page, "mobile Settings dialog");

    // Toggle Appearance + EN <-> zh-CN language inside Appearance category.
    await page.getByTestId("settings-theme-dark").click();
    await expect(page.locator("html")).toHaveClass(/\bdark\b/u);

    await page.getByTestId("settings-lang-zh-CN").click();
    await expect(page.getByTestId("settings-tab-appearance")).toHaveText(
      "外观"
    );
    await assertNoHorizontalOverflow(page);

    await page.getByTestId("settings-lang-en").click();
    await expect(page.getByTestId("settings-tab-appearance")).toHaveText(
      "Appearance"
    );

    // Switch to Hosts category, connect real maltord host, and verify >= 16px inputs + system.echo.
    await page.getByTestId("settings-tab-hosts").click();
    await page.getByTestId("add-host-trigger").click();
    await assertVisibleInputsPreventIosZoom(page);

    await page.getByTestId("add-host-label-input").fill("Mobile Local");
    await page.getByTestId("add-host-url-input").fill(daemon.baseUrl);
    await page.getByTestId("add-host-token-input").fill(daemon.token);
    await page.getByTestId("add-host-submit").click();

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

    await page.keyboard.press("Escape");
    await expect(page.getByTestId("settings-dialog")).toHaveCount(0);

    // Open mobile navigation drawer and verify connected status in footer.
    await page.locator('[data-slot="workspace-shell-sidebar-trigger"]').click();
    await expect(
      page.locator('[data-slot="workspace-shell-drawer"]')
    ).toBeVisible();
    await expect(page.getByTestId("connection-status-badge")).toHaveAttribute(
      "data-state",
      "connected"
    );
    await page.keyboard.press("Escape");

    // Open & close mobile Inspect sheet cleanly.
    await page.locator('[data-slot="workspace-panes-inspect-trigger"]').click();
    await expect(
      page.locator('[data-slot="workspace-panes-inspect-sheet"]')
    ).toBeVisible();
    await expect(page.getByTestId("workspace-inspect-pane")).toBeVisible();
    await assertNoHorizontalOverflow(page);
    await page.locator('[data-slot="workspace-panes-inspect-close"]').click();
    await expect(
      page.locator('[data-slot="workspace-panes-inspect-sheet"]')
    ).toHaveCount(0);
    await assertNoHorizontalOverflow(page);
  });
});
