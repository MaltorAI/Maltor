import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";

import { FuseV1Options, FuseVersion } from "@electron/fuses";
import type { FuseConfig } from "@electron/fuses";
import { afterEach, describe, expect, it, vi } from "vitest";

import afterPack, {
  buildFusesConfig,
  MALTOR_ELECTRON_FUSES,
  resolvePackagedElectronBinary,
  verifyPackagedResources,
} from "./after-pack.mjs";
import afterSign, { isMacSignedBuild } from "./after-sign.mjs";
import {
  stageDesktopResources,
  verifySidecarBinary,
  verifyWebDistDir,
} from "./stage-prod.mjs";

const DESKTOP_ROOT = path.resolve(import.meta.dirname, "..");

const ebVar = (name: string): string => ["$", "{", name, "}"].join("");

interface BuilderConfigModule {
  getConfig: (
    projectDir: string,
    configPath: string,
    configFromOptions: null
  ) => Promise<Record<string, unknown>>;
  validateConfiguration: (
    config: Record<string, unknown>,
    debugLogger: unknown
  ) => Promise<void>;
}

interface BuilderUtilModule {
  DebugLogger: new (isEnabled?: boolean) => unknown;
}

const isBuilderConfigModule = (value: unknown): value is BuilderConfigModule =>
  typeof value === "object" &&
  value !== null &&
  "getConfig" in value &&
  typeof value.getConfig === "function" &&
  "validateConfiguration" in value &&
  typeof value.validateConfiguration === "function";

const isBuilderUtilModule = (value: unknown): value is BuilderUtilModule =>
  typeof value === "object" &&
  value !== null &&
  "DebugLogger" in value &&
  typeof value.DebugLogger === "function";

const loadValidatedBuilderConfig = async (): Promise<{
  raw: string;
  cfg: Record<string, unknown>;
}> => {
  const configPath = path.join(DESKTOP_ROOT, "electron-builder.yml");
  const raw = fs.readFileSync(configPath, "utf-8");
  const desktopRequire = createRequire(import.meta.url);
  const electronBuilderEntry = desktopRequire.resolve("electron-builder");
  const builderRequire = createRequire(electronBuilderEntry);
  const configMod: unknown = builderRequire(
    "app-builder-lib/out/util/config/config"
  );
  const utilMod: unknown = builderRequire("builder-util");
  if (!isBuilderConfigModule(configMod) || !isBuilderUtilModule(utilMod)) {
    throw new TypeError("Unexpected electron-builder internal module shape");
  }
  const cfg = await configMod.getConfig(DESKTOP_ROOT, configPath, null);
  await configMod.validateConfiguration(cfg, new utilMod.DebugLogger(false));
  return { raw, cfg };
};

const createValidWebDist = (dir: string): string => {
  const webDist = path.join(dir, "web-dist");
  const assetsDir = path.join(webDist, "assets");
  fs.mkdirSync(assetsDir, { recursive: true });
  fs.writeFileSync(
    path.join(webDist, "index.html"),
    '<!doctype html><html><head><script type="module" src="/assets/index-abc123.js"></script></head><body><div id="root"></div></body></html>\n'
  );
  fs.writeFileSync(
    path.join(assetsDir, "index-abc123.js"),
    'console.log("maltor");\n'
  );
  return webDist;
};

const createValidBinary = (dir: string, name = "maltord"): string => {
  const binPath = path.join(dir, name);
  fs.writeFileSync(binPath, Buffer.from("#!/bin/sh\necho ok\n"), {
    mode: 0o644,
  });
  return binPath;
};

const createPackagedLayout = (
  root: string,
  platform: "darwin" | "win32" | "linux",
  options: { includeSidecar?: boolean; includeRenderer?: boolean } = {}
): {
  appOutDir: string;
  electronPlatformName: "darwin" | "win32" | "linux";
  packager: {
    executableName?: string;
    appInfo: { productFilename: string; sanitizedName: string };
  };
} => {
  const { includeSidecar = true, includeRenderer = true } = options;
  const appOutDir = path.join(root, `out-${platform}`);
  const resourcesDir =
    platform === "darwin"
      ? path.join(appOutDir, "Maltor.app", "Contents", "Resources")
      : path.join(appOutDir, "resources");

  fs.mkdirSync(resourcesDir, { recursive: true });
  if (includeSidecar) {
    const binDir = path.join(resourcesDir, "bin");
    fs.mkdirSync(binDir, { recursive: true });
    fs.writeFileSync(
      path.join(binDir, platform === "win32" ? "maltord.exe" : "maltord"),
      Buffer.from("binary-bytes")
    );
  }
  if (includeRenderer) {
    const rendererDir = path.join(resourcesDir, "renderer");
    fs.mkdirSync(rendererDir, { recursive: true });
    fs.writeFileSync(
      path.join(rendererDir, "index.html"),
      '<!doctype html><html><head><script src="/assets/index.js"></script></head><body><div id="root"></div></body></html>'
    );
  }

  return {
    appOutDir,
    electronPlatformName: platform,
    packager: {
      ...(platform === "linux" ? { executableName: "maltor" } : {}),
      appInfo: {
        productFilename: "Maltor",
        sanitizedName: "maltor",
      },
    },
  };
};

