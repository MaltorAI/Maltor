import type { Locator, Page } from "@playwright/test";
import { expect, test } from "@playwright/test";

import { assertNoSeriousA11yViolations } from "./helpers/a11y";
import type { DaemonProcessHandle } from "./helpers/daemon-process";
import {
  isPidAlive,
  spawnDaemon,
  WEB_DIST_DIR,
} from "./helpers/daemon-process";

const parseHeartbeatCount = (rawText: string | null): number => {
  const match = rawText?.match(/(?<count>\d+)/u);
  const rawCount = match?.groups?.count;
  return rawCount === undefined ? 0 : Math.trunc(Number(rawCount));
};

const hostListItemByLabel = (page: Page, label: string): Locator =>
  page.locator(`[data-testid="host-list-item"][data-host-label="${label}"]`);

test.describe("Web Multi-Host & 4-Pane Workspace Skeleton Real E2E", () => {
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

  test("connects two real maltord hosts concurrently inside Settings -> Hosts, isolates echo state, preserves background host on switch, and recovers from instance_mismatch on restart", async ({
    page,
  }) => {
    const hostA = await spawnDaemon({
      webDir: WEB_DIST_DIR,
    });
    spawnedDaemons.push(hostA);

    const hostB = await spawnDaemon({
      allowedOrigins: [hostA.baseUrl],
    });
    spawnedDaemons.push(hostB);

    expect(hostA.daemonInstanceId).not.toBe(hostB.daemonInstanceId);

    await page.goto(hostA.baseUrl);
    const shell = page.locator('[data-slot="workspace-shell"]');
    await expect(shell).toHaveAttribute("data-titlebar-inset", "none");
    await expect(shell).toHaveAttribute("data-layout-mode", "docked");

    // Open left-right split Settings directly on Hosts from sidebar footer status trigger.
    await page.getByTestId("connection-status-badge").click();
    await expect(page.getByTestId("settings-dialog")).toBeVisible();

    // Add Host A via the real Add Host Dialog.
    await page.getByTestId("add-host-trigger").click();
    await page.getByTestId("add-host-label-input").fill("Host A");
    await page.getByTestId("add-host-url-input").fill(hostA.baseUrl);
    await page.getByTestId("add-host-token-input").fill(hostA.token);
    await page.getByTestId("add-host-submit").click();

    const hostAItem = hostListItemByLabel(page, "Host A");
    await expect(hostAItem).toHaveAttribute("data-host-state", "connected", {
      timeout: 15_000,
    });
    await expect(page.getByTestId("daemon-instance-id")).toHaveText(
      hostA.daemonInstanceId
    );

    // Add Host B via the real Add Host Dialog.
    await page.getByTestId("add-host-trigger").click();
    await page.getByTestId("add-host-label-input").fill("Host B");
    await page.getByTestId("add-host-url-input").fill(hostB.baseUrl);
    await page.getByTestId("add-host-token-input").fill(hostB.token);
    await page.getByTestId("add-host-submit").click();

    const hostBItem = hostListItemByLabel(page, "Host B");
    await expect(hostBItem).toHaveAttribute("data-host-state", "connected", {
      timeout: 15_000,
    });
    await expect(hostBItem).toHaveAttribute("data-host-active", "true");
    await expect(hostAItem).toHaveAttribute("data-host-active", "false");
    await expect(hostAItem).toHaveAttribute("data-host-state", "connected");
    await expect(page.getByTestId("daemon-instance-id")).toHaveText(
      hostB.daemonInstanceId
    );

    // Verify both hosts receive live advancing heartbeats concurrently.
    await expect
      .poll(
        async () =>
          parseHeartbeatCount(
            await hostAItem.getByTestId("host-heartbeat-count").textContent()
          ),
        { timeout: 15_000 }
      )
      .toBeGreaterThanOrEqual(1);
    await expect
      .poll(
        async () =>
          parseHeartbeatCount(
            await hostBItem.getByTestId("host-heartbeat-count").textContent()
          ),
        { timeout: 15_000 }
      )
      .toBeGreaterThanOrEqual(1);

    const initialHostAHeartbeats = parseHeartbeatCount(
      await hostAItem.getByTestId("host-heartbeat-count").textContent()
    );
    await expect
      .poll(
        async () =>
          parseHeartbeatCount(
            await hostAItem.getByTestId("host-heartbeat-count").textContent()
          ),
        { timeout: 15_000 }
      )
      .toBeGreaterThan(initialHostAHeartbeats);

    // Run system.echo on Host B and assert Host B's daemonInstanceId is returned.
    await page.getByTestId("echo-input").fill("probe-from-host-b");
    await page.getByTestId("echo-submit").click();
    await expect(page.getByTestId("echo-result-message")).toHaveText(
      "probe-from-host-b"
    );
    await expect(
      page.getByTestId("echo-result-daemon-instance-id")
    ).toContainText(hostB.daemonInstanceId);

    // Switch activeHostId to Host A: Host B must remain connected in background.
    await hostAItem.getByTestId("host-select-button").click();
    await expect(hostAItem).toHaveAttribute("data-host-active", "true");
    await expect(hostAItem).toHaveAttribute("data-host-state", "connected");
    await expect(hostBItem).toHaveAttribute("data-host-active", "false");
    await expect(hostBItem).toHaveAttribute("data-host-state", "connected");
    await expect(page.getByTestId("daemon-instance-id")).toHaveText(
      hostA.daemonInstanceId
    );
    await expect(page.getByTestId("echo-result")).toHaveCount(0);

    // Run system.echo on Host A and assert Host A's daemonInstanceId is returned.
    await page.getByTestId("echo-input").fill("probe-from-host-a");
    await page.getByTestId("echo-submit").click();
    await expect(page.getByTestId("echo-result-message")).toHaveText(
      "probe-from-host-a"
    );
    await expect(
      page.getByTestId("echo-result-daemon-instance-id")
    ).toContainText(hostA.daemonInstanceId);

    // Switch activeHostId back from Host A -> Host B: Host A must stay connected in background.
    await hostBItem.getByTestId("host-select-button").click();
    await expect(hostBItem).toHaveAttribute("data-host-active", "true");
    await expect(hostAItem).toHaveAttribute("data-host-active", "false");
    await expect(hostAItem).toHaveAttribute("data-host-state", "connected");
    await expect(page.getByTestId("echo-result-message")).toHaveText(
      "probe-from-host-b"
    );
    await expect(
      page.getByTestId("echo-result-daemon-instance-id")
    ).toContainText(hostB.daemonInstanceId);

    // Restart Host B on the EXACT same port with the same token and a new daemonInstanceId.
    const oldHostBInstanceId = hostB.daemonInstanceId;
    const hostBPort = hostB.port;
    const hostBToken = hostB.token;

    await hostB.kill({ cleanupDataDir: true });
    expect(isPidAlive(hostB.pid)).toBe(false);

    const hostBRestarted = await spawnDaemon({
      port: hostBPort,
      token: hostBToken,
      allowedOrigins: [hostA.baseUrl],
    });
    spawnedDaemons.push(hostBRestarted);

    expect(hostBRestarted.port).toBe(hostBPort);
    expect(hostBRestarted.daemonInstanceId).not.toBe(oldHostBInstanceId);

    // Browser detects instance_mismatch, automatically recovers to connected, and shows the new daemonInstanceId.
    await expect(page.getByTestId("resync-reason")).toContainText(
      "instance_mismatch",
      { timeout: 20_000 }
    );
    await expect(page.getByTestId("connection-status-banner")).toHaveAttribute(
      "data-connection-state",
      "connected",
      { timeout: 20_000 }
    );
    await expect(page.getByTestId("daemon-instance-id")).toHaveText(
      hostBRestarted.daemonInstanceId,
      { timeout: 20_000 }
    );

    // Confirm echo against restarted Host B returns the new daemonInstanceId and Host A remained connected.
    await page.getByTestId("echo-input").fill("probe-after-restart");
    await page.getByTestId("echo-submit").click();
    await expect(page.getByTestId("echo-result-message")).toHaveText(
      "probe-after-restart"
    );
    await expect(
      page.getByTestId("echo-result-daemon-instance-id")
    ).toContainText(hostBRestarted.daemonInstanceId);
    await expect(hostAItem).toHaveAttribute("data-host-state", "connected");
  });

  test("renders clean 4-pane workspace skeleton, filters left-right split Settings categories, switches appearance, and toggles inspect swap + docked terminal", async ({
    page,
  }) => {
    const daemon = await spawnDaemon({
      webDir: WEB_DIST_DIR,
    });
    spawnedDaemons.push(daemon);

    await page.goto(daemon.baseUrl);
    const shell = page.locator('[data-slot="workspace-shell"]');
    await expect(shell).toHaveAttribute("data-titlebar-inset", "none");
    await expect(shell).toHaveAttribute("data-layout-mode", "docked");
    await expect(page.getByTestId("workspace-page")).toBeVisible();
    await expect(page.getByTestId("workspace-sidebar-pane")).toBeVisible();
    await expect(page.getByTestId("workspace-main-pane")).toBeVisible();
    await assertNoSeriousA11yViolations(page, "desktop 4-pane workspace shell");

    // Open left-right split Settings modal from sidebar gear button.
    await page.getByTestId("settings-trigger").click();
    await expect(page.getByTestId("settings-dialog")).toBeVisible();
    await assertNoSeriousA11yViolations(page, "desktop Settings dialog");

    // Switch Appearance mode and verify html dark class.
    await page.getByTestId("settings-theme-dark").click();
    await expect(page.locator("html")).toHaveClass(/\bdark\b/u);

    // Switch back to light mode.
    await page.getByTestId("settings-theme-light").click();
    await expect(page.locator("html")).not.toHaveClass(/\bdark\b/u);

    // Verify category filter input narrows left category rail cleanly.
    await page.getByTestId("settings-search-input").fill("key");
    await expect(page.getByTestId("settings-tab-keybindings")).toBeVisible();
    await expect(page.getByTestId("settings-tab-appearance")).toHaveCount(0);
    await page.getByTestId("settings-search-input").fill("");

    // Connect host inside Settings -> Hosts so docked terminal attaches to real host PTY stream.
    await page.getByTestId("settings-tab-hosts").click();
    await page.getByTestId("add-host-trigger").click();
    await page.getByTestId("add-host-label-input").fill("Local Workspace");
    await page.getByTestId("add-host-url-input").fill(daemon.baseUrl);
    await page.getByTestId("add-host-token-input").fill(daemon.token);
    await page.getByTestId("add-host-submit").click();

    await page.keyboard.press("Escape");
    await expect(page.getByTestId("settings-dialog")).toHaveCount(0);
    await expect(page.getByTestId("connection-status-badge")).toHaveAttribute(
      "data-state",
      "connected",
      { timeout: 15_000 }
    );
    await expect(page.getByTestId("workspace-header-title")).toHaveText(
      "Local Workspace"
    );

    // Toggle right Inspect pane, Pane Swap, and lazy Docked Terminal in bottom pane.
    await page.getByTestId("workspace-toggle-inspect").click();
    await expect(page.getByTestId("workspace-inspect-pane")).toBeVisible();
    await page.getByTestId("workspace-swap-panes").click();
    await expect(page.locator('[data-slot="workspace-panes"]')).toHaveAttribute(
      "data-swapped",
      "true"
    );

    await page.getByTestId("workspace-toggle-terminal").click();
    await expect(page.getByTestId("workspace-docked-terminal")).toBeVisible({
      timeout: 15_000,
    });
  });
});
