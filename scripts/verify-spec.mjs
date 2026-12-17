import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");

const PROTECTED_FILES = new Set([
  "oxlint.config.ts",
  "oxfmt.config.ts",
  "tsconfig.json",
  "tsconfig.base.json",
  "lefthook.yml",
  ".github/workflows/ci.yml",
  "scripts/verify-spec.mjs",
]);

const PROTECTED_PACKAGE_SCRIPTS = [
  "check",
  "lint",
  "fmt:check",
  "db:check",
  "css:check",
  "knip",
  "test",
  "test:unit",
  "spec:check",
];

const LOCKED_AC_STATUSES = new Set([
  "Spec Ready",
  "In Progress",
  "In Audit",
  "Verified",
]);

const SPEC_FILENAME_PATTERN = /^(?:FEAT|BUG)-[^/]+\.md$/u;
const TEST_FILE_PATTERN = /\.(?:test|spec)\.(?:ts|tsx|js|mjs)$/u;
const TEST_CALL_PATTERN = /\b(?:it|test)(?:\.each)?\s*\(/u;
const EXPECT_CALL_PATTERN = /\bexpect\s*\(/u;

/**
 * @typedef {object} ParsedAc
 * @property {string} id Acceptance criterion identifier (e.g. `AC-1`).
 * @property {boolean} checked Whether the Markdown checkbox is `[x]`.
 * @property {string} text Normalized AC text without the checkbox prefix.
 * @property {string} rawLine Original Markdown line.
 */

/**
 * @typedef {object} ParsedSpec
 * @property {string | undefined} status Spec lifecycle status value.
 * @property {string | undefined} tier Spec complexity tier value.
 * @property {ParsedAc[]} acs Parsed acceptance criteria list.
 * @property {Map<string, string>} evidence Parsed verification evidence entries.
 */

/**
 * @typedef {object} TestDiffWarning
 * @property {string} file Relative path of the modified test file.
 * @property {number} removedTestCalls Count of removed `it`/`test` lines.
 * @property {number} addedTestCalls Count of added `it`/`test` lines.
 * @property {number} removedExpectCalls Count of removed `expect(` lines.
 * @property {number} addedExpectCalls Count of added `expect(` lines.
 * @property {string} message Human-readable warning summary.
 */

/**
 * @typedef {object} VerifySpecOptions
 * @property {string | undefined} [repoRoot] Repository root path override.
 * @property {string | undefined} [id] Spec ID filter (`FEAT-XX` / `BUG-XX`).
 * @property {string | undefined} [baseRef] Git base ref to diff against.
 * @property {boolean | undefined} [requireVerified] Enforce `Verified` status and `[x]` ACs.
 * @property {boolean | undefined} [allowGateEdit] Allow protected gate config changes.
 */

/**
 * @typedef {object} VerifySpecResult
 * @property {boolean} ok True when no errors occurred.
 * @property {string[]} errors Fatal verification error messages.
 * @property {string[]} warnings Non-fatal review warnings.
 * @property {string[]} checkedSpecs Spec paths inspected during the run.
 */

/**
 * @param {string} value Raw Markdown fragment.
 * @returns {string} Trimmed text with HTML comments removed.
 */
const stripHtmlComments = (value) =>
  value.replaceAll(/<!--[\s\S]*?-->/gu, "").trim();

/**
 * @param {string} value Arbitrary literal text.
 * @returns {string} Regex-escaped string.
 */
const escapeRegExp = (value) =>
  value.replaceAll(/[.*+?^${}()|[\]\\]/gu, String.raw`\$&`);

/**
 * @param {string} value Evidence value text.
 * @returns {boolean} True when value is empty or a placeholder token.
 */
const isPlaceholderEvidence = (value) => {
  const normalized = value.trim();
  if (
    normalized.length === 0 ||
    normalized === "-" ||
    normalized === "..." ||
    normalized === "…"
  ) {
    return true;
  }
  return /^(?:tbd|todo)$/iu.test(normalized);
};

/**
 * @param {string} line Trimmed line inside `## Acceptance Criteria`.
 * @param {number} nextIndex 1-based fallback index when no explicit AC-N id exists.
 * @returns {ParsedAc | null} Parsed AC item or null if line is not an AC bullet.
 */
const parseAcLine = (line, nextIndex) => {
  const acMatch = /^-\s+\[(?<mark>[ xX])\]\s+(?<body>.+)$/u.exec(line);
  const mark = acMatch?.groups?.mark;
  const rawBody = acMatch?.groups?.body;
  if (mark === undefined || rawBody === undefined) {
    return null;
  }
  const body = rawBody.trim();
  const idMatch =
    /^\*\*(?<id>AC-\d+)(?:[（(][^*]*[）)])?\*\*/u.exec(body) ??
    /^(?<id>AC-\d+)\b/u.exec(body);
  const id = idMatch?.groups?.id ?? `AC-LINE-${String(nextIndex)}`;
  return {
    id,
    checked: mark.toLowerCase() === "x",
    text: body.replaceAll(/\s+/gu, " ").trim(),
    rawLine: line,
  };
};

/**
 * @param {string} line Raw line inside `## Verification Evidence`.
 * @param {Map<string, string>} evidence Mutable evidence map.
 * @param {string | undefined} currentKey Currently active multi-line evidence key.
 * @returns {string | undefined} Updated active evidence key.
 */
const parseEvidenceLine = (line, evidence, currentKey) => {
  const trimmed = line.trim();
  const entryMatch = /^-\s+\*\*(?<key>[^*]+?)\*\*\s*[:：]\s*(?<val>.*)$/u.exec(
    trimmed
  );
  const key = entryMatch?.groups?.key?.trim();
  if (key !== undefined) {
    const initialValue = stripHtmlComments(entryMatch?.groups?.val ?? "");
    evidence.set(key, initialValue);
    return key;
  }
  if (currentKey !== undefined && /^\s{2,}\S/u.test(line)) {
    const prev = evidence.get(currentKey) ?? "";
    const addition = stripHtmlComments(line);
    if (addition.length > 0) {
      evidence.set(
        currentKey,
        prev.length > 0 ? `${prev}\n${addition}` : addition
      );
    }
    return currentKey;
  }
  return trimmed.length > 0 ? undefined : currentKey;
};

/**
 * Parses a spec Markdown file into status, tier, ACs, and verification evidence.
 *
 * @param {string} markdown Raw spec Markdown content.
 * @returns {ParsedSpec} Parsed spec structure.
 */
export const parseSpec = (markdown) => {
  const lines = markdown.replaceAll("\r\n", "\n").split("\n");
  /** @type {string | undefined} */
  let status;
  /** @type {string | undefined} */
  let tier;
  /** @type {ParsedAc[]} */
  const acs = [];
  /** @type {Map<string, string>} */
  const evidence = new Map();

  let currentSection = "header";
  /** @type {string | undefined} */
  let currentEvidenceKey;

  for (const line of lines) {
    const trimmed = line.trim();
    const headingMatch = /^##\s+(?<heading>.+)$/u.exec(trimmed);
    const heading = headingMatch?.groups?.heading;
    if (heading !== undefined) {
      currentSection = heading.trim().toLowerCase();
      currentEvidenceKey = undefined;
      continue;
    }

    if (currentSection === "header") {
      const statusMatch = /^(?:-\s+)?Status\s*[:：]\s*(?<val>.+)$/iu.exec(
        trimmed
      );
      if (statusMatch?.groups?.val !== undefined) {
        status = stripHtmlComments(statusMatch.groups.val);
        continue;
      }
      const tierMatch = /^(?:-\s+)?Tier\s*[:：]\s*(?<val>.+)$/iu.exec(trimmed);
      if (tierMatch?.groups?.val !== undefined) {
        tier = stripHtmlComments(tierMatch.groups.val);
      }
      continue;
    }

    if (currentSection === "acceptance criteria") {
      const ac = parseAcLine(trimmed, acs.length + 1);
      if (ac !== null) {
        acs.push(ac);
      }
      continue;
    }

    if (currentSection === "verification evidence") {
      currentEvidenceKey = parseEvidenceLine(
        line,
        evidence,
        currentEvidenceKey
      );
    }
  }

  return { status, tier, acs, evidence };
};

/**
 * @param {string} heading Raw `## ...` heading text.
 * @returns {string} Canonical section label.
 */
const classifyLedgerSection = (heading) => {
  const lower = heading.toLowerCase();
  if (lower.includes("inbox")) {
    return "Inbox";
  }
  if (lower.includes("active")) {
    return "Active";
  }
  if (lower.includes("verified")) {
    return "Verified";
  }
  return heading.trim();
};

/**
 * @param {string} specCell Markdown table cell for the `Spec` column.
 * @param {string} entryId Ledger entry ID for diagnostics.
 * @param {string} repoRoot Repository root directory.
 * @returns {string | null} Error message if spec path is missing, else null.
 */
const validateActiveSpecLink = (specCell, entryId, repoRoot) => {
  const linkMatch = /\[[^\]]*\]\((?<target>[^)]+)\)/u.exec(specCell);
  const pathMatch =
    linkMatch ?? /(?<target>(?:specs\/|\.\/)?[^\s`|)]+\.md)/u.exec(specCell);
  const specTarget = pathMatch?.groups?.target?.trim();
  if (specTarget === undefined || specTarget.length === 0) {
    return `Active ledger entry "${entryId}" is missing a spec file link under specs/.`;
  }
  const normalizedTarget = specTarget.replaceAll("\\", "/");
  let flatFilename = normalizedTarget;
  if (flatFilename.startsWith("./")) {
    flatFilename = flatFilename.slice(2);
  } else if (flatFilename.startsWith("specs/")) {
    flatFilename = flatFilename.slice(6);
  }
  if (!SPEC_FILENAME_PATTERN.test(flatFilename)) {
    return `Active ledger entry "${entryId}" must link to a flat specs/{FEAT,BUG}-*.md file (got "${specTarget}").`;
  }
  const resolved = path.join(repoRoot, "specs", flatFilename);
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
    return `Active ledger entry "${entryId}" references missing spec file: ${specTarget}`;
  }
  return null;
};

/**
 * Validates `specs/LEDGER.md` for duplicate IDs and missing Active spec paths.
 *
 * @param {string} ledgerContent Raw `specs/LEDGER.md` contents.
 * @param {string} repoRoot Repository root directory.
 * @returns {string[]} List of validation error messages.
 */
export const validateLedger = (ledgerContent, repoRoot) => {
  /** @type {string[]} */
  const errors = [];
  const lines = ledgerContent
    .replaceAll("\r\n", "\n")
    .replaceAll(/<!--[\s\S]*?-->/gu, "")
    .split("\n");

  /** @type {Map<string, string>} */
  const seenIds = new Map();
  let section = "header";

  /**
   * @param {string} id Item identifier.
   * @param {string} sectionName Section where the ID appeared.
   */
  const recordId = (id, sectionName) => {
    const previous = seenIds.get(id);
    if (previous !== undefined) {
      errors.push(
        `Duplicate ledger ID "${id}" in ${sectionName} (already listed in ${previous}).`
      );
      return;
    }
    seenIds.set(id, sectionName);
  };

  for (const line of lines) {
    const trimmed = line.trim();
    const headingMatch = /^##\s+(?<heading>.+)$/u.exec(trimmed);
    const heading = headingMatch?.groups?.heading;
    if (heading !== undefined) {
      section = classifyLedgerSection(heading);
      continue;
    }
    if (section === "header" || trimmed.length === 0) {
      continue;
    }

    if (trimmed.startsWith("|")) {
      const cells = trimmed
        .split("|")
        .slice(1, -1)
        .map((cell) => cell.trim());
      const firstCell = cells[0] ?? "";
      if (
        firstCell.length === 0 ||
        firstCell.toLowerCase() === "id" ||
        /^-+$/u.test(firstCell)
      ) {
        continue;
      }
      const cleanId = firstCell.replaceAll(/[*`[\]]/gu, "").trim();
      if (/^(?:IDEA|BUG|FEAT)-\d+$/u.test(cleanId)) {
        recordId(cleanId, section);
      }
      if (section === "Active") {
        const missingErr = validateActiveSpecLink(
          cells[5] ?? "",
          cleanId || firstCell,
          repoRoot
        );
        if (missingErr !== null) {
          errors.push(missingErr);
        }
      }
      continue;
    }

    const bulletMatch = /^-\s+(?:\*\*|\[)?(?<id>(?:IDEA|BUG|FEAT)-\d+)\b/u.exec(
      trimmed
    );
    const bulletId = bulletMatch?.groups?.id;
    if (bulletId !== undefined) {
      recordId(bulletId, section);
    }
  }

  return errors;
};