describe("desktop packaging", () => {
  const tempDirs: string[] = [];

  const makeTempDir = (prefix: string): string => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
    tempDirs.push(dir);
    return dir;
  };

  afterEach(() => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir !== undefined) {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
  });

  describe("stage-prod", () => {
    it("stages valid web dist and sidecar binary atomically with executable mode on POSIX", () => {
      const root = makeTempDir("maltor-stage-ok-");
      const webDistDir = createValidWebDist(root);
      const daemonBin = createValidBinary(root);
      const outDir = path.join(root, "staged");

      // Pre-populate stale files to ensure staging cleans the output directory.
      fs.mkdirSync(path.join(outDir, "renderer"), { recursive: true });
      fs.writeFileSync(path.join(outDir, "renderer", "stale.txt"), "stale");

      const result = stageDesktopResources({
        webDistDir,
        daemonBin,
        outDir,
        platform: "darwin",
      });

      const binStat = fs.statSync(result.sidecarPath);
      expect({
        rendererDir: result.rendererDir,
        sidecarPath: result.sidecarPath,
        staleExists: fs.existsSync(path.join(outDir, "renderer", "stale.txt")),
        assetExists: fs.existsSync(
          path.join(outDir, "renderer", "assets", "index-abc123.js")
        ),
        executableModeOk:
          process.platform === "win32" || binStat.mode % 0o1000 === 0o755,
      }).toStrictEqual({
        rendererDir: path.join(outDir, "renderer"),
        sidecarPath: path.join(outDir, "bin", "maltord"),
        staleExists: false,
        assetExists: true,
        executableModeOk: true,
      });
      expect(
        fs.readFileSync(path.join(outDir, "renderer", "index.html"), "utf-8")
      ).toContain('<script type="module"');
      expect(binStat.size).toBeGreaterThan(0);
    });

    it("stages Windows maltord.exe when platform is win32", () => {
      const root = makeTempDir("maltor-stage-win-");
      const webDistDir = createValidWebDist(root);
      const daemonBin = createValidBinary(root, "maltord.exe");
      const outDir = path.join(root, "staged");

      const result = stageDesktopResources({
        webDistDir,
        daemonBin,
        outDir,
        platform: "win32",
      });

      expect(result.sidecarPath).toBe(path.join(outDir, "bin", "maltord.exe"));
      expect(fs.existsSync(result.sidecarPath)).toBeTruthy();
    });

    it.each([
      {
        name: "missing web dist directory",
        setup: (root: string) => path.join(root, "missing"),
        expected: /not found|directory/iu,
      },
      {
        name: "missing index.html",
        setup: (root: string) => {
          const dir = path.join(root, "no-index");
          fs.mkdirSync(path.join(dir, "assets"), { recursive: true });
          fs.writeFileSync(
            path.join(dir, "assets", "app.js"),
            "console.log(1);"
          );
          return dir;
        },
        expected: /index\.html/iu,
      },
      {
        name: "empty index.html",
        setup: (root: string) => {
          const dir = createValidWebDist(root);
          fs.writeFileSync(path.join(dir, "index.html"), "   \n");
          return dir;
        },
        expected: /empty/iu,
      },
      {
        name: "index.html missing script tag",
        setup: (root: string) => {
          const dir = createValidWebDist(root);
          fs.writeFileSync(
            path.join(dir, "index.html"),
            "<!doctype html><html><body><div>No scripts</div></body></html>"
          );
          return dir;
        },
        expected: /<script/iu,
      },
      {
        name: "placeholder HTML with data-maltor-placeholder",
        setup: (root: string) => {
          const dir = createValidWebDist(root);
          fs.writeFileSync(
            path.join(dir, "index.html"),
            '<!doctype html><html data-maltor-placeholder="true"><head><script src="/assets/index.js"></script></head><body><div>Placeholder</div></body></html>'
          );
          return dir;
        },
        expected: /placeholder/iu,
      },
      {
        name: "placeholder HTML with empty body",
        setup: (root: string) => {
          const dir = createValidWebDist(root);
          fs.writeFileSync(
            path.join(dir, "index.html"),
            '<!doctype html><html><head><script src="/assets/index.js"></script></head><body>   </body></html>'
          );
          return dir;
        },
        expected: /placeholder|empty.*body/iu,
      },
      {
        name: "missing JS bundle in assets/",
        setup: (root: string) => {
          const dir = createValidWebDist(root);
          fs.rmSync(path.join(dir, "assets"), { recursive: true, force: true });
          fs.mkdirSync(path.join(dir, "assets"), { recursive: true });
          fs.writeFileSync(path.join(dir, "assets", "style.css"), "body {}");
          return dir;
        },
        expected: /assets.*\.js|javascript/iu,
      },
      {
        name: "symlinked index.html",
        setup: (root: string) => {
          const dir = createValidWebDist(root);
          const external = path.join(root, "outside.html");
          fs.writeFileSync(
            external,
            '<!doctype html><html><head><script src="/assets/index.js"></script></head><body><div id="root"></div></body></html>'
          );
          fs.rmSync(path.join(dir, "index.html"));
          fs.symlinkSync(external, path.join(dir, "index.html"));
          return dir;
        },
        expected: /symlink/iu,
      },
      {
        name: "symlinked asset file",
        setup: (root: string) => {
          const dir = createValidWebDist(root);
          const external = path.join(root, "outside.js");
          fs.writeFileSync(external, "console.log(1);");
          fs.symlinkSync(external, path.join(dir, "assets", "linked.js"));
          return dir;
        },
        expected: /symlink/iu,
      },
    ])("verifyWebDistDir fails closed on $name", ({ setup, expected }) => {
      const root = makeTempDir("maltor-stage-bad-web-");
      const webDistDir = setup(root);
      expect(() => verifyWebDistDir(webDistDir)).toThrow(expected);
    });

    it.each([
      {
        name: "missing binary",
        setup: (root: string) => path.join(root, "maltord"),
        platform: "darwin" as const,
        expected: /not found|missing/iu,
      },
      {
        name: "empty binary",
        setup: (root: string) => {
          const p = path.join(root, "maltord");
          fs.writeFileSync(p, Buffer.alloc(0));
          return p;
        },
        platform: "linux" as const,
        expected: /empty/iu,
      },
      {
        name: "symlinked binary",
        setup: (root: string) => {
          const real = createValidBinary(root, "real-maltord");
          const link = path.join(root, "maltord");
          fs.symlinkSync(real, link);
          return link;
        },
        platform: "darwin" as const,
        expected: /symlink/iu,
      },
      {
        name: "directory instead of file",
        setup: (root: string) => {
          const dir = path.join(root, "maltord");
          fs.mkdirSync(dir);
          return dir;
        },
        platform: "darwin" as const,
        expected: /regular file/iu,
      },
    ])(
      "verifySidecarBinary fails closed on $name",
      ({ setup, platform, expected }) => {
        const root = makeTempDir("maltor-stage-bad-bin-");
        const binPath = setup(root);
        expect(() => verifySidecarBinary(binPath, platform)).toThrow(expected);
      }
    );
  });

  describe("after-pack", () => {
    it("locks MALTOR_ELECTRON_FUSES to hardened security invariants", () => {
      expect(MALTOR_ELECTRON_FUSES).toStrictEqual({
        version: FuseVersion.V1,
        [FuseV1Options.RunAsNode]: false,
        [FuseV1Options.EnableCookieEncryption]: true,
        [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
        [FuseV1Options.EnableNodeCliInspectArguments]: false,
        [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: true,
        [FuseV1Options.OnlyLoadAppFromAsar]: true,
        [FuseV1Options.GrantFileProtocolExtraPrivileges]: false,
      });
    });

    it.each([
      {
        platform: "darwin" as const,
        expectedSuffix: "Maltor.app",
      },
      {
        platform: "win32" as const,
        expectedSuffix: "Maltor.exe",
      },
      {
        platform: "linux" as const,
        expectedSuffix: "maltor",
      },
    ])(
      "resolves packaged Electron binary path for $platform",
      ({ platform, expectedSuffix }) => {
        const root = makeTempDir("maltor-afterpack-bin-");
        const context = createPackagedLayout(root, platform);
        expect(resolvePackagedElectronBinary(context)).toBe(
          path.join(context.appOutDir, expectedSuffix)
        );
      }
    );

    it("verifyPackagedResources fails closed when sidecar binary is missing", () => {
      const root = makeTempDir("maltor-afterpack-nobin-");
      const context = createPackagedLayout(root, "darwin", {
        includeSidecar: false,
      });
      expect(() => verifyPackagedResources(context)).toThrow(/maltord/iu);
    });

    it("verifyPackagedResources fails closed when renderer index.html is missing", () => {
      const root = makeTempDir("maltor-afterpack-noweb-");
      const context = createPackagedLayout(root, "win32", {
        includeRenderer: false,
      });
      expect(() => verifyPackagedResources(context)).toThrow(/index\.html/iu);
    });

    it("afterPack verifies resources and sets resetAdHocDarwinSignature only on darwin", async () => {
      const root = makeTempDir("maltor-afterpack-run-");
      const darwinCtx = createPackagedLayout(root, "darwin");
      const winCtx = createPackagedLayout(root, "win32");
      const linuxCtx = createPackagedLayout(root, "linux");
      const flipFusesMock = vi
        .fn<
          (pathToElectron: string, fuseConfig: FuseConfig) => Promise<number>
        >()
        .mockResolvedValue(1);

      await afterPack(darwinCtx, { flipFusesImpl: flipFusesMock });
      await afterPack(winCtx, { flipFusesImpl: flipFusesMock });
      await afterPack(linuxCtx, { flipFusesImpl: flipFusesMock });

      expect({
        calls: flipFusesMock.mock.calls,
        darwinReset: buildFusesConfig("darwin").resetAdHocDarwinSignature,
        win32Reset: buildFusesConfig("win32").resetAdHocDarwinSignature,
        linuxReset: buildFusesConfig("linux").resetAdHocDarwinSignature,
      }).toStrictEqual({
        calls: [
          [
            path.join(darwinCtx.appOutDir, "Maltor.app"),
            { ...MALTOR_ELECTRON_FUSES, resetAdHocDarwinSignature: true },
          ],
          [path.join(winCtx.appOutDir, "Maltor.exe"), MALTOR_ELECTRON_FUSES],
          [path.join(linuxCtx.appOutDir, "maltor"), MALTOR_ELECTRON_FUSES],
        ],
        darwinReset: true,
        win32Reset: undefined,
        linuxReset: undefined,
      });
    });

    it("afterPack aborts without flipping fuses if sidecar is missing", async () => {
      const root = makeTempDir("maltor-afterpack-abort-");
      const context = createPackagedLayout(root, "win32", {
        includeSidecar: false,
      });
      const flipFusesMock = vi
        .fn<
          (pathToElectron: string, fuseConfig: FuseConfig) => Promise<number>
        >()
        .mockResolvedValue(1);

      await expect(
        afterPack(context, { flipFusesImpl: flipFusesMock })
      ).rejects.toThrow(/maltord\.exe/iu);
      expect(flipFusesMock).not.toHaveBeenCalled();
    });
  });

  describe("after-sign", () => {
    it("detects signed vs unsigned macOS builds from CSC_LINK/CSC_NAME and CSC_IDENTITY_AUTO_DISCOVERY", () => {
      expect({
        empty: isMacSignedBuild({}),
        blank: isMacSignedBuild({ CSC_NAME: "  ", CSC_LINK: "" }),
        cscName: isMacSignedBuild({
          CSC_NAME: "Developer ID Application: MaltorAI",
        }),
        cscLink: isMacSignedBuild({ CSC_LINK: "base64cert" }),
        autoDiscoveryFalse: isMacSignedBuild({
          CSC_LINK: "base64cert",
          CSC_NAME: "Developer ID Application: MaltorAI",
          CSC_IDENTITY_AUTO_DISCOVERY: "false",
        }),
      }).toStrictEqual({
        empty: false,
        blank: false,
        cscName: true,
        cscLink: true,
        autoDiscoveryFalse: false,
      });
    });

    it("afterSign no-ops cleanly on unsigned macOS builds without invoking codesign", () => {
      const root = makeTempDir("maltor-aftersign-unsigned-");
      const context = createPackagedLayout(root, "darwin");
      const execMock = vi.fn<(...args: unknown[]) => unknown>();
      const logs: string[] = [];

      afterSign(context, {
        env: {},
        execFileSyncImpl: execMock,
        log: (msg) => {
          logs.push(msg);
        },
      });

      expect(execMock).not.toHaveBeenCalled();
      expect(logs.join("\n")).toMatch(/unsigned|skipping/iu);
    });

    it("afterSign is strictly read-only on signed macOS builds (never runs codesign --force; verifies sidecar and full .app seal)", () => {
      const root = makeTempDir("maltor-aftersign-signed-");
      const context = createPackagedLayout(root, "darwin");
      const execMock = vi.fn<(...args: unknown[]) => unknown>();
      const expectedApp = path.join(context.appOutDir, "Maltor.app");
      const expectedSidecar = path.join(
        expectedApp,
        "Contents",
        "Resources",
        "bin",
        "maltord"
      );

      afterSign(context, {
        env: { CSC_LINK: "base64cert" },
        execFileSyncImpl: execMock,
        log: () => {},
      });

      expect(execMock).toHaveBeenCalledTimes(2);
      expect(execMock).toHaveBeenNthCalledWith(
        1,
        "codesign",
        ["--verify", "--strict", expectedSidecar],
        { stdio: "inherit" }
      );
      expect(execMock).toHaveBeenNthCalledWith(
        2,
        "codesign",
        ["--verify", "--deep", "--strict", expectedApp],
        { stdio: "inherit" }
      );
      for (const [, args] of execMock.mock.calls) {
        expect(args).not.toContain("--force");
        expect(args).not.toContain("--sign");
      }
    });

    it("afterSign fails closed when macOS sidecar is missing on signed builds", () => {
      const root = makeTempDir("maltor-aftersign-missing-mac-");
      const context = createPackagedLayout(root, "darwin", {
        includeSidecar: false,
      });
      const execMock = vi.fn<(...args: unknown[]) => unknown>();

      expect(() => {
        afterSign(context, {
          env: { CSC_NAME: "Developer ID Application: MaltorAI" },
          execFileSyncImpl: execMock,
          log: () => {},
        });
      }).toThrow(/maltord/iu);
      expect(execMock).not.toHaveBeenCalled();
    });

    it("afterSign verifies sidecar exists on Windows/Linux and no-ops cleanly", () => {
      const root = makeTempDir("maltor-aftersign-win-");
      const winOk = createPackagedLayout(root, "win32");
      const linuxMissing = createPackagedLayout(root, "linux", {
        includeSidecar: false,
      });
      const execMock = vi.fn<(...args: unknown[]) => unknown>();

      afterSign(winOk, {
        env: {},
        execFileSyncImpl: execMock,
        log: () => {},
      });
      expect(execMock).not.toHaveBeenCalled();

      expect(() => {
        afterSign(linuxMissing, {
          env: {},
          execFileSyncImpl: execMock,
          log: () => {},
        });
      }).toThrow(/maltord/iu);
    });
  });

  describe("electron-builder.yml & entitlements.mac.plist", () => {
    it("passes electron-builder schema validation and enforces ADR 006 invariants", async () => {
      const { raw, cfg } = await loadValidatedBuilderConfig();

      expect({
        appId: cfg.appId,
        productName: cfg.productName,
        npmRebuild: cfg.npmRebuild,
        asar: cfg.asar,
        asarUnpack: cfg.asarUnpack,
        directories: cfg.directories,
        files: cfg.files,
        extraResources: cfg.extraResources,
        protocols: cfg.protocols,
        publish: cfg.publish,
        afterPack: cfg.afterPack,
        afterSign: cfg.afterSign,
      }).toStrictEqual({
        appId: "com.maltorai.desktop",
        productName: "Maltor",
        npmRebuild: false,
        asar: true,
        asarUnpack: undefined,
        directories: { output: "packaged", buildResources: "build" },
        files: [{ filter: ["out/**", "package.json", "node_modules/**"] }],
        extraResources: [
          { from: "staged/renderer", to: "renderer", filter: ["**/*"] },
          { from: "staged/bin", to: "bin", filter: ["**/*"] },
        ],
        protocols: [{ name: "Maltor", schemes: ["maltor"] }],
        publish: [
          { provider: "generic", url: "https://releases.maltorai.com" },
        ],
        afterPack: "./scripts/after-pack.mjs",
        afterSign: "./scripts/after-sign.mjs",
      });
      expect(raw).not.toMatch(/node-pty|better-sqlite3|asarUnpack|universal/iu);
    });

    it("configures per-arch macOS dmg/zip with mac.binaries sidecar signing and Hardened Runtime", async () => {
      const { cfg } = await loadValidatedBuilderConfig();

      // Must contain ${arch} (arm64/x64) so electron-updater MacUpdater matches Apple Silicon assets,
      // and binaries must list Contents/Resources/bin/maltord so @electron/osx-sign signs it deepest-first.
      expect(cfg.mac).toStrictEqual({
        icon: "icons/icon.icns",
        category: "public.app-category.developer-tools",
        hardenedRuntime: true,
        gatekeeperAssess: false,
        entitlements: "build/entitlements.mac.plist",
        entitlementsInherit: "build/entitlements.mac.plist",
        binaries: ["Contents/Resources/bin/maltord"],
        artifactName: `Maltor_${ebVar("version")}_${ebVar("arch")}.${ebVar("ext")}`,
        target: ["dmg", "zip"],
      });
    });

    it("configures Windows NSIS and Linux AppImage/deb targets without hardcoded multi-arch overrides", async () => {
      const { cfg } = await loadValidatedBuilderConfig();

      expect(cfg.win).toStrictEqual({
        icon: "icons/icon.ico",
        artifactName: `Maltor_${ebVar("version")}_${ebVar("arch")}-setup.${ebVar("ext")}`,
        target: ["nsis"],
      });
      expect(cfg.nsis).toStrictEqual({
        oneClick: false,
        allowToChangeInstallationDirectory: true,
      });
      expect(cfg.linux).toStrictEqual({
        icon: "icons/icon.png",
        category: "Development",
        executableName: "maltor",
        artifactName: `Maltor_${ebVar("version")}_${ebVar("arch")}.${ebVar("ext")}`,
        target: ["AppImage", "deb"],
      });
    });

    it("embeds a 256x256 icon entry in icon.ico and declares Linux deb metadata in package.json", () => {
      const ico = fs.readFileSync(path.join(DESKTOP_ROOT, "icons/icon.ico"));
      const count = ico.readUInt16LE(4);
      let has256 = false;
      for (let i = 0; i < count; i += 1) {
        const width = ico.readUInt8(6 + i * 16);
        const height = ico.readUInt8(6 + i * 16 + 1);
        if (width === 0 && height === 0) {
          has256 = true;
        }
      }
      expect(has256).toBeTruthy();

      const pkg: unknown = JSON.parse(
        fs.readFileSync(path.join(DESKTOP_ROOT, "package.json"), "utf-8")
      );
      const homepage =
        typeof pkg === "object" &&
        pkg !== null &&
        "homepage" in pkg &&
        typeof pkg.homepage === "string"
          ? pkg.homepage
          : "";
      const author =
        typeof pkg === "object" &&
        pkg !== null &&
        "author" in pkg &&
        typeof pkg.author === "object" &&
        pkg.author !== null
          ? pkg.author
          : null;
      const authorEmail =
        author !== null && "email" in author && typeof author.email === "string"
          ? author.email
          : "";
      expect(homepage).toMatch(/^https:\/\//u);
      expect(authorEmail).toMatch(/@/u);
    });

    it("references existing icons, entitlements plist, and lifecycle hooks", () => {
      const requiredFiles = [
        "icons/icon.icns",
        "icons/icon.ico",
        "icons/icon.png",
        "build/entitlements.mac.plist",
        "scripts/after-pack.mjs",
        "scripts/after-sign.mjs",
      ];
      const missing = requiredFiles.filter(
        (relPath) => !fs.existsSync(path.join(DESKTOP_ROOT, relPath))
      );
      expect(missing).toStrictEqual([]);
    });

    it("includes required macOS Hardened Runtime entitlements in entitlements.mac.plist", () => {
      const plistPath = path.join(DESKTOP_ROOT, "build/entitlements.mac.plist");
      const plist = fs.readFileSync(plistPath, "utf-8");
      const requiredKeys = [
        "com.apple.security.cs.allow-jit",
        "com.apple.security.cs.allow-unsigned-executable-memory",
        "com.apple.security.cs.disable-library-validation",
        "com.apple.security.network.client",
        "com.apple.security.network.server",
      ];
      const missingKeys = requiredKeys.filter(
        (key) => !plist.includes(`<key>${key}</key>`)
      );

      expect(plist).toContain("<?xml version=");
      expect(plist).toContain("<plist version=");
      expect(missingKeys).toStrictEqual([]);
    });
  });
});
