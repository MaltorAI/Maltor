import process from "node:process";
import { fileURLToPath } from "node:url";

import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  base: process.env.VITE_BASE_URL ?? "/",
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
              test: /node_modules\/(?:react|react-dom|@tanstack|@base-ui|i18next|react-i18next|lucide-react)\//u,
            },
          ],
        },
      },
    },
  },
});
