import { defineConfig } from "tsdown";

export default defineConfig({
  entry: ["src/index.ts"],
  format: ["esm"],
  platform: "node",
  dts: true,
  clean: true,
  deps: { neverBundle: [/^@agentclientprotocol\/sdk(?:\/.*)?$/u] },
  // Upstream deprecation notice for TS 7.0's legacy tsgo path; remove once TS 7.1 stable lands.
  suppressWarnings: [/`tsgo` generator on TypeScript 7\.0 is deprecated/u],
});
