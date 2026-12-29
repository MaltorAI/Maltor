import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import {
  generateReleaseArtifacts,
  validateFeedUrlPrefix,
  validateHttpsUrl,
  validateSemver,
} from "./release.mjs";

const tempDirs: string[] = [];

const makeFixture = (files: Record<string, string>): string => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "maltor-release-test-"));
  tempDirs.push(root);
  for (const [relPath, content] of Object.entries(files)) {
    const absPath = path.join(root, relPath);
    fs.mkdirSync(path.dirname(absPath), { recursive: true });
    fs.writeFileSync(absPath, content, "utf-8");
  }
  return root;
};

const KNOWN_ABC_SHA256 =
  "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";
const KNOWN_ABC_SHA512_B64 =
  "3a81oZNherrMQXNJriBBMRLm+k6JqX6iCp7u5ktV05ohkpkqJ0/BqDa6PCOj/uu9RU1EI2Q86A4qmslPpUyknw==";
const SCRIPT_SCHEME_URL = ["javascript", ":alert(1)"].join("");
const BASE_URL = "https://releases.maltorai.com/v1.0.0";
const PUB_DATE = "2026-12-26T00:00:00.000Z";
const ALL_SIX = [
  "darwin-arm64",
  "darwin-x64",
  "linux-arm64",
  "linux-x64",
  "windows-arm64",
  "windows-x64",
];
const EXPECTED_FEEDS = [
  "latest-linux-arm64.yml",
  "latest-linux.yml",
  "latest-mac.yml",
  "latest.yml",
];

const sha512B64 = (content: string): string =>
  createHash("sha512").update(content).digest("base64");

const SIX_TARGET_FILES: Record<string, string> = {
  "Maltor_1.0.0_arm64.zip": "abc",
  "Maltor_1.0.0_arm64.zip.blockmap": "bm-mac-arm64",
  "Maltor_1.0.0_arm64.dmg": "mac-arm64-dmg",
  "Maltor_1.0.0_x64.zip": "mac-x64-zip",
  "Maltor_1.0.0_x64.zip.blockmap": "bm-mac-x64",
  "Maltor_1.0.0_x64.dmg": "mac-x64-dmg",
  "Maltor_1.0.0_x64-setup.exe": "win-x64-exe",
  "Maltor_1.0.0_x64-setup.exe.blockmap": "bm-win-x64",
  "Maltor_1.0.0_arm64-setup.exe": "win-arm64-exe",
  "Maltor_1.0.0_arm64-setup.exe.blockmap": "bm-win-arm64",
  "Maltor_1.0.0_x64.AppImage": "linux-x64-appimage",
  "Maltor_1.0.0_amd64.deb": "linux-x64-deb",
  "Maltor_1.0.0_arm64.AppImage": "linux-arm64-appimage",
  "Maltor_1.0.0_arm64.deb": "linux-arm64-deb",
  "maltord-1.0.0-aarch64-apple-darwin.tar.gz": "daemon-mac-arm64",
  "maltord-1.0.0-x86_64-apple-darwin.tar.gz": "daemon-mac-x64",
  "maltord-1.0.0-x86_64-unknown-linux-gnu.tar.gz": "daemon-linux-x64",
  "maltord-1.0.0-aarch64-unknown-linux-gnu.tar.gz": "daemon-linux-arm64",
  "maltord-1.0.0-x86_64-pc-windows-msvc.zip": "daemon-win-x64",
  "maltord-1.0.0-aarch64-pc-windows-msvc.zip": "daemon-win-arm64",
  SHA256SUMS: "stale",
  "release-notes.md": "stale",
  "latest-mac.yml": "stale",
  "latest.yml": "stale",
  "latest-linux.yml": "stale",
  "latest-linux-arm64.yml": "stale",
};

const runGen = (
  files: Record<string, string>,
  opts?: {
    expectPlatforms?: string[] | undefined;
    expectDaemons?: string[] | undefined;
    feedUrlPrefix?: string | undefined;
  }
) =>
  generateReleaseArtifacts({
    version: "1.0.0",
    artifactsDir: makeFixture(files),
    outDir: makeFixture({}),
    primaryBaseUrl: BASE_URL,
    feedUrlPrefix: opts?.feedUrlPrefix,
    pubDate: PUB_DATE,
    expectPlatforms: opts?.expectPlatforms,
    expectDaemons: opts?.expectDaemons,
  });

const isSymlinkPermissionError = (error: unknown): boolean => {
  if (typeof error !== "object" || error === null || !("code" in error)) {
    return false;
  }
  return error.code === "EPERM" || error.code === "EACCES";
};

