import { defineConfig } from "oxfmt";
import ultraciteOxfmt from "ultracite/oxfmt";

export default defineConfig({
  ...ultraciteOxfmt,
  ignorePatterns: [
    ...ultraciteOxfmt.ignorePatterns,
    ".agents/**",
    ".claude/**",
  ],
});
