import fs from "node:fs";
import path from "node:path";

import { parse as parseYaml } from "yaml";

const ROOT = path.resolve(import.meta.dirname, "..");
const DEP_KEYS = ["dependencies", "optionalDependencies", "peerDependencies"];
const ALL_DEP_KEYS = [...DEP_KEYS, "devDependencies"];
const JS_PATS = ["packages/*/package.json", "apps/*/package.json"];
const RS_PATS = ["crates/*/Cargo.toml", "apps/*/Cargo.toml"];
const LINK_RE = /\[[^\]]*\]\((?<target>[^)\s]+)(?:\s+"[^"]*")?\)/gu;
const EXTERNAL_RE = /^(?:[a-z][a-z0-9+.-]*:|\/\/|#|\/)/iu;
const SPDX_RE = /^[A-Za-z0-9][A-Za-z0-9.+-]*$/u;
const MATRIX_RE =
  /^\|\s*Path\s*\|\s*SPDX identifier\s*\|[^\n]*\r?\n\|\s*:?-+:?\s*\|[^\n]*\r?\n(?<body>(?:\|[^\n]*\r?\n?)*)/imu;
const TOML_LIC_RE = /^\s*license\s*=\s*"(?<val>[^"]+)"\s*(?:#.*)?$/mu;
const TOML_WS_RE =
  /^\s*(?:license\.workspace\s*=\s*true|license\s*=\s*\{\s*workspace\s*=\s*true\s*\})\s*(?:#.*)?$/mu;
const RUST_CHANNEL_RE = /^\s*channel\s*=\s*"(?<val>[^"]+)"/mu;
const PINNED_RUST_RE = /^\d+\.\d+\.\d+$/u;
const SIGNING_SECRET_RE =
  /secrets\.(?:APPLE_[A-Z0-9_]+|WINDOWS_CERTIFICATE(?:_PASSWORD)?|CSC_[A-Z0-9_]+|WIN_CSC_[A-Z0-9_]+)/u;
