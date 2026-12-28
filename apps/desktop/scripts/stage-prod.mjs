import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";

const DESKTOP_DIR = path.resolve(import.meta.dirname, "..");
const REPO_ROOT = path.resolve(DESKTOP_DIR, "../..");
/** @type {readonly [RegExp, boolean, (p: string) => string][]} */
const HTML_GUARDS = [
  [
    /data-maltor-placeholder/iu,
    false,
    (p) =>
      `Refusing to stage placeholder renderer HTML (data-maltor-placeholder): ${p}`,
  ],
  [
    /<script\b/iu,
    true,
    (p) => `Renderer index.html is missing a <script> entrypoint: ${p}`,
  ],
  [
    /<body\b[^>]*>\s*<\/body>/iu,
    false,
    (p) =>
      `Refusing to stage placeholder renderer HTML with an empty <body>: ${p}`,
  ],
];

/** @typedef {"darwin" | "win32" | "linux"} DesktopPlatform */
/** @typedef {{ webDistDir?: string | undefined; daemonBin?: string | undefined; outDir?: string | undefined; platform?: string | undefined; env?: NodeJS.ProcessEnv | undefined }} StageDesktopOptions */
/** @typedef {{ outDir: string; rendererDir: string; sidecarPath: string; platform: DesktopPlatform; jsAssets: string[] }} StageDesktopResult */

/** @param {string} rawPlatform @returns {DesktopPlatform} */
const normalizePlatform = (rawPlatform) => {
  if (
    rawPlatform === "darwin" ||
    rawPlatform === "win32" ||
    rawPlatform === "linux"
  ) {
    return rawPlatform;
  }
  throw new Error(
    `Unsupported desktop platform "${rawPlatform}". Expected one of: darwin, win32, linux.`
  );
};

/** @param {string} platform @returns {string} */
export const sidecarBinaryName = (platform) =>
  platform === "win32" ? "maltord.exe" : "maltord";

/** @param {string} filePath @param {string} label @returns {fs.Stats} */
export const assertRegularNonEmptyFile = (filePath, label) => {
  const stat = fs.lstatSync(filePath, { throwIfNoEntry: false });
  if (stat === undefined) {
    throw new Error(`${label} is missing: ${filePath}`);
  }
  if (stat.isSymbolicLink()) {
    throw new Error(`${label} must not be a symlink: ${filePath}`);
  }
  if (!stat.isFile()) {
    throw new Error(`${label} is not a regular file: ${filePath}`);
  }
  if (stat.size === 0) {
    throw new Error(`${label} is empty (0 bytes): ${filePath}`);
  }
  return stat;
};

/** @param {string} rootDir @returns {string[]} */
const collectRegularFiles = (rootDir) => {
  const rootStat = fs.lstatSync(rootDir, { throwIfNoEntry: false });
  if (rootStat === undefined) {
    throw new Error(`Web dist directory not found: ${rootDir}`);
  }
  if (rootStat.isSymbolicLink()) {
    throw new Error(
      `Symlinks are forbidden for web dist directory: ${rootDir}`
    );
  }
  if (!rootStat.isDirectory()) {
    throw new Error(`Web dist path is not a directory: ${rootDir}`);
  }
  /** @type {string[]} */
  const files = [];
  for (const entry of fs.readdirSync(rootDir, {
    recursive: true,
    withFileTypes: true,
  })) {
    const absPath = path.join(entry.parentPath, entry.name);
    const relPath = path.relative(rootDir, absPath).split(path.sep).join("/");
    const stat = fs.lstatSync(absPath);
    if (stat.isSymbolicLink()) {
      throw new Error(`Symlinks are forbidden in web dist: ${relPath}`);
    }
    if (stat.isDirectory()) {
      continue;
    }
    if (!stat.isFile()) {
      throw new Error(`Non-regular entry in web dist: ${relPath}`);
    }
    files.push(relPath);
  }
  return files;
};

// Fail-closed check ensuring apps/web/dist is a real built renderer bundle (never placeholder HTML).
/** @param {string} webDistDir @returns {{ webDistDir: string; indexHtmlPath: string; jsAssets: string[] }} */
export const verifyWebDistDir = (webDistDir) => {
  const resolvedDir = path.resolve(webDistDir);
  const relFiles = collectRegularFiles(resolvedDir);
  const indexHtmlPath = path.join(resolvedDir, "index.html");
  if (!relFiles.includes("index.html")) {
    throw new Error(`Missing renderer index.html: ${indexHtmlPath}`);
  }
  const html = fs.readFileSync(indexHtmlPath, "utf-8");
  if (html.trim().length === 0) {
    throw new Error(`Renderer index.html is empty: ${indexHtmlPath}`);
  }
  for (const [re, mustMatch, message] of HTML_GUARDS) {
    if (re.test(html) !== mustMatch) {
      throw new Error(message(indexHtmlPath));
    }
  }
  const jsAssets = relFiles.filter(
    (rel) =>
      rel.startsWith("assets/") && (rel.endsWith(".js") || rel.endsWith(".mjs"))
  );
  if (jsAssets.length === 0) {
    throw new Error(
      `Renderer dist is missing built JavaScript bundles under assets/*.js: ${resolvedDir}`
    );
  }
  for (const rel of jsAssets) {
    assertRegularNonEmptyFile(
      path.join(resolvedDir, rel),
      `Renderer JavaScript asset (${rel})`
    );
  }
  return { webDistDir: resolvedDir, indexHtmlPath, jsAssets };
};