/**
 * @param {string} rawJson Raw JSON string for a `package.json` file.
 * @returns {Map<string, string>} Map of script name to command string.
 */
const extractPackageScripts = (rawJson) => {
  /** @type {unknown} */
  const parsed = JSON.parse(rawJson);
  /** @type {Map<string, string>} */
  const scripts = new Map();
  if (
    typeof parsed !== "object" ||
    parsed === null ||
    !("scripts" in parsed) ||
    typeof parsed.scripts !== "object" ||
    parsed.scripts === null
  ) {
    return scripts;
  }
  for (const [key, value] of Object.entries(parsed.scripts)) {
    if (typeof value === "string") {
      scripts.set(key, value);
    }
  }
  return scripts;
};

/**
 * Checks whether protected gate configs or root gate scripts were modified.
 *
 * @param {{
 *   changedFiles: readonly string[];
 *   repoRoot: string;
 *   allowGateEdit?: boolean | undefined;
 *   readBaseFile: (relPath: string) => string | null;
 * }} params Gate-protection check parameters.
 * @returns {string[]} Error messages for protected edits without `--allow-gate-edit`.
 */
export const checkProtectedPaths = ({
  changedFiles,
  repoRoot,
  allowGateEdit,
  readBaseFile,
}) => {
  if (allowGateEdit === true) {
    return [];
  }

  /** @type {string[]} */
  const errors = [];

  for (const rawFile of changedFiles) {
    const file = rawFile.replaceAll("\\", "/");
    if (PROTECTED_FILES.has(file)) {
      errors.push(
        `Protected gate config "${file}" modified without --allow-gate-edit.`
      );
      continue;
    }

    if (file !== "package.json") {
      continue;
    }

    const currentPath = path.join(repoRoot, "package.json");
    if (!fs.existsSync(currentPath)) {
      errors.push('Root "package.json" was removed without --allow-gate-edit.');
      continue;
    }

    const baseRaw = readBaseFile("package.json");
    if (baseRaw === null) {
      continue;
    }

    try {
      const baseScripts = extractPackageScripts(baseRaw);
      const currScripts = extractPackageScripts(
        fs.readFileSync(currentPath, "utf-8")
      );
      const tampered = PROTECTED_PACKAGE_SCRIPTS.filter(
        (name) => baseScripts.get(name) !== currScripts.get(name)
      );
      if (tampered.length > 0) {
        errors.push(
          `Protected gate script(s) in package.json modified without --allow-gate-edit: ${tampered.join(", ")}.`
        );
      }
    } catch {
      errors.push(
        'Failed to parse root "package.json" while validating protected gate scripts.'
      );
    }
  }

  return errors;
};

