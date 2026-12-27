import { defineConfig } from "tsdown";

export default defineConfig({
  entry: [
    "src/index.ts",
    "src/ids.ts",
    "src/errors.ts",
    "src/rpc/system.ts",
    "src/events/ws.ts",
    "src/desktop-bridge.ts",
    "src/hosts/index.ts",
    "src/generated/index.ts",
    "src/generated/client.gen.ts",
    "src/generated/zod.gen.ts",
  ],
  format: ["esm"],
  dts: true,
  clean: true,
  unbundle: true,
  // Upstream deprecation notice for TS 7.0's legacy tsgo path; remove once TS 7.1 stable lands.
  suppressWarnings: [/`tsgo` generator on TypeScript 7\.0 is deprecated/u],
});
