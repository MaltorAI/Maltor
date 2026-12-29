import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";

// Keep scripts/release.mjs zero-dependency (node:* built-ins only) because
// `.github/workflows/release.yml` runs it in `verify-manifests` without `node_modules`.
const MAX_SEMVER_LENGTH = 256;
const STRICT_SEMVER_RE =
  /^(?<major>0|[1-9]\d*)\.(?<minor>0|[1-9]\d*)\.(?<patch>0|[1-9]\d*)(?:-(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*))*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/u;

const EXCLUDED_FILES = new Set(["SHA256SUMS", "release-notes.md"]);
const LATEST_YML_RE = /^latest(?:-[a-z0-9-]+)?\.ya?ml$/iu;
const DAEMON_RE = /^maltord[-_.]/iu;
const BLOCKMAP_RE = /\.blockmap$/iu;
const ZIP_RE = /\.zip$/iu;
const EXE_RE = /\.exe$/iu;
const APPIMAGE_RE = /\.appimage$/iu;
/** @type {readonly [string, RegExp][]} */
const EXPLICIT_PLAT_RE = [
  ["darwin", /(?:\.dmg|darwin|macos)/iu],
  ["windows", /(?:\.msi|windows|win32)/iu],
  ["linux", /(?:\.appimage|\.deb|\.rpm|linux)/iu],
];
/** @type {readonly [string, RegExp][]} */
const ARCH_RE = [
  ["arm64", /aarch64|arm64/iu],
  ["x64", /x86_64|x64|amd64/iu],
];
/** @type {readonly { file: string; keys: readonly string[] }[]} */
const FEED_GROUPS = [
  { file: "latest-mac.yml", keys: ["darwin-arm64", "darwin-x64"] },
  { file: "latest.yml", keys: ["windows-x64", "windows-arm64"] },
  { file: "latest-linux.yml", keys: ["linux-x64"] },
  { file: "latest-linux-arm64.yml", keys: ["linux-arm64"] },
];
/** @type {Record<string, string>} */
const LBL = { ".appimage": ".AppImage", ".exe": ".exe installer" };
const PLATFORMS = [
  "darwin-arm64|macOS|Apple Silicon (arm64)|Apple Silicon (arm64)|.dmg",
  "darwin-x64|macOS|Intel Mac (x64)|Intel (x64)|.dmg",
  "windows-x64|Windows|x64|x64|-setup.exe,.exe",
  "windows-arm64|Windows|ARM64 (arm64)|ARM64 (arm64)|-setup.exe,.exe",
  "linux-x64|Linux|x64 (amd64)|x64|.deb,.AppImage",
  "linux-arm64|Linux|ARM64 (arm64)|ARM64 (arm64)|.deb,.AppImage",
].map((row) => {
  const [key = "", os = "", arch = "", dArch = "", sfx = ""] = row.split("|");
  return { key, os, arch, dArch, suffixes: sfx.split(",") };
});
const FLAGS =
  "version artifacts-dir out-dir primary-base-url feed-url-prefix pub-date expect-platforms expect-daemons";
const USAGE =
  "Usage: node scripts/release.mjs --version <semver> --artifacts-dir <dir> --out-dir <dir> --primary-base-url <https://...> [--feed-url-prefix <prefix>] [--pub-date <iso>] [--expect-platforms <keys>] [--expect-daemons <keys>]";
const STREAM_CHUNK_BYTES = 65_536;

/**
 * Stream a file in bounded 64 KiB chunks to compute SHA-256 and optional SHA-512
 * in a single pass without loading multi-hundred-MB installers into RAM.
 * @param {string} absPath Absolute path to the artifact file.
 * @param {boolean} withSha512 Whether to compute base64 SHA-512 alongside SHA-256.
 * @returns {{ sha256: string; sha512: string | undefined; size: number }} Computed digests and byte length.
 */
const hashFileStreaming = (absPath, withSha512) => {
  const sha256 = createHash("sha256");
  const sha512 = withSha512 ? createHash("sha512") : null;
  const chunk = Buffer.allocUnsafe(STREAM_CHUNK_BYTES);
  let size = 0;
  const fd = fs.openSync(absPath, "r");
  try {
    for (;;) {
      const bytesRead = fs.readSync(fd, chunk, 0, chunk.length, null);
      if (bytesRead === 0) {
        break;
      }
      const slice = chunk.subarray(0, bytesRead);
      sha256.update(slice);
      if (sha512 !== null) {
        sha512.update(slice);
      }
      size += bytesRead;
    }
  } finally {
    fs.closeSync(fd);
  }
  return {
    sha256: sha256.digest("hex"),
    sha512: sha512 === null ? undefined : sha512.digest("base64"),
    size,
  };
};