/**
 * Verifies that locked Acceptance Criteria were not altered or prematurely checked/unchecked.
 *
 * @param {{
 *   baseSpec: ParsedSpec | null;
 *   currentSpec: ParsedSpec;
 *   specPath: string;
 * }} params Locked-AC comparison parameters.
 * @returns {string[]} Error messages for any AC tampering.
 */
export const checkLockedAcs = ({ baseSpec, currentSpec, specPath }) => {
  /** @type {string[]} */
  const errors = [];

  if (
    currentSpec.status === undefined ||
    !LOCKED_AC_STATUSES.has(currentSpec.status)
  ) {
    errors.push(
      `${specPath}: Invalid or missing Status "${currentSpec.status ?? "missing"}" (expected one of: ${[...LOCKED_AC_STATUSES].join(", ")}).`
    );
  }

  if (currentSpec.status !== "Verified") {
    for (const ac of currentSpec.acs) {
      if (ac.checked) {
        errors.push(
          `${specPath}: ${ac.id} cannot be checked [x] while Status is "${currentSpec.status ?? "unknown"}" (must be "Verified").`
        );
      }
    }
  }

  if (
    baseSpec?.status === undefined ||
    !LOCKED_AC_STATUSES.has(baseSpec.status)
  ) {
    return errors;
  }

  if (baseSpec.acs.length !== currentSpec.acs.length) {
    errors.push(
      `${specPath}: Locked Acceptance Criteria count changed from ${String(baseSpec.acs.length)} to ${String(currentSpec.acs.length)} (base Status: ${baseSpec.status}).`
    );
    return errors;
  }

  for (let idx = 0; idx < baseSpec.acs.length; idx += 1) {
    const baseAc = baseSpec.acs[idx];
    const currAc = currentSpec.acs[idx];
    if (baseAc === undefined || currAc === undefined) {
      continue;
    }

    if (baseAc.id !== currAc.id) {
      errors.push(
        `${specPath}: Locked AC at position ${String(idx + 1)} renumbered/reordered from "${baseAc.id}" to "${currAc.id}".`
      );
      continue;
    }

    if (baseAc.text !== currAc.text) {
      errors.push(
        `${specPath}: Locked ${currAc.id} wording was modified after Status reached "${baseSpec.status}".`
      );
    }

    if (baseAc.checked && !currAc.checked) {
      errors.push(
        `${specPath}: ${currAc.id} cannot be unchecked [x] -> [ ] from "${baseSpec.status}".`
      );
    }
  }

  return errors;
};

