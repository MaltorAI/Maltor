import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    name: "@maltor/contract",
    environment: "node",
    include: ["src/**/*.test.ts", "test/**/*.test.ts"],
  },
});
