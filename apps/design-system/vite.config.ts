import process from "node:process";
import { fileURLToPath } from "node:url";

import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const DEFAULT_DESIGN_PORT = 14_311;

const resolveDesignPort = (): number => {
  const raw = process.env.MALTOR_DESIGN_PORT?.trim();
  if (raw === undefined || raw.length === 0) {
    return DEFAULT_DESIGN_PORT;
  }
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65_535) {
    throw new Error(
      `Invalid MALTOR_DESIGN_PORT value "${raw}". Expected an integer between 1 and 65535.`
    );
  }
  return parsed;
};

const designPort = resolveDesignPort();

export default defineConfig({
  base: "/",
  server: {
    host: "127.0.0.1",
    port: designPort,
    strictPort: true,
  },
  plugins: [react(), tailwindcss()],
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: "react",
              test: /node_modules\/(?:react|react-dom|scheduler)\//u,
            },
            { name: "base-ui", test: /node_modules\/@base-ui\//u },
          ],
        },
      },
    },
  },
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("src", import.meta.url)),
    },
  },
});