/**
 * Checks verification evidence completeness and Verified checkbox state.
 *
 * @param {{
 *   spec: ParsedSpec;
 *   requireVerified?: boolean | undefined;
 *   specPath: string;
 * }} params Evidence validation parameters.
 * @returns {string[]} Error messages for missing or placeholder evidence.
 */
export const checkEvidenceReceipt = ({ spec, requireVerified, specPath }) => {
  /** @type {string[]} */
  const errors = [];
  const mustHaveEvidence =
    requireVerified === true ||
    spec.status === "In Audit" ||
    spec.status === "Verified";

  if (!mustHaveEvidence) {
    return errors;
  }

  if (spec.acs.length === 0) {
    errors.push(
      `${specPath}: No Acceptance Criteria found under ## Acceptance Criteria.`
    );
  }

  for (const ac of spec.acs) {
    const entry = spec.evidence.get(ac.id);
    if (entry === undefined || isPlaceholderEvidence(entry)) {
      errors.push(
        `${specPath}: Missing or placeholder Verification Evidence for ${ac.id}.`
      );
    }
  }

  for (const requiredField of ["TDD Receipt", "Compromises / Uncovered"]) {
    const entry = spec.evidence.get(requiredField);
    if (entry === undefined || isPlaceholderEvidence(entry)) {
      errors.push(
        `${specPath}: Missing or placeholder Verification Evidence field "${requiredField}".`
      );
    }
  }

  if (requireVerified === true || spec.status === "Verified") {
    if (spec.status !== "Verified") {
      errors.push(
        `${specPath}: --require-verified requires Status: Verified (found "${spec.status ?? "unknown"}").`
      );
    }
    for (const ac of spec.acs) {
      if (!ac.checked) {
        errors.push(
          `${specPath}: ${ac.id} must be checked [x] when Status is Verified.`
        );
      }
    }
  }

  return errors;
};

