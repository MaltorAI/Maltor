import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const REQUIRED_LICENSE_FILES = ["LICENSE-APACHE", "LICENSE-AGPL-3.0"];
const JS_WORKSPACE_ROOTS = ["packages", "apps"];
const RUST_WORKSPACE_ROOTS = ["crates", "apps"];
const DEPENDENCY_SECTIONS = [
  "dependencies",
  "optionalDependencies",
  "peerDependencies",
];
const MATRIX_HEADER_PATTERN =
  /^\|\s*Path\s*\|\s*SPDX identifier\s*\|\s*License text\s*\|$/iu;
const MATRIX_SEPARATOR_PATTERN =
  /^\|\s*:?-+:?\s*\|\s*:?-+:?\s*\|\s*:?-+:?\s*\|$/u;
const SPDX_PATTERN = /^[A-Za-z0-9][A-Za-z0-9.+-]*$/u;
const TOML_SECTION_PATTERN = /^\s*\[(?:\[)?(?<section>[^\]]+)(?:\])?\]\s*$/u;
const TOML_DIRECT_LICENSE_PATTERN =
  /^\s*license\s*=\s*"(?<license>[^"]+)"\s*$/u;
const TOML_WORKSPACE_DOT_PATTERN = /^\s*license\.workspace\s*=\s*true\s*$/u;
const TOML_WORKSPACE_INLINE_PATTERN =
  /^\s*license\s*=\s*\{\s*workspace\s*=\s*true\s*\}\s*$/u;
const MARKDOWN_LINK_PATTERN = /\]\((?<target>[^)\s]+)\)/u;

/**
 * @typedef {{ pathPattern: string; spdx: string; licenseFile: string | null }} LicenseMatrixRow
 * @typedef {{ relPath: string; name: string; license: string; deps: string[] }} ScannedJsPackage
 */

/**
 * Narrow an unknown value to a plain non-array record.
 * @param {unknown} value Candidate value.
 * @returns {value is Record<string, unknown>} True when value is a plain object.
 */
const isRecord = (value) =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * Strip `#` comments outside double-quoted TOML strings.
 * @param {string} line Raw TOML line.
 * @returns {string} Line content with trailing comment removed.
 */
const stripTomlComment = (line) => {
  let inQuotes = false;
  let escaped = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === "\\" && inQuotes) {
      escaped = true;
      continue;
    }
    if (ch === '"') {
      inQuotes = !inQuotes;
      continue;
    }
    if (ch === "#" && !inQuotes) {
      return line.slice(0, i);
    }
  }
  return line;
};

/**
 * Extract the `[<section>]` body lines from a TOML document.
 * @param {string} content Full TOML document content.
 * @param {string} sectionName Target section name without brackets.
 * @returns {string[]} Non-empty comment-stripped lines inside that section.
 */
const extractTomlSection = (content, sectionName) => {
  /** @type {string[]} */
  const lines = [];
  let inTargetSection = false;
  for (const rawLine of content.split(/\r?\n/u)) {
    const line = stripTomlComment(rawLine).trim();
    if (line.length === 0) {
      continue;
    }
    const sectionMatch = TOML_SECTION_PATTERN.exec(line);
    if (sectionMatch !== null) {
      inTargetSection = sectionMatch.groups?.section?.trim() === sectionName;
      continue;
    }
    if (inTargetSection) {
      lines.push(line);
    }
  }
  return lines;
};

/**
 * Parse a direct license value or workspace-inheritance flag from a TOML section.
 * @param {string} content Full TOML document content.
 * @param {string} sectionName Section name to inspect.
 * @returns {{ kind: "direct"; value: string } | { kind: "workspace" } | { kind: "missing" }} Parsed license directive.
 */
const parseTomlLicense = (content, sectionName) => {
  for (const line of extractTomlSection(content, sectionName)) {
    const direct = TOML_DIRECT_LICENSE_PATTERN.exec(line);
    if (direct?.groups?.license !== undefined) {
      return { kind: "direct", value: direct.groups.license };
    }
    if (
      TOML_WORKSPACE_DOT_PATTERN.test(line) ||
      TOML_WORKSPACE_INLINE_PATTERN.test(line)
    ) {
      return { kind: "workspace" };
    }
  }
  return { kind: "missing" };
};

