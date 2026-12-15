import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    name: "@maltor/daemon",
    environment: "node",
    include: ["test/**/*.test.ts"],
  },
});
