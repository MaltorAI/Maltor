import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    name: "@maltor/agents",
    environment: "node",
    include: ["src/**/*.test.ts", "test/**/*.test.ts"],
    testTimeout: 15_000,
    hookTimeout: 15_000,
  },
});
