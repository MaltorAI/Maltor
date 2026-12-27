import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";

const SEMVER_RE =
  /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/u;
const EXCLUDED = new Set(["SHA256SUMS", "latest.json", "release-notes.md"]);
const DAEMON_RE = /^maltord[-_.]/iu;
const UPDATER_RE =
  /\.(?:app\.tar\.gz|nsis\.zip|msi\.zip|msi|exe|appimage(?:\.tar\.gz)?)$/iu;
/** @type {readonly [string, RegExp][]} */
const PLAT_RE = [
  ["darwin", /(?:\.app\.tar\.gz|\.dmg|darwin|macos)/iu],
  ["windows", /(?:\.nsis\.zip|\.msi(?:\.zip)?|\.exe|windows|win32)/iu],
  ["linux", /(?:\.appimage(?:\.tar\.gz)?|\.deb|\.rpm|linux)/iu],
];
/** @type {readonly [string, RegExp][]} */
const ARCH_RE = [
  ["aarch64", /aarch64|arm64/iu],
  ["x86_64", /x86_64|x64|amd64/iu],
];
/** @type {Record<string, string>} */
const LBL = { ".appimage": ".AppImage", ".exe": ".exe installer" };
const PLATFORMS = [
  "darwin-aarch64|macOS|Apple Silicon (aarch64)|Apple Silicon (aarch64)|.dmg",
  "darwin-x86_64|macOS|Intel Mac (x86_64)|Intel (x86_64)|.dmg",
  "windows-x86_64|Windows|x64 (x86_64)|x64 (x86_64)|-setup.exe,.exe,.msi",
  "windows-aarch64|Windows|ARM64 (aarch64)|ARM64 (aarch64)|-setup.exe,.exe,.msi",
  "linux-x86_64|Linux|x64 (amd64 / x86_64)|x64 (x86_64)|.deb,.AppImage",
  "linux-aarch64|Linux|ARM64 (arm64 / aarch64)|ARM64 (aarch64)|.deb,.AppImage",
].map((row) => {
  const [key = "", os = "", arch = "", dArch = "", sfx = ""] = row.split("|");
  return { key, os, arch, dArch, suffixes: sfx.split(",") };
});
const FLAGS =
  "version artifacts-dir out-dir primary-base-url notes pub-date expect-platforms";
const USAGE =
  "Usage: node scripts/release.mjs --version <semver> --artifacts-dir <dir> --out-dir <dir> --primary-base-url <https://...> [--notes <text>] [--pub-date <iso>] [--expect-platforms <keys>]";

/** @typedef {{ name: string; kind: "daemon" | "updater" | "installer"; key: string; url: string }} Artifact */

/** @param {string} a @param {string} b @returns {number} */
const cmp = (a, b) => (a < b ? -1 : Number(a > b));
/** @param {string} s @returns {boolean} */
const hasUnsafe = (s) =>
  /\s/u.test(s) || Buffer.from(s).some((b) => b <= 0x1f || b === 0x7f);
