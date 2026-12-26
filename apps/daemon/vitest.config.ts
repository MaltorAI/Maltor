import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    name: "@maltor/daemon",
    environment: "node",
    include: ["src/**/*.test.ts", "test/**/*.test.ts"],
    // Real SQLite + HTTP/WS + ACP child-process integration tests contend with 45 parallel
    // Vitest workers on 4-vCPU Windows CI runners and occasionally exceed Vitest's 5s default.
    testTimeout: 15_000,
    hookTimeout: 15_000,
  },
});
