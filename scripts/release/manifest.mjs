import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const SEMVER_PATTERN =
  /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/u;
const MAX_URL_LENGTH = 2048;
const WHITESPACE_PATTERN = /\s/u;
const HASH_CHUNK_BYTES = 64 * 1024;
const EXCLUDED_BASENAMES = new Set([
  "SHA256SUMS",
  "latest.json",
  "download-manifest.json",
  "release-notes.md",
]);
const UPDATER_SUFFIXES = [
  { suffix: ".app.tar.gz", platform: "darwin" },
  { suffix: ".nsis.zip", platform: "windows" },
  { suffix: ".msi.zip", platform: "windows" },
  { suffix: ".msi", platform: "windows" },
  { suffix: ".exe", platform: "windows" },
  { suffix: ".AppImage.tar.gz", platform: "linux" },
  { suffix: ".AppImage", platform: "linux" },
];
const DAEMON_NAME_PATTERN = /^maltord[-_.]/iu;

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
 * Check whether a string contains ASCII control characters or whitespace.
 * @param {string} value Input string to inspect.
 * @returns {boolean} True when an unsafe character is present.
 */
const hasUnsafeChar = (value) => {
  if (WHITESPACE_PATTERN.test(value)) {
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
 * Validate a strict SemVer string without a leading `v`.
 * @param {string} version Raw version string.
 * @returns {string} Validated SemVer string.
 */
export const validateSemver = (version) => {
  if (!SEMVER_PATTERN.test(version)) {
    throw new Error(`Invalid semver version: ${version}`);
  }
  return version;
};

/**
 * Validate a base HTTPS URL (no credentials, query, hash, whitespace, or control chars).
 * @param {string} rawUrl Candidate base URL.
 * @param {string} label Human-readable field label for errors.
 * @returns {string} Normalized URL without trailing slashes.
 */
export const validateHttpsUrl = (rawUrl, label) => {
  if (rawUrl.length === 0) {
    throw new Error(`${label} must be a non-empty HTTPS URL.`);
  }
  if (rawUrl.length > MAX_URL_LENGTH) {
    throw new Error(`${label} exceeds maximum length (${MAX_URL_LENGTH}).`);
  }
  if (hasUnsafeChar(rawUrl)) {
    throw new Error(
      `${label} must not contain whitespace or control characters.`
    );
  }
  /** @type {URL} */
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`${label} is not a valid URL: ${rawUrl}`);
  }
  if (parsed.protocol !== "https:") {
    throw new Error(`${label} must use https:// scheme: ${rawUrl}`);
  }
  if (parsed.username !== "" || parsed.password !== "") {
    throw new Error(`${label} must not include credentials.`);
  }
  if (parsed.hostname.length === 0) {
    throw new Error(`${label} must include a hostname.`);
  }
  if (parsed.search !== "" || parsed.hash !== "") {
    throw new Error(`${label} must not include query strings or fragments.`);
  }
  return rawUrl.replace(/\/+$/u, "");
};

/**
 * Parse a comma-separated list of optional mirror base URLs.
 * @param {string | undefined} raw Raw env var value.
 * @returns {string[]} Validated mirror base URLs.
 */
export const parseMirrorBaseUrls = (raw) => {
  if (raw === undefined || raw.trim() === "") {
    return [];
  }
  /** @type {string[]} */
  const urls = [];
  for (const part of raw.split(",")) {
    const trimmed = part.trim();
    if (trimmed.length === 0) {
      continue;
    }
    urls.push(validateHttpsUrl(trimmed, "mirrorBaseUrl"));
  }
  return urls;
};

/**
 * Validate an ISO-8601 publication timestamp.
 * @param {string | undefined} rawPubDate Optional timestamp override.
 * @returns {string} Canonical ISO-8601 timestamp.
 */