const PR_ONLY_CANCEL_RE =
  /^\$\{\{\s*github\.event_name\s*==\s*['"]pull_request['"]\s*\}\}$/u;
const ALWAYS_EXPR_RE = /^(?:always\(\)|\$\{\{\s*always\(\)\s*\}\})$/u;
const PR_JOB_IF_RE = /github\.event_name\s*==\s*['"]pull_request['"]/u;
const APP_NAMES = ["web", "desktop", "design-system", "mobile"];
const PARALLEL_CRATES = ["contract", "process", "agents"];
const PARALLEL_PACKAGES = ["contract", "ui"];
const IMPORT_SPECIFIER_RE =
  /(?:\bfrom\s+|\bimport\s*\(\s*|\bimport\s+|\brequire\s*\(\s*)["'`](?<spec>[^"'`]+)["'`]/gu;
const CARGO_DEP_SECTION_RE =
  /^\[(?:[A-Za-z0-9_.-]+\.)?(?:dev-|build-)?dependencies\]\s*(?:#.*)?$/u;
const CARGO_DEP_KEY_RE = /^\s*(?<name>maltor-(?:contract|process|agents))\s*=/u;

/** @param {unknown} v @returns {v is Record<string, unknown>} */
const isRec = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
/** @param {string} f @returns {string | null} */
const read = (f) => (fs.existsSync(f) ? fs.readFileSync(f, "utf-8") : null);
/** @param {string} f @returns {Record<string, unknown> | null} */
const readJson = (f) => {
  try {
    /** @type {unknown} */
    const v = JSON.parse(fs.readFileSync(f, "utf-8"));
    return isRec(v) ? v : null;
  } catch {
    return null;
  }
};
/** @param {string} f @returns {Record<string, unknown> | null} */
const readYamlObj = (f) => {
  const raw = read(f);
  if (raw === null) {
    return null;
  }
  try {
    /** @type {unknown} */
    const parsed = parseYaml(raw);
    return isRec(parsed) ? parsed : null;
  } catch {
    return null;
  }
};
/** @param {string} cwd @param {string[]} patterns @returns {string[]} */
const glob = (cwd, patterns) =>
  fs
    .globSync(patterns, { cwd })
    .toSorted()
    .map((f) => f.replaceAll("\\", "/"));

/** @param {string} text @param {string} sec @returns {string | null} */
const tomlLic = (text, sec) => {
  const head = sec.replaceAll(".", "\\.");
  const re = new RegExp(`^\\[${head}\\]\\s*(?:#.*)?$`, "mu");
  const block = text
    .split(/^(?=\[)/mu)
    .find((s) => re.test(s.split("\n", 1)[0] ?? ""));
  if (block === undefined) {
    return null;
  }
  const val = TOML_LIC_RE.exec(block)?.groups?.val;
  return val ?? (TOML_WS_RE.test(block) ? "@workspace" : null);
};

/** @param {string} doc @returns {{ map: Map<string, string>; errors: string[] }} */
const parseLicenseMatrix = (doc) => {
  const body = MATRIX_RE.exec(doc)?.groups?.body;
  /** @type {Map<string, string>} */
  const map = new Map();
  if (body === undefined) {
    return { map, errors: ["LICENSING.md missing SPDX matrix table."] };
  }
  /** @type {string[]} */
  const errors = [];
  for (const raw of body.split(/\r?\n/u).map((l) => l.trim())) {
    if (!raw.startsWith("|")) {
      continue;
    }
    const [, a = "", b = ""] = raw
      .split("|")
      .map((s) => s.trim().replaceAll(/^`|`$/gu, ""));
    if (a === "" || a.includes("..") || !SPDX_RE.test(b)) {
      errors.push(`Invalid LICENSING.md row: ${raw}`);
    } else {
      map.set(a, b);
    }
  }
  const empty = map.size === 0 && errors.length === 0;
  return {
    map,
    errors: empty ? ["LICENSING.md matrix table is empty."] : errors,
  };
};

/** @param {Map<string, string>} map @param {string} dir @returns {string | undefined} */
const expectedFor = (map, dir) =>
  map.get(dir) ?? map.get(`${dir.split("/")[0] ?? ""}/*`);

/** @param {string} root @param {Map<string, string>} map @returns {string[]} */
const checkJsLicenses = (root, map) => {
  /** @type {string[]} */
  const errors = [];
  /** @type {Array<{ file: string; name: string; lic: string; deps: string[] }>} */
  const pkgs = [];
  for (const file of glob(root, JS_PATS)) {
    const dir = path.posix.dirname(file);
    const data = readJson(path.join(root, file));
    if (data === null) {
      errors.push(`Invalid JSON in ${file}.`);
      continue;
    }
    const exp = expectedFor(map, dir);
    const lic = typeof data.license === "string" ? data.license : "";
    if (exp === undefined) {
      errors.push(`Unmapped package: ${dir}`);
    } else if (lic !== exp) {
      errors.push(`${file} license "${lic || "(missing)"}" != "${exp}".`);
    }
    const deps = DEP_KEYS.flatMap((k) =>
      isRec(data[k]) ? Object.keys(data[k]) : []
    );
    const name = typeof data.name === "string" ? data.name : dir;
    pkgs.push({ file, name, lic: lic === "" ? (exp ?? "") : lic, deps });
  }
  const byName = new Map(pkgs.map((p) => [p.name, p.lic]));
  for (const p of pkgs.filter((x) => x.lic === "Apache-2.0")) {
    for (const d of p.deps.filter((x) => byName.get(x) === "AGPL-3.0-only")) {
      errors.push(`Apache-2.0 ${p.name} (${p.file}) -> AGPL-3.0-only ${d}`);
    }
  }
  return errors;
};

/**
 * Validate layered SPDX license texts (`LICENSING.md`, `LICENSE-APACHE`, `LICENSE-AGPL-3.0`),
 * package/crate SPDX declarations, and zero Apache-2.0 -> AGPL-3.0-only contagion.
 * @param {string} [root] Repository root directory.
 * @returns {string[]} License governance errors.
 */
export const checkLicenses = (root = ROOT) => {
  const files = ["LICENSING.md", "LICENSE-APACHE", "LICENSE-AGPL-3.0"];
  const docs = files.map((f) => read(path.join(root, f)));
  const errs = files.flatMap((f, i) =>
    (docs[i]?.trim() ?? "") === "" ? [`Missing or empty ${f}.`] : []
  );
  const doc = docs[0] ?? "";
  if (doc.trim() === "") {
    return errs;
  }
  const { map, errors } = parseLicenseMatrix(doc);
  if (map.size === 0) {
    return [...errs, ...errors];
  }
  const cargo = read(path.join(root, "Cargo.toml"));
  const ws = cargo === null ? null : tomlLic(cargo, "workspace.package");
  const wsLic = ws === "@workspace" ? null : ws;
  const rs = glob(root, RS_PATS).flatMap((file) => {
    const dir = path.posix.dirname(file);
    const exp = expectedFor(map, dir);
    if (exp === undefined) {
      return [`Unmapped crate: ${dir}`];
    }
    const raw = tomlLic(read(path.join(root, file)) ?? "", "package");
    const lic = raw === "@workspace" ? wsLic : raw;
    return lic === exp
      ? []
      : [`${file} license "${lic ?? "(missing)"}" != "${exp}".`];
  });
  return [...errs, ...errors, ...checkJsLicenses(root, map), ...rs];
};

/**
 * Verify every local relative markdown link in `specs/LEDGER.md` resolves to an existing file.
 * @param {string} content Markdown text of `specs/LEDGER.md`.
 * @param {string} [root] Repository root directory.
 * @returns {string[]} Broken link diagnostics.
 */
export const checkLedgerLinks = (content, root = ROOT) =>
  [...content.matchAll(LINK_RE)].flatMap((m) => {
    const target = m.groups?.target?.replaceAll(/^<|>$/gu, "");
    if (target === undefined || target === "" || EXTERNAL_RE.test(target)) {
      return [];
    }
    const file = target.split(/[#?]/u)[0] ?? "";
    const ok = file === "" || fs.existsSync(path.resolve(root, "specs", file));
    return ok ? [] : [`Broken local link: ${target}`];
  });

/**
 * Check whether any string value inside a parsed YAML subtree references signing/notarization secrets.
 * @param {unknown} node Parsed YAML value (object, array, or scalar).
 * @returns {boolean} True when any string references a protected signing secret.
 */
const containsSigningSecret = (node) => {
  if (typeof node === "string") {
    return SIGNING_SECRET_RE.test(node);
  }
  if (Array.isArray(node)) {
    return node.some((item) => containsSigningSecret(item));
  }
  if (isRec(node)) {
    return Object.values(node).some((val) => containsSigningSecret(val));
  }
  return false;
};

/**
 * Extract the GitHub Actions deployment environment name from a job's `environment` field.
 * @param {unknown} envField Job `environment` YAML value.
 * @returns {string} Environment name or empty string.
 */
const getJobEnvironmentName = (envField) => {
  if (typeof envField === "string") {
    return envField.trim();
  }
  if (isRec(envField) && typeof envField.name === "string") {
    return envField.name.trim();
  }
  return "";
};

/** @param {string} root @returns {string[]} */
const checkRustToolchain = (root) => {
  const toolchain = read(path.join(root, "rust-toolchain.toml"));
  if (toolchain === null) {
    return ["Missing rust-toolchain.toml."];
  }
  const channel = RUST_CHANNEL_RE.exec(toolchain)?.groups?.val ?? "";
  return PINNED_RUST_RE.test(channel)
    ? []
    : [
        `rust-toolchain.toml channel "${channel || "(missing)"}" must be pinned to X.Y.Z (not floating stable/nightly).`,
      ];
};

/** @param {string} root @returns {string[]} */
const checkCiWorkflow = (root) => {
  const doc = readYamlObj(path.join(root, ".github/workflows/ci.yml"));
  if (doc === null) {
    return ["Missing or invalid YAML in .github/workflows/ci.yml."];
  }
  /** @type {string[]} */
  const errors = [];
  const concurrency = isRec(doc.concurrency) ? doc.concurrency : null;
  const cancel = concurrency?.["cancel-in-progress"];
  const cancelOk =
    cancel === undefined ||
    cancel === false ||
    (typeof cancel === "string" && PR_ONLY_CANCEL_RE.test(cancel.trim()));
  if (!cancelOk) {
    errors.push(
      `ci.yml concurrency.cancel-in-progress (${JSON.stringify(cancel)}) must be false or scoped to pull_request so main pushes are never cancelled.`
    );
  }
  const jobs = isRec(doc.jobs) ? doc.jobs : null;
  const ciGate =
    jobs !== null && isRec(jobs["ci-gate"]) ? jobs["ci-gate"] : null;
  if (ciGate === null) {
    errors.push(
      'ci.yml must define a stable "ci-gate" aggregator job for branch protection.'
    );
  } else if (
    typeof ciGate.if !== "string" ||
    !ALWAYS_EXPR_RE.test(ciGate.if.trim())
  ) {
    errors.push(
      'ci.yml "ci-gate" job must declare job-level "if: always()" so upstream failures are never masked.'
    );
  }
  return errors;
};

/** @param {string} root @returns {string[]} */
const checkReleaseWorkflow = (root) => {
  const doc = readYamlObj(path.join(root, ".github/workflows/release.yml"));
  if (doc === null) {
    return ["Missing or invalid YAML in .github/workflows/release.yml."];
  }
  /** @type {string[]} */
  const errors = [];
  if (containsSigningSecret(doc.env)) {
    errors.push(
      "release.yml must not reference signing secrets in workflow-level env (would leak into PR jobs)."
    );
  }
  const jobs = isRec(doc.jobs) ? doc.jobs : {};
  for (const [name, job] of Object.entries(jobs)) {
    if (!isRec(job) || !containsSigningSecret(job)) {
      continue;
    }
    const isPrJob =
      name.endsWith("-pr") ||
      (typeof job.if === "string" && PR_JOB_IF_RE.test(job.if));
    if (isPrJob) {
      errors.push(
        `release.yml PR job "${name}" must not reference signing or notarization secrets.`
      );
    }
    if (getJobEnvironmentName(job.environment) !== "release") {
      errors.push(
        `release.yml job "${name}" references signing secrets without "environment: release".`
      );
    }
  }
  return errors;
};

/**
 * Enforce core CI/release workflow security and pinned toolchain invariants via parsed YAML.
 * @param {string} [root] Repository root directory.
 * @returns {string[]} Security or toolchain diagnostics.
 */
export const checkWorkflowSecurity = (root = ROOT) => [
  ...checkRustToolchain(root),
  ...checkCiWorkflow(root),
  ...checkReleaseWorkflow(root),
];

/**
 * Determine whether a JS/TS import specifier reaches into a sibling app directory.
 * @param {string} specifier Raw import/require module specifier.
 * @param {string} appName Current app folder name under `apps/`.
 * @param {string} fileRelPath File path relative to `apps/<appName>/`.
 * @param {string[]} otherApps Sibling app folder names.
 * @returns {boolean} True when the specifier crosses into another app.
 */
const isCrossAppSpecifier = (specifier, appName, fileRelPath, otherApps) => {
  const normalizedSpec = specifier.replaceAll("\\", "/");
  if (
    otherApps.some(
      (other) =>
        normalizedSpec === `@maltor/${other}` ||
        normalizedSpec.startsWith(`@maltor/${other}/`) ||
        normalizedSpec.includes(`apps/${other}/`)
    )
  ) {
    return true;
  }
  if (normalizedSpec.startsWith(".")) {
    const resolved = path.posix.normalize(
      path.posix.join(
        "apps",
        appName,
        path.posix.dirname(fileRelPath),
        normalizedSpec
      )
    );
    return otherApps.some(
      (other) =>
        resolved === `apps/${other}` || resolved.startsWith(`apps/${other}/`)
    );
  }
  return false;
};

/**
 * Scan every app's `src/` and `scripts/` directories for forbidden cross-app imports.
 * @param {string} root Repository root directory.
 * @returns {string[]} Cross-app import violations.
 */
const checkCrossAppImports = (root) => {
  /** @type {string[]} */
  const errors = [];
  for (const appName of APP_NAMES) {
    const appDir = path.join(root, "apps", appName);
    if (!fs.existsSync(appDir)) {
      continue;
    }
    const otherApps = APP_NAMES.filter((name) => name !== appName);
    const files = glob(appDir, [
      "src/**/*.{ts,tsx,js,mjs,cjs}",
      "scripts/**/*.{ts,tsx,js,mjs,cjs}",
    ]);
    for (const relPath of files) {
      const content = read(path.join(appDir, relPath));
      if (content === null) {
        continue;
      }
      for (const match of content.matchAll(IMPORT_SPECIFIER_RE)) {
        const spec = match.groups?.spec ?? "";
        if (isCrossAppSpecifier(spec, appName, relPath, otherApps)) {
          errors.push(
            `Cross-app import forbidden in apps/${appName}/${relPath}: "${spec}".`
          );
        }
      }
    }
  }
  return errors;
};

/**
 * Verify parallel Rust crates (`crates/{contract,process,agents}`) do not depend on siblings.
 * @param {string} root Repository root directory.
 * @returns {string[]} Parallel crate boundary violations.
 */
const checkParallelCrateIndependence = (root) => {
  /** @type {string[]} */
  const errors = [];
  for (const crateName of PARALLEL_CRATES) {
    const tomlPath = path.join(root, "crates", crateName, "Cargo.toml");
    const content = read(tomlPath);
    if (content === null) {
      continue;
    }
    const forbidden = new Set(
      PARALLEL_CRATES.filter((n) => n !== crateName).map((n) => `maltor-${n}`)
    );
    let inDepSection = false;
    for (const line of content.split(/\r?\n/u)) {
      const trimmed = line.trim();
      if (trimmed.startsWith("[")) {
        inDepSection = CARGO_DEP_SECTION_RE.test(trimmed);
        continue;
      }
      if (!inDepSection) {
        continue;
      }
      const depName = CARGO_DEP_KEY_RE.exec(line)?.groups?.name;
      if (depName !== undefined && forbidden.has(depName)) {
        errors.push(
          `Parallel crate boundary violated: crates/${crateName}/Cargo.toml must not depend on sibling "${depName}".`
        );
      }
    }
  }
  return errors;
};

/**
 * Verify parallel TS packages (`packages/{contract,ui}`) do not depend on each other.
 * @param {string} root Repository root directory.
 * @returns {string[]} Parallel package boundary violations.
 */
const checkParallelPackageIndependence = (root) => {
  /** @type {string[]} */
  const errors = [];
  for (const pkgName of PARALLEL_PACKAGES) {
    const data = readJson(path.join(root, "packages", pkgName, "package.json"));
    if (data === null) {
      continue;
    }
    const forbidden = new Set(
      PARALLEL_PACKAGES.filter((n) => n !== pkgName).map((n) => `@maltor/${n}`)
    );
    for (const key of ALL_DEP_KEYS) {
      const section = data[key];
      if (!isRec(section)) {
        continue;
      }
      for (const dep of Object.keys(section)) {
        if (forbidden.has(dep)) {
          errors.push(
            `Parallel package boundary violated: packages/${pkgName}/package.json (${key}) must not depend on sibling "${dep}".`
          );
        }
      }
    }
  }
  return errors;
};

/**
 * Enforce repository DAG architecture boundaries (zero cross-app imports and parallel crate/package independence).
 * @param {string} [root] Repository root directory.
 * @returns {string[]} Architecture fitness violations.
 */
export const checkArchitectureFitness = (root = ROOT) => [
  ...checkCrossAppImports(root),
  ...checkParallelCrateIndependence(root),
  ...checkParallelPackageIndependence(root),
];

const REQUIRED_CHECK_TOKENS = [
  "rust:check",
  "contract:check",
  "build",
  "build:design",
  "fmt:check",
  "lint",
  "knip",
  "test:unit",
  "spec:check",
];

/**
 * Guard root `package.json` quality-gate script composition against silent weakening.
 * @param {string} [root] Repository root directory.
 * @returns {string[]} Gate script integrity diagnostics.
 */
export const checkGateScripts = (root = ROOT) => {
  const pkg = readJson(path.join(root, "package.json"));
  if (pkg === null || !isRec(pkg.scripts)) {
    return ["Missing or invalid root package.json scripts block."];
  }
  const { scripts } = pkg;
  /** @type {string[]} */
  const errors = [];

  const checkScript = typeof scripts.check === "string" ? scripts.check : "";
  for (const token of REQUIRED_CHECK_TOKENS) {
    if (!checkScript.includes(token)) {
      errors.push(
        `package.json scripts.check must include "${token}" (anti-tamper quality gate).`
      );
    }
  }

  const knipScript = typeof scripts.knip === "string" ? scripts.knip : "";
  if (!knipScript.includes("--include-subpath-exports")) {
    errors.push(
      'package.json scripts.knip must retain "--include-subpath-exports".'
    );
  }

  const lintScript = typeof scripts.lint === "string" ? scripts.lint : "";
  if (
    !lintScript.includes("--type-aware") ||
    !lintScript.includes("--type-check")
  ) {
    errors.push(
      'package.json scripts.lint must retain "--type-aware" and "--type-check".'
    );
  }

  const rustCheck =
    typeof scripts["rust:check"] === "string" ? scripts["rust:check"] : "";
  if (
    !rustCheck.includes("cargo fmt --all -- --check") ||
    !rustCheck.includes(
      "cargo clippy --workspace --all-targets -- -D warnings"
    ) ||
    !rustCheck.includes("cargo test --workspace")
  ) {
    errors.push(
      'package.json scripts["rust:check"] must retain fmt --check, clippy -D warnings, and cargo test --workspace.'
    );
  }

  return errors;
};

const FORBIDDEN_ROOT_SCRATCH_DOCS = [
  "PLAN.md",
  "SUMMARY.md",
  "FIX_NOTES.md",
  "TODO_AGENT.md",
];
const MAX_ROOT_AGENTS_BYTES = 4608;
const MAX_PACKAGE_AGENTS_BYTES = 1536;

/**
 * Guard repository root against stray agent scratch docs and `AGENTS.md` size bloat.
 * @param {string} [root] Repository root directory.
 * @returns {string[]} Repository hygiene violations.
 */
export const checkRepoHygiene = (root = ROOT) => {
  /** @type {string[]} */
  const errors = [];
  for (const name of FORBIDDEN_ROOT_SCRATCH_DOCS) {
    if (fs.existsSync(path.join(root, name))) {
      errors.push(
        `Forbidden root scratch document detected: ${name} (keep plans in specs/ or ADRs in docs/adrs/).`
      );
    }
  }
  const rootAgents = path.join(root, "AGENTS.md");
  if (fs.existsSync(rootAgents)) {
    const { size } = fs.statSync(rootAgents);
    if (size > MAX_ROOT_AGENTS_BYTES) {
      errors.push(
        `Root AGENTS.md (${size} B) exceeds ${MAX_ROOT_AGENTS_BYTES} B budget.`
      );
    }
  }
  for (const rel of glob(root, [
    "crates/*/AGENTS.md",
    "packages/*/AGENTS.md",
    "apps/*/AGENTS.md",
  ])) {
    const { size } = fs.statSync(path.join(root, rel));
    if (size > MAX_PACKAGE_AGENTS_BYTES) {
      errors.push(
        `${rel} (${size} B) exceeds ${MAX_PACKAGE_AGENTS_BYTES} B package budget.`
      );
    }
  }
  return errors;
};

/**
 * Run all high-signal repository governance checks.
 * @param {string} [root] Repository root directory.
 * @returns {string[]} Aggregated list of violations (empty when passing).
 */
export const runVerifySpec = (root = ROOT) => {
  const ledger = read(path.join(root, "specs/LEDGER.md"));
  return [
    ...(ledger === null
      ? ["Missing specs/LEDGER.md."]
      : checkLedgerLinks(ledger, root)),
    ...checkLicenses(root),
    ...checkWorkflowSecurity(root),
    ...checkArchitectureFitness(root),
    ...checkGateScripts(root),
    ...checkRepoHygiene(root),
  ];
};

if (
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === path.resolve(import.meta.filename)
) {
  const errors = runVerifySpec();
  if (errors.length > 0) {
    process.stderr.write(
      `spec:check failed:\n${errors.map((e) => `  - ${e}`).join("\n")}\n`
    );
    process.exit(1);
  }
  process.stdout.write("spec:check passed\n");
}