/** @typedef {"daemon" | "updater" | "installer" | "meta"} ArtifactKind */
/** @typedef {{ name: string; kind: ArtifactKind; key: string; url: string }} Artifact */
/** @typedef {{ url: string; sha512: string; size: number }} FeedFile */
/** @typedef {{ version: string; files: FeedFile[]; path: string; sha512: string; releaseDate: string }} UpdaterFeed */

/** @param {string} a @param {string} b @returns {number} */
const cmp = (a, b) => (a < b ? -1 : Number(a > b));
/** @param {string} s @returns {boolean} */
const hasUnsafe = (s) =>
  /\s/u.test(s) || Buffer.from(s).some((b) => b <= 0x1f || b === 0x7f);
/** @param {string} rel @returns {string} */
const encodeRelPath = (rel) => rel.split("/").map(encodeURIComponent).join("/");
/** @param {string} base @returns {boolean} */
const isExcluded = (base) =>
  EXCLUDED_FILES.has(base) || LATEST_YML_RE.test(base);

/** @param {string} version @returns {string} */
export const validateSemver = (version) => {
  if (version.length === 0 || version.length > MAX_SEMVER_LENGTH) {
    throw new Error(`Invalid semver version: ${version}`);
  }
  const match = STRICT_SEMVER_RE.exec(version);
  if (match === null || match.groups === undefined) {
    throw new Error(`Invalid semver version: ${version}`);
  }
  const { major = "", minor = "", patch = "" } = match.groups;
  const parts = [Number(major), Number(minor), Number(patch)];
  if (!parts.every((part) => Number.isSafeInteger(part))) {
    throw new Error(`Invalid semver version: ${version}`);
  }
  return version;
};

/** @param {string} rawUrl @param {string} [label] @returns {string} */
export const validateHttpsUrl = (rawUrl, label = "primaryBaseUrl") => {
  if (rawUrl.length === 0 || rawUrl.length > 2048 || hasUnsafe(rawUrl)) {
    throw new Error(`${label} must be a valid HTTPS URL.`);
  }
  let u;
  try {
    u = new URL(rawUrl);
  } catch {
    throw new Error(`${label} is not a valid URL: ${rawUrl}`);
  }
  const bad = [u.username, u.password, u.search, u.hash].some((x) => x !== "");
  if (u.protocol !== "https:" || u.hostname === "" || bad) {
    throw new Error(`${label} must be a clean https:// URL.`);
  }
  return rawUrl.replace(/\/+$/u, "");
};

/**
 * Validate and normalize an optional relative URL prefix for `electron-updater` feeds
 * (e.g. `"v1.0.0/"` for Cloudflare R2 root manifests pointing at versioned objects).
 * @param {string} [rawPrefix] Relative prefix string.
 * @returns {string} Normalized empty string or relative prefix ending with `/`.
 */
