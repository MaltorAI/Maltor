import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    name: "@maltor/desktop",
    environment: "node",
    include: ["test/**/*.test.ts"],
  },
});
