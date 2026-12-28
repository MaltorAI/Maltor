import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

import {
  assertRustBinariesFreshForSkip,
  checkRustBinariesFreshness,
} from "./rust-binary-freshness.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");

const SUITES = {
  web: {
    needsWeb: true,
    needsDesktop: false,
    needsDesign: false,
    needsMaltord: true,
    specs: ["e2e/web-multi-host.spec.ts", "e2e/mobile-shell.spec.ts"],
  },
  design: {
    needsWeb: false,
    needsDesktop: false,
    needsDesign: true,
    needsMaltord: false,
    specs: ["e2e/design-system-audit.spec.ts"],
  },
  electron: {
    needsWeb: true,
    needsDesktop: true,
    needsDesign: false,
    needsMaltord: true,
    specs: ["e2e/electron-smoke.spec.ts"],
  },
  all: {
    needsWeb: true,
    needsDesktop: true,
    needsDesign: true,
    needsMaltord: true,
    specs: [],
  },
};

/**
 * Run a prerequisite or Playwright command with fail-fast error reporting.
 * @param {string} cmd Command executable.
 * @param {readonly string[]} args Command arguments.
 * @param {string} label Human-readable step label.
 * @returns {void}
 */
const runStep = (cmd, args, label) => {
  process.stdout.write(`e2e: ${label}...\n`);
  const result = spawnSync(cmd, [...args], {
    cwd: ROOT,
    stdio: "inherit",
    shell: false,
  });
  if (result.error !== undefined) {
    throw new Error(`e2e failed (${label}): ${result.error.message}`);
  }
  if ((result.status ?? 1) !== 0) {
    throw new Error(
      `e2e failed (${label}) with exit code ${result.status ?? 1}`
    );
  }
};

/**
 * Ensure the required build artifacts and fresh `maltord` binary exist for a suite.
 * Honors `MALTOR_SKIP_CARGO_BUILD=1` and `MALTOR_CI_PREBUILT=1` by delegating to
 * `assertRustBinariesFreshForSkip` instead of silently rebuilding inside E2E steps.
 * @param {keyof typeof SUITES} suiteName Target E2E suite name.
 * @param {{ root?: string; env?: NodeJS.ProcessEnv; run?: typeof runStep }} [deps] Injectable test overrides.
 * @returns {void}
 */
export const ensurePrerequisites = (suiteName, deps = {}) => {
  const root = deps.root ?? ROOT;
  const env = deps.env ?? process.env;
  const run = deps.run ?? runStep;
  const maltordBin = path.join(
    root,
    "target",
    "debug",
    process.platform === "win32" ? "maltord.exe" : "maltord"
  );
  const suite = SUITES[suiteName];
  const webReady = fs.existsSync(path.join(root, "apps/web/dist/index.html"));
  const desktopReady = fs.existsSync(
    path.join(root, "apps/desktop/out/main/index.mjs")
  );
  const designReady = fs.existsSync(
    path.join(root, "apps/design-system/dist/index.html")
  );

  if ((suite.needsWeb && !webReady) || (suite.needsDesktop && !desktopReady)) {
    run("pnpm", ["build"], "building workspace apps");
  }
  if (suite.needsDesign && !designReady) {
    run("pnpm", ["build:design"], "building @maltor/design-system");
  }
  if (suite.needsMaltord) {
    if (env.MALTOR_SKIP_CARGO_BUILD === "1" || env.MALTOR_CI_PREBUILT === "1") {
      assertRustBinariesFreshForSkip({
        repoRoot: root,
        binaries: [maltordBin],
        env,
      });
      return;
    }
    const freshness = checkRustBinariesFreshness({
      repoRoot: root,
      binaries: [maltordBin],
    });
    if (!freshness.fresh) {
      const reason =
        freshness.reason === "missing"
          ? "missing target/debug/maltord"
          : `stale target/debug/maltord (${freshness.newestSourcePath} modified more recently)`;
      run("cargo", ["build", "-p", "maltord"], `rebuilding (${reason})`);
    }
  }
};

/**
 * Narrow a CLI argument to a known E2E suite key.
 * @param {string} value Raw CLI suite argument.
 * @returns {value is keyof typeof SUITES} True when `value` names a valid suite.
 */
const isSuiteName = (value) => value in SUITES;

/**
 * Entry point for `scripts/e2e.mjs <web|electron|design|all>`.
 * @returns {number} Exit code.
 */
const main = () => {
  const suiteArg = process.argv[2] ?? "all";
  if (!isSuiteName(suiteArg)) {
    process.stderr.write(
      `Unknown E2E suite "${suiteArg}". Expected one of: ${Object.keys(SUITES).join(", ")}.\n`
    );
    return 1;
  }
  const extraArgs = process.argv.slice(3);
  try {
    ensurePrerequisites(suiteArg);
    const args = [
      "exec",
      "playwright",
      "test",
      ...SUITES[suiteArg].specs,
      ...extraArgs,
    ];
    runStep("pnpm", args, `running playwright (${suiteArg})`);
    return 0;
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    process.stderr.write(`${msg}\n`);
    return 1;
  }
};

if (import.meta.main) {
  process.exitCode = main();
}