export const validateFeedUrlPrefix = (rawPrefix = "") => {
  if (rawPrefix === "") {
    return "";
  }
  if (hasUnsafe(rawPrefix) || /^\/|[\\?#]|:\/\//u.test(rawPrefix)) {
    throw new Error(`Invalid feedUrlPrefix: ${rawPrefix}`);
  }
  const trimmed = rawPrefix.endsWith("/") ? rawPrefix.slice(0, -1) : rawPrefix;
  const segments = trimmed.split("/");
  const badSeg = segments.some((s) => s === "" || s === "." || s === "..");
  if (trimmed === "" || badSeg) {
    throw new Error(`Invalid feedUrlPrefix: ${rawPrefix}`);
  }
  return `${segments.map(encodeURIComponent).join("/")}/`;
};

/** @param {string} rootDir @returns {string[]} */
const collectFiles = (rootDir) => {
  if (!fs.lstatSync(rootDir).isDirectory()) {
    throw new Error(`Artifacts path is not a directory: ${rootDir}`);
  }
  /** @type {string[]} */
  const files = [];
  for (const e of fs.readdirSync(rootDir, {
    recursive: true,
    withFileTypes: true,
  })) {
    const abs = path.join(e.parentPath, e.name);
    const rel = path.relative(rootDir, abs).split(path.sep).join("/");
    const st = fs.lstatSync(abs);
    if (st.isSymbolicLink()) {
      throw new Error(`Symlinks are forbidden in artifacts dir: ${rel}`);
    }
    if (st.isDirectory()) {
      continue;
    }
    const bad = rel.split("/").some((s) => s === "" || s === "." || s === "..");
    if (!st.isFile() || hasUnsafe(rel) || rel.includes("\\") || bad) {
      throw new Error(`Unsafe or non-regular artifact entry: ${rel}`);
    }
    files.push(rel);
  }
  return files.toSorted(cmp);
};

/** @param {string} rel @returns {{ kind: ArtifactKind; platform: string; arch: string }} */
const classify = (rel) => {
  const b = path.posix.basename(rel);
  const arch = ARCH_RE.find(([, re]) => re.test(b))?.[0] ?? "unknown";
  const explicitPlat = EXPLICIT_PLAT_RE.find(([, re]) => re.test(b))?.[0];
  // Check daemon prefix first so Windows `maltord-*.exe` / `.zip` is never classified as a desktop updater.
  if (DAEMON_RE.test(b)) {
    return { kind: "daemon", platform: explicitPlat ?? "unknown", arch };
  }
  if (BLOCKMAP_RE.test(b)) {
    return { kind: "meta", platform: explicitPlat ?? "unknown", arch };
  }
  if (APPIMAGE_RE.test(b)) {
    return { kind: "updater", platform: "linux", arch };
  }
  if (
    ZIP_RE.test(b) &&
    (explicitPlat === undefined || explicitPlat === "darwin")
  ) {
    return { kind: "updater", platform: "darwin", arch };
  }
  if (
    EXE_RE.test(b) &&
    (explicitPlat === undefined || explicitPlat === "windows")
  ) {
    return { kind: "updater", platform: "windows", arch };
  }
  return { kind: "installer", platform: explicitPlat ?? "unknown", arch };
};

/** @param {UpdaterFeed} feed @returns {string} */
const renderFeedYaml = (feed) => {
  const lines = [
    `version: ${JSON.stringify(feed.version)}`,
    "files:",
    ...feed.files.flatMap((f) => [
      `  - url: ${JSON.stringify(f.url)}`,
      `    sha512: ${JSON.stringify(f.sha512)}`,
      `    size: ${String(f.size)}`,
    ]),
    `path: ${JSON.stringify(feed.path)}`,
    `sha512: ${JSON.stringify(feed.sha512)}`,
    `releaseDate: ${JSON.stringify(feed.releaseDate)}`,
  ];
  return `${lines.join("\n")}\n`;
};

/** @param {string} name @returns {string} */
const fmtLabel = (name) => {
  const m = /\.(?:dmg|deb|appimage|exe)$/iu.exec(name);
  const ext = m === null ? "" : m[0].toLowerCase();
  return LBL[ext] ?? (ext || name);
};

/** @param {readonly Artifact[]} list @param {(a: Artifact) => boolean} pred @param {Set<string>} used @returns {Artifact | undefined} */
const take = (list, pred, used) => {
  const hit = list.find((a) => pred(a) && !used.has(a.name));
  if (hit !== undefined) {
    used.add(hit.name);
  }
  return hit;
};
/** @param {string} ver @param {readonly Artifact[]} list @param {string} baseUrl @returns {string} */
const renderNotes = (ver, list, baseUrl) => {
  // Hide internal macOS .zip updater archives and .blockmap files from the user-facing download table.
  const desk = list.filter(
    (a) =>
      a.kind !== "daemon" &&
      a.kind !== "meta" &&
      !ZIP_RE.test(path.posix.basename(a.name))
  );
  const daem = list.filter((a) => a.kind === "daemon");
  const dRows = PLATFORMS.flatMap((p) => {
    /** @type {Set<string>} */
    const used = new Set();
    const links = p.suffixes.flatMap((sfx) => {
      const low = sfx.toLowerCase();
      const hit = take(
        desk,
        (a) => a.key === p.key && a.name.toLowerCase().endsWith(low),
        used
      );
      return hit === undefined ? [] : [`[${fmtLabel(hit.name)}](${hit.url})`];
    });
    const row = `| **${p.os}** | ${p.arch} | ${links.join(" · ")} |`;
    return links.length > 0 ? [row] : [];
  });
  /** @type {Set<string>} */
  const seen = new Set();
  const mRows = PLATFORMS.flatMap((p) => {
    const hit = take(daem, (a) => a.key === p.key, seen);
    return hit === undefined
      ? []
      : [`| ${p.os} — ${p.dArch} | [\`${hit.name}\`](${hit.url}) |`];
  });
  for (const a of daem.filter((x) => !seen.has(x.name))) {
    mRows.push(`| ${a.key} | [\`${a.name}\`](${a.url}) |`);
  }
  const dHdr =
    "### Desktop App (Maltor)\n\n| Platform | Architecture | Installer |\n| --- | --- | --- |";
  const mHdr =
    "<details>\n<summary><strong>Standalone Daemon (<code>maltord</code> with embedded Web UI)</strong></summary>\n\n| Target | Archive |\n| --- | --- |";
  const sum = `> Verify downloads with [\`SHA256SUMS\`](${baseUrl}/SHA256SUMS) (\`sha256sum -c SHA256SUMS\` or \`shasum -a 256 -c SHA256SUMS\`).`;
  const parts = [
    `## Downloads (v${ver})`,
    ...(dRows.length > 0 ? [`${dHdr}\n${dRows.join("\n")}`] : []),
    ...(mRows.length > 0 ? [`${mHdr}\n${mRows.join("\n")}\n\n</details>`] : []),
    sum,
  ];
  return `${parts.join("\n\n")}\n`;
};

/**
 * Validate and index a single classified daemon or updater artifact.
 * @param {{ rel: string; encodedRel: string; kind: ArtifactKind; platform: string; arch: string; key: string; feedPrefix: string; hashed: { sha512: string | undefined; size: number }; updaterMap: Map<string, FeedFile>; daemonKeys: Set<string> }} entry Classified artifact details.
 */
const indexReleaseArtifact = (entry) => {
  const {
    rel,
    encodedRel,
    kind,
    platform,
    arch,
    key,
    feedPrefix,
    hashed,
    updaterMap,
    daemonKeys,
  } = entry;
  if (kind === "daemon") {
    if (platform !== "unknown" && arch !== "unknown") {
      if (daemonKeys.has(key)) {
        throw new Error(`Duplicate daemon platform "${key}" for: ${rel}`);
      }
      daemonKeys.add(key);
    }
    return;
  }
  if (kind !== "updater") {
    return;
  }
  if (platform === "unknown" || arch === "unknown") {
    throw new Error(`Cannot determine updater platform/arch for: ${rel}`);
  }
  // `electron-updater` MacUpdater.js:31 checks lowercase substring "arm64" to pick Apple Silicon builds.
  if (key === "darwin-arm64" && !path.posix.basename(rel).includes("arm64")) {
    throw new Error(
      `macOS arm64 updater filename must include "arm64": ${rel}`
    );
  }
  if (updaterMap.has(key)) {
    throw new Error(`Duplicate updater platform "${key}" for: ${rel}`);
  }
  updaterMap.set(key, {
    url: `${feedPrefix}${encodedRel}`,
    sha512: hashed.sha512 ?? "",
    size: hashed.size,
  });
};

/**
 * Generate deterministic `SHA256SUMS`, `electron-updater` channel YAML manifests
 * (`latest-mac.yml`, `latest.yml`, `latest-linux.yml`, `latest-linux-arm64.yml`),
 * and user-facing `release-notes.md`.
 * @param {{ version: string; artifactsDir: string; outDir: string; primaryBaseUrl: string; feedUrlPrefix?: string | undefined; pubDate?: string | undefined; expectPlatforms?: readonly string[] | undefined; expectDaemons?: readonly string[] | undefined }} opts Release options.
 * @returns {{ sha256sumsPath: string; releaseNotesPath: string; feedPaths: Record<string, string>; sha256sums: string; feeds: Record<string, UpdaterFeed>; releaseNotes: string }} Written paths and contents.
 */
export const generateReleaseArtifacts = (opts) => {
  const version = validateSemver(opts.version);
  const baseUrl = validateHttpsUrl(opts.primaryBaseUrl, "primaryBaseUrl");
  const feedPrefix = validateFeedUrlPrefix(opts.feedUrlPrefix ?? "");
  const ts = opts.pubDate === undefined ? Date.now() : Date.parse(opts.pubDate);
  if (!Number.isFinite(ts)) {
    throw new TypeError(`Invalid pubDate ISO timestamp: ${opts.pubDate}`);
  }
  const releaseDate = new Date(ts).toISOString();
  const dir = path.resolve(opts.artifactsDir);
  const hashable = collectFiles(dir).filter(
    (rel) => !isExcluded(path.posix.basename(rel))
  );
  if (hashable.length === 0) {
    throw new Error(`No release artifacts found in directory: ${dir}`);
  }
  /** @type {Artifact[]} */
  const artifacts = [];
  /** @type {string[]} */
  const sumLines = [];
  /** @type {Map<string, FeedFile>} */
  const updaterMap = new Map();
  /** @type {Set<string>} */
  const daemonKeys = new Set();
  for (const rel of hashable) {
    const encodedRel = encodeRelPath(rel);
    const url = `${baseUrl}/${encodedRel}`;
    const { kind, platform, arch } = classify(rel);
    const key = `${platform}-${arch}`;
    const hashed = hashFileStreaming(path.join(dir, rel), kind === "updater");
    sumLines.push(`${hashed.sha256}  ${rel}`);
    artifacts.push({ name: rel, kind, key, url });
    indexReleaseArtifact({
      rel,
      encodedRel,
      kind,
      platform,
      arch,
      key,
      feedPrefix,
      hashed,
      updaterMap,
      daemonKeys,
    });
  }
  const miss = (opts.expectPlatforms ?? []).filter((k) => !updaterMap.has(k));
  if (miss.length > 0) {
    throw new Error(`Missing required updater platform(s): ${miss.join(", ")}`);
  }
  const missDaemons = (opts.expectDaemons ?? []).filter(
    (k) => !daemonKeys.has(k)
  );
  if (missDaemons.length > 0) {
    throw new Error(
      `Missing required daemon archive(s): ${missDaemons.join(", ")}`
    );
  }
  /** @type {Record<string, UpdaterFeed>} */
  const feeds = {};
  for (const group of FEED_GROUPS) {
    // Preserve FEED_GROUPS priority order so latest-mac.yml defaults to darwin-arm64
    // and latest.yml deterministically defaults to windows-x64 as the fallback primary path.
    const files = group.keys.flatMap((k) => {
      const entry = updaterMap.get(k);
      return entry === undefined ? [] : [entry];
    });
    const [primary] = files;
    if (primary === undefined) {
      continue;
    }
    feeds[group.file] = {
      version,
      files,
      path: primary.url,
      sha512: primary.sha512,
      releaseDate,
    };
  }
  const sha256sums = `${sumLines.join("\n")}\n`;
  const releaseNotes = renderNotes(version, artifacts, baseUrl);
  const outDir = path.resolve(opts.outDir);
  fs.mkdirSync(outDir, { recursive: true });
  /** @param {string} n @param {string} d @returns {string} */
  const put = (n, d) => {
    const p = path.join(outDir, n);
    fs.writeFileSync(p, d);
    return p;
  };
  /** @type {Record<string, string>} */
  const feedPaths = {};
  for (const [fileName, feed] of Object.entries(feeds)) {
    feedPaths[fileName] = put(fileName, renderFeedYaml(feed));
  }
  return {
    sha256sumsPath: put("SHA256SUMS", sha256sums),
    releaseNotesPath: put("release-notes.md", releaseNotes),
    feedPaths,
    sha256sums,
    feeds,
    releaseNotes,
  };
};

if (import.meta.main) {
  try {
    /** @type {Record<string, { type: "string" }>} */
    const options = Object.fromEntries(
      FLAGS.split(" ").map((k) => [k, { type: "string" }])
    );
    const args = process.argv.slice(2);
    const { values: v } = parseArgs({ args, strict: true, options });
    /** @param {string} k @returns {string | undefined} */
    const opt = (k) => (typeof v[k] === "string" ? v[k] : undefined);
    /** @param {string} k @returns {string} */
    const req = (k) => {
      const val = opt(k);
      if (val === undefined) {
        throw new TypeError(USAGE);
      }
      return val;
    };
    const res = generateReleaseArtifacts({
      version: req("version"),
      artifactsDir: req("artifacts-dir"),
      outDir: req("out-dir"),
      primaryBaseUrl: req("primary-base-url"),
      feedUrlPrefix: opt("feed-url-prefix"),
      pubDate: opt("pub-date"),
      expectPlatforms: opt("expect-platforms")
        ?.split(",")
        .map((s) => s.trim())
        .filter(Boolean),
      expectDaemons: opt("expect-daemons")
        ?.split(",")
        .map((s) => s.trim())
        .filter(Boolean),
    });
    const out = [
      res.sha256sumsPath,
      ...Object.values(res.feedPaths),
      res.releaseNotesPath,
    ];
    process.stdout.write(`Generated: ${out.join(", ")}\n`);
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    process.stderr.write(`${msg}\n`);
    process.exitCode = 1;
  }
}
