import fs from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";

const DEFAULT_REPO_ROOT = path.resolve(import.meta.dirname, "..");
const DEFAULT_WATCH_PATHS = [
  "Cargo.toml",
  "Cargo.lock",
  "rust-toolchain.toml",
  "crates",
  "apps/daemon",
];
const IGNORED_DIRS = new Set(["target", "node_modules", ".git", "dist"]);

/**
 * Walk a file or directory recursively and return the newest mtimeMs + relative path.
 * @param {string} repoRoot Repository root directory.
 * @param {readonly string[]} watchPaths Relative paths to inspect for modifications.
 * @returns {{ mtimeMs: number; relPath: string }} Newest file timestamp and path.
 */
const findNewestWatchedFile = (repoRoot, watchPaths) => {
  let newestMs = 0;
  let newestRel = "";

  /** @param {string} absPath Absolute path to visit recursively. */
  const visit = (absPath) => {
    let stat;
    try {
      stat = fs.lstatSync(absPath);
    } catch {
      return;
    }
    if (stat.isSymbolicLink()) {
      return;
    }
    if (stat.isDirectory()) {
      for (const entry of fs.readdirSync(absPath, { withFileTypes: true })) {
        if (entry.isDirectory() && IGNORED_DIRS.has(entry.name)) {
          continue;
        }
        visit(path.join(absPath, entry.name));
      }
      return;
    }
    if (stat.isFile() && stat.mtimeMs > newestMs) {
      newestMs = stat.mtimeMs;
      newestRel = path.relative(repoRoot, absPath).split(path.sep).join("/");
    }
  };

  for (const rel of watchPaths) {
    visit(path.resolve(repoRoot, rel));
  }
  return { mtimeMs: newestMs, relPath: newestRel };
};

/**
 * @typedef {{
 *   fresh: true;
 *   reason: "up-to-date" | "ci-prebuilt";
 * } | {
 *   fresh: false;
 *   reason: "missing";
 *   missingBinaries: string[];
 * } | {
 *   fresh: false;
 *   reason: "stale";
 *   newestSourcePath: string;
 *   oldestBinaryPath: string;
 * }} FreshnessResult
 */

/**
 * Verify every target Rust binary exists and is at least as new as every watched Rust input.
 * @param {{ repoRoot?: string; binaries: readonly string[]; watchPaths?: readonly string[] }} opts Freshness check options.
 * @returns {FreshnessResult} Freshness status and diagnostics.
 */
export const checkRustBinariesFreshness = (opts) => {
  const repoRoot = path.resolve(opts.repoRoot ?? DEFAULT_REPO_ROOT);
  const watchPaths = opts.watchPaths ?? DEFAULT_WATCH_PATHS;
  /** @type {string[]} */
  const missingBinaries = [];
  let oldestBinMs = Number.POSITIVE_INFINITY;
  let oldestBinPath = "";

  for (const bin of opts.binaries) {
    const absBin = path.resolve(bin);
    if (!fs.existsSync(absBin)) {
      missingBinaries.push(absBin);
      continue;
    }
    const stat = fs.statSync(absBin);
    if (stat.mtimeMs < oldestBinMs) {
      oldestBinMs = stat.mtimeMs;
      oldestBinPath = path.relative(repoRoot, absBin).split(path.sep).join("/");
    }
  }

  if (missingBinaries.length > 0) {
    return { fresh: false, reason: "missing", missingBinaries };
  }

  const newest = findNewestWatchedFile(repoRoot, watchPaths);
  if (newest.mtimeMs > oldestBinMs) {
    return {
      fresh: false,
      reason: "stale",
      newestSourcePath: newest.relPath,
      oldestBinaryPath: oldestBinPath,
    };
  }
  return { fresh: true, reason: "up-to-date" };
};

/**
 * Guard `MALTOR_SKIP_CARGO_BUILD=1` so tests never silently pass against stale or missing Rust binaries.
 * CI jobs that explicitly prebuild binaries in the same job/artifact handoff set `MALTOR_CI_PREBUILT=1`.
 * @param {{ repoRoot?: string; binaries: readonly string[]; watchPaths?: readonly string[]; env?: NodeJS.ProcessEnv }} opts Skip-guard options.
 * @returns {FreshnessResult} Freshness status when binaries pass verification.
 */
export const assertRustBinariesFreshForSkip = (opts) => {
  const env = opts.env ?? process.env;
  const missing = opts.binaries
    .map((b) => path.resolve(b))
    .filter((b) => !fs.existsSync(b));
  if (missing.length > 0) {
    throw new Error(
      `Refusing to skip cargo build: missing Rust binary (${missing.join(", ")}). Unset MALTOR_SKIP_CARGO_BUILD or rebuild first.`
    );
  }
  if (env.MALTOR_CI_PREBUILT === "1") {
    return { fresh: true, reason: "ci-prebuilt" };
  }
  const result = checkRustBinariesFreshness(opts);
  if (!result.fresh && result.reason === "stale") {
    throw new Error(
      `Refusing stale Rust binary (${result.oldestBinaryPath}) under MALTOR_SKIP_CARGO_BUILD=1: "${result.newestSourcePath}" was modified more recently. Rebuild or unset MALTOR_SKIP_CARGO_BUILD.`
    );
  }
  return result;
};

if (import.meta.main) {
  try {
    const { values, positionals } = parseArgs({
      args: process.argv.slice(2),
      strict: true,
      allowPositionals: true,
      options: {
        "repo-root": { type: "string" },
      },
    });
    if (positionals.length === 0) {
      throw new TypeError(
        "Usage: node scripts/rust-binary-freshness.mjs [--repo-root <dir>] <binary>..."
      );
    }
    const repoRoot =
      typeof values["repo-root"] === "string"
        ? values["repo-root"]
        : DEFAULT_REPO_ROOT;
    assertRustBinariesFreshForSkip({
      repoRoot,
      binaries: positionals,
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    process.stderr.write(`${msg}\n`);
    process.exitCode = 1;
  }
}
