import type { Locator, Page } from "@playwright/test";
import { expect, test } from "@playwright/test";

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

test.describe("Web Multi-Host & Slice 1 Workspace Real E2E", () => {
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

  test("connects two real maltord hosts concurrently, isolates echo state, preserves background host on switch, and recovers from instance_mismatch on restart", async ({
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
    await expect(page.locator('[data-slot="workspace-shell"]')).toHaveAttribute(
      "data-chrome",
      "web"
    );

    // Navigate to Multi-Host Diagnostics route from sidebar footer.
    await page.getByTestId("diagnostics-nav-trigger").click();
    await expect(page.getByTestId("diagnostics-page")).toBeVisible();

    // Add Host A via the real Add Host Dialog (tokens are never passed in URL query strings).
    await page.getByTestId("add-host-trigger").first().click();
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
    await page.getByTestId("add-host-trigger").first().click();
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
    // Zero cross-host echo state leak: Host A has not sent an echo yet.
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

  test("renders flush Slice 1 workspace, creates real project & thread, switches detail density, settings appearance/accent, and toggles inspect swap + terminal", async ({
    page,
  }) => {
    const daemon = await spawnDaemon({
      webDir: WEB_DIST_DIR,
    });
    spawnedDaemons.push(daemon);

    await page.goto(daemon.baseUrl);
    await expect(page.locator('[data-slot="workspace-shell"]')).toHaveAttribute(
      "data-chrome",
      "web"
    );
    await expect(page.getByTestId("workspace-page")).toBeVisible();

    // Connect host directly from workspace empty state.
    await page.getByTestId("add-host-trigger").first().click();
    await page.getByTestId("add-host-label-input").fill("Local Workspace");
    await page.getByTestId("add-host-url-input").fill(daemon.baseUrl);
    await page.getByTestId("add-host-token-input").fill(daemon.token);
    await page.getByTestId("add-host-submit").click();

    await expect(page.getByTestId("connection-status-badge")).toHaveAttribute(
      "data-state",
      "connected",
      { timeout: 15_000 }
    );

    // Create a real Project via RPC (/rpc/projects/create).
    await page.getByTestId("new-project-trigger").click();
    await page.getByTestId("new-project-name-input").fill("Maltor Core");
    await page.getByTestId("new-project-submit").click();
    await expect(
      page.locator('[data-slot="sidebar-group-header"]', {
        hasText: "Maltor Core",
      })
    ).toBeVisible();

    // Create a real Thread via RPC (/rpc/threads/create) and verify header & sidebar display.
    await page.getByTestId("new-thread-trigger").click();
    await page
      .getByTestId("new-thread-title-input")
      .fill("Wire Slice 1 Workspace");
    await page.getByTestId("new-thread-submit").click();
    await expect(page.getByTestId("workspace-header-title")).toHaveText(
      "Wire Slice 1 Workspace"
    );

    // Switch 3-level ChatDetailLevelControl (Compact / Balanced / Verbose) and verify localStorage persistence.
    await page.getByTestId("workspace-detail-level-compact").click();
    await expect
      .poll(
        async () =>
          await page.evaluate(() =>
            localStorage.getItem("maltor.web.chat.detailLevel")
          )
      )
      .toBe("compact");
    await page.getByTestId("workspace-detail-level-verbose").click();
    await expect
      .poll(
        async () =>
          await page.evaluate(() =>
            localStorage.getItem("maltor.web.chat.detailLevel")
          )
      )
      .toBe("verbose");
    await page.getByTestId("workspace-detail-level-balanced").click();
    await expect
      .poll(
        async () =>
          await page.evaluate(() =>
            localStorage.getItem("maltor.web.chat.detailLevel")
          )
      )
      .toBe("balanced");

    // Open Settings modal, switch Appearance + Accent swatch, and verify html attributes.
    await page.getByTestId("settings-trigger").click();
    await expect(page.getByTestId("settings-dialog")).toBeVisible();
    await page.getByTestId("settings-theme-dark").click();
    await expect(page.locator("html")).toHaveClass(/\bdark\b/u);
    await page.getByTestId("settings-accent-blue").click();
    await expect(page.locator("html")).toHaveAttribute("data-accent", "blue");

    // Switch back to light + theme accent and close Settings.
    await page.getByTestId("settings-theme-light").click();
    await expect(page.locator("html")).not.toHaveClass(/\bdark\b/u);
    await page.getByTestId("settings-accent-theme").click();
    await expect(page.locator("html")).toHaveAttribute("data-accent", "theme");
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("settings-dialog")).toHaveCount(0);

    // Toggle Inspect pane, Pane Swap, and lazy Docked Terminal A.
    await page.getByTestId("workspace-toggle-inspect").click();
    await expect(page.getByTestId("workspace-inspect-pane")).toBeVisible();
    await page.getByTestId("workspace-swap-panes").click();
    await expect(page.locator('[data-slot="desktop-panes"]')).toHaveAttribute(
      "data-swapped",
      "true"
    );

    await page.getByTestId("workspace-toggle-terminal").click();
    await expect(page.getByTestId("workspace-docked-terminal")).toBeVisible({
      timeout: 15_000,
    });
  });
});
