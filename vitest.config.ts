import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      "packages/*",
      "apps/daemon/vitest.config.ts",
      "apps/web/vitest.config.ts",
      "apps/design-system/vitest.config.ts",
      "apps/desktop/vitest.config.ts",
      {
        test: {
          name: "@maltor/scripts",
          environment: "node",
          include: ["scripts/**/*.test.ts"],
        },
      },
    ],
  },
});