const resolvePubDate = (rawPubDate) => {
  if (rawPubDate === undefined) {
    return new Date().toISOString();
  }
  const timestamp = Date.parse(rawPubDate);
  if (Number.isNaN(timestamp)) {
    throw new TypeError(`Invalid ISO-8601 pubDate: ${rawPubDate}`);
  }
  return new Date(timestamp).toISOString();
};

/**
 * Validate a relative POSIX artifact path against traversal or unsafe characters.
 * @param {string} relPath Relative artifact path.
 * @returns {string} Validated relative path.
 */
const validateRelativeArtifactPath = (relPath) => {
  if (
    relPath.length === 0 ||
    relPath.startsWith("/") ||
    relPath.includes("\\")
  ) {
    throw new Error(`Invalid artifact relative path: ${relPath}`);
  }
  if (hasUnsafeChar(relPath)) {
    throw new Error(
      `Artifact path must not contain whitespace or control chars: ${relPath}`
    );
  }
  for (const segment of relPath.split("/")) {
    if (segment === "" || segment === "." || segment === "..") {
      throw new Error(`Artifact path contains traversal segment: ${relPath}`);
    }
  }
  return relPath;
};

/**
 * Walk `artifactsDir` recursively without following symlinks.
 * @param {string} artifactsDir Directory holding release artifacts.
 * @returns {string[]} Sorted relative POSIX artifact paths.
 */
const collectArtifactPaths = (artifactsDir) => {
  const rootStat = fs.lstatSync(artifactsDir);
  if (!rootStat.isDirectory()) {
    throw new Error(`Artifacts path is not a directory: ${artifactsDir}`);
  }
  /** @type {string[]} */
  const collected = [];
  /**
   * @param {string} currentDir Current directory being scanned.
   * @param {string} prefix Relative POSIX prefix.
   */
  const walk = (currentDir, prefix) => {
    const entries = fs.readdirSync(currentDir, { withFileTypes: true });
    for (const entry of entries) {
      const absPath = path.join(currentDir, entry.name);
      const relPath = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
      const stat = fs.lstatSync(absPath);
      if (stat.isSymbolicLink()) {
        throw new Error(`Symlinks are forbidden in artifacts dir: ${relPath}`);
      }
      if (stat.isDirectory()) {
        walk(absPath, relPath);
      } else if (stat.isFile()) {
        collected.push(validateRelativeArtifactPath(relPath));
      } else {
        throw new Error(`Unsupported non-regular artifact entry: ${relPath}`);
      }
    }
  };
  walk(artifactsDir, "");
  return collected.toSorted(compareCodePoints);
};

/**
 * Compute lowercase hex SHA-256 and byte size in bounded chunks.
 * @param {string} filePath Absolute file path to hash.
 * @returns {{ sha256: string; sizeBytes: number }} Digest and byte length.
 */
const hashFile = (filePath) => {
  const hash = createHash("sha256");
  const buffer = Buffer.allocUnsafe(HASH_CHUNK_BYTES);
  const fd = fs.openSync(filePath, "r");
  let sizeBytes = 0;
  try {
    while (true) {
      const bytesRead = fs.readSync(fd, buffer, 0, buffer.length, null);
      if (bytesRead === 0) {
        break;
      }
      sizeBytes += bytesRead;
      hash.update(buffer.subarray(0, bytesRead));
    }
  } finally {
    fs.closeSync(fd);
  }
  return { sha256: hash.digest("hex"), sizeBytes };
};

/**
 * Infer CPU architecture from a release artifact filename.
 * @param {string} basename File basename.
 * @returns {string} Canonical architecture label.
 */
const inferArch = (basename) => {
  const lower = basename.toLowerCase();
  if (lower.includes("aarch64") || lower.includes("arm64")) {
    return "aarch64";
  }
  if (
    lower.includes("x86_64") ||
    lower.includes("x64") ||
    lower.includes("amd64")
  ) {
    return "x86_64";
  }
  if (lower.includes("i686") || lower.includes("x86")) {
    return "i686";
  }
  if (lower.includes("armv7")) {
    return "armv7";
  }
  return "unknown";
};