/** @param {string} version @returns {string} */
export const validateSemver = (version) => {
  if (!SEMVER_RE.test(version)) {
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
/** @param {string} rel @returns {{ kind: "daemon" | "updater" | "installer"; platform: string; arch: string }} */
const classify = (rel) => {
  const b = path.posix.basename(rel);
  /** @type {"daemon" | "updater" | "installer"} */
  let kind = "installer";
  // Check daemon prefix first so Windows `maltord-*.exe` is never treated as a Tauri updater.
  if (DAEMON_RE.test(b)) {
    kind = "daemon";
  } else if (UPDATER_RE.test(b)) {
    kind = "updater";
  }
  const platform = PLAT_RE.find(([, re]) => re.test(b))?.[0] ?? "unknown";
  const arch = ARCH_RE.find(([, re]) => re.test(b))?.[0] ?? "unknown";
  return { kind, platform, arch };
};
/** @param {string} dir @param {string} rel @returns {string} */
const readSig = (dir, rel) => {
  const sigRel = `${rel}.sig`;
  const sigAbs = path.join(dir, sigRel);
  const st = fs.lstatSync(sigAbs, { throwIfNoEntry: false });
  if (st === undefined) {
    throw new Error(`Missing signature file for updater artifact: ${sigRel}`);
  }
  const ok = st.isFile() && !st.isSymbolicLink();
  const sig = ok ? fs.readFileSync(sigAbs, "utf-8").trim() : "";
  if (sig === "") {
    throw new Error(`Signature file is empty or invalid: ${sigRel}`);
  }
  return sig;
};
/** @param {string} name @returns {string} */
const fmtLabel = (name) => {
  const m = /\.(?:dmg|deb|appimage|exe|msi)$/iu.exec(name);
  const ext = m === null ? "" : m[0].toLowerCase();
  return LBL[ext] ?? (ext || name);
};
/** @param {string} ver @param {readonly Artifact[]} list @param {string} baseUrl @returns {string} */
const renderNotes = (ver, list, baseUrl) => {
  const desk = list.filter((a) => a.kind !== "daemon");
  const daem = list.filter((a) => a.kind === "daemon");
  const dRows = PLATFORMS.flatMap((p) => {
    const used = new Set();
    const links = p.suffixes.flatMap((sfx) => {
      const low = sfx.toLowerCase();
      const hit = desk.find((a) => {
        const ok = a.key === p.key && a.name.toLowerCase().endsWith(low);
        return ok && !used.has(a.name);
      });
      if (hit === undefined) {
        return [];
      }
      used.add(hit.name);
      return [`[${fmtLabel(hit.name)}](${hit.url})`];
    });
    const row = `| **${p.os}** | ${p.arch} | ${links.join(" · ")} |`;
    return links.length > 0 ? [row] : [];
  });
  const seen = new Set();
  const mRows = PLATFORMS.flatMap((p) => {
    const hit = daem.find((a) => a.key === p.key && !seen.has(a.name));
    if (hit === undefined) {
      return [];
    }
    seen.add(hit.name);
    return [`| ${p.os} — ${p.dArch} | [\`${hit.name}\`](${hit.url}) |`];
  });
  for (const a of daem.filter((x) => !seen.has(x.name))) {
    mRows.push(`| ${a.key} | [\`${a.name}\`](${a.url}) |`);
  }
  const dHdr =
    "### Desktop App (Maltor)\n\n| Platform | Architecture | Installer |\n| --- | --- | --- |";
  const mHdr =
    "<details>\n<summary><strong>Standalone Daemon (<code>maltord</code> with embedded Web UI)</strong></summary>\n\n| Target | Archive |\n| --- | --- |";
  const sum = `> Verify downloads with [\`SHA256SUMS\`](${baseUrl}/SHA256SUMS) (\`sha256sum -c SHA256SUMS\` or \`shasum -a 256 -c SHA256SUMS\`).`;
  const parts = [`## Downloads (v${ver})`];
  if (dRows.length > 0) {
    parts.push(`${dHdr}\n${dRows.join("\n")}`);
  }
  if (mRows.length > 0) {
    parts.push(`${mHdr}\n${mRows.join("\n")}\n\n</details>`);
  }
  return `${[...parts, sum].join("\n\n")}\n`;
};
/**
 * Generate deterministic `SHA256SUMS`, Tauri v2 `latest.json`, and `release-notes.md`.
 * @param {{ version: string; artifactsDir: string; outDir: string; primaryBaseUrl: string; notes?: string; pubDate?: string | undefined; expectPlatforms?: readonly string[] | undefined }} opts Release options.
 * @returns {{ sha256sumsPath: string; latestJsonPath: string; releaseNotesPath: string; sha256sums: string; latestJson: { version: string; notes: string; pub_date: string; platforms: Record<string, { signature: string; url: string }> }; releaseNotes: string }} Written paths and contents.
 */
export const generateReleaseArtifacts = (opts) => {
  const version = validateSemver(opts.version);
  const baseUrl = validateHttpsUrl(opts.primaryBaseUrl, "primaryBaseUrl");
  const ts = opts.pubDate === undefined ? Date.now() : Date.parse(opts.pubDate);
  const pubDate = new Date(ts).toISOString();
  const dir = path.resolve(opts.artifactsDir);
  const hashable = collectFiles(dir).filter((rel) => {
    const b = path.posix.basename(rel);
    return !b.endsWith(".sig") && !EXCLUDED.has(b);
  });
  if (hashable.length === 0) {
    throw new Error(`No release artifacts found in directory: ${dir}`);
  }
  /** @type {Artifact[]} */
  const artifacts = [];
  /** @type {string[]} */
  const sumLines = [];
  /** @type {Map<string, { signature: string; url: string }>} */
  const pMap = new Map();
  for (const rel of hashable) {
    const url = `${baseUrl}/${rel.split("/").map(encodeURIComponent).join("/")}`;
    const { kind, platform, arch } = classify(rel);
    const key = `${platform}-${arch}`;
    const buf = fs.readFileSync(path.join(dir, rel));
    sumLines.push(`${createHash("sha256").update(buf).digest("hex")}  ${rel}`);
    artifacts.push({ name: rel, kind, key, url });
    if (kind === "updater") {
      if (platform === "unknown" || arch === "unknown") {
        throw new Error(`Cannot determine updater platform/arch for: ${rel}`);
      }
      if (pMap.has(key)) {
        throw new Error(`Duplicate updater platform "${key}" for: ${rel}`);
      }
      pMap.set(key, { signature: readSig(dir, rel), url });
    }
  }
  const miss = (opts.expectPlatforms ?? []).filter((k) => !pMap.has(k));
  if (miss.length > 0) {
    throw new Error(`Missing required updater platform(s): ${miss.join(", ")}`);
  }
  const sorted = [...pMap.entries()].toSorted(([a], [b]) => cmp(a, b));
  const platforms = Object.fromEntries(sorted);
  const sha256sums = `${sumLines.join("\n")}\n`;
  const notes = opts.notes ?? "";
  const latestJson = { version, notes, pub_date: pubDate, platforms };
  const releaseNotes = renderNotes(version, artifacts, baseUrl);
  const outDir = path.resolve(opts.outDir);
  fs.mkdirSync(outDir, { recursive: true });
  /** @param {string} n @param {string} d @returns {string} */
  const put = (n, d) => {
    const p = path.join(outDir, n);
    fs.writeFileSync(p, d);
    return p;
  };
  const latestTxt = `${JSON.stringify(latestJson, null, 2)}\n`;
  return {
    sha256sumsPath: put("SHA256SUMS", sha256sums),
    latestJsonPath: put("latest.json", latestTxt),
    releaseNotesPath: put("release-notes.md", releaseNotes),
    sha256sums,
    latestJson,
    releaseNotes,
  };
};
if (import.meta.main) {
  try {
    /** @type {Record<string, { type: "string" }>} */
    const options = {};
    for (const k of FLAGS.split(" ")) {
      options[k] = { type: "string" };
    }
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
    const rawExp = opt("expect-platforms");
    const expectPlatforms = rawExp?.split(",").map((s) => s.trim());
    const res = generateReleaseArtifacts({
      version: req("version"),
      artifactsDir: req("artifacts-dir"),
      outDir: req("out-dir"),
      primaryBaseUrl: req("primary-base-url"),
      notes: opt("notes") ?? "",
      pubDate: opt("pub-date"),
      expectPlatforms: expectPlatforms?.filter(Boolean),
    });
    const out = [res.sha256sumsPath, res.latestJsonPath, res.releaseNotesPath];
    process.stdout.write(`Generated: ${out.join(", ")}\n`);
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    process.stderr.write(`${msg}\n`);
    process.exitCode = 1;
  }
}
