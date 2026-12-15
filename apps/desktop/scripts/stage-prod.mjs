import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const scriptDir = import.meta.dirname;
const desktopDir = path.resolve(scriptDir, "..");
const repoRoot = path.resolve(desktopDir, "..", "..");
const webDistDir = path.join(repoRoot, "apps", "web", "dist");
const daemonDistDir = path.join(repoRoot, "apps", "daemon", "dist");
const desktopOutDir = path.join(desktopDir, "out");
const releaseDir = path.join(desktopDir, "release");
const stagingDir = path.join(releaseDir, "staging");
const daemonRuntimeDir = path.join(releaseDir, "daemon-runtime");

const packDir = process.argv.includes("--pack-dir");

/**
 * @param {string} targetPath Path that must exist on disk.
 * @param {string} label Human-readable artifact description.
 */
const assertPathExists = (targetPath, label) => {
  if (!fs.existsSync(targetPath)) {
    throw new Error(
      `Missing required ${label} at ${targetPath}. Run "pnpm build" first.`
    );
  }
};

/**
 * @param {string} command Executable name or path.
 * @param {string[]} args Command arguments.
 * @param {{ cwd?: string; env?: NodeJS.ProcessEnv }} [options] Execution options.
 */
const runCommand = (command, args, options = {}) => {
  const result = spawnSync(command, args, {
    cwd: options.cwd ?? repoRoot,
    env: options.env ?? process.env,
    shell: process.platform === "win32",
    stdio: "inherit",
  });
  if (result.error !== undefined) {
    throw result.error;
  }
  if (result.status !== 0) {
    throw new Error(
      `Command failed with exit code ${String(result.status)}: ${command} ${args.join(" ")}`
    );
  }
};

/**
 * @returns {string} Installed Electron semver version.
 */
const readElectronVersion = () => {
  const pkgPath = path.join(
    desktopDir,
    "node_modules",
    "electron",
    "package.json"
  );
  assertPathExists(pkgPath, "installed electron package.json");
  /** @type {unknown} */
  const parsed = JSON.parse(fs.readFileSync(pkgPath, "utf-8"));
  if (
    typeof parsed !== "object" ||
    parsed === null ||
    !("version" in parsed) ||
    typeof parsed.version !== "string" ||
    parsed.version.length === 0
  ) {
    throw new Error(`Could not determine Electron version from ${pkgPath}`);
  }
  return parsed.version;
};

/**
 * @param {string} rootDir Root directory to scan recursively.
 * @returns {string[]} List of broken symlink paths found.
 */
const findBrokenSymlinks = (rootDir) => {
  /** @type {string[]} */
  const broken = [];
  const stack = [rootDir];

  while (stack.length > 0) {
    const current = stack.pop();
    if (current === undefined) {
      continue;
    }
    const entries = fs.readdirSync(current, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(current, entry.name);
      if (entry.isSymbolicLink()) {
        try {
          fs.statSync(fullPath);
        } catch {
          broken.push(fullPath);
        }
      } else if (entry.isDirectory()) {
        stack.push(fullPath);
      }
    }
  }

  return broken;
};

/**
 * @param {string} nodePtyDir Staged node-pty package directory.
 */
const ensureSpawnHelperExecutable = (nodePtyDir) => {
  if (process.platform === "win32" || !fs.existsSync(nodePtyDir)) {
    return;
  }
  const stack = [nodePtyDir];
  while (stack.length > 0) {
    const current = stack.pop();
    if (current === undefined) {
      continue;
    }
    const entries = fs.readdirSync(current, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(current, entry.name);
      if (entry.isDirectory()) {
        stack.push(fullPath);
      } else if (entry.isFile() && entry.name === "spawn-helper") {
        fs.chmodSync(fullPath, 0o755);
      }
    }
  }
};

const desktopBinDir = path.join(desktopDir, "node_modules", ".bin");

const resolveElectronBuilderShimPath = () =>
  path.join(
    desktopBinDir,
    process.platform === "win32" ? "electron-builder.cmd" : "electron-builder"
  );

/**
 * @param {NodeJS.ProcessEnv} baseEnv Base process environment.
 * @param {string} binDir Local bin directory to prepend to PATH.
 * @returns {NodeJS.ProcessEnv} Updated process environment.
 */
