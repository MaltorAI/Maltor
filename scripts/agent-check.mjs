import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";

const ROOT = path.resolve(import.meta.dirname, "..");

/** @type {ReadonlyArray<readonly [string, string]>} */
const CRATE_PREFIX_MAP = [
  ["crates/contract/", "maltor-contract"],
  ["crates/process/", "maltor-process"],
  ["crates/agents/", "maltor-agents"],
  ["crates/daemon-core/", "maltor-daemon-core"],
  ["apps/daemon/", "maltord"],
];

const WORKSPACE_RUST_FILES = new Set([
  "Cargo.toml",
  "Cargo.lock",
  "rust-toolchain.toml",
]);

const FMT_EXT_RE = /\.(?:ts|tsx|js|mjs|cjs|json|css|md|yml|yaml)$/u;
const JS_TS_EXT_RE = /\.(?:ts|tsx|js|mjs|cjs)$/u;
const SPEC_TRIGGER_PREFIXES = [".github/workflows/", "specs/"];
const SPEC_TRIGGER_FILES = new Set([
  "rust-toolchain.toml",
  "package.json",
  "scripts/verify-spec.mjs",
]);

/**
 * Normalize a repository-relative file path to forward slashes without leading `./`.
 * @param {string} raw Raw file path.
 * @returns {string} Normalized POSIX-style relative path.
 */
const normalizePath = (raw) =>
  raw
    .trim()
    .replaceAll("\\", "/")
    .replace(/^(?:\.\/)+/u, "");

/**
 * Determine whether a changed path requires running `scripts/verify-spec.mjs`.
 * @param {string} file Normalized relative file path.
 * @returns {boolean} True when governance/spec checks must run.
 */
const triggersSpecCheck = (file) =>
  SPEC_TRIGGER_FILES.has(file) ||
  file === "LICENSING.md" ||
  file.startsWith("LICENSE") ||
  SPEC_TRIGGER_PREFIXES.some((prefix) => file.startsWith(prefix));

/**
 * Check whether `cargo-nextest` is available on the current `PATH`.
 * @returns {boolean} True if an executable `cargo-nextest` binary exists on `PATH`.
 */
export const detectHasNextest = () => {
  const pathEnv = process.env.PATH ?? "";
  const binName =
    process.platform === "win32" ? "cargo-nextest.exe" : "cargo-nextest";
  for (const dir of pathEnv.split(path.delimiter)) {
    if (dir === "") {
      continue;
    }
    if (fs.existsSync(path.join(dir, binName))) {
      return true;
    }
  }
  return false;
};

/**
 * Parse `git status --porcelain` output into unique normalized relative paths.
 * @param {string} stdout Raw stdout from `git status --porcelain`.
 * @returns {string[]} Sorted list of changed relative paths.
 */
export const parsePorcelainFiles = (stdout) => {
  /** @type {Set<string>} */
  const files = new Set();
  for (const line of stdout.split(/\r?\n/u)) {
    if (line.length < 4) {
      continue;
    }
    const payload = line.slice(3).trim();
    const renamed = payload.includes(" -> ")
      ? (payload.split(" -> ").at(-1) ?? payload)
      : payload;
    const unquoted = renamed.replaceAll(/^"|"$/gu, "");
    const normalized = normalizePath(unquoted);
    if (normalized !== "") {
      files.add(normalized);
    }
  }
  return [...files].toSorted();
};

/**
 * @typedef {{
 *   rustPackages: string[];
 *   rustWorkspace: boolean;
 *   fmtFiles: string[];
 *   hasJsOrTs: boolean;
 *   tsTestCandidates: string[];
 *   needsSpecCheck: boolean;
 * }} ChangedFileClassification
 */

/**
 * Classify changed files into affected Rust crates, TS/JS checks, and spec checks.
 * @param {readonly string[]} files Changed repository-relative paths.
 * @returns {ChangedFileClassification} Structured check routing classification.
 */
