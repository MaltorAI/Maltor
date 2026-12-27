import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

import { validateHttpsUrl } from "./manifest.mjs";

const MAX_CONFIG_LENGTH = 65_536;
const SAFE_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/u;
const SAFE_BUCKET_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/u;
const WHITESPACE_PATTERN = /\s/u;

/**
 * @typedef {"s3" | "r2" | "webhook-noop"} MirrorTargetType
 * @typedef {{
 *   name: string;
 *   type: MirrorTargetType;
 *   bucket: string | undefined;
 *   endpoint: string | undefined;
 *   prefix: string;
 *   publicBaseUrl: string;
 * }} MirrorTarget
 * @typedef {{
 *   targetName: string;
 *   type: MirrorTargetType;
 *   localPath: string;
 *   objectKey: string;
 *   publicUrl: string;
 * }} MirrorUploadPlan
 */

/**
 * Narrow an unknown value to a plain non-array object.
 * @param {unknown} value Candidate value.
 * @returns {value is Record<string, unknown>} True when value is a plain object.
 */
const isPlainObject = (value) =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * Narrow a value to a supported mirror target type.
 * @param {unknown} value Candidate type value.
 * @returns {value is MirrorTargetType} True for supported target types.
 */
const isMirrorTargetType = (value) =>
  value === "s3" || value === "r2" || value === "webhook-noop";

/**
 * Check whether a string contains unsafe control chars, backslashes, or whitespace.
 * @param {string} value Input prefix string.
 * @returns {boolean} True when unsafe characters are present.
 */
const hasUnsafePrefixChar = (value) => {
  if (WHITESPACE_PATTERN.test(value) || value.includes("\\")) {
    return true;
  }
  for (let i = 0; i < value.length; i += 1) {
    const code = value.codePointAt(i) ?? 0;
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
};

/**
 * Code-point lexicographic comparator independent of host locale.
 * @param {string} left First string.
 * @param {string} right Second string.
 * @returns {number} Negative, zero, or positive ordering value.
 */
const compareCodePoints = (left, right) => {
  if (left < right) {
    return -1;
  }
  if (left > right) {
    return 1;
  }
  return 0;
};

/**
 * Normalize and validate an optional object key prefix, rejecting path traversal and unsafe characters.
 * @param {unknown} rawPrefix Raw prefix field value.
 * @param {string} targetName Target identifier for error messages.
 * @returns {string} Normalized prefix without leading or trailing slashes.
 */
const normalizePrefix = (rawPrefix, targetName) => {
  if (rawPrefix === undefined || rawPrefix === "") {
    return "";
  }
  if (typeof rawPrefix !== "string") {
    throw new TypeError(
      `Mirror target "${targetName}" prefix must be a string.`
    );
  }
  if (hasUnsafePrefixChar(rawPrefix)) {
    throw new Error(
      `Mirror target "${targetName}" prefix contains unsafe characters.`
    );
  }
  const trimmed = rawPrefix.replaceAll(/^\/+|\/+$/gu, "");
  if (trimmed === "") {
    return "";
  }
  for (const segment of trimmed.split("/")) {
    if (segment === "" || segment === "." || segment === "..") {
      throw new Error(
        `Mirror target "${targetName}" prefix contains path traversal segment.`
      );
    }
  }
  return trimmed;
};

/**
 * Validate bucket and optional endpoint fields for a mirror target.
 * @param {Record<string, unknown>} entry Raw target object.
 * @param {string} name Target identifier.
 * @param {MirrorTargetType} targetType Validated target type.
 * @returns {{ bucket: string | undefined; endpoint: string | undefined }} Validated storage fields.
 */
const parseStorageFields = (entry, name, targetType) => {
  const { bucket, endpoint } = entry;
  /** @type {string | undefined} */
  let normalizedBucket;
  /** @type {string | undefined} */
  let normalizedEndpoint;

  if (targetType === "s3" || targetType === "r2") {
    if (
      typeof bucket !== "string" ||
      !SAFE_BUCKET_PATTERN.test(bucket) ||
      bucket.includes("..")
    ) {
      throw new Error(`Mirror target "${name}" requires a valid bucket name.`);
    }
    normalizedBucket = bucket;
  }

  if (targetType === "r2" || endpoint !== undefined) {
    normalizedEndpoint = validateHttpsUrl(
      typeof endpoint === "string" ? endpoint : "",
      `mirror target "${name}" endpoint`
    );
  }

  return { bucket: normalizedBucket, endpoint: normalizedEndpoint };
};

/**
 * Parse and validate a single mirror target entry.
 * @param {unknown} entry Raw array item.
 * @param {number} index Position in the array.
 * @param {Set<string>} seenNames Previously validated target names.
 * @returns {MirrorTarget} Validated mirror target.
 */
const parseSingleTarget = (entry, index, seenNames) => {
  if (!isPlainObject(entry)) {
    throw new Error(`Mirror target at index ${index} must be an object.`);
  }
  const { name, type, prefix, publicBaseUrl } = entry;
  if (typeof name !== "string" || !SAFE_NAME_PATTERN.test(name)) {
    throw new Error(
      `Mirror target at index ${index} has invalid name: ${String(name)}`
    );
  }
  if (seenNames.has(name)) {
    throw new Error(`Duplicate mirror target name: ${name}`);
  }
  seenNames.add(name);

  if (!isMirrorTargetType(type)) {
    throw new Error(
      `Mirror target "${name}" has unknown type: ${String(type)}`
    );
  }
  const normalizedPublicBaseUrl = validateHttpsUrl(
    typeof publicBaseUrl === "string" ? publicBaseUrl : "",
    `mirror target "${name}" publicBaseUrl`
  );
  const { bucket, endpoint } = parseStorageFields(entry, name, type);

  return {
    name,
    type,
    bucket,
    endpoint,
    prefix: normalizePrefix(prefix, name),
    publicBaseUrl: normalizedPublicBaseUrl,
  };
};

/**
 * Parse and strictly validate `MALTOR_MIRROR_TARGETS` JSON.
 * @param {string | undefined} raw Raw env var JSON string.
 * @returns {MirrorTarget[]} Validated mirror targets.
 */
export const parseMirrorTargets = (raw) => {
  if (raw === undefined || raw.trim() === "") {
    return [];
  }
  if (raw.length > MAX_CONFIG_LENGTH) {
    throw new Error(
      `MALTOR_MIRROR_TARGETS exceeds maximum length (${MAX_CONFIG_LENGTH}).`
    );
  }
  /** @type {unknown} */
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error("MALTOR_MIRROR_TARGETS must be valid JSON.");
  }
  if (!Array.isArray(parsed)) {
    throw new TypeError("MALTOR_MIRROR_TARGETS must be a JSON array.");
  }

  /** @type {Set<string>} */
  const seenNames = new Set();
  return parsed.map((entry, index) =>
    parseSingleTarget(entry, index, seenNames)
  );
};

