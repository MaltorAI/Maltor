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
    const inputs = [...document.querySelectorAll("input")];
    const sizes: number[] = [];
    for (const input of inputs) {
      const rect = input.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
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

  test("renders mobile shell without horizontal overflow, toggles EN/zh-CN, connects via mobile host switcher, verifies echo, and keeps input font-size >= 16px", async ({
    page,
  }) => {
    const daemon = await spawnDaemon({
      webDir: WEB_DIST_DIR,
    });
    spawnedDaemons.push(daemon);

    await page.goto(daemon.baseUrl);
    await assertNoHorizontalOverflow(page);

    // Open mobile host switcher dialog and add real maltord via Add Host Dialog.
    await page.getByTestId("mobile-host-switcher-trigger").click();
    await page.getByRole("dialog").getByTestId("add-host-trigger").click();

    // Verify all visible Add Host inputs are >= 16px to prevent iOS Safari auto-zoom.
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

    // Verify echo input font-size >= 16px and real system.echo works.
    await assertVisibleInputsPreventIosZoom(page);
    await page.getByTestId("echo-input").fill("mobile-echo-check");
    await page.getByTestId("echo-submit").click();
    await expect(page.getByTestId("echo-result-message")).toHaveText(
      "mobile-echo-check"
    );
    await expect(
      page.getByTestId("echo-result-daemon-instance-id")
    ).toContainText(daemon.daemonInstanceId);

    // Verify no horizontal overflow in EN.
    await assertNoHorizontalOverflow(page);

    // Toggle language EN -> 中文 and verify translated UI renders cleanly without overflow.
    const languageToggle = page.getByTestId("language-toggle");
    await expect(languageToggle).toContainText("EN");
    await languageToggle.click();
    await expect(languageToggle).toContainText("中文");
    await expect(
      page.getByTestId("mobile-host-switcher-trigger")
    ).toContainText("切换主机");
    await expect(page.getByTestId("echo-submit")).toHaveText("发送回显");
    await assertNoHorizontalOverflow(page);

    // Toggle language back 中文 -> EN.
    await languageToggle.click();
    await expect(languageToggle).toContainText("EN");
    await expect(
      page.getByTestId("mobile-host-switcher-trigger")
    ).toContainText("Switch Host");
    await expect(page.getByTestId("echo-submit")).toHaveText("Send Echo");
    await assertNoHorizontalOverflow(page);
  });
});