export const classifyChangedFiles = (files) => {
  const normalized = [
    ...new Set(files.map((f) => normalizePath(f)).filter(Boolean)),
  ].toSorted();
  /** @type {Set<string>} */
  const rustPackages = new Set();
  let rustWorkspace = false;
  /** @type {string[]} */
  const fmtFiles = [];
  /** @type {string[]} */
  const tsTestCandidates = [];
  let hasJsOrTs = false;
  let needsSpecCheck = false;

  for (const file of normalized) {
    if (WORKSPACE_RUST_FILES.has(file)) {
      rustWorkspace = true;
    }
    for (const [prefix, crateName] of CRATE_PREFIX_MAP) {
      if (file.startsWith(prefix)) {
        rustPackages.add(crateName);
      }
    }
    if (FMT_EXT_RE.test(file)) {
      fmtFiles.push(file);
    }
    if (JS_TS_EXT_RE.test(file)) {
      hasJsOrTs = true;
      tsTestCandidates.push(file);
    }
    if (triggersSpecCheck(file)) {
      needsSpecCheck = true;
    }
  }

  return {
    rustPackages: [...rustPackages].toSorted(),
    rustWorkspace,
    fmtFiles,
    hasJsOrTs,
    tsTestCandidates,
    needsSpecCheck,
  };
};

/**
 * @typedef {{
 *   id: string;
 *   cmd: string;
 *   args: string[];
 *   label: string;
 * }} AgentCheckStep
 */

/**
 * Build the Rust test step for the classified changed files.
 * @param {ChangedFileClassification} info Classified changed files.
 * @param {boolean} hasNextest Whether `cargo-nextest` is available.
 * @returns {AgentCheckStep | null} Planned Rust test step, or null if no Rust files changed.
 */
const buildRustStep = (info, hasNextest) => {
  if (!info.rustWorkspace && info.rustPackages.length === 0) {
    return null;
  }
  const targetArgs = info.rustWorkspace
    ? ["--workspace"]
    : info.rustPackages.flatMap((pkg) => ["-p", pkg]);
  const args = hasNextest
    ? ["nextest", "run", "-P", "agent", ...targetArgs]
    : ["test", ...targetArgs, "--quiet"];
  const scopeLabel = info.rustWorkspace
    ? "workspace"
    : info.rustPackages.join(", ");
  return {
    id: "rust-test",
    cmd: "cargo",
    args,
    label: `Rust tests (${hasNextest ? "nextest agent" : "cargo test"}: ${scopeLabel})`,
  };
};

/**
 * Build the ordered list of verification steps for changed files without spawning subprocesses.
 * @param {readonly string[]} files Changed repository-relative paths.
 * @param {{ hasNextest?: boolean }} [opts] Optional planner overrides.
 * @returns {AgentCheckStep[]} Ordered execution plan.
 */
export const buildAgentCheckPlan = (files, opts = {}) => {
  const info = classifyChangedFiles(files);
  const hasNextest = opts.hasNextest ?? detectHasNextest();
  /** @type {AgentCheckStep[]} */
  const steps = [];

  const rustStep = buildRustStep(info, hasNextest);
  if (rustStep !== null) {
    steps.push(rustStep);
  }
  if (info.fmtFiles.length > 0) {
    steps.push({
      id: "fmt-check",
      cmd: "pnpm",
      args: ["exec", "oxfmt", "--check", ...info.fmtFiles],
      label: `Format check (${info.fmtFiles.length} file${info.fmtFiles.length === 1 ? "" : "s"})`,
    });
  }
  if (info.hasJsOrTs) {
    steps.push({
      id: "lint",
      cmd: "pnpm",
      args: ["exec", "oxlint", "--type-aware", "--type-check"],
      label: "Lint & type-check (oxlint)",
    });
  }
  if (info.tsTestCandidates.length > 0) {
    steps.push({
      id: "vitest-related",
      cmd: "pnpm",
      args: [
        "exec",
        "vitest",
        "related",
        "--run",
        "--reporter=dot",
        ...info.tsTestCandidates,
      ],
      label: `Related TS tests (${info.tsTestCandidates.length} file${info.tsTestCandidates.length === 1 ? "" : "s"})`,
    });
  }
  if (info.needsSpecCheck) {
    steps.push({
      id: "spec-check",
      cmd: "node",
      args: ["scripts/verify-spec.mjs"],
      label: "Governance & architecture fitness (spec:check)",
    });
  }
  return steps;
};