/**
 * Unwrap inline markdown backticks around a table cell.
 * @param {string} cell Raw markdown cell text.
 * @returns {string} Trimmed cell content without surrounding backticks.
 */
const unwrapCodeCell = (cell) => cell.trim().replaceAll(/^`|`$/gu, "").trim();

/**
 * Parse a single row from the `LICENSE` matrix table.
 * @param {string} trimmed Trimmed markdown table line.
 * @param {number} lineNumber 1-based line number for error messages.
 * @returns {{ row: LicenseMatrixRow } | { error: string }} Parsed row or error message.
 */
const parseMatrixRow = (trimmed, lineNumber) => {
  const cells = trimmed.split("|").slice(1, -1);
  if (cells.length !== 3) {
    return {
      error: `Malformed LICENSE matrix row at line ${lineNumber}: ${trimmed}`,
    };
  }
  const pathPattern = unwrapCodeCell(cells[0] ?? "");
  const spdx = unwrapCodeCell(cells[1] ?? "");
  const textCell = (cells[2] ?? "").trim();
  if (
    pathPattern.length === 0 ||
    pathPattern.startsWith("/") ||
    pathPattern.includes("\\") ||
    pathPattern.split("/").includes("..")
  ) {
    return {
      error: `Invalid or traversal path pattern in LICENSE matrix row ${lineNumber}: ${pathPattern}`,
    };
  }
  if (!SPDX_PATTERN.test(spdx)) {
    return {
      error: `Invalid SPDX identifier in LICENSE matrix row ${lineNumber}: ${spdx}`,
    };
  }
  const linkMatch = MARKDOWN_LINK_PATTERN.exec(textCell);
  const licenseFile = linkMatch?.groups?.target?.replace(/^\.\//u, "") ?? null;
  return { row: { pathPattern, spdx, licenseFile } };
};

/**
 * Parse the path-level licensing matrix from root `LICENSE`.
 * @param {string} markdown Root `LICENSE` markdown content.
 * @returns {{ rows: LicenseMatrixRow[]; errors: string[] }} Parsed rows and errors.
 */
export const parseLicenseMatrix = (markdown) => {
  /** @type {LicenseMatrixRow[]} */
  const rows = [];
  /** @type {string[]} */
  const errors = [];
  const lines = markdown.split(/\r?\n/u);
  const headerIndex = lines.findIndex((line) =>
    MATRIX_HEADER_PATTERN.test(line.trim())
  );
  if (headerIndex === -1) {
    return {
      rows: [],
      errors: [
        "LICENSE is missing the '| Path | SPDX identifier | License text |' matrix table.",
      ],
    };
  }
  const separatorLine = lines[headerIndex + 1]?.trim() ?? "";
  if (!MATRIX_SEPARATOR_PATTERN.test(separatorLine)) {
    return {
      rows: [],
      errors: ["LICENSE matrix table is missing a valid separator row."],
    };
  }

  for (let i = headerIndex + 2; i < lines.length; i += 1) {
    const trimmed = lines[i]?.trim() ?? "";
    if (!trimmed.startsWith("|")) {
      break;
    }
    const result = parseMatrixRow(trimmed, i + 1);
    if ("error" in result) {
      errors.push(result.error);
    } else {
      rows.push(result.row);
    }
  }

  if (rows.length === 0 && errors.length === 0) {
    errors.push("LICENSE matrix table contains zero entries.");
  }
  return { rows, errors };
};

/**
 * Find the expected SPDX identifier for a relative POSIX workspace directory.
 * Prefers exact path matches over single-segment `dir/*` wildcards.
 * @param {string} relDir Relative POSIX directory path.
 * @param {readonly LicenseMatrixRow[]} rows Parsed `LICENSE` matrix rows.
 * @returns {string | null} Expected SPDX identifier or null if unmapped.
 */
const matchExpectedSpdx = (relDir, rows) => {
  for (const row of rows) {
    if (row.pathPattern === relDir) {
      return row.spdx;
    }
  }
  for (const row of rows) {
    if (row.pathPattern.endsWith("/*")) {
      const prefix = row.pathPattern.slice(0, -1);
      if (
        relDir.startsWith(prefix) &&
        !relDir.slice(prefix.length).includes("/")
      ) {
        return row.spdx;
      }
    }
  }
  return null;
};

/**
 * List immediate subdirectory names inside `parentDir`, returning `[]` if absent.
 * @param {string} parentDir Parent container directory.
 * @returns {string[]} Sorted subdirectory names.
 */
const listSubdirectories = (parentDir) => {
  if (!fs.existsSync(parentDir)) {
    return [];
  }
  return fs
    .readdirSync(parentDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .toSorted();
};

/**
 * Verify that a license text file exists inside `root` and is non-empty.
 * @param {string} root Repository root path.
 * @param {string} relFile Relative license file path.
 * @param {string[]} errors Accumulator for validation errors.
 */
const verifyLicenseFile = (root, relFile, errors) => {
  if (
    relFile.includes("..") ||
    relFile.startsWith("/") ||
    relFile.includes("\\")
  ) {
    errors.push(`Invalid license text path: ${relFile}`);
    return;
  }
  const resolvedRoot = path.resolve(root);
  const absPath = path.resolve(resolvedRoot, relFile);
  if (!absPath.startsWith(`${resolvedRoot}${path.sep}`)) {
    errors.push(`License text path escapes repository root: ${relFile}`);
    return;
  }
  if (!fs.existsSync(absPath)) {
    errors.push(`Missing required license text file: ${relFile}`);
    return;
  }
  if (fs.readFileSync(absPath, "utf-8").trim().length === 0) {
    errors.push(`License text file is empty: ${relFile}`);
  }
};

/**
 * Scan and validate JS/TS workspace `package.json` manifests against the `LICENSE` matrix.
 * @param {string} root Repository root path.
 * @param {readonly LicenseMatrixRow[]} rows Parsed `LICENSE` matrix rows.
 * @param {string[]} errors Accumulator for validation errors.
 * @returns {ScannedJsPackage[]} Scanned package metadata.
 */
const scanJsPackages = (root, rows, errors) => {
  /** @type {ScannedJsPackage[]} */
  const packages = [];
  for (const container of JS_WORKSPACE_ROOTS) {
    for (const sub of listSubdirectories(path.join(root, container))) {
      const relDir = `${container}/${sub}`;
      const relManifest = `${relDir}/package.json`;
      const absManifest = path.join(root, relManifest);
      if (!fs.existsSync(absManifest)) {
        continue;
      }
      /** @type {unknown} */
      let parsed;
      try {
        parsed = JSON.parse(fs.readFileSync(absManifest, "utf-8"));
      } catch {
        errors.push(`Failed to parse JSON manifest: ${relManifest}`);
        continue;
      }
      if (!isRecord(parsed)) {
        errors.push(`Manifest must be a JSON object: ${relManifest}`);
        continue;
      }
      const name = typeof parsed.name === "string" ? parsed.name : relDir;
      const license = typeof parsed.license === "string" ? parsed.license : "";
      const expected = matchExpectedSpdx(relDir, rows);
      if (expected === null) {
        errors.push(
          `Unmapped workspace package not in LICENSE matrix: ${relDir}`
        );
      } else if (license !== expected) {
        errors.push(
          `${relManifest} license "${license || "(missing)"}" does not match LICENSE matrix expected "${expected}".`
        );
      }
      /** @type {string[]} */
      const deps = [];
      for (const section of DEPENDENCY_SECTIONS) {
        const depMap = parsed[section];
        if (isRecord(depMap)) {
          deps.push(...Object.keys(depMap));
        }
      }
      packages.push({
        relPath: relManifest,
        name,
        license: license.length > 0 ? license : (expected ?? ""),
        deps,
      });
    }
  }
  return packages;
};

/**
 * Enforce that no `Apache-2.0` JS package depends on an `AGPL-3.0-only` workspace package.
 * @param {readonly ScannedJsPackage[]} packages Scanned workspace packages.
 * @param {string[]} errors Accumulator for validation errors.
 */
const checkCrossTierDependencies = (packages, errors) => {
  const licensesByName = new Map(
    packages.map((pkg) => [pkg.name, pkg.license])
  );
  for (const pkg of packages) {
    if (pkg.license !== "Apache-2.0") {
      continue;
    }
    for (const depName of pkg.deps) {
      if (licensesByName.get(depName) === "AGPL-3.0-only") {
        errors.push(
          `Apache-2.0 package "${pkg.name}" (${pkg.relPath}) must not depend on AGPL-3.0-only workspace package "${depName}".`
        );
      }
    }
  }
};

/**
 * Scan and validate Rust crate `Cargo.toml` manifests against the `LICENSE` matrix.
 * @param {string} root Repository root path.
 * @param {readonly LicenseMatrixRow[]} rows Parsed `LICENSE` matrix rows.
 * @param {string[]} errors Accumulator for validation errors.
 */
const scanRustCrates = (root, rows, errors) => {
  const rootCargoPath = path.join(root, "Cargo.toml");
  /** @type {string | null} */
  let workspaceCargoLicense = null;
  if (fs.existsSync(rootCargoPath)) {
    const rootLicense = parseTomlLicense(
      fs.readFileSync(rootCargoPath, "utf-8"),
      "workspace.package"
    );
    if (rootLicense.kind === "direct") {
      workspaceCargoLicense = rootLicense.value;
    }
  }

  for (const container of RUST_WORKSPACE_ROOTS) {
    for (const sub of listSubdirectories(path.join(root, container))) {
      const relDir = `${container}/${sub}`;
      const relManifest = `${relDir}/Cargo.toml`;
      const absManifest = path.join(root, relManifest);
      if (!fs.existsSync(absManifest)) {
        continue;
      }
      const expected = matchExpectedSpdx(relDir, rows);
      if (expected === null) {
        errors.push(`Unmapped Rust crate not in LICENSE matrix: ${relDir}`);
        continue;
      }
      const parsedLicense = parseTomlLicense(
        fs.readFileSync(absManifest, "utf-8"),
        "package"
      );
      if (
        parsedLicense.kind === "workspace" &&
        workspaceCargoLicense === null
      ) {
        errors.push(
          `${relManifest} inherits license.workspace = true, but root Cargo.toml is missing [workspace.package] license.`
        );
        continue;
      }
      let resolved = null;
      if (parsedLicense.kind === "direct") {
        resolved = parsedLicense.value;
      } else if (parsedLicense.kind === "workspace") {
        resolved = workspaceCargoLicense;
      }
      if (resolved !== expected) {
        errors.push(
          `${relManifest} license "${resolved ?? "(missing)"}" does not match LICENSE matrix expected "${expected}".`
        );
      }
    }
  }
};

/**
 * Verify root `LICENSE` matrix, required license texts, all workspace manifests,
 * and cross-tier dependency boundaries (`Apache-2.0` must not depend on `AGPL-3.0-only`).
 * @param {string} [root] Repository root directory.
 * @returns {{ ok: boolean; errors: string[] }} Verification result and errors.
 */
export const runVerifyLicenses = (root = ROOT) => {
  /** @type {string[]} */
  const errors = [];
  const licensePath = path.join(root, "LICENSE");
  if (!fs.existsSync(licensePath)) {
    return { ok: false, errors: ["Missing root LICENSE file."] };
  }

  const { rows, errors: matrixErrors } = parseLicenseMatrix(
    fs.readFileSync(licensePath, "utf-8")
  );
  errors.push(...matrixErrors);

  /** @type {Set<string>} */
  const checkedLicenseFiles = new Set();
  for (const required of REQUIRED_LICENSE_FILES) {
    checkedLicenseFiles.add(required);
    verifyLicenseFile(root, required, errors);
  }
  for (const row of rows) {
    if (row.licenseFile !== null && !checkedLicenseFiles.has(row.licenseFile)) {
      checkedLicenseFiles.add(row.licenseFile);
      verifyLicenseFile(root, row.licenseFile, errors);
    }
  }

  if (rows.length === 0) {
    return { ok: false, errors };
  }

  const jsPackages = scanJsPackages(root, rows, errors);
  checkCrossTierDependencies(jsPackages, errors);
  scanRustCrates(root, rows, errors);

  return { ok: errors.length === 0, errors };
};

if (import.meta.main) {
  const { ok, errors } = runVerifyLicenses();
  if (ok) {
    process.stdout.write("license:check passed\n");
  } else {
    process.stderr.write(`${errors.join("\n")}\n`);
  }
  process.exitCode = ok ? 0 : 1;
}