/**
 * Infer OS platform from a release artifact filename.
 * @param {string} basename File basename.
 * @returns {string} Canonical platform label.
 */
const inferPlatform = (basename) => {
  const lower = basename.toLowerCase();
  if (
    lower.endsWith(".app.tar.gz") ||
    lower.endsWith(".dmg") ||
    lower.includes("darwin") ||
    lower.includes("macos") ||
    lower.includes("apple-darwin")
  ) {
    return "darwin";
  }
  if (
    lower.endsWith(".nsis.zip") ||
    lower.endsWith(".msi.zip") ||
    lower.endsWith(".msi") ||
    lower.endsWith(".exe") ||
    lower.includes("windows") ||
    lower.includes("win32") ||
    lower.includes("pc-windows")
  ) {
    return "windows";
  }
  if (
    lower.endsWith(".appimage.tar.gz") ||
    lower.endsWith(".appimage") ||
    lower.endsWith(".deb") ||
    lower.endsWith(".rpm") ||
    lower.includes("linux") ||
    lower.includes("unknown-linux")
  ) {
    return "linux";
  }
  return "unknown";
};

/**
 * Classify a release artifact as `daemon`, `updater`, or `installer`.
 * Checks daemon prefix first so standalone Windows `maltord-*.exe` binaries are not treated as Tauri updaters.
 * @param {string} relPath Relative POSIX artifact path.
 * @returns {{ kind: "daemon" | "updater" | "installer"; platform: string; arch: string }} Classification metadata.
 */
export const classifyArtifact = (relPath) => {
  const basename = path.posix.basename(relPath);
  const arch = inferArch(basename);
  const platform = inferPlatform(basename);
  if (DAEMON_NAME_PATTERN.test(basename)) {
    return { kind: "daemon", platform, arch };
  }
  const lower = basename.toLowerCase();
  for (const spec of UPDATER_SUFFIXES) {
    if (lower.endsWith(spec.suffix.toLowerCase())) {
      return {
        kind: "updater",
        platform: platform === "unknown" ? spec.platform : platform,
        arch,
      };
    }
  }
  return { kind: "installer", platform, arch };
};

/**
 * Join a normalized HTTPS base URL and a relative POSIX artifact path.
 * @param {string} baseUrl Normalized HTTPS base URL.
 * @param {string} relPath Relative POSIX artifact path.
 * @returns {string} Full encoded artifact URL.
 */
const joinArtifactUrl = (baseUrl, relPath) => {
  const encoded = relPath
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");
  return `${baseUrl}/${encoded}`;
};

/**
 * Deduplicate HTTPS base URLs while preserving order (primary source first).
 * @param {string} primaryBaseUrl Primary HTTPS base URL.
 * @param {readonly string[]} mirrorBaseUrls Optional mirror HTTPS base URLs.
 * @returns {string[]} Deduplicated ordered source list.
 */
const buildOrderedSources = (primaryBaseUrl, mirrorBaseUrls) => {
  const primary = validateHttpsUrl(primaryBaseUrl, "primaryBaseUrl");
  /** @type {Set<string>} */
  const seen = new Set([primary]);
  const sources = [primary];
  for (const rawMirror of mirrorBaseUrls) {
    const mirror = validateHttpsUrl(rawMirror, "mirrorBaseUrl");
    if (!seen.has(mirror)) {
      seen.add(mirror);
      sources.push(mirror);
    }
  }
  return sources;
};

/**
 * Read and validate a Tauri updater signature file `<artifact>.sig`.
 * @param {string} artifactsDir Artifacts root directory.
 * @param {string} relPath Relative updater artifact path.
 * @returns {string} Trimmed signature string.
 */