/**
 * @param {string} line Unified diff line.
 * @returns {string | null} Test file path if line switches file context, else null.
 */
const parseDiffTestHeader = (line) => {
  if (line.startsWith("diff --git ")) {
    const match = /^diff --git a\/.+ b\/(?<file>.+)$/u.exec(line);
    const file = match?.groups?.file;
    return file !== undefined && TEST_FILE_PATTERN.test(file) ? file : "";
  }
  if (line.startsWith("+++ b/")) {
    const file = line.slice(6);
    return TEST_FILE_PATTERN.test(file) ? file : "";
  }
  return null;
};

/**
 * Scans a unified diff for test files where removed `it`/`test` or `expect` lines exceed added lines.
 *
 * @param {string} diffText Unified git diff string.
 * @returns {TestDiffWarning[]} Non-fatal warnings per test file with net deletion.
 */
export const analyzeTestDiff = (diffText) => {
  /** @type {Map<string, { removedTestCalls: number; addedTestCalls: number; removedExpectCalls: number; addedExpectCalls: number }>} */
  const statsByFile = new Map();
  let currentFile = "";

  for (const line of diffText.replaceAll("\r\n", "\n").split("\n")) {
    const headerFile = parseDiffTestHeader(line);
    if (headerFile !== null) {
      currentFile = headerFile;
      continue;
    }
    if (
      currentFile.length === 0 ||
      line.startsWith("+++ ") ||
      line.startsWith("--- ")
    ) {
      continue;
    }

    const isAdded = line.startsWith("+");
    const isRemoved = line.startsWith("-");
    if (!isAdded && !isRemoved) {
      continue;
    }

    const body = line.slice(1);
    const hasTestCall = TEST_CALL_PATTERN.test(body);
    const hasExpectCall = EXPECT_CALL_PATTERN.test(body);
    if (!hasTestCall && !hasExpectCall) {
      continue;
    }

    const stats = statsByFile.get(currentFile) ?? {
      removedTestCalls: 0,
      addedTestCalls: 0,
      removedExpectCalls: 0,
      addedExpectCalls: 0,
    };
    const deltaKey = isAdded ? "added" : "removed";
    if (hasTestCall) {
      stats[`${deltaKey}TestCalls`] += 1;
    }
    if (hasExpectCall) {
      stats[`${deltaKey}ExpectCalls`] += 1;
    }
    statsByFile.set(currentFile, stats);
  }

  /** @type {TestDiffWarning[]} */
  const warnings = [];
  for (const [file, stats] of statsByFile.entries()) {
    if (
      stats.removedTestCalls > stats.addedTestCalls ||
      stats.removedExpectCalls > stats.addedExpectCalls
    ) {
      warnings.push({
        file,
        ...stats,
        message: `${file}: removed test/expect lines exceed added lines (tests -${String(stats.removedTestCalls)}/+${String(stats.addedTestCalls)}, expects -${String(stats.removedExpectCalls)}/+${String(stats.addedExpectCalls)}).`,
      });
    }
  }

  return warnings;
};