describe("release artifact generator", () => {
  afterEach(() => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir !== undefined) {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
  });

  it.each(["1.2.3", "0.1.0-rc.1+build.42", "1.0.0-0a.1+exp.sha.5114f85"])(
    "accepts semver %s",
    (raw) => {
      expect(validateSemver(raw)).toBe(raw);
    }
  );

  it.each([
    "v1.2.3",
    "1.2",
    "01.2.3",
    "1.2.3-01",
    "1.2.3-",
    "1.2.3+",
    "../1.2.3",
    " 1.2.3",
    `1.2.3-${"a".repeat(260)}`,
    "",
  ])("rejects invalid semver %j", (raw) => {
    expect(() => validateSemver(raw)).toThrow(/semver/iu);
  });

  it("imports only node:* built-ins so verify-manifests runs without node_modules", () => {
    const source = fs.readFileSync(
      path.resolve(import.meta.dirname, "release.mjs"),
      "utf-8"
    );
    const specifiers = [
      ...source.matchAll(/^\s*import\s+[^"']*["'](?<spec>[^"']+)["']/gmu),
    ].map((m) => m.groups?.spec ?? "");
    expect(specifiers.length).toBeGreaterThan(0);
    expect(
      specifiers.filter((spec) => !spec.startsWith("node:"))
    ).toStrictEqual([]);
  });

  it.each([
    "http://releases.example.com/maltor",
    SCRIPT_SCHEME_URL,
    "https://user:pass@releases.example.com/maltor",
    "https://releases.example.com/maltor?token=abc",
    "https://releases.example.com/maltor#frag",
    "https://releases.example.com/has space",
    "https://releases.example.com/ctrl\nline",
    `https://releases.example.com/${"a".repeat(2050)}`,
    "",
  ])("rejects invalid base URL %j", (rawUrl) => {
    expect(() => validateHttpsUrl(rawUrl, "primaryBaseUrl")).toThrow(
      /primaryBaseUrl/iu
    );
  });

  it.each<[string, string]>([
    ["", ""],
    ["v1.0.0/", "v1.0.0/"],
    ["v1.0.0", "v1.0.0/"],
    ["releases/v1.0.0/", "releases/v1.0.0/"],
  ])("normalizes valid feedUrlPrefix %j -> %j", (raw, expected) => {
    expect(validateFeedUrlPrefix(raw)).toBe(expected);
  });

  it.each([
    "/v1.0.0/",
    "../v1.0.0/",
    "v1.0.0/../evil/",
    "./v1.0.0/",
    "v1.0.0//extra/",
    "https://evil.com/v1.0.0/",
    "v1.0.0\\evil/",
    "v1.0.0?foo=1",
    "v1.0.0#frag",
    "v1.0.0 with space/",
    "v1.0.0\n/",
  ])("rejects unsafe feedUrlPrefix %j", (raw) => {
    expect(() => validateFeedUrlPrefix(raw)).toThrow(/feedUrlPrefix/iu);
  });

  it("generates deterministic SHA256SUMS (with .blockmap) and excludes manifests", () => {
    const rev = Object.fromEntries(
      Object.entries(SIX_TARGET_FILES).toReversed()
    );
    const resA = runGen(SIX_TARGET_FILES, { expectPlatforms: ALL_SIX });
    const resB = runGen(rev, { expectPlatforms: ALL_SIX });
    const outDir = path.dirname(resA.sha256sumsPath);

    expect(resA.sha256sums).toBe(resB.sha256sums);
    expect(resA.sha256sums).toContain(
      `${KNOWN_ABC_SHA256}  Maltor_1.0.0_arm64.zip\n`
    );
    expect(resA.sha256sums).toContain("Maltor_1.0.0_arm64.zip.blockmap\n");
    expect(resA.sha256sums).not.toMatch(
      /SHA256SUMS|release-notes\.md|latest.*\.yml/u
    );
    expect(fs.existsSync(path.join(outDir, "latest.json"))).toBeFalsy();
  });

  it("emits all 4 electron-updater YAML feeds with exact SHA-512 and byte sizes", () => {
    const res = runGen(SIX_TARGET_FILES, { expectPlatforms: ALL_SIX });
    expect(Object.keys(res.feedPaths).toSorted()).toStrictEqual(EXPECTED_FEEDS);
    expect(res.feeds["latest-mac.yml"]).toStrictEqual({
      version: "1.0.0",
      files: [
        {
          url: "Maltor_1.0.0_arm64.zip",
          sha512: KNOWN_ABC_SHA512_B64,
          size: 3,
        },
        {
          url: "Maltor_1.0.0_x64.zip",
          sha512: sha512B64("mac-x64-zip"),
          size: Buffer.byteLength("mac-x64-zip"),
        },
      ],
      path: "Maltor_1.0.0_arm64.zip",
      sha512: KNOWN_ABC_SHA512_B64,
      releaseDate: PUB_DATE,
    });
    expect(res.feeds["latest.yml"]).toStrictEqual({
      version: "1.0.0",
      files: [
        {
          url: "Maltor_1.0.0_x64-setup.exe",
          sha512: sha512B64("win-x64-exe"),
          size: Buffer.byteLength("win-x64-exe"),
        },
        {
          url: "Maltor_1.0.0_arm64-setup.exe",
          sha512: sha512B64("win-arm64-exe"),
          size: Buffer.byteLength("win-arm64-exe"),
        },
      ],
      path: "Maltor_1.0.0_x64-setup.exe",
      sha512: sha512B64("win-x64-exe"),
      releaseDate: PUB_DATE,
    });
    expect({
      x64: res.feeds["latest-linux.yml"]?.files,
      arm64: res.feeds["latest-linux-arm64.yml"]?.files,
    }).toStrictEqual({
      x64: [
        {
          url: "Maltor_1.0.0_x64.AppImage",
          sha512: sha512B64("linux-x64-appimage"),
          size: Buffer.byteLength("linux-x64-appimage"),
        },
      ],
      arm64: [
        {
          url: "Maltor_1.0.0_arm64.AppImage",
          sha512: sha512B64("linux-arm64-appimage"),
          size: Buffer.byteLength("linux-arm64-appimage"),
        },
      ],
    });
    const macYaml = fs.readFileSync(
      res.feedPaths["latest-mac.yml"] ?? "",
      "utf-8"
    );
    expect(macYaml).toBe(
      [
        `version: "1.0.0"`,
        "files:",
        `  - url: "Maltor_1.0.0_arm64.zip"`,
        `    sha512: "${KNOWN_ABC_SHA512_B64}"`,
        "    size: 3",
        `  - url: "Maltor_1.0.0_x64.zip"`,
        `    sha512: "${sha512B64("mac-x64-zip")}"`,
        `    size: ${Buffer.byteLength("mac-x64-zip")}`,
        `path: "Maltor_1.0.0_arm64.zip"`,
        `sha512: "${KNOWN_ABC_SHA512_B64}"`,
        `releaseDate: "${PUB_DATE}"`,
        "",
      ].join("\n")
    );
  });

  it("prefixes feed YAML url and path when feedUrlPrefix is set (for R2 root manifests)", () => {
    const res = runGen(SIX_TARGET_FILES, {
      expectPlatforms: ALL_SIX,
      feedUrlPrefix: "v1.0.0/",
    });
    expect(res.feeds["latest-mac.yml"]?.files.map((f) => f.url)).toStrictEqual([
      "v1.0.0/Maltor_1.0.0_arm64.zip",
      "v1.0.0/Maltor_1.0.0_x64.zip",
    ]);
    expect({
      mac: res.feeds["latest-mac.yml"]?.path,
      win: res.feeds["latest.yml"]?.path,
      linuxX64: res.feeds["latest-linux.yml"]?.path,
      linuxArm64: res.feeds["latest-linux-arm64.yml"]?.path,
    }).toStrictEqual({
      mac: "v1.0.0/Maltor_1.0.0_arm64.zip",
      win: "v1.0.0/Maltor_1.0.0_x64-setup.exe",
      linuxX64: "v1.0.0/Maltor_1.0.0_x64.AppImage",
      linuxArm64: "v1.0.0/Maltor_1.0.0_arm64.AppImage",
    });
    const macYaml = fs.readFileSync(
      res.feedPaths["latest-mac.yml"] ?? "",
      "utf-8"
    );
    expect(macYaml).toContain(`url: "v1.0.0/Maltor_1.0.0_arm64.zip"`);
    expect(macYaml).toContain(`path: "v1.0.0/Maltor_1.0.0_arm64.zip"`);
  });

  it("renders release-notes.md with user installers, standalone daemon, and hidden updater files", () => {
    const res = runGen(SIX_TARGET_FILES);
    const notes = fs.readFileSync(res.releaseNotesPath, "utf-8");
    const [desktopSection = "", daemonSection = ""] = notes.split("<details>");
    const expectedDesktop = [
      "Apple Silicon (arm64)",
      "Maltor_1.0.0_arm64.dmg",
      "Maltor_1.0.0_x64.dmg",
      "Maltor_1.0.0_x64-setup.exe",
      "Maltor_1.0.0_arm64-setup.exe",
      "Maltor_1.0.0_amd64.deb",
      "Maltor_1.0.0_arm64.deb",
      "Maltor_1.0.0_x64.AppImage",
      "Maltor_1.0.0_arm64.AppImage",
    ];
    expect(
      expectedDesktop.every((s) => desktopSection.includes(s))
    ).toBeTruthy();
    // Hide internal macOS .zip updater archives, .blockmap files, and latest*.yml from user download table
    expect(desktopSection).not.toMatch(/\.zip|\.blockmap|latest.*\.yml/u);
    expect(daemonSection).toContain("Standalone Daemon");
    expect(daemonSection).toContain(
      "maltord-1.0.0-aarch64-apple-darwin.tar.gz"
    );
    expect(daemonSection).toContain("maltord-1.0.0-x86_64-pc-windows-msvc.zip");
  });

  it.each<[string, Record<string, string>, string[] | undefined, RegExp]>([
    ["empty artifacts directory", {}, undefined, /no release artifacts/iu],
    [
      "macOS arm64 updater named aarch64 (missing 'arm64' for MacUpdater.js:31)",
      { "Maltor_1.0.0_aarch64.zip": "x" },
      undefined,
      /arm64/iu,
    ],
    [
      "duplicate updater key",
      {
        "Maltor_1.0.0_x64-setup.exe": "e1",
        "Maltor_1.0.0_x86_64-setup.exe": "e2",
      },
      undefined,
      /duplicate updater platform/iu,
    ],
    [
      "missing expectPlatforms target",
      {
        "Maltor_1.0.0_arm64.zip": "x",
      },
      ["darwin-arm64", "linux-x64"],
      /missing required.*linux-x64/iu,
    ],
  ])("fails closed on %s", (_label, files, expectPlatforms, expected) => {
    expect(() => runGen(files, { expectPlatforms })).toThrow(expected);
  });

  it("hashes multi-chunk payloads accurately and validates expectDaemons completeness", () => {
    // 192 KiB > 64 KiB streaming chunk size to exercise multi-chunk hashing.
    const largePayload = "0123456789abcdef".repeat(12_000);
    const files = {
      ...SIX_TARGET_FILES,
      "Maltor_1.0.0_x64-setup.exe": largePayload,
    };
    const res = runGen(files, {
      expectPlatforms: ALL_SIX,
      expectDaemons: ALL_SIX,
    });
    const expectedSha256 = createHash("sha256")
      .update(largePayload)
      .digest("hex");
    expect(res.sha256sums).toContain(
      `${expectedSha256}  Maltor_1.0.0_x64-setup.exe\n`
    );
    expect(res.feeds["latest.yml"]?.files[0]).toStrictEqual({
      url: "Maltor_1.0.0_x64-setup.exe",
      sha512: sha512B64(largePayload),
      size: Buffer.byteLength(largePayload),
    });

    const missingDaemon = { ...SIX_TARGET_FILES };
    delete missingDaemon["maltord-1.0.0-aarch64-unknown-linux-gnu.tar.gz"];
    expect(() =>
      runGen(missingDaemon, {
        expectPlatforms: ALL_SIX,
        expectDaemons: ALL_SIX,
      })
    ).toThrow(/missing required daemon.*linux-arm64/iu);

    const dupDaemon = {
      ...SIX_TARGET_FILES,
      "maltord-1.0.0-arm64-unknown-linux-gnu.tar.gz": "dup",
    };
    expect(() =>
      runGen(dupDaemon, {
        expectPlatforms: ALL_SIX,
        expectDaemons: ALL_SIX,
      })
    ).toThrow(/duplicate daemon platform.*linux-arm64/iu);
  });

  it("rejects symlinks inside artifacts directory", () => {
    const root = makeFixture({
      "outside.dmg": "outside",
      "artifacts/Maltor_1.0.0_arm64.dmg": "real",
    });
    try {
      fs.symlinkSync(
        path.join(root, "outside.dmg"),
        path.join(root, "artifacts", "evil.dmg")
      );
    } catch (error) {
      if (isSymlinkPermissionError(error)) {
        return;
      }
      throw error;
    }
    expect(() =>
      generateReleaseArtifacts({
        version: "1.0.0",
        artifactsDir: path.join(root, "artifacts"),
        outDir: makeFixture({}),
        primaryBaseUrl: BASE_URL,
        pubDate: PUB_DATE,
      })
    ).toThrow(/symlink/iu);
  });
});