const readUpdaterSignature = (artifactsDir, relPath) => {
  const sigRelPath = `${relPath}.sig`;
  const sigAbsPath = path.join(artifactsDir, sigRelPath);
  /** @type {fs.Stats} */
  let stat;
  try {
    stat = fs.lstatSync(sigAbsPath);
  } catch {
    throw new Error(
      `Missing signature file for updater artifact: ${sigRelPath}`
    );
  }
  if (stat.isSymbolicLink() || !stat.isFile()) {
    throw new Error(
      `Signature file must be a regular non-symlink file: ${sigRelPath}`
    );
  }
  const trimmed = fs.readFileSync(sigAbsPath, "utf-8").trim();
  if (trimmed.length === 0) {
    throw new Error(`Signature file is empty: ${sigRelPath}`);
  }
  return trimmed;
};

/**
 * Format a concise human-readable installer link label from an artifact filename.
 * @param {string} filename Artifact filename.
 * @returns {string} Concise installer label.
 */
const installerLinkLabel = (filename) => {
  const lower = filename.toLowerCase();
  if (lower.endsWith(".dmg")) {
    return ".dmg";
  }
  if (lower.endsWith(".deb")) {
    return ".deb";
  }
  if (lower.endsWith(".appimage")) {
    return ".AppImage";
  }
  if (lower.endsWith("-setup.exe") || lower.endsWith(".exe")) {
    return ".exe installer";
  }
  if (lower.endsWith(".msi")) {
    return ".msi";
  }
  return filename;
};

/**
 * Format a human-readable download guide Markdown section grouped by platform.
 * Hides internal updater archives (`.app.tar.gz`) and manifest JSON files from the primary desktop table.
 * @param {{
 *   version: string;
 *   artifacts: ReadonlyArray<{ name: string; kind: "daemon" | "updater" | "installer"; platform: string; arch: string; sizeBytes: number; sha256: string; urls: string[] }>;
 *   sha256sumsUrl: string;
 *   primaryBaseUrl: string;
 *   sources: readonly string[];
 * }} options Release notes rendering inputs.
 * @returns {string} Deterministic Markdown download guide.
 */
