import fs from "node:fs";
import path from "node:path";

const DEFAULT_DIST_DIR = path.resolve(
  import.meta.dirname,
  "..",
  "..",
  "apps",
  "web",
  "dist"
);
const EMPTY_BODY_PATTERN = /<body\b[^>]*>\s*<\/body>/iu;
const SCRIPT_TAG_PATTERN = /<script\b/iu;
const LOCAL_ASSET_ATTR_PATTERN =
  /\b(?:src|href)\s*=\s*(?:"(?<dq>\/assets\/[^"#?]+)(?:[?#][^"]*)?"|'(?<sq>\/assets\/[^'#?]+)(?:[?#][^']*)?')/giu;
const BUNDLE_EXTENSION_PATTERN = /\.(?:js|css)$/iu;

/**
 * Safely inspect a path without following symlinks.
 * @param {string} targetPath Path to inspect.
 * @returns {fs.Stats | null} File stats or null if inaccessible.
 */
const safeLstat = (targetPath) => {
  try {
    return fs.lstatSync(targetPath);
  } catch {
    return null;
  }
};

/**
 * Collect regular asset file paths under a directory without following symlinks.
 * @param {string} dirPath Directory to walk.
 * @returns {string[]} Regular file paths found.
 */
const listRegularFiles = (dirPath) => {
  /** @type {string[]} */
  const files = [];
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    const fullPath = path.join(dirPath, entry.name);
    const stat = safeLstat(fullPath);
    if (stat === null || stat.isSymbolicLink()) {
      continue;
    }
    if (stat.isDirectory()) {
      files.push(...listRegularFiles(fullPath));
    } else if (stat.isFile()) {
      files.push(fullPath);
    }
  }
  return files;
};

/**
 * Check that every `/assets/...` reference in `index.html` resolves to a regular file inside `distDir`.
 * @param {string} html Parsed `index.html` content.
 * @param {string} resolvedDistDir Absolute path to dist directory.
 * @returns {string[]} Validation errors, empty when valid.
 */
const checkReferencedAssets = (html, resolvedDistDir) => {
  /** @type {string[]} */
  const errors = [];
  /** @type {Set<string>} */
  const seen = new Set();
  for (const match of html.matchAll(LOCAL_ASSET_ATTR_PATTERN)) {
    const assetRef = match.groups?.dq ?? match.groups?.sq;
    if (assetRef === undefined || seen.has(assetRef)) {
      continue;
    }
    seen.add(assetRef);
    const normalizedPosix = assetRef.replaceAll("\\", "/");
    if (
      normalizedPosix.includes("/../") ||
      normalizedPosix.endsWith("/..") ||
      normalizedPosix.includes("\0")
    ) {
      errors.push(`Asset reference contains path traversal: ${assetRef}`);
      continue;
    }
    const relPath = normalizedPosix.slice(1);
    const absPath = path.resolve(resolvedDistDir, relPath);
    const prefix = `${resolvedDistDir}${path.sep}`;
    if (!absPath.startsWith(prefix)) {
      errors.push(`Asset reference escapes dist directory: ${assetRef}`);
      continue;
    }
    const stat = safeLstat(absPath);
    if (stat === null) {
      errors.push(`Referenced asset is missing on disk: ${assetRef}`);
    } else if (stat.isSymbolicLink()) {
      errors.push(`Referenced asset must not be a symlink: ${assetRef}`);
    } else if (!stat.isFile()) {
      errors.push(`Referenced asset is not a regular file: ${assetRef}`);
    }
  }
  return errors;
};

/**
 * Validate a built `apps/web/dist` directory before desktop or daemon release packaging.
 * Rejects missing builds, `build.rs` placeholder HTML, empty asset directories, broken references, and symlinks.
 * @param {string} distDir Path to the web build output directory.
 * @returns {{ ok: boolean; errors: string[] }} Verification result and errors.
 */
export const verifyWebDist = (distDir) => {
  /** @type {string[]} */
  const errors = [];
  const resolvedDistDir = path.resolve(distDir);
  const distStat = safeLstat(resolvedDistDir);
  if (distStat === null || !distStat.isDirectory()) {
    return {
      ok: false,
      errors: [`Missing web dist directory: ${resolvedDistDir}`],
    };
  }

  const indexPath = path.join(resolvedDistDir, "index.html");
  const indexStat = safeLstat(indexPath);
  if (indexStat === null) {
    errors.push(`Missing index.html in dist directory: ${indexPath}`);
  } else if (indexStat.isSymbolicLink()) {
    errors.push(`index.html must not be a symlink: ${indexPath}`);
  } else if (indexStat.isFile()) {
    const html = fs.readFileSync(indexPath, "utf-8");
    if (EMPTY_BODY_PATTERN.test(html)) {
      errors.push(
        "index.html appears to be a build.rs placeholder (empty <body>)."
      );
    }
    if (!SCRIPT_TAG_PATTERN.test(html)) {
      errors.push("index.html is missing a <script> tag.");
    }
    errors.push(...checkReferencedAssets(html, resolvedDistDir));
  } else {
    errors.push(`index.html is not a regular file: ${indexPath}`);
  }

  const assetsDir = path.join(resolvedDistDir, "assets");
  const assetsStat = safeLstat(assetsDir);
  if (assetsStat === null || !assetsStat.isDirectory()) {
    errors.push(`Missing assets directory: ${assetsDir}`);
  } else {
    const assetFiles = listRegularFiles(assetsDir);
    const hasBundle = assetFiles.some((file) =>
      BUNDLE_EXTENSION_PATTERN.test(file)
    );
    if (!hasBundle) {
      errors.push(
        "assets directory must contain at least one .js or .css bundle file."
      );
    }
  }

  return { ok: errors.length === 0, errors };
};

/**
 * Parse CLI arguments for `verify-web-dist`.
 * @param {readonly string[]} argv CLI argument slice.
 * @returns {string} Resolved dist directory argument.
 */
const parseCliDistDir = (argv) => {
  if (argv.length === 0) {
    return DEFAULT_DIST_DIR;
  }
  if (argv.length === 1 && argv[0] !== undefined && !argv[0].startsWith("-")) {
    return argv[0];
  }
  if (argv.length === 2 && argv[0] === "--dist-dir" && argv[1] !== undefined) {
    return argv[1];
  }
  throw new Error(
    "Usage: node scripts/release/verify-web-dist.mjs [--dist-dir <dir> | <dir>]"
  );
};

if (import.meta.main) {
  try {
    const distDir = parseCliDistDir(process.argv.slice(2));
    const { ok, errors } = verifyWebDist(distDir);
    if (ok) {
      process.stdout.write(`web dist verified: ${path.resolve(distDir)}\n`);
    } else {
      process.stderr.write(`${errors.join("\n")}\n`);
    }
    process.exitCode = ok ? 0 : 1;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`${message}\n`);
    process.exitCode = 1;
  }
}
