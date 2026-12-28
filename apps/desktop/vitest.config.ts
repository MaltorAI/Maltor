import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    name: "@maltor/desktop",
    environment: "node",
    include: ["src/**/*.test.ts", "scripts/**/*.test.ts", "test/**/*.test.ts"],
  },
});
