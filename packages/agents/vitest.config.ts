import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    name: "@maltor/agents",
    environment: "node",
    include: ["src/**/*.test.ts", "test/**/*.test.ts"],
  },
});