export const renderReleaseNotes = ({
  version,
  artifacts,
  sha256sumsUrl,
  primaryBaseUrl,
  sources,
}) => {
  const desktopRows = [
    {
      platform: "darwin",
      arch: "aarch64",
      osLabel: "macOS",
      archLabel: "Apple Silicon (aarch64)",
      preferredSuffixes: [".dmg"],
    },
    {
      platform: "darwin",
      arch: "x86_64",
      osLabel: "macOS",
      archLabel: "Intel Mac (x86_64)",
      preferredSuffixes: [".dmg"],
    },
    {
      platform: "windows",
      arch: "x86_64",
      osLabel: "Windows",
      archLabel: "x64 (x86_64)",
      preferredSuffixes: ["-setup.exe", ".exe", ".msi"],
    },
    {
      platform: "windows",
      arch: "aarch64",
      osLabel: "Windows",
      archLabel: "ARM64 (aarch64)",
      preferredSuffixes: ["-setup.exe", ".exe", ".msi"],
    },
    {
      platform: "linux",
      arch: "x86_64",
      osLabel: "Linux",
      archLabel: "x64 (amd64 / x86_64)",
      preferredSuffixes: [".deb", ".AppImage"],
    },
    {
      platform: "linux",
      arch: "aarch64",
      osLabel: "Linux",
      archLabel: "ARM64 (arm64 / aarch64)",
      preferredSuffixes: [".deb", ".AppImage"],
    },
  ];

  const desktopArtifacts = artifacts.filter((item) => item.kind !== "daemon");
  const daemonArtifacts = artifacts.filter((item) => item.kind === "daemon");

  /** @type {string[]} */
  const lines = [`## Downloads (v${version})`, ""];

  /** @type {string[]} */
  const desktopTableLines = [];
  for (const row of desktopRows) {
    const matches = desktopArtifacts.filter(
      (item) => item.platform === row.platform && item.arch === row.arch
    );
    /** @type {string[]} */
    const links = [];
    /** @type {Set<string>} */
    const usedNames = new Set();
    for (const suffix of row.preferredSuffixes) {
      const hit = matches.find(
        (item) =>
          !usedNames.has(item.name) &&
          item.name.toLowerCase().endsWith(suffix.toLowerCase())
      );
      if (hit !== undefined && hit.urls[0] !== undefined) {
        usedNames.add(hit.name);
        links.push(`[${installerLinkLabel(hit.name)}](${hit.urls[0]})`);
      }
    }
    if (links.length > 0) {
      desktopTableLines.push(
        `| **${row.osLabel}** | ${row.archLabel} | ${links.join(" · ")} |`
      );
    }
  }

  if (desktopTableLines.length > 0) {
    lines.push(
      "### Desktop App (Maltor)",
      "",
      "| Platform | Architecture | Installer |",
      "| --- | --- | --- |",
      ...desktopTableLines,
      ""
    );
  }

  const daemonOrder = [
    {
      platform: "darwin",
      arch: "aarch64",
      label: "macOS — Apple Silicon (aarch64)",
    },
    { platform: "darwin", arch: "x86_64", label: "macOS — Intel (x86_64)" },
    { platform: "windows", arch: "x86_64", label: "Windows — x64 (x86_64)" },
    {
      platform: "windows",
      arch: "aarch64",
      label: "Windows — ARM64 (aarch64)",
    },
    { platform: "linux", arch: "x86_64", label: "Linux — x64 (x86_64)" },
    { platform: "linux", arch: "aarch64", label: "Linux — ARM64 (aarch64)" },
  ];

  /** @type {string[]} */
  const daemonTableLines = [];
  /** @type {Set<string>} */
  const listedDaemons = new Set();
  for (const target of daemonOrder) {
    const hit = daemonArtifacts.find(
      (item) =>
        !listedDaemons.has(item.name) &&
        item.platform === target.platform &&
        item.arch === target.arch
    );
    if (hit !== undefined && hit.urls[0] !== undefined) {
      listedDaemons.add(hit.name);
      daemonTableLines.push(
        `| ${target.label} | [\`${hit.name}\`](${hit.urls[0]}) |`
      );
    }
  }
  for (const item of daemonArtifacts) {
    if (!listedDaemons.has(item.name) && item.urls[0] !== undefined) {
      daemonTableLines.push(
        `| ${item.platform} — ${item.arch} | [\`${item.name}\`](${item.urls[0]}) |`
      );
    }
  }

  if (daemonTableLines.length > 0) {
    lines.push(
      "<details>",
      "<summary><strong>Standalone Daemon (<code>maltord</code> with embedded Web UI)</strong></summary>",
      "",
      "| Target | Archive |",
      "| --- | --- |",
      ...daemonTableLines,
      "",
      "</details>",
      ""
    );
  }

  const mirrorNote =
    sources.length > 1
      ? ` · Mirrors: [\`download-manifest.json\`](${primaryBaseUrl}/download-manifest.json)`
      : "";
  lines.push(
    `> Verify downloads with [\`SHA256SUMS\`](${sha256sumsUrl}) (\`sha256sum -c SHA256SUMS\` or \`shasum -a 256 -c SHA256SUMS\`)${mirrorNote}.`,
    ""
  );

  return lines.join("\n");
};

/**
 * Generate deterministic `SHA256SUMS`, Tauri v2 `latest.json`, `download-manifest.json`, and `release-notes.md`.
 * @param {{
 *   version: string;
 *   artifactsDir: string;
 *   outDir: string;
 *   primaryBaseUrl: string;
 *   mirrorBaseUrls?: readonly string[];
 *   notes?: string;
 *   pubDate?: string | undefined;
 * }} options Manifest generation options.
 * @returns {{
 *   sha256sumsPath: string;
 *   latestJsonPath: string;
 *   downloadManifestPath: string;
 *   releaseNotesPath: string;
 *   sha256sums: string;
 *   releaseNotes: string;
 *   updaterManifest: { version: string; notes: string; pub_date: string; platforms: Record<string, { signature: string; url: string }> };
 *   downloadManifest: {
 *     version: string;
 *     pubDate: string;
 *     sha256sumsUrl: string;
 *     sources: string[];
 *     artifacts: Array<{ name: string; kind: "daemon" | "updater" | "installer"; platform: string; arch: string; sizeBytes: number; sha256: string; urls: string[] }>;
 *   };
 * }} Generated manifest contents and output file paths.
 */