/**
 * @param {string} repoRoot Working directory for git command.
 * @param {string[]} args Git CLI arguments.
 * @returns {{ status: number; stdout: string; stderr: string }} Process exit status and output.
 */
const runGit = (repoRoot, args) => {
  const result = spawnSync("git", args, {
    cwd: repoRoot,
    encoding: "utf-8",
  });
  if (result.error !== undefined) {
    throw result.error;
  }
  return {
    status: result.status ?? 1,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
  };
};

/**
 * @param {string} raw NUL-delimited git output.
 * @returns {string[]} Non-empty path entries.
 */
const parseNullDelimited = (raw) =>
  raw.split("\0").filter((entry) => entry.length > 0);

/**
 * @param {string} repoRoot Repository root directory.
 * @param {readonly string[]} changedFiles Changed/untracked relative paths.
 * @param {string | undefined} id Optional `--id` filter.
 * @returns {{ specs: string[]; error: string | null }} Resolved spec paths or error.
 */
const resolveTargetSpecs = (repoRoot, changedFiles, id) => {
  const specsDir = path.join(repoRoot, "specs");
  /** @type {Set<string>} */
  const candidateRelPaths = new Set();
  if (fs.existsSync(specsDir)) {
    for (const entry of fs.readdirSync(specsDir)) {
      if (SPEC_FILENAME_PATTERN.test(entry)) {
        candidateRelPaths.add(`specs/${entry}`);
      }
    }
  }
  for (const relPath of changedFiles) {
    const normalized = relPath.replaceAll("\\", "/");
    if (
      normalized.startsWith("specs/") &&
      SPEC_FILENAME_PATTERN.test(normalized.slice(6))
    ) {
      candidateRelPaths.add(normalized);
    }
  }

  const allSpecs = [...candidateRelPaths].toSorted();
  if (id === undefined) {
    return { specs: allSpecs, error: null };
  }

  const idMatcher = new RegExp(`^specs/${escapeRegExp(id)}(?:-.+)?\\.md$`, "u");
  const matched = allSpecs.filter((relPath) => idMatcher.test(relPath));
  if (matched.length === 0) {
    return {
      specs: [],
      error: `Spec file for "${id}" not found under specs/.`,
    };
  }
  if (matched.length > 1) {
    return {
      specs: [],
      error: `Multiple spec files matched "${id}": ${matched.join(", ")}`,
    };
  }
  return { specs: matched, error: null };
};

