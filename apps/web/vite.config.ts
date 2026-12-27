import process from "node:process";
import { fileURLToPath } from "node:url";

import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const DEFAULT_WEB_PORT = 5173;

const resolveWebPort = (): number => {
  const raw = process.env.MALTOR_WEB_PORT?.trim();
  if (raw === undefined || raw.length === 0) {
    return DEFAULT_WEB_PORT;
  }
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65_535) {
    throw new Error(
      `Invalid MALTOR_WEB_PORT value "${raw}". Expected an integer between 1 and 65535.`
    );
  }
  return parsed;
};

const webPort = resolveWebPort();

export default defineConfig({
  base: process.env.VITE_BASE_URL ?? "/",
  server: {
    host: "127.0.0.1",
    port: webPort,
    strictPort: true,
    watch: {
      ignored: [
        "**/target/**",
        "**/apps/desktop-tauri/**",
        "**/src-tauri/target/**",
      ],
    },
  },
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("src", import.meta.url)),
    },
  },
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: "xterm",
              test: /node_modules\/@xterm\//u,
            },
            {
              name: "vendor",
              test: /node_modules\/(?:react|react-dom|@tanstack|@base-ui|i18next|react-i18next|@hugeicons)\//u,
            },
          ],
        },
      },
    },
  },
});
