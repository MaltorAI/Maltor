import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const GATES =
  "rust:check contract:check build build:design fmt:check lint knip test:unit spec:check";
const DEP_KEYS = ["dependencies", "optionalDependencies", "peerDependencies"];
const JS_PATS = ["packages/*/package.json", "apps/*/package.json"];
const RS_PATS = ["crates/*/Cargo.toml", "apps/*/Cargo.toml"];
const LINK = /\[[^\]]*\]\((?<target>[^)\s]+)(?:\s+"[^"]*")?\)/gu;
const EXTERNAL = /^(?:[a-z][a-z0-9+.-]*:|\/\/|#|\/)/iu;
const SPDX_RE = /^[A-Za-z0-9][A-Za-z0-9.+-]*$/u;
const MATRIX_RE =
  /^\|\s*Path\s*\|\s*SPDX identifier\s*\|[^\n]*\r?\n\|\s*:?-+:?\s*\|[^\n]*\r?\n(?<body>(?:\|[^\n]*\r?\n?)*)/imu;
const TOML_LIC_RE = /^\s*license\s*=\s*"(?<val>[^"]+)"\s*(?:#.*)?$/mu;
const TOML_WS_RE =
  /^\s*(?:license\.workspace\s*=\s*true|license\s*=\s*\{\s*workspace\s*=\s*true\s*\})\s*(?:#.*)?$/mu;
const RUST_CHANNEL_RE = /^\s*channel\s*=\s*"(?<val>[^"]+)"/mu;
const PINNED_RUST_RE = /^\d+\.\d+\.\d+$/u;
const JOB_HEADER_RE = /^ {2}(?<name>[A-Za-z0-9_-]+):\s*(?:#.*)?$/u;
const SIGNING_SECRET_RE =
  /secrets\.(?:APPLE_[A-Z0-9_]+|WINDOWS_CERTIFICATE(?:_PASSWORD)?|CSC_[A-Z0-9_]+|WIN_CSC_[A-Z0-9_]+)/u;
const CANCEL_IN_PROGRESS_RE =
  /^\s*cancel-in-progress:\s*(?<val>[^#\n]+?)\s*(?:#.*)?$/mu;
const PR_ONLY_CANCEL_RE =
  /^\$\{\{\s*github\.event_name\s*==\s*['"]pull_request['"]\s*\}\}$/u;
const WRANGLER_INVOCATION_RE = /\bwrangler(?:@(?<ver>[^\s"'`]+))?/gu;
const EXACT_SEMVER_RE = /^\d+\.\d+\.\d+$/u;
const RUST_CACHE_STEP_RE = /Swatinem\/rust-cache@/u;
const CACHE_KEY_RE =
  /^\s*(?:shared-key|prefix-key):\s*["']?(?<key>[^"'\n#]+?)["']?\s*(?:#.*)?$/mu;
const CACHE_TARGETS_FALSE_RE =
  /^\s*cache-targets:\s*["']?false["']?\s*(?:#.*)?$/mu;
const APP_NAMES = ["web", "desktop", "design-system", "mobile"];
const PARALLEL_CRATES = ["contract", "process", "agents"];
const PARALLEL_PACKAGES = ["contract", "ui"];
const ALL_DEP_KEYS = [
  "dependencies",
  "devDependencies",
  "optionalDependencies",
  "peerDependencies",
];
const ANTI_BUCKET_FILES = new Set([
  "utils.ts",
  "utils.tsx",
  "helpers.ts",
  "helpers.tsx",
  "misc.ts",
  "common.ts",
]);
const IMPORT_SPECIFIER_RE =
  /(?:\bfrom\s+|\bimport\s*\(\s*|\bimport\s+|\brequire\s*\(\s*)["'`](?<spec>[^"'`]+)["'`]/gu;
const LEDGER_SPEC_TARGET_RE =
  /^\.\/(?:HARDEN|SIMPLIFY|HARNESS|FEAT|BUG|WAVE)-\w+.*\.md$/u;
const ACCEPTANCE_HEADING_RE = /^##\s+Acceptance Criteria\b/mu;
const EVIDENCE_HEADING_RE = /^##\s+Verification Evidence\b/mu;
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
/** @param {string} cwd @param {string[]} p @returns {string[]} */
const glob = (cwd, p) =>
  fs
    .globSync(p, { cwd })
    .toSorted()
    .map((f) => f.replaceAll("\\", "/"));
/** @param {string} text @param {string} sec @returns {string | null} */
const tomlLic = (text, sec) => {
  const head = sec.replaceAll(".", "\\.");
  const re = new RegExp(`^\\[${head}\\]\\s*(?:#.*)?$`, "mu");
  const b = text
    .split(/^(?=\[)/mu)
    .find((s) => re.test(s.split("\n", 1)[0] ?? ""));
  if (b === undefined) {
    return null;
  }
  const val = TOML_LIC_RE.exec(b)?.groups?.val;
  return val ?? (TOML_WS_RE.test(b) ? "@workspace" : null);
};
/** @param {string} doc @returns {{ map: Map<string, string>; errors: string[] }} */
const parseMatrix = (doc) => {
  const body = MATRIX_RE.exec(doc)?.groups?.body;
  /** @type {Map<string, string>} */
  const map = new Map();
  if (body === undefined) {
    return { map, errors: ["LICENSE missing SPDX matrix table."] };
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
      errors.push(`Invalid LICENSE row: ${raw}`);
    } else {
      map.set(a, b);
    }
  }
  const empty = map.size === 0 && errors.length === 0;
  return { map, errors: empty ? ["LICENSE matrix table is empty."] : errors };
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
/** @param {string} [root] @returns {string[]} */
export const checkLicenses = (root = ROOT) => {
  const files = ["LICENSE", "LICENSE-APACHE", "LICENSE-AGPL-3.0"];
  const docs = files.map((f) => read(path.join(root, f)));
  const errs = files.flatMap((f, i) =>
    (docs[i]?.trim() ?? "") === "" ? [`Missing or empty ${f}.`] : []
  );
  const doc = docs[0] ?? "";
  if (doc.trim() === "") {
    return errs;
  }
  const { map, errors } = parseMatrix(doc);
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
/** @param {unknown} json @returns {string[]} */
export const checkGateScripts = (json) => {
  const s = isRec(json) && isRec(json.scripts) ? json.scripts : {};
  const check = typeof s.check === "string" ? s.check : "";
  /** @type {Set<string>} */
  const gates = new Set();
  for (const seg of check.split("&&")) {
    const [cmd, ...rest] = seg.trim().split(/\s+/u).filter(Boolean);
    const par =
      cmd === "run-p" || (cmd === "npm-run-all" && rest.includes("--parallel"));
    if (cmd === "pnpm" && rest.length === 1 && rest[0] !== undefined) {
      gates.add(rest[0]);
    } else if (par) {
      for (const t of rest.filter((x) => !x.startsWith("-"))) {
        gates.add(t);
      }
    }
  }
  return GATES.split(" ").flatMap((n) => {
    const ok = typeof s[n] === "string" && s[n].trim() !== "";
    return [
      ...(ok ? [] : [`Missing gate script "${n}".`]),
      ...(gates.has(n) ? [] : [`skips "pnpm ${n}".`]),
    ];
  });
};
/** @param {string} src @returns {string[]} */
export const checkPackageBoundaries = (src) => [
  ...(src.includes('"no-restricted-imports"')
    ? []
    : ["oxlint.config.ts missing no-restricted-imports."]),
  ...["contract", "ui"]
    .filter((p) => !src.includes(`name: "@maltor/${p}"`))
    .map((p) => `Missing package boundary for @maltor/${p}.`),
];
/** @param {string} content @param {string} [root] @returns {string[]} */
export const checkLedgerLinks = (content, root = ROOT) =>
  [...content.matchAll(LINK)].flatMap((m) => {
    const target = m.groups?.target?.replaceAll(/^<|>$/gu, "");
    if (target === undefined || target === "" || EXTERNAL.test(target)) {
      return [];
    }
    const file = target.split(/[#?]/u)[0] ?? "";
    const ok = file === "" || fs.existsSync(path.resolve(root, "specs", file));
    return ok ? [] : [`Broken local link: ${target}`];
  });
/**
 * Split a GitHub Actions workflow YAML `jobs:` block into `[jobName, blockText]` pairs.
 * @param {string} yml Raw workflow YAML text.
 * @returns {Array<[string, string]>} Top-level job name and body slices.
 */
const parseWorkflowJobs = (yml) => {
  const lines = yml.split(/\r?\n/u);
  const start = lines.findIndex((l) => /^jobs:\s*(?:#.*)?$/u.test(l));
  if (start === -1) {
    return [];
  }
  /** @type {Array<[string, string[]]>} */
  const jobs = [];
  for (let i = start + 1; i < lines.length; i += 1) {
    const line = lines[i] ?? "";
    if (/^\S/u.test(line) && !line.startsWith("#")) {
      break;
    }
    const match = JOB_HEADER_RE.exec(line);
    if (match?.groups?.name !== undefined) {
      jobs.push([match.groups.name, [line]]);
    } else if (jobs.length > 0) {
      jobs.at(-1)?.[1].push(line);
    }
  }
  return jobs.map(([name, body]) => [name, body.join("\n")]);
};

/**
 * Extract `Swatinem/rust-cache` step blocks from a job body.
 * @param {string} body Workflow job YAML text.
 * @returns {string[]} Matching rust-cache step snippets.
 */
const extractRustCacheSteps = (body) =>
  body
    .split(/^\s*-\s+/mu)
    .slice(1)
    .filter((step) => RUST_CACHE_STEP_RE.test(step));

const JOB_LEVEL_IF_ALWAYS_RE =
  /^ {4}if:\s*(?:\$\{\{\s*)?always\(\)(?:\s*\}\})?\s*(?:#.*)?$/mu;

/**
 * Verify that `ci.yml` defines a stable `ci-gate` aggregator job with job-level `if: always()`.
 * @param {Array<[string, string]>} jobs Parsed workflow `[name, body]` entries.
 * @returns {string[]} Governance errors, if any.
 */
const checkCiGateJob = (jobs) => {
  const ciGate = jobs.find(([name]) => name === "ci-gate");
  if (ciGate === undefined) {
    return [
      'ci.yml must define a stable "ci-gate" aggregator job for branch protection.',
    ];
  }
  const jobHeader = ciGate[1].split(/^ {4}steps:\s*(?:#.*)?$/mu)[0] ?? "";
  if (!JOB_LEVEL_IF_ALWAYS_RE.test(jobHeader)) {
    return [
      'ci.yml "ci-gate" job must declare job-level "if: always()" so upstream failures are never masked.',
    ];
  }
  return [];
};

/** @param {string} root @returns {string[]} */
const checkCiWorkflow = (root) => {
  const ci = read(path.join(root, ".github/workflows/ci.yml"));
  if (ci === null) {
    return ["Missing .github/workflows/ci.yml."];
  }
  /** @type {string[]} */
  const errors = [];
  const cancelVal = CANCEL_IN_PROGRESS_RE.exec(ci)?.groups?.val?.trim() ?? "";
  if (
    cancelVal !== "" &&
    cancelVal !== "false" &&
    !PR_ONLY_CANCEL_RE.test(cancelVal)
  ) {
    errors.push(
      `ci.yml cancel-in-progress ("${cancelVal}") must be false or scoped strictly to github.event_name == 'pull_request' so main pushes are never cancelled.`
    );
  }
  const jobs = parseWorkflowJobs(ci);
  if (jobs.length === 0) {
    errors.push("ci.yml declares no jobs.");
  }
  /** @type {Map<string, string>} */
  const seenKeys = new Map();
  for (const [name, body] of jobs) {
    if (!/^\s+timeout-minutes:\s*\d+/mu.test(body)) {
      errors.push(`ci.yml job "${name}" is missing timeout-minutes.`);
    }
    for (const step of extractRustCacheSteps(body)) {
      const key = CACHE_KEY_RE.exec(step)?.groups?.key?.trim();
      if (key === undefined || key === "") {
        errors.push(`ci.yml job "${name}" rust-cache step missing shared-key.`);
      } else if (seenKeys.has(key)) {
        errors.push(
          `ci.yml duplicate rust-cache key "${key}" in jobs "${seenKeys.get(key)}" and "${name}".`
        );
      } else {
        seenKeys.set(key, name);
      }
    }
  }
  if (!ci.includes("MALTOR_VERIFY_EMBED_WEB")) {
    errors.push(
      "ci.yml must verify maltord embed-web with MALTOR_VERIFY_EMBED_WEB enabled."
    );
  }
  errors.push(...checkCiGateJob(jobs));
  return errors;
};

/**
 * Verify a Cloudflare delivery step in `publish` requires explicit opt-in skip and fails closed on missing credentials.
 * @param {string[]} steps Step bodies inside `publish`.
 * @param {string} skipVar Opt-in repository variable name (`RELEASE_SKIP_R2` or `RELEASE_SKIP_PAGES`).
 * @param {string} label Human-readable delivery target label.
 * @returns {string[]} Validation errors.
 */
const checkCloudflareDeliveryStep = (steps, skipVar, label) => {
  const step = steps.find((s) => s.includes(skipVar));
  if (step === undefined) {
    return [
      `release.yml job "publish" must require explicit ${skipVar} opt-in before skipping ${label} delivery.`,
    ];
  }
  const hasSkipOptIn = new RegExp(
    `\\$\\{${skipVar}[^}]*\\}"?\\s*=\\s*"true"`,
    "u"
  ).test(step);
  const missingBlock = /if\s+\[\s+-z\s+[\s\S]*?\bfi\b/u.exec(step)?.[0] ?? "";
  const failsClosedOnMissing =
    /\bexit\s+1\b/u.test(missingBlock) && !/\bexit\s+0\b/u.test(missingBlock);
  if (!hasSkipOptIn || !failsClosedOnMissing) {
    return [
      `release.yml ${label} step must require ${skipVar}=true to skip and fail closed (exit 1) on missing credentials.`,
    ];
  }
  return [];
};

/**
 * Verify publish-job-specific release security and provenance invariants.
 * @param {string} body Publish job YAML body.
 * @param {boolean} hasReleaseEnv Whether the job declares `environment: release`.
 * @returns {string[]} Validation errors.
 */
const checkPublishJob = (body, hasReleaseEnv) => {
  /** @type {string[]} */
  const errors = [];
  if (!hasReleaseEnv) {
    errors.push(
      'release.yml job "publish" must declare "environment: release".'
    );
  }
  if (!/^\s+persist-credentials:\s*false\b/mu.test(body)) {
    errors.push(
      'release.yml job "publish" checkout must set persist-credentials: false.'
    );
  }
  if (!body.includes("actions/attest-build-provenance@")) {
    errors.push(
      'release.yml job "publish" must attest artifacts with actions/attest-build-provenance@<sha>.'
    );
  }
  for (const match of body.matchAll(WRANGLER_INVOCATION_RE)) {
    const ver = match.groups?.ver ?? "";
    if (!EXACT_SEMVER_RE.test(ver)) {
      errors.push(
        `release.yml job "publish" must pin an exact wrangler@X.Y.Z version (found "${match[0]}").`
      );
    }
  }
  const steps = body.split(/^\s*-\s+/mu).slice(1);
  errors.push(
    ...checkCloudflareDeliveryStep(steps, "RELEASE_SKIP_R2", "Cloudflare R2"),
    ...checkCloudflareDeliveryStep(
      steps,
      "RELEASE_SKIP_PAGES",
      "Cloudflare Pages"
    )
  );
  return errors;
};

/** @param {string} root @returns {string[]} */
const checkReleaseWorkflow = (root) => {
  const rel = read(path.join(root, ".github/workflows/release.yml"));
  if (rel === null) {
    return ["Missing .github/workflows/release.yml."];
  }
  /** @type {string[]} */
  const errors = [];
  const workflowHeader = rel.split(/^jobs:\s*(?:#.*)?$/mu, 1)[0] ?? "";
  if (SIGNING_SECRET_RE.test(workflowHeader)) {
    errors.push(
      "release.yml must not reference signing secrets in workflow-level env (keep them strictly inside environment: release jobs)."
    );
  }
  const jobs = parseWorkflowJobs(rel);
  if (jobs.length === 0) {
    errors.push("release.yml declares no jobs.");
  }
  if (!rel.includes("--expect-daemons")) {
    errors.push(
      "release.yml must pass --expect-daemons to scripts/release.mjs."
    );
  }
  if (!rel.includes("--pub-date")) {
    errors.push(
      "release.yml must pass deterministic --pub-date to scripts/release.mjs."
    );
  }
  for (const [name, body] of jobs) {
    if (!/^\s+timeout-minutes:\s*\d+/mu.test(body)) {
      errors.push(`release.yml job "${name}" is missing timeout-minutes.`);
    }
    const hasReleaseEnv = /^\s+environment:\s*release\b/mu.test(body);
    if (SIGNING_SECRET_RE.test(body) && !hasReleaseEnv) {
      errors.push(
        `release.yml job "${name}" references signing secrets without "environment: release".`
      );
    }
    if (
      SIGNING_SECRET_RE.test(body) &&
      !/pull_request/u.test(body) &&
      name !== "publish"
    ) {
      errors.push(
        `release.yml signed job "${name}" must explicitly exclude pull_request events.`
      );
    }
    for (const step of extractRustCacheSteps(body)) {
      if (!CACHE_TARGETS_FALSE_RE.test(step)) {
        errors.push(
          `release.yml job "${name}" rust-cache must set cache-targets: false to protect the 10 GB repo cache budget.`
        );
      }
    }
    if (name === "publish") {
      errors.push(...checkPublishJob(body, hasReleaseEnv));
    }
  }
  return errors;
};

/** @param {string} [root] @returns {string[]} */
export const checkWorkflowSecurity = (root = ROOT) => {
  /** @type {string[]} */
  const errors = [];
  const toolchain = read(path.join(root, "rust-toolchain.toml"));
  if (toolchain === null) {
    errors.push("Missing rust-toolchain.toml.");
  } else {
    const channel = RUST_CHANNEL_RE.exec(toolchain)?.groups?.val ?? "";
    if (!PINNED_RUST_RE.test(channel)) {
      errors.push(
        `rust-toolchain.toml channel "${channel || "(missing)"}" must be a pinned X.Y.Z version.`
      );
    }
  }
  return [...errors, ...checkCiWorkflow(root), ...checkReleaseWorkflow(root)];
};

/**
 * Test whether an import specifier from `apps/<appName>/<relFile>` targets another workspace app.
 * @param {string} appName Owning app directory name.
 * @param {string} relFile Path relative to `apps/<appName>/`.
 * @param {string} rawSpec Raw import/require specifier.
 * @returns {boolean} True when the specifier crosses into a sibling app.
 */
const isCrossAppSpecifier = (appName, relFile, rawSpec) => {
  const spec = rawSpec.replaceAll("\\", "/");
  const resolved = spec.startsWith(".")
    ? path.posix.normalize(
        path.posix.join("apps", appName, path.posix.dirname(relFile), spec)
      )
    : "";
  for (const other of APP_NAMES) {
    if (other === appName) {
      continue;
    }
    if (
      spec === `@maltor/${other}` ||
      spec.startsWith(`@maltor/${other}/`) ||
      spec.includes(`apps/${other}/`) ||
      resolved === `apps/${other}` ||
      resolved.startsWith(`apps/${other}/`)
    ) {
      return true;
    }
  }
  return false;
};

/**
 * Verify no app under `apps/*\/{src,scripts}` imports another app via package name, path, or relative traversal.
 * @param {string} root Repository root directory.
 * @returns {string[]} Cross-app import violation messages.
 */
const checkCrossAppImports = (root) => {
  /** @type {string[]} */
  const errors = [];
  for (const appName of APP_NAMES) {
    const appDir = path.join(root, "apps", appName);
    if (!fs.existsSync(appDir)) {
      continue;
    }
    const files = glob(appDir, [
      "src/**/*.{ts,tsx,js,mjs,cjs}",
      "scripts/**/*.{ts,tsx,js,mjs,cjs}",
    ]);
    for (const relFile of files) {
      const content = read(path.join(appDir, relFile)) ?? "";
      for (const match of content.matchAll(IMPORT_SPECIFIER_RE)) {
        const spec = match.groups?.spec ?? "";
        if (isCrossAppSpecifier(appName, relFile, spec)) {
          errors.push(
            `Cross-app import forbidden: apps/${appName}/${relFile} -> "${spec}"`
          );
        }
      }
    }
  }
  return errors;
};

/**
 * Verify parallel `crates/{contract,process,agents}` and `packages/{contract,ui}` have zero sibling dependencies.
 * @param {string} root Repository root directory.
 * @returns {string[]} Parallel independence violation messages.
 */
const checkParallelIndependence = (root) => {
  /** @type {string[]} */
  const errors = [];
  for (const crate of PARALLEL_CRATES) {
    const relFile = `crates/${crate}/Cargo.toml`;
    const text = read(path.join(root, relFile));
    if (text === null) {
      continue;
    }
    const selfName = `maltor-${crate}`;
    for (const section of text.split(/^(?=\[)/mu)) {
      const header = section.split("\n", 1)[0] ?? "";
      if (!CARGO_DEP_SECTION_RE.test(header)) {
        continue;
      }
      for (const line of section.split(/\r?\n/u).slice(1)) {
        const dep = CARGO_DEP_KEY_RE.exec(line)?.groups?.name;
        if (dep !== undefined && dep !== selfName) {
          errors.push(
            `Parallel crate independence violated: ${relFile} depends on sibling "${dep}".`
          );
        }
      }
    }
  }
  for (const pkg of PARALLEL_PACKAGES) {
    const relFile = `packages/${pkg}/package.json`;
    const data = readJson(path.join(root, relFile));
    if (data === null) {
      continue;
    }
    const selfName = `@maltor/${pkg}`;
    const siblingSet = new Set(
      PARALLEL_PACKAGES.map((p) => `@maltor/${p}`).filter((n) => n !== selfName)
    );
    for (const key of ALL_DEP_KEYS) {
      const table = data[key];
      if (!isRec(table)) {
        continue;
      }
      for (const dep of Object.keys(table)) {
        if (siblingSet.has(dep)) {
          errors.push(
            `Parallel package independence violated: ${relFile} (${key}) depends on sibling "${dep}".`
          );
        }
      }
    }
  }
  return errors;
};

/**
 * Reject generic bucket filenames (`utils.ts`, `helpers.ts`, `misc.ts`, `common.ts`) inside `packages/*\/src` and `apps/*\/src`.
 * @param {string} root Repository root directory.
 * @returns {string[]} Anti-bucket naming violation messages.
 */
const checkAntiBucketFiles = (root) => {
  const files = glob(root, [
    "packages/*/src/**/*.{ts,tsx}",
    "apps/*/src/**/*.{ts,tsx}",
  ]);
  return files
    .filter((file) => ANTI_BUCKET_FILES.has(path.posix.basename(file)))
    .map(
      (file) =>
        `Forbidden bucket filename (${path.posix.basename(file)}): ${file}. Use a semantic module name.`
    );
};

/**
 * Extract markdown text inside the `## 2. Active` and `## 3. Verified` sections of `specs/LEDGER.md`.
 * @param {string} ledger Raw `specs/LEDGER.md` contents.
 * @returns {string[]} Section body strings for Active and Verified tables.
 */
const extractTrackedLedgerSections = (ledger) => {
  const sections = ledger.split(/^(?=##\s+)/mu);
  return sections.filter((section) => {
    const heading = section.split(/\r?\n/u, 1)[0] ?? "";
    return /^##\s+(?:2\.\s*)?Active\b|^##\s+(?:3\.\s*)?Verified\b/iu.test(
      heading
    );
  });
};

/**
 * Return the trimmed body under a level-2 markdown heading, or `null` if the heading is absent.
 * @param {string} content Raw markdown document text.
 * @param {RegExp} headingRe Pattern matching the target `## ` heading line.
 * @returns {string | null} Section body text without its heading line, or `null`.
 */
const extractMarkdownSectionBody = (content, headingRe) => {
  const section = content
    .split(/^(?=##\s+)/mu)
    .find((chunk) => headingRe.test(chunk.split(/\r?\n/u, 1)[0] ?? ""));
  if (section === undefined) {
    return null;
  }
  return section.split(/\r?\n/u).slice(1).join("\n").trim();
};

/**
 * Verify every tracked spec linked from `Active` or `Verified` rows in `specs/LEDGER.md` contains non-empty Acceptance Criteria and Verification Evidence sections.
 * @param {string} root Repository root directory.
 * @returns {string[]} Spec completeness violation messages.
 */
const checkLedgerSpecCompleteness = (root) => {
  const ledger = read(path.join(root, "specs", "LEDGER.md"));
  if (ledger === null) {
    return [];
  }
  /** @type {Set<string>} */
  const targets = new Set();
  for (const section of extractTrackedLedgerSections(ledger)) {
    for (const match of section.matchAll(LINK)) {
      const raw = match.groups?.target?.replaceAll(/^<|>$/gu, "") ?? "";
      const file = raw.split(/[#?]/u)[0] ?? "";
      if (LEDGER_SPEC_TARGET_RE.test(file)) {
        targets.add(file);
      }
    }
  }
  /** @type {string[]} */
  const errors = [];
  for (const relTarget of [...targets].toSorted()) {
    const absTarget = path.resolve(root, "specs", relTarget);
    const displayTarget = relTarget.replace(/^\.\//u, "");
    const content = read(absTarget);
    if (content === null || content.trim() === "") {
      errors.push(
        `Tracked ledger spec missing or empty: specs/${displayTarget}`
      );
      continue;
    }
    const acBody = extractMarkdownSectionBody(content, ACCEPTANCE_HEADING_RE);
    if (acBody === null || acBody === "") {
      errors.push(
        `Tracked ledger spec missing or empty "## Acceptance Criteria": specs/${displayTarget}`
      );
    }
    const evidenceBody = extractMarkdownSectionBody(
      content,
      EVIDENCE_HEADING_RE
    );
    if (evidenceBody === null || evidenceBody === "") {
      errors.push(
        `Tracked ledger spec missing or empty "## Verification Evidence": specs/${displayTarget}`
      );
    }
  }
  return errors;
};

/**
 * Run architectural fitness checks: zero cross-app imports, parallel crate/package independence,
 * anti-bucket filenames in `src/`, and ledger spec heading completeness.
 * @param {string} [root] Repository root directory.
 * @returns {string[]} Architectural fitness violation messages.
 */
export const checkArchitectureFitness = (root = ROOT) => [
  ...checkCrossAppImports(root),
  ...checkParallelIndependence(root),
  ...checkAntiBucketFiles(root),
  ...checkLedgerSpecCompleteness(root),
];

/** @param {string} [root] @returns {{ ok: boolean; errors: string[] }} */
export const runVerifySpec = (root = ROOT) => {
  const p = path.join(root, "package.json");
  const pkg = readJson(p);
  const ox = read(path.join(root, "oxlint.config.ts"));
  const ld = read(path.join(root, "specs", "LEDGER.md"));
  const e1 =
    pkg === null ? [`Failed to read or parse ${p}.`] : checkGateScripts(pkg);
  const e2 =
    ox === null ? ["Missing oxlint.config.ts."] : checkPackageBoundaries(ox);
  const e3 =
    ld === null ? ["Missing specs/LEDGER.md."] : checkLedgerLinks(ld, root);
  const errors = [
    ...e1,
    ...e2,
    ...e3,
    ...checkLicenses(root),
    ...checkWorkflowSecurity(root),
    ...checkArchitectureFitness(root),
  ];
  return { ok: errors.length === 0, errors };
};
if (import.meta.main) {
  const { ok, errors } = runVerifySpec();
  const out = ok ? "spec:check passed\n" : `${errors.join("\n")}\n`;
  process[ok ? "stdout" : "stderr"].write(out);
  process.exitCode = ok ? 0 : 1;
}