export const generateReleaseManifests = (options) => {
  const version = validateSemver(options.version);
  const pubDate = resolvePubDate(options.pubDate);
  const notes = options.notes ?? "";
  const sources = buildOrderedSources(
    options.primaryBaseUrl,
    options.mirrorBaseUrls ?? []
  );
  const [primaryBaseUrl] = sources;
  if (primaryBaseUrl === undefined) {
    throw new Error("primaryBaseUrl is required.");
  }

  const resolvedArtifactsDir = path.resolve(options.artifactsDir);
  const allRelPaths = collectArtifactPaths(resolvedArtifactsDir);
  const hashableRelPaths = allRelPaths.filter((relPath) => {
    const basename = path.posix.basename(relPath);
    return !basename.endsWith(".sig") && !EXCLUDED_BASENAMES.has(basename);
  });
  if (hashableRelPaths.length === 0) {
    throw new Error(
      `No release artifacts found in directory: ${resolvedArtifactsDir}`
    );
  }

  /** @type {Array<{ name: string; kind: "daemon" | "updater" | "installer"; platform: string; arch: string; sizeBytes: number; sha256: string; urls: string[] }>} */
  const artifacts = [];
  /** @type {string[]} */
  const sumLines = [];
  /** @type {Map<string, { signature: string; url: string }>} */
  const platformMap = new Map();

  for (const relPath of hashableRelPaths) {
    const absPath = path.join(resolvedArtifactsDir, relPath);
    const { sha256, sizeBytes } = hashFile(absPath);
    const { kind, platform, arch } = classifyArtifact(relPath);
    sumLines.push(`${sha256}  ${relPath}`);
    artifacts.push({
      name: relPath,
      kind,
      platform,
      arch,
      sizeBytes,
      sha256,
      urls: sources.map((baseUrl) => joinArtifactUrl(baseUrl, relPath)),
    });

    if (kind === "updater") {
      if (platform === "unknown" || arch === "unknown") {
        throw new Error(
          `Cannot determine updater platform/arch key for artifact: ${relPath}`
        );
      }
      const platformKey = `${platform}-${arch}`;
      if (platformMap.has(platformKey)) {
        throw new Error(
          `Duplicate updater platform "${platformKey}" encountered for: ${relPath}`
        );
      }
      const signature = readUpdaterSignature(resolvedArtifactsDir, relPath);
      platformMap.set(platformKey, {
        signature,
        url: joinArtifactUrl(primaryBaseUrl, relPath),
      });
    }
  }

  /** @type {Record<string, { signature: string; url: string }>} */
  const platforms = {};
  const sortedPlatformKeys = [...platformMap.keys()].toSorted(
    compareCodePoints
  );
  for (const key of sortedPlatformKeys) {
    const entry = platformMap.get(key);
    if (entry !== undefined) {
      platforms[key] = entry;
    }
  }

  const sha256sums = `${sumLines.join("\n")}\n`;
  const updaterManifest = {
    version,
    notes,
    pub_date: pubDate,
    platforms,
  };
  const downloadManifest = {
    version,
    pubDate,
    sha256sumsUrl: `${primaryBaseUrl}/SHA256SUMS`,
    sources,
    artifacts,
  };

  const releaseNotes = renderReleaseNotes({
    version,
    artifacts,
    sha256sumsUrl: downloadManifest.sha256sumsUrl,
    primaryBaseUrl,
    sources,
  });

  const resolvedOutDir = path.resolve(options.outDir);
  fs.mkdirSync(resolvedOutDir, { recursive: true });
  const sha256sumsPath = path.join(resolvedOutDir, "SHA256SUMS");
  const latestJsonPath = path.join(resolvedOutDir, "latest.json");
  const downloadManifestPath = path.join(
    resolvedOutDir,
    "download-manifest.json"
  );
  const releaseNotesPath = path.join(resolvedOutDir, "release-notes.md");

  fs.writeFileSync(sha256sumsPath, sha256sums, "utf-8");
  fs.writeFileSync(
    latestJsonPath,
    `${JSON.stringify(updaterManifest, null, 2)}\n`,
    "utf-8"
  );
  fs.writeFileSync(
    downloadManifestPath,
    `${JSON.stringify(downloadManifest, null, 2)}\n`,
    "utf-8"
  );
  fs.writeFileSync(releaseNotesPath, releaseNotes, "utf-8");

  return {
    sha256sumsPath,
    latestJsonPath,
    downloadManifestPath,
    releaseNotesPath,
    sha256sums,
    releaseNotes,
    updaterManifest,
    downloadManifest,
  };
};

