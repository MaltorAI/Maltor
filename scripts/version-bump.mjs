import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

import semver from "semver";

const ROOT = path.resolve(import.meta.dirname, "..");
const WORKSPACE_PACKAGE_HEADER_RE = /^\[workspace\.package\]\s*(?:#.*)?$/mu;
const VERSION_LINE_RE =
  /^(?<prefix>version\s*=\s*")(?<ver>[^"]+)(?<suffix>")/mu;

/**
 * Replace `[workspace.package].version` inside a Cargo.toml string without disturbing other tables.
 * @param {string} cargoToml Raw `Cargo.toml` contents.
 * @param {string} nextVersion Validated SemVer version string.
 * @returns {{ updated: string; previous: string }} Updated TOML text and previous version.
 */
export const replaceWorkspaceCargoVersion = (cargoToml, nextVersion) => {
  const sections = cargoToml.split(/(?=^\[)/mu);
  let previous = "";
  let replaced = false;
  const updatedSections = sections.map((section) => {
    const firstLine = section.split(/\r?\n/u, 1)[0] ?? "";
    if (!WORKSPACE_PACKAGE_HEADER_RE.test(firstLine)) {
      return section;
    }
    const match = VERSION_LINE_RE.exec(section);
    if (match?.groups?.ver === undefined) {
      throw new Error(
        'Cargo.toml [workspace.package] is missing a version = "..." entry.'
      );
    }
    previous = match.groups.ver;
    replaced = true;
    return section.replace(VERSION_LINE_RE, `$<prefix>${nextVersion}$<suffix>`);
  });
  if (!replaced) {
    throw new Error("Cargo.toml is missing a [workspace.package] section.");
  }
  return { updated: updatedSections.join(""), previous };
};

/**
 * Synchronize the release version across `Cargo.toml`, `apps/desktop/package.json`,
 * and (optionally) `Cargo.lock` via `cargo update --workspace --offline`.
 * @param {string} nextVersion Raw target version string (optional leading `v` stripped).
 * @param {{ root?: string; syncCargoLock?: boolean }} [options] Optional root override and lockfile toggle.
 * @returns {{ previousCargoVersion: string; previousDesktopVersion: string; version: string }} Bump summary.
 */
export const bumpReleaseVersion = (nextVersion, options = {}) => {
  if (nextVersion.trim() !== nextVersion) {
    throw new Error(
      `Invalid SemVer version "${nextVersion}". Leading or trailing whitespace is not allowed.`
    );
  }
  const cleaned = nextVersion.replace(/^v/iu, "");
  const parsed = semver.parse(cleaned, { loose: false });
  if (parsed === null || cleaned.startsWith("v") || cleaned.startsWith("V")) {
    throw new Error(
      `Invalid SemVer version "${nextVersion}". Expected strict X.Y.Z (optional -prerelease/+build).`
    );
  }
  const validated = cleaned;
  const root = options.root ?? ROOT;
  const cargoPath = path.join(root, "Cargo.toml");
  const desktopPkgPath = path.join(root, "apps/desktop/package.json");

  const cargoRaw = fs.readFileSync(cargoPath, "utf-8");
  const { updated: cargoUpdated, previous: previousCargoVersion } =
    replaceWorkspaceCargoVersion(cargoRaw, validated);

  /** @type {unknown} */
  const rawDesktopPkg = JSON.parse(fs.readFileSync(desktopPkgPath, "utf-8"));
  if (
    typeof rawDesktopPkg !== "object" ||
    rawDesktopPkg === null ||
    Array.isArray(rawDesktopPkg)
  ) {
    throw new Error("apps/desktop/package.json must be a JSON object.");
  }
  /** @type {Record<string, unknown>} */
  const desktopPkg = { ...rawDesktopPkg };
  const previousDesktopVersion =
    typeof desktopPkg.version === "string" ? desktopPkg.version : "";
  desktopPkg.version = validated;

  fs.writeFileSync(cargoPath, cargoUpdated, "utf-8");
  fs.writeFileSync(
    desktopPkgPath,
    `${JSON.stringify(desktopPkg, null, 2)}\n`,
    "utf-8"
  );

  if (options.syncCargoLock !== false) {
    const res = spawnSync("cargo", ["update", "--workspace", "--offline"], {
      cwd: root,
      stdio: "inherit",
      shell: false,
    });
    if (res.error !== undefined || (res.status ?? 1) !== 0) {
      throw new Error(
        `Failed to refresh Cargo.lock via cargo update --workspace --offline (exit ${res.status ?? 1}).`
      );
    }
  }

  return {
    previousCargoVersion,
    previousDesktopVersion,
    version: validated,
  };
};

if (
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === path.resolve(import.meta.filename)
) {
  const [arg] = process.argv.slice(2);
  if (arg === undefined || arg === "-h" || arg === "--help") {
    process.stderr.write("Usage: pnpm version:bump <semver>\n");
    process.exit(arg === undefined ? 1 : 0);
  }
  try {
    const result = bumpReleaseVersion(arg);
    process.stdout.write(
      `Bumped release version: Cargo.toml (${result.previousCargoVersion} -> ${result.version}), apps/desktop/package.json (${result.previousDesktopVersion} -> ${result.version}), and Cargo.lock.\n`
    );
  } catch (error) {
    process.stderr.write(
      `${error instanceof Error ? error.message : String(error)}\n`
    );
    process.exit(1);
  }
}