/**
 * Runs all spec ledger, gate config, locked AC, evidence, and test-diff checks.
 *
 * @param {VerifySpecOptions} [options] Verification options.
 * @returns {VerifySpecResult} Aggregate pass/fail result with errors and warnings.
 */
export const runVerifySpec = (options = {}) => {
  const repoRoot = options.repoRoot ?? REPO_ROOT;
  const baseRef = options.baseRef ?? "HEAD";
  const requireVerified = options.requireVerified ?? false;
  const allowGateEdit = options.allowGateEdit ?? false;

  /** @type {string[]} */
  const errors = [];
  /** @type {string[]} */
  const warnings = [];
  /** @type {string[]} */
  const checkedSpecs = [];

  const baseProbe = runGit(repoRoot, [
    "rev-parse",
    "--verify",
    "--quiet",
    `${baseRef}^{commit}`,
  ]);
  const hasBaseCommit = baseProbe.status === 0;
  if (!hasBaseCommit && baseRef !== "HEAD") {
    return {
      ok: false,
      errors: [`Invalid --base git ref: ${baseRef}`],
      warnings,
      checkedSpecs,
    };
  }

  /**
   * @param {string} relPath Relative repository file path.
   * @returns {string | null} File content at `baseRef`, or null if absent.
   */
  const readBaseFile = (relPath) => {
    if (!hasBaseCommit) {
      return null;
    }
    const res = runGit(repoRoot, ["show", `${baseRef}:${relPath}`]);
    return res.status === 0 ? res.stdout : null;
  };

  const untracked = parseNullDelimited(
    runGit(repoRoot, ["ls-files", "--others", "--exclude-standard", "-z"])
      .stdout
  );
  const trackedChanged = hasBaseCommit
    ? parseNullDelimited(
        runGit(repoRoot, ["diff", "--no-renames", "--name-only", "-z", baseRef])
          .stdout
      )
    : parseNullDelimited(runGit(repoRoot, ["ls-files", "-z"]).stdout);
  const changedFiles = [...new Set([...trackedChanged, ...untracked])];

  const ledgerPath = path.join(repoRoot, "specs", "LEDGER.md");
  if (fs.existsSync(ledgerPath)) {
    errors.push(
      ...validateLedger(fs.readFileSync(ledgerPath, "utf-8"), repoRoot)
    );
  } else if (readBaseFile("specs/LEDGER.md") !== null) {
    errors.push("specs/LEDGER.md was deleted.");
  }

  errors.push(
    ...checkProtectedPaths({
      changedFiles,
      repoRoot,
      allowGateEdit,
      readBaseFile,
    })
  );

  if (hasBaseCommit) {
    const diffOutput = runGit(repoRoot, [
      "diff",
      "--no-renames",
      "--unified=0",
      baseRef,
    ]).stdout;
    warnings.push(
      ...analyzeTestDiff(diffOutput).map((warning) => warning.message)
    );
  }

  const resolved = resolveTargetSpecs(repoRoot, changedFiles, options.id);
  if (resolved.error !== null) {
    errors.push(resolved.error);
    return { ok: false, errors, warnings, checkedSpecs };
  }

  for (const relPath of resolved.specs) {
    checkedSpecs.push(relPath);
    const absPath = path.join(repoRoot, relPath);
    const baseRaw = readBaseFile(relPath);
    const baseSpec = baseRaw === null ? null : parseSpec(baseRaw);

    if (!fs.existsSync(absPath)) {
      if (
        baseSpec?.status !== undefined &&
        LOCKED_AC_STATUSES.has(baseSpec.status)
      ) {
        errors.push(
          `${relPath}: Spec file with locked Status "${baseSpec.status}" was deleted.`
        );
      }
      continue;
    }

    const currentSpec = parseSpec(fs.readFileSync(absPath, "utf-8"));
    errors.push(
      ...checkLockedAcs({ baseSpec, currentSpec, specPath: relPath }),
      ...checkEvidenceReceipt({
        spec: currentSpec,
        requireVerified,
        specPath: relPath,
      })
    );
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    checkedSpecs,
  };
};

