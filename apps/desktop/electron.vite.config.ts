import { defineConfig } from "electron-vite";

export default defineConfig({
  main: {
    build: {
      outDir: "out/main",
      externalizeDeps: {
        exclude: ["@maltor/contract"],
      },
      rolldownOptions: {
        input: "src/main/index.ts",
        output: {
          format: "es",
          entryFileNames: "[name].mjs",
        },
      },
    },
  },
  preload: {
    build: {
      outDir: "out/preload",
      externalizeDeps: false,
      isolatedEntries: true,
      rolldownOptions: {
        input: "src/preload/index.ts",
        output: {
          format: "cjs",
          entryFileNames: "[name].cjs",
        },
      },
    },
  },
});