const withPrependedBinPath = (baseEnv, binDir) => {
  const pathKey =
    Object.keys(baseEnv).find((key) => key.toLowerCase() === "path") ?? "PATH";
  const existingPath = baseEnv[pathKey];
  return {
    ...baseEnv,
    [pathKey]:
      existingPath !== undefined && existingPath.length > 0
        ? `${binDir}${path.delimiter}${existingPath}`
        : binDir,
  };
};

const main = () => {
  assertPathExists(
    path.join(webDistDir, "index.html"),
    "apps/web build output"
  );
  assertPathExists(
    path.join(daemonDistDir, "cli.mjs"),
    "apps/daemon cli bundle"
  );
  assertPathExists(
    path.join(daemonDistDir, "drizzle"),
    "apps/daemon drizzle migrations"
  );
  assertPathExists(
    path.join(desktopOutDir, "main", "index.mjs"),
    "apps/desktop main bundle"
  );
  assertPathExists(
    path.join(desktopOutDir, "preload", "index.cjs"),
    "apps/desktop preload bundle"
  );

  fs.rmSync(stagingDir, { recursive: true, force: true });
  fs.rmSync(daemonRuntimeDir, { recursive: true, force: true });
  fs.mkdirSync(releaseDir, { recursive: true });

  process.stdout.write(
    `Staging @maltor/desktop production layout into ${stagingDir}\n`
  );
  runCommand("pnpm", [
    "--filter",
    "@maltor/desktop",
    "--prod",
    "deploy",
    "--legacy",
    stagingDir,
  ]);

  process.stdout.write(
    `Staging @maltor/daemon runtime into ${daemonRuntimeDir}\n`
  );
  runCommand("pnpm", [
    "--filter",
    "@maltor/daemon",
    "--prod",
    "deploy",
    "--legacy",
    daemonRuntimeDir,
  ]);

  // Remove any workspace symlink for @maltor/contract inside desktop staging since contract is bundled into out/main and out/preload.
  fs.rmSync(path.join(stagingDir, "node_modules", "@maltor"), {
    recursive: true,
    force: true,
  });

  // Ensure built outputs are materialized cleanly inside staged directories.
  fs.cpSync(desktopOutDir, path.join(stagingDir, "out"), { recursive: true });
  fs.cpSync(webDistDir, path.join(stagingDir, "out", "renderer"), {
    recursive: true,
  });
  fs.cpSync(
    path.join(desktopDir, "electron-builder.yml"),
    path.join(stagingDir, "electron-builder.yml")
  );

  // Verify daemon runtime artifacts and node-pty execute permissions.
  assertPathExists(
    path.join(daemonRuntimeDir, "dist", "cli.mjs"),
    "staged daemon cli.mjs"
  );
  assertPathExists(
    path.join(daemonRuntimeDir, "dist", "drizzle"),
    "staged daemon drizzle dir"
  );
  const stagedNodePtyDir = path.join(
    daemonRuntimeDir,
    "node_modules",
    "node-pty"
  );
  assertPathExists(stagedNodePtyDir, "staged daemon node-pty");
  ensureSpawnHelperExecutable(stagedNodePtyDir);

  const brokenSymlinks = [
    ...findBrokenSymlinks(stagingDir),
    ...findBrokenSymlinks(daemonRuntimeDir),
  ];
  if (brokenSymlinks.length > 0) {
    throw new Error(
      `Found broken symlinks in staged production tree:\n${brokenSymlinks.join("\n")}`
    );
  }

  process.stdout.write("Production staging verified successfully.\n");

  if (packDir) {
    const electronVersion = readElectronVersion();
    const builderShimPath = resolveElectronBuilderShimPath();
    assertPathExists(builderShimPath, "electron-builder binary");

    process.stdout.write(
      `Running electron-builder --dir (Electron ${electronVersion})...\n`
    );
    runCommand(
      "electron-builder",
      [
        "--projectDir",
        stagingDir,
        "--config",
        path.join(stagingDir, "electron-builder.yml"),
        "--dir",
        `-c.electronVersion=${electronVersion}`,
      ],
      {
        cwd: stagingDir,
        env: withPrependedBinPath(
          {
            ...process.env,
            CSC_IDENTITY_AUTO_DISCOVERY:
              process.env.CSC_IDENTITY_AUTO_DISCOVERY ?? "false",
          },
          desktopBinDir
        ),
      }
    );
  }
};

main();
