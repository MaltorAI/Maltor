import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      "packages/*/vitest.config.ts",
      "packages/*",
      "apps/daemon/vitest.config.ts",
    ],
  },
});