/**
 * Walk `artifactsDir` without following symlinks and return sorted relative POSIX paths.
 * @param {string} artifactsDir Directory holding release artifacts.
 * @returns {string[]} Sorted relative POSIX paths.
 */
const listArtifacts = (artifactsDir) => {
  const rootStat = fs.lstatSync(artifactsDir);
  if (!rootStat.isDirectory()) {
    throw new Error(`Artifacts path is not a directory: ${artifactsDir}`);
  }
  /** @type {string[]} */
  const files = [];
  /**
   * @param {string} currentDir Current directory path.
   * @param {string} prefix Relative POSIX prefix.
   */
  const walk = (currentDir, prefix) => {
    for (const entry of fs.readdirSync(currentDir, { withFileTypes: true })) {
      const absPath = path.join(currentDir, entry.name);
      const relPath = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
      const stat = fs.lstatSync(absPath);
      if (stat.isSymbolicLink()) {
        throw new Error(`Symlinks are forbidden in artifacts dir: ${relPath}`);
      }
      if (stat.isDirectory()) {
        walk(absPath, relPath);
      } else if (stat.isFile()) {
        files.push(relPath);
      }
    }
  };
  walk(artifactsDir, "");
  return files.toSorted(compareCodePoints);
};

/**
 * Default S3/R2 upload executor using `aws s3 cp` without shell interpolation.
 * @param {MirrorUploadPlan} planItem Planned artifact upload descriptor.
 * @param {MirrorTarget} target Mirror target configuration.
 */
const defaultExecutor = (planItem, target) => {
  if (target.bucket === undefined) {
    throw new Error(`Mirror target "${target.name}" is missing bucket.`);
  }
  const args = [
    "s3",
    "cp",
    planItem.localPath,
    `s3://${target.bucket}/${planItem.objectKey}`,
  ];
  if (target.endpoint !== undefined) {
    args.push("--endpoint-url", target.endpoint);
  }
  execFileSync("aws", args, { stdio: "pipe", shell: false });
};

