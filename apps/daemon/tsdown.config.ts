import { defineConfig } from "tsdown";

export default defineConfig({
  entry: ["src/index.ts", "src/cli.ts"],
  format: ["esm"],
  platform: "node",
  dts: true,
  clean: true,
  deps: {
    alwaysBundle: [/^@maltor\/contract(?:\/.*)?$/u],
    neverBundle: [
      /^node:/u,
      /^@agentclientprotocol\/sdk(?:\/.*)?$/u,
      /^@hono\/node-server(?:\/.*)?$/u,
      /^@modelcontextprotocol\/server(?:\/.*)?$/u,
      /^@orpc\/contract(?:\/.*)?$/u,
      /^@orpc\/server(?:\/.*)?$/u,
      /^chokidar(?:\/.*)?$/u,
      /^drizzle-orm(?:\/.*)?$/u,
      /^execa(?:\/.*)?$/u,
      /^hono(?:\/.*)?$/u,
      /^node-pty(?:\/.*)?$/u,
      /^pino(?:\/.*)?$/u,
      /^pino-roll(?:\/.*)?$/u,
      /^shell-env(?:\/.*)?$/u,
      /^ws(?:\/.*)?$/u,
      /^zod(?:\/.*)?$/u,
    ],
  },
  copy: ["drizzle"],
  // Upstream deprecation notice for TS 7.0's legacy tsgo path; remove once TS 7.1 stable lands.
  suppressWarnings: [/`tsgo` generator on TypeScript 7\.0 is deprecated/u],
});
