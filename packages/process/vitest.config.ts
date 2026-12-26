import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    name: "@maltor/process",
    environment: "node",
    include: ["src/**/*.test.ts", "test/**/*.test.ts"],
    testTimeout: 15_000,
    hookTimeout: 15_000,
  },
});