/**
 * Collect changed files from `git status --porcelain` and `git diff --name-only`.
 * @param {string} cwd Repository root directory.
 * @returns {string[]} Unique sorted list of changed paths.
 */
const collectGitChangedFiles = (cwd) => {
  const status = spawnSync("git", ["status", "--porcelain", "-uall"], {
    cwd,
    encoding: "utf-8",
    shell: false,
  });
  const diff = spawnSync("git", ["diff", "--name-only"], {
    cwd,
    encoding: "utf-8",
    shell: false,
  });
  /** @type {Set<string>} */
  const files = new Set(parsePorcelainFiles(status.stdout ?? ""));
  for (const line of (diff.stdout ?? "").split(/\r?\n/u)) {
    const normalized = normalizePath(line);
    if (normalized !== "") {
      files.add(normalized);
    }
  }
  return [...files].toSorted();
};

/**
 * Format a planned step list for human-readable terminal output.
 * @param {readonly AgentCheckStep[]} steps Planned steps.
 * @returns {string} Multi-line summary string.
 */
const formatPlan = (steps) =>
  steps
    .map(
      (step, index) =>
        `${index + 1}. [${step.id}] ${step.cmd} ${step.args.join(" ")}`
    )
    .join("\n");

/**
 * Parse CLI arguments and execute or print the agent check plan.
 * @returns {number} Process exit code.
 */
const main = () => {
  const { values } = parseArgs({
    args: process.argv.slice(2),
    strict: true,
    options: {
      files: { type: "string" },
      "dry-run": { type: "boolean", default: false },
      json: { type: "boolean", default: false },
    },
  });
  const rawFiles =
    typeof values.files === "string"
      ? values.files.split(",").filter((f) => f.trim() !== "")
      : collectGitChangedFiles(ROOT);
  const steps = buildAgentCheckPlan(rawFiles);

  if (values["dry-run"]) {
    const output = values.json
      ? `${JSON.stringify({ files: rawFiles, steps }, null, 2)}\n`
      : `${steps.length === 0 ? "No agent checks required." : formatPlan(steps)}\n`;
    process.stdout.write(output);
    return 0;
  }

  if (steps.length === 0) {
    process.stdout.write("check:agent: no relevant changes detected.\n");
    return 0;
  }

  for (const step of steps) {
    process.stdout.write(`check:agent: running ${step.label}...\n`);
    const npmExecPath = process.env.npm_execpath;
    const useNodePnpm =
      step.cmd === "pnpm" &&
      npmExecPath !== undefined &&
      /\.(?:c|m)?js$/iu.test(npmExecPath) &&
      fs.existsSync(npmExecPath);
    let executable = step.cmd;
    let execArgs = step.args;
    let useShell = false;
    if (useNodePnpm) {
      executable = process.execPath;
      execArgs = [npmExecPath, ...step.args];
    } else if (step.cmd === "pnpm" && process.platform === "win32") {
      executable = "pnpm.cmd";
      useShell = true;
    }
    const result = spawnSync(executable, execArgs, {
      cwd: ROOT,
      stdio: "inherit",
      shell: useShell,
    });
    if (result.error !== undefined) {
      process.stderr.write(
        `check:agent failed at [${step.id}]: ${result.error.message}\n`
      );
      return 1;
    }
    if ((result.status ?? 1) !== 0) {
      process.stderr.write(
        `check:agent failed at [${step.id}] (exit ${result.status ?? 1}): ${step.cmd} ${step.args.join(" ")}\n`
      );
      return result.status ?? 1;
    }
  }
  process.stdout.write("check:agent: passed.\n");
  return 0;
};

if (import.meta.main) {
  process.exitCode = main();
}