/** @param {string} binPath @param {string} [platform] @returns {{ binPath: string; binaryName: string; size: number }} */
export const verifySidecarBinary = (binPath, platform = process.platform) => {
  const normalizedPlatform = normalizePlatform(platform);
  const resolvedBin = path.resolve(binPath);
  const stat = assertRegularNonEmptyFile(resolvedBin, "Sidecar binary");
  return {
    binPath: resolvedBin,
    binaryName: sidecarBinaryName(normalizedPlatform),
    size: stat.size,
  };
};

// Atomically stage validated renderer assets and maltord into <outDir>/{renderer,bin}.
/** @param {StageDesktopOptions} [options] @returns {StageDesktopResult} */
export const stageDesktopResources = (options = {}) => {
  const env = options.env ?? process.env;
  const platform = normalizePlatform(options.platform ?? process.platform);
  const binName = sidecarBinaryName(platform);

  const webDistDir = path.resolve(
    options.webDistDir ?? path.join(REPO_ROOT, "apps/web/dist")
  );
  const envDaemonBin = env.MALTOR_DAEMON_BIN?.trim();
  const daemonBin = path.resolve(
    options.daemonBin ??
      (envDaemonBin !== undefined && envDaemonBin.length > 0
        ? envDaemonBin
        : path.join(REPO_ROOT, "target/release", binName))
  );
  const outDir = path.resolve(
    options.outDir ?? path.join(DESKTOP_DIR, "staged")
  );

  const verifiedWeb = verifyWebDistDir(webDistDir);
  const verifiedBin = verifySidecarBinary(daemonBin, platform);

  const outParent = path.dirname(outDir);
  fs.mkdirSync(outParent, { recursive: true });
  const tmpDir = path.join(
    outParent,
    `.staged-${process.pid}-${randomBytes(6).toString("hex")}`
  );

  try {
    const tmpRendererDir = path.join(tmpDir, "renderer");
    const tmpBinDir = path.join(tmpDir, "bin");
    const tmpSidecarPath = path.join(tmpBinDir, verifiedBin.binaryName);

    fs.mkdirSync(tmpBinDir, { recursive: true });
    fs.cpSync(verifiedWeb.webDistDir, tmpRendererDir, {
      recursive: true,
      dereference: false,
      errorOnExist: true,
    });
    fs.copyFileSync(verifiedBin.binPath, tmpSidecarPath);
    if (platform !== "win32" && process.platform !== "win32") {
      fs.chmodSync(tmpSidecarPath, 0o755);
    }

    fs.rmSync(outDir, { recursive: true, force: true });
    fs.renameSync(tmpDir, outDir);

    return {
      outDir,
      rendererDir: path.join(outDir, "renderer"),
      sidecarPath: path.join(outDir, "bin", verifiedBin.binaryName),
      platform,
      jsAssets: verifiedWeb.jsAssets,
    };
  } catch (error) {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    throw error;
  }
};

if (import.meta.main) {
  try {
    const { values } = parseArgs({
      args: process.argv.slice(2),
      strict: true,
      options: {
        "web-dist": { type: "string" },
        "daemon-bin": { type: "string" },
        "out-dir": { type: "string" },
        platform: { type: "string" },
        "verify-web": { type: "boolean" },
      },
    });
    /** @param {"web-dist" | "daemon-bin" | "out-dir" | "platform"} key CLI option name. */
    const opt = (key) =>
      typeof values[key] === "string" ? values[key] : undefined;

    if (values["verify-web"] === true) {
      const verified = verifyWebDistDir(
        opt("web-dist") ?? path.join(REPO_ROOT, "apps/web/dist")
      );
      process.stdout.write(
        `Verified renderer web dist: ${verified.webDistDir} (${verified.jsAssets.length} JS assets)\n`
      );
    } else {
      const result = stageDesktopResources({
        webDistDir: opt("web-dist"),
        daemonBin: opt("daemon-bin"),
        outDir: opt("out-dir"),
        platform: opt("platform"),
      });
      process.stdout.write(
        `Staged desktop resources (${result.platform}): renderer=${result.rendererDir} sidecar=${result.sidecarPath}\n`
      );
    }
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    process.stderr.write(`${msg}\n`);
    process.exitCode = 1;
  }
}