/**
 * @param {readonly string[]} argv Raw CLI arguments after script path.
 * @returns {VerifySpecOptions} Parsed CLI option flags.
 */
const parseCliArgs = (argv) => {
  /** @type {VerifySpecOptions} */
  const parsed = {};

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === undefined) {
      continue;
    }
    if (arg === "--id" || arg === "--base") {
      const next = argv[i + 1];
      if (next === undefined || next.startsWith("-")) {
        throw new Error(`Missing value for ${arg}`);
      }
      if (arg === "--id") {
        parsed.id = next;
      } else {
        parsed.baseRef = next;
      }
      i += 1;
      continue;
    }
    if (arg === "--require-verified") {
      parsed.requireVerified = true;
      continue;
    }
    if (arg === "--allow-gate-edit") {
      parsed.allowGateEdit = true;
      continue;
    }
    throw new Error(
      `Unknown argument "${arg}". Usage: node scripts/verify-spec.mjs [--id <ID>] [--base <git-ref>] [--require-verified] [--allow-gate-edit]`
    );
  }

  return parsed;
};

const runCli = () => {
  let options;
  try {
    options = parseCliArgs(process.argv.slice(2));
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    process.stderr.write(`[ERROR] ${msg}\n`);
    process.exitCode = 1;
    return;
  }

  const result = runVerifySpec(options);

  for (const warning of result.warnings) {
    process.stderr.write(`[WARN] ${warning}\n`);
  }
  for (const error of result.errors) {
    process.stderr.write(`[ERROR] ${error}\n`);
  }

  if (!result.ok) {
    process.exitCode = 1;
    return;
  }

  const summary =
    result.checkedSpecs.length > 0
      ? `checked ${String(result.checkedSpecs.length)} spec(s): ${result.checkedSpecs.join(", ")}`
      : "ledger and protected paths clean (no active specs)";
  process.stdout.write(`[OK] spec:check passed (${summary})\n`);
};

const [, entryPath] = process.argv;
if (
  entryPath !== undefined &&
  entryPath.length > 0 &&
  pathToFileURL(path.resolve(entryPath)).href === import.meta.url
) {
  runCli();
}
