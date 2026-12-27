import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import {
  generateReleaseArtifacts,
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
const SCRIPT_SCHEME_URL = ["javascript", ":alert(1)"].join("");
const BASE_URL = "https://releases.maltorai.com/releases/v1.0.0/";
const ALL_SIX = [
  "darwin-aarch64",
  "darwin-x86_64",
  "linux-aarch64",
  "linux-x86_64",
  "windows-aarch64",
  "windows-x86_64",
];

const SIX_TARGET_FILES: Record<string, string> = {
  "Maltor_1.0.0_aarch64.app.tar.gz": "abc",
  "Maltor_1.0.0_aarch64.app.tar.gz.sig": "sig-mac-arm64\n",
  "Maltor_1.0.0_aarch64.dmg": "mac-arm64-dmg",
  "Maltor_1.0.0_x86_64.app.tar.gz": "mac-x64-app",
  "Maltor_1.0.0_x86_64.app.tar.gz.sig": "sig-mac-x64\n",
  "Maltor_1.0.0_x86_64.dmg": "mac-x64-dmg",
  "Maltor_1.0.0_x64-setup.exe": "win-x64-exe",
  "Maltor_1.0.0_x64-setup.exe.sig": "sig-win-x64\n",
  "Maltor_1.0.0_aarch64-setup.exe": "win-arm64-exe",
  "Maltor_1.0.0_aarch64-setup.exe.sig": "sig-win-arm64\n",
  "Maltor_1.0.0_amd64.AppImage": "linux-x64-appimage",
  "Maltor_1.0.0_amd64.AppImage.sig": "sig-linux-x64\n",
  "Maltor_1.0.0_amd64.deb": "linux-x64-deb",
  "Maltor_1.0.0_aarch64.AppImage": "linux-arm64-appimage",
  "Maltor_1.0.0_aarch64.AppImage.sig": "sig-linux-arm64\n",
  "Maltor_1.0.0_arm64.deb": "linux-arm64-deb",
  "maltord-1.0.0-aarch64-apple-darwin.tar.gz": "daemon-mac-arm64",
  "maltord-x86_64-pc-windows-msvc.exe": "daemon-win-x64",
  SHA256SUMS: "stale",
  "latest.json": "{}",
};

const runGen = (files: Record<string, string>, expectPlatforms?: string[]) =>
  generateReleaseArtifacts({
    version: "1.0.0",
    artifactsDir: makeFixture(files),
    outDir: makeFixture({}),
    primaryBaseUrl: BASE_URL,
    notes: "Initial release",
    pubDate: "2026-12-26T00:00:00.000Z",
    expectPlatforms,
  });

describe("release artifact generator", () => {
  afterEach(() => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir !== undefined) {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
  });

  it.each(["1.2.3", "0.1.0-rc.1+build.42"])("accepts semver %s", (raw) => {
    expect(validateSemver(raw)).toBe(raw);
  });

  it.each(["v1.2.3", "1.2", "../1.2.3", " 1.2.3", ""])(
    "rejects invalid semver %j",
    (raw) => {
      expect(() => validateSemver(raw)).toThrow(/semver/iu);
    }
  );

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

  it("generates deterministic SHA256SUMS and 6-target latest.json only", () => {
    const rev = Object.fromEntries(
      Object.entries(SIX_TARGET_FILES).toReversed()
    );
    const resA = runGen(SIX_TARGET_FILES, ALL_SIX);
    const resB = runGen(rev, ALL_SIX);
    const outDir = path.dirname(resA.sha256sumsPath);

    expect(resA.sha256sums).toBe(resB.sha256sums);
    expect(resA.sha256sums).toContain(
      `${KNOWN_ABC_SHA256}  Maltor_1.0.0_aarch64.app.tar.gz\n`
    );
    expect(resA.sha256sums).not.toMatch(/\.sig|SHA256SUMS|latest\.json/u);
    expect(Object.keys(resA.latestJson.platforms)).toStrictEqual(ALL_SIX);
    expect(
      fs.existsSync(path.join(outDir, "download-manifest.json"))
    ).toBeFalsy();
  });

  it("renders release-notes.md with Debian .deb arches and hidden updater files", () => {
    const res = runGen(SIX_TARGET_FILES);
    const notes = fs.readFileSync(res.releaseNotesPath, "utf-8");

    expect(notes).toContain("Apple Silicon (aarch64)");
    expect(notes).toContain("Maltor_1.0.0_amd64.deb");
    expect(notes).toContain("Maltor_1.0.0_arm64.deb");
    expect(notes).toContain("Standalone Daemon");
    expect(notes).not.toMatch(/\.app\.tar\.gz|latest\.json|\.sig/u);
  });

  it.each<[string, Record<string, string>, string[] | undefined, RegExp]>([
    ["empty artifacts directory", {}, undefined, /no release artifacts/iu],
    [
      "missing .sig file",
      { "Maltor_1.0.0_aarch64.app.tar.gz": "x" },
      undefined,
      /missing signature/iu,
    ],
    [
      "empty .sig file",
      {
        "Maltor_1.0.0_aarch64.app.tar.gz": "x",
        "Maltor_1.0.0_aarch64.app.tar.gz.sig": " \n\t ",
      },
      undefined,
      /empty/iu,
    ],
    [
      "duplicate updater key",
      {
        "Maltor_1.0.0_x64.msi": "m",
        "Maltor_1.0.0_x64.msi.sig": "s1",
        "Maltor_1.0.0_x64-setup.exe": "e",
        "Maltor_1.0.0_x64-setup.exe.sig": "s2",
      },
      undefined,
      /duplicate updater platform/iu,
    ],
    [
      "missing expectPlatforms target",
      {
        "Maltor_1.0.0_aarch64.app.tar.gz": "x",
        "Maltor_1.0.0_aarch64.app.tar.gz.sig": "s",
      },
      ["darwin-aarch64", "linux-x86_64"],
      /missing required.*linux-x86_64/iu,
    ],
  ])("fails closed on %s", (_label, files, expectPlatforms, expected) => {
    expect(() => runGen(files, expectPlatforms)).toThrow(expected);
  });

  it("rejects symlinks inside artifacts directory", () => {
    const root = makeFixture({
      "outside.dmg": "outside",
      "artifacts/Maltor_1.0.0_aarch64.dmg": "real",
    });
    fs.symlinkSync(
      path.join(root, "outside.dmg"),
      path.join(root, "artifacts", "evil.dmg")
    );
    expect(() =>
      generateReleaseArtifacts({
        version: "1.0.0",
        artifactsDir: path.join(root, "artifacts"),
        outDir: makeFixture({}),
        primaryBaseUrl: BASE_URL,
        pubDate: "2026-12-26T00:00:00.000Z",
      })
    ).toThrow(/symlink/iu);
  });
});
