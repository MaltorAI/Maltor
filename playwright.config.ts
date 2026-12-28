import { defineConfig } from "@playwright/test";

const isCi = process.env.CI !== undefined && process.env.CI.length > 0;

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  ...(isCi ? { workers: 2 } : {}),
  retries: isCi ? 1 : 0,
  timeout: 60_000,
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    trace: "retain-on-failure",
  },
});