/**
 * Parse CLI flags for `scripts/release/manifest.mjs`.
 * @param {readonly string[]} argv CLI arguments slice.
 * @param {string | undefined} envMirrors Comma-separated env mirror URLs.
 * @returns {{
 *   version: string;
 *   artifactsDir: string;
 *   outDir: string;
 *   primaryBaseUrl: string;
 *   mirrorBaseUrls: string[];
 *   notes: string;
 *   pubDate: string | undefined;
 * }} Parsed CLI options.
 */
const parseCliOptions = (argv, envMirrors) => {
  /** @type {string | undefined} */
  let version;
  /** @type {string | undefined} */
  let artifactsDir;
  /** @type {string | undefined} */
  let outDir;
  /** @type {string | undefined} */
  let primaryBaseUrl;
  /** @type {string[]} */
  const mirrorBaseUrls = parseMirrorBaseUrls(envMirrors);
  /** @type {string} */
  let notes = "";
  /** @type {string | undefined} */
  let pubDate;

  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    const value = argv[i + 1];
    if (flag === undefined || value === undefined) {
      throw new Error(`Missing value for flag: ${String(flag)}`);
    }
    i += 1;
    switch (flag) {
      case "--version": {
        version = value;
        break;
      }
      case "--artifacts-dir": {
        artifactsDir = value;
        break;
      }
      case "--out-dir": {
        outDir = value;
        break;
      }
      case "--primary-base-url": {
        primaryBaseUrl = value;
        break;
      }
      case "--mirror-base-url": {
        mirrorBaseUrls.push(validateHttpsUrl(value, "mirrorBaseUrl"));
        break;
      }
      case "--notes": {
        notes = value;
        break;
      }
      case "--pub-date": {
        pubDate = value;
        break;
      }
      default: {
        throw new Error(`Unknown CLI flag: ${flag}`);
      }
    }
  }

  if (
    version === undefined ||
    artifactsDir === undefined ||
    outDir === undefined ||
    primaryBaseUrl === undefined
  ) {
    throw new Error(
      "Usage: node scripts/release/manifest.mjs --version <semver> --artifacts-dir <dir> --out-dir <dir> --primary-base-url <https://...> [--mirror-base-url <https://...>] [--notes <text>] [--pub-date <iso>]"
    );
  }

  return {
    version,
    artifactsDir,
    outDir,
    primaryBaseUrl,
    mirrorBaseUrls,
    notes,
    pubDate,
  };
};

if (import.meta.main) {
  try {
    const options = parseCliOptions(
      process.argv.slice(2),
      process.env.MALTOR_DOWNLOAD_MIRROR_URLS
    );
    const result = generateReleaseManifests(options);
    process.stdout.write(
      `Generated release manifests: ${result.sha256sumsPath}, ${result.latestJsonPath}, ${result.downloadManifestPath}, ${result.releaseNotesPath}\n`
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`${message}\n`);
    process.exitCode = 1;
  }
}