/**
 * Execute mirror uploads sequentially while supporting both sync and async executors.
 * @param {readonly { plan: MirrorUploadPlan; target: MirrorTarget }[]} work Ordered upload items.
 * @param {(planItem: MirrorUploadPlan, target: MirrorTarget) => unknown} executor Upload callback.
 * @param {number} index Current index being executed.
 * @param {MirrorUploadPlan[]} synced Accumulator of completed plans.
 * @returns {Promise<MirrorUploadPlan[]>} Completed upload plan entries.
 */
const executeUploads = async (work, executor, index = 0, synced = []) => {
  const entry = work[index];
  if (entry === undefined) {
    return synced;
  }
  if (entry.target.type !== "webhook-noop") {
    const outcome = executor(entry.plan, entry.target);
    if (outcome instanceof Promise) {
      await outcome;
    }
  }
  synced.push(entry.plan);
  return await executeUploads(work, executor, index + 1, synced);
};

/**
 * Sync release artifacts to optional configured mirror targets.
 * Safely no-ops when `targets` is empty and avoids side effects when `dryRun` is true.
 * @param {{
 *   artifactsDir: string;
 *   targets: readonly MirrorTarget[];
 *   dryRun?: boolean;
 *   executor?: (planItem: MirrorUploadPlan, target: MirrorTarget) => unknown;
 * }} options Mirror sync options.
 * @returns {Promise<{ skipped: boolean; dryRun: boolean; planned: MirrorUploadPlan[]; synced: MirrorUploadPlan[] }>} Sync outcome summary.
 */
export const syncMirrors = async (options) => {
  const dryRun = options.dryRun === true;
  if (options.targets.length === 0) {
    return { skipped: true, dryRun, planned: [], synced: [] };
  }

  const resolvedArtifactsDir = path.resolve(options.artifactsDir);
  const relPaths = listArtifacts(resolvedArtifactsDir);

  /** @type {Array<{ plan: MirrorUploadPlan; target: MirrorTarget }>} */
  const work = [];
  for (const target of options.targets) {
    for (const relPath of relPaths) {
      const objectKey =
        target.prefix === "" ? relPath : `${target.prefix}/${relPath}`;
      const encodedRel = relPath
        .split("/")
        .map((segment) => encodeURIComponent(segment))
        .join("/");
      work.push({
        target,
        plan: {
          targetName: target.name,
          type: target.type,
          localPath: path.join(resolvedArtifactsDir, relPath),
          objectKey,
          publicUrl: `${target.publicBaseUrl}/${encodedRel}`,
        },
      });
    }
  }

  const planned = work.map((entry) => entry.plan);
  if (dryRun) {
    return { skipped: false, dryRun: true, planned, synced: [] };
  }

  const executor = options.executor ?? defaultExecutor;
  const synced = await executeUploads(work, executor);
  return { skipped: false, dryRun: false, planned, synced };
};

/**
 * Parse CLI flags for `scripts/release/sync-mirrors.mjs`.
 * @param {readonly string[]} argv CLI argument slice.
 * @returns {{ artifactsDir: string; dryRun: boolean }} Parsed CLI flags.
 */
const parseCliOptions = (argv) => {
  /** @type {string | undefined} */
  let artifactsDir;
  let dryRun = false;

  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    if (flag === "--dry-run") {
      dryRun = true;
      continue;
    }
    if (flag === "--artifacts-dir") {
      const value = argv[i + 1];
      if (value === undefined) {
        throw new Error("Missing value for flag: --artifacts-dir");
      }
      artifactsDir = value;
      i += 1;
      continue;
    }
    throw new Error(`Unknown CLI flag: ${String(flag)}`);
  }

  if (artifactsDir === undefined) {
    throw new Error(
      "Usage: node scripts/release/sync-mirrors.mjs --artifacts-dir <dir> [--dry-run]"
    );
  }
  return { artifactsDir, dryRun };
};

if (import.meta.main) {
  try {
    const { artifactsDir, dryRun } = parseCliOptions(process.argv.slice(2));
    const targets = parseMirrorTargets(process.env.MALTOR_MIRROR_TARGETS);
    if (targets.length === 0) {
      process.stdout.write(
        "No external mirror targets configured; skipping optional mirror sync.\n"
      );
    } else {
      const result = await syncMirrors({ artifactsDir, targets, dryRun });
      const count = dryRun ? result.planned.length : result.synced.length;
      const mode = dryRun ? "Dry-run planned" : "Synced";
      process.stdout.write(
        `${mode} ${count} artifact upload(s) across ${targets.length} mirror target(s).\n`
      );
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`${message}\n`);
    process.exitCode = 1;
  }
}
