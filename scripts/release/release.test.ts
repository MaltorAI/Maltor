import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import {
  generateReleaseManifests,
  parseMirrorBaseUrls,
  validateHttpsUrl,
  validateSemver,
} from "./manifest.mjs";
import { parseMirrorTargets, syncMirrors } from "./sync-mirrors.mjs";
import { verifyWebDist } from "./verify-web-dist.mjs";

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

const cleanupTempDirs = (): void => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir !== undefined) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
};

const VALID_INDEX_HTML = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>Maltor</title>
    <script type="module" crossorigin src="/assets/index-abc123.js"></script>
    <link rel="stylesheet" crossorigin href="/assets/index-abc123.css" />
  </head>
  <body>
    <div id="root"></div>
  </body>
</html>
`;

const PLACEHOLDER_INDEX_HTML =
  '<!doctype html><html lang="en"><head><meta charset="utf-8" /><title>Maltor</title></head><body></body></html>\n';

const KNOWN_ABC_SHA256 =
  "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";

const SCRIPT_SCHEME_URL = ["javascript", ":alert(1)"].join("");

const BASE_RELEASE_FILES: Record<string, string> = {
  "Maltor_1.0.0_aarch64.app.tar.gz": "abc",
  "Maltor_1.0.0_aarch64.app.tar.gz.sig": "dGVzdC1zaWctbWFj\n",
  "Maltor_1.0.0_aarch64.dmg": "dmg-bytes",
  "Maltor_1.0.0_x64-setup.exe": "exe-bytes",
  "Maltor_1.0.0_x64-setup.exe.sig": "dGVzdC1zaWctd2lu\n",
  "Maltor_1.0.0_amd64.AppImage": "appimage-bytes",
  "Maltor_1.0.0_amd64.AppImage.sig": "dGVzdC1zaWctbGludXg=\n",
  "maltord-x86_64-pc-windows-msvc.exe": "daemon-bytes",
  SHA256SUMS: "stale",
  "latest.json": "{}",
  "download-manifest.json": "{}",
};

const BASE_MANIFEST_OPTIONS = {
  version: "1.0.0",
  primaryBaseUrl: "https://releases.maltorai.com/releases/v1.0.0/",
  mirrorBaseUrls: [
    "https://github.com/MaltorAI/Maltor/releases/download/v1.0.0",
    "https://releases.maltorai.com/releases/v1.0.0",
  ],
  notes: "Initial release",
  pubDate: "2026-12-26T00:00:00.000Z",
};

describe("web dist verification guard", () => {
  afterEach(cleanupTempDirs);

  it("accepts a complete web build with index.html and referenced asset bundles", () => {
    const distDir = makeFixture({
      "index.html": VALID_INDEX_HTML,
      "assets/index-abc123.js": "console.log('maltor');\n",
      "assets/index-abc123.css": ":root { color-scheme: dark; }\n",
    });

    expect(verifyWebDist(distDir)).toStrictEqual({ ok: true, errors: [] });
  });

  it("rejects a missing dist directory", () => {
    const missing = path.join(
      makeFixture({ "README.md": "placeholder" }),
      "dist"
    );

    const result = verifyWebDist(missing);
    expect(result.ok).toBeFalsy();
    expect(result.errors.join("\n")).toContain("dist");
  });

  it.each([
    {
      label: "missing index.html",
      files: {
        "assets/index-abc123.js": "console.log('ok');",
      },
      expectedFragment: "index.html",
    },
    {
      label: "build.rs placeholder empty body",
      files: {
        "index.html": PLACEHOLDER_INDEX_HTML,
        "assets/index-abc123.js": "console.log('ok');",
      },
      expectedFragment: "placeholder",
    },
    {
      label: "html without script tags",
      files: {
        "index.html":
          '<!doctype html><html><head><link rel="stylesheet" href="/assets/index.css" /></head><body><div id="root"></div></body></html>',
        "assets/index.css": "body {}",
      },
      expectedFragment: "script",
    },
    {
      label: "missing assets directory",
      files: {
        "index.html": VALID_INDEX_HTML,
      },
      expectedFragment: "assets",
    },
    {
      label: "assets directory without js or css bundles",
      files: {
        "index.html": VALID_INDEX_HTML,
        "assets/logo.svg": "<svg></svg>",
      },
      expectedFragment: "bundle",
    },
    {
      label: "referenced local asset missing on disk",
      files: {
        "index.html": VALID_INDEX_HTML,
        "assets/index-abc123.js": "console.log('ok');",
      },
      expectedFragment: "/assets/index-abc123.css",
    },
    {
      label: "asset reference using parent traversal",
      files: {
        "index.html":
          '<!doctype html><html><head><script src="/assets/../secret.js"></script></head><body><div id="root"></div></body></html>',
        "assets/index-abc123.js": "console.log('ok');",
      },
      expectedFragment: "traversal",
    },
  ])("fails closed on $label", ({ files, expectedFragment }) => {
    const distDir = makeFixture(files);

    const result = verifyWebDist(distDir);
    expect(result.ok).toBeFalsy();
    expect(result.errors.join("\n").toLowerCase()).toContain(
      expectedFragment.toLowerCase()
    );
  });

  it("rejects symlinked referenced asset files", () => {
    const distDir = makeFixture({
      "outside.js": "console.log('outside');",
      "dist/index.html": VALID_INDEX_HTML,
      "dist/assets/index-abc123.css": "body {}",
    });
    fs.symlinkSync(
      path.join(distDir, "outside.js"),
      path.join(distDir, "dist", "assets", "index-abc123.js")
    );

    const result = verifyWebDist(path.join(distDir, "dist"));
    expect(result.ok).toBeFalsy();
    expect(result.errors.join("\n").toLowerCase()).toContain("symlink");
  });
});

describe("release manifests", () => {
  afterEach(cleanupTempDirs);

  it.each(["1.2.3", "0.1.0-rc.1+build.42"])(
    "accepts valid semver %s",
    (raw) => {
      expect(validateSemver(raw)).toBe(raw);
    }
  );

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
  ])("rejects invalid or non-HTTPS base URL %j", (rawUrl) => {
    expect(() => validateHttpsUrl(rawUrl, "primaryBaseUrl")).toThrow(
      /primaryBaseUrl/iu
    );
  });

  it("parses comma-separated mirror URLs and drops blanks", () => {
    expect(
      parseMirrorBaseUrls(
        " https://mirror-a.example.com/r/ , , https://mirror-b.example.com/r "
      )
    ).toStrictEqual([
      "https://mirror-a.example.com/r",
      "https://mirror-b.example.com/r",
    ]);
    expect(parseMirrorBaseUrls("")).toStrictEqual([]);
    expect(parseMirrorBaseUrls(undefined)).toStrictEqual([]);
  });

  it("generates byte-for-byte deterministic SHA256SUMS and excludes metadata files", () => {
    const reversedFiles: Record<string, string> = {};
    for (const [k, v] of Object.entries(BASE_RELEASE_FILES).toReversed()) {
      reversedFiles[k] = v;
    }
    const outA = makeFixture({});
    const outB = makeFixture({});

    generateReleaseManifests({
      ...BASE_MANIFEST_OPTIONS,
      artifactsDir: makeFixture(BASE_RELEASE_FILES),
      outDir: outA,
    });
    generateReleaseManifests({
      ...BASE_MANIFEST_OPTIONS,
      artifactsDir: makeFixture(reversedFiles),
      outDir: outB,
    });

    const sumsA = fs.readFileSync(path.join(outA, "SHA256SUMS"), "utf-8");
    const sumsB = fs.readFileSync(path.join(outB, "SHA256SUMS"), "utf-8");
    expect(sumsA).toBe(sumsB);
    expect(sumsA).toContain(
      `${KNOWN_ABC_SHA256}  Maltor_1.0.0_aarch64.app.tar.gz\n`
    );
    expect(sumsA).not.toMatch(
      /\.sig|SHA256SUMS|latest\.json|download-manifest/u
    );
  });

  it("emits deterministic Tauri v2 latest.json updater manifest", () => {
    const outA = makeFixture({});
    const outB = makeFixture({});
    const resA = generateReleaseManifests({
      ...BASE_MANIFEST_OPTIONS,
      artifactsDir: makeFixture(BASE_RELEASE_FILES),
      outDir: outA,
    });
    generateReleaseManifests({
      ...BASE_MANIFEST_OPTIONS,
      artifactsDir: makeFixture(BASE_RELEASE_FILES),
      outDir: outB,
    });

    expect(fs.readFileSync(path.join(outA, "latest.json"), "utf-8")).toBe(
      fs.readFileSync(path.join(outB, "latest.json"), "utf-8")
    );
    expect(resA.updaterManifest).toStrictEqual({
      version: "1.0.0",
      notes: "Initial release",
      pub_date: "2026-12-26T00:00:00.000Z",
      platforms: {
        "darwin-aarch64": {
          signature: "dGVzdC1zaWctbWFj",
          url: "https://releases.maltorai.com/releases/v1.0.0/Maltor_1.0.0_aarch64.app.tar.gz",
        },
        "linux-x86_64": {
          signature: "dGVzdC1zaWctbGludXg=",
          url: "https://releases.maltorai.com/releases/v1.0.0/Maltor_1.0.0_amd64.AppImage",
        },
        "windows-x86_64": {
          signature: "dGVzdC1zaWctd2lu",
          url: "https://releases.maltorai.com/releases/v1.0.0/Maltor_1.0.0_x64-setup.exe",
        },
      },
    });
  });

  it("emits download-manifest.json with deduplicated sources and daemon classification", () => {
    const res = generateReleaseManifests({
      ...BASE_MANIFEST_OPTIONS,
      artifactsDir: makeFixture(BASE_RELEASE_FILES),
      outDir: makeFixture({}),
    });

    expect(res.downloadManifest.sources).toStrictEqual([
      "https://releases.maltorai.com/releases/v1.0.0",
      "https://github.com/MaltorAI/Maltor/releases/download/v1.0.0",
    ]);
    expect(res.downloadManifest.sha256sumsUrl).toBe(
      "https://releases.maltorai.com/releases/v1.0.0/SHA256SUMS"
    );
    expect(
      res.downloadManifest.artifacts.find(
        (item) => item.name === "maltord-x86_64-pc-windows-msvc.exe"
      )
    ).toMatchObject({
      kind: "daemon",
      platform: "windows",
      arch: "x86_64",
    });
    expect(
      res.downloadManifest.artifacts.find(
        (item) => item.name === "Maltor_1.0.0_aarch64.dmg"
      )
    ).toMatchObject({
      kind: "installer",
      platform: "darwin",
      arch: "aarch64",
      urls: [
        "https://releases.maltorai.com/releases/v1.0.0/Maltor_1.0.0_aarch64.dmg",
        "https://github.com/MaltorAI/Maltor/releases/download/v1.0.0/Maltor_1.0.0_aarch64.dmg",
      ],
    });
  });

  it("renders a grouped human-readable release-notes.md hiding .app.tar.gz and supporting Debian amd64/arm64 .deb names", () => {
    const outDir = makeFixture({});
    const res = generateReleaseManifests({
      ...BASE_MANIFEST_OPTIONS,
      artifactsDir: makeFixture({
        ...BASE_RELEASE_FILES,
        "Maltor_1.0.0_x86_64.dmg": "intel-dmg",
        "Maltor_1.0.0_aarch64-setup.exe": "win-arm64",
        "Maltor_1.0.0_aarch64-setup.exe.sig": "sig-win-arm64",
        "Maltor_1.0.0_amd64.deb": "deb-amd64",
        "Maltor_1.0.0_arm64.deb": "deb-arm64",
        "Maltor_1.0.0_aarch64.AppImage": "appimage-arm64",
        "Maltor_1.0.0_aarch64.AppImage.sig": "sig-linux-arm64",
        "maltord-1.0.0-aarch64-apple-darwin.tar.gz": "daemon-mac-arm64",
      }),
      outDir,
    });

    const notesOnDisk = fs.readFileSync(res.releaseNotesPath, "utf-8");
    expect(notesOnDisk).toBe(res.releaseNotes);
    expect(notesOnDisk).toContain("Apple Silicon (aarch64)");
    expect(notesOnDisk).toContain("Maltor_1.0.0_amd64.deb");
    expect(notesOnDisk).toContain("Maltor_1.0.0_arm64.deb");
    expect(notesOnDisk).not.toMatch(/\.app\.tar\.gz|latest\.json|\.sig/u);
  });

  it.each([
    {
      label: "empty artifacts directory",
      files: {},
      expectedError: /no release artifacts/iu,
    },
    {
      label: "updater artifact missing .sig file",
      files: {
        "Maltor_1.0.0_aarch64.app.tar.gz": "payload",
      },
      expectedError: /missing signature/iu,
    },
    {
      label: "updater artifact with empty whitespace .sig file",
      files: {
        "Maltor_1.0.0_aarch64.app.tar.gz": "payload",
        "Maltor_1.0.0_aarch64.app.tar.gz.sig": "   \n\t ",
      },
      expectedError: /empty/iu,
    },
    {
      label: "duplicate updater platform key",
      files: {
        "Maltor_1.0.0_x64.msi": "msi-bytes",
        "Maltor_1.0.0_x64.msi.sig": "sig1",
        "Maltor_1.0.0_x64-setup.exe": "exe-bytes",
        "Maltor_1.0.0_x64-setup.exe.sig": "sig2",
      },
      expectedError: /duplicate updater platform/iu,
    },
  ])("fails closed on $label", ({ files, expectedError }) => {
    const artifactsDir = makeFixture(files);
    const outDir = makeFixture({});

    expect(() =>
      generateReleaseManifests({
        version: "1.0.0",
        artifactsDir,
        outDir,
        primaryBaseUrl: "https://releases.maltorai.com/releases/v1.0.0",
        pubDate: "2026-12-26T00:00:00.000Z",
      })
    ).toThrow(expectedError);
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
      generateReleaseManifests({
        version: "1.0.0",
        artifactsDir: path.join(root, "artifacts"),
        outDir: makeFixture({}),
        primaryBaseUrl: "https://releases.maltorai.com/releases/v1.0.0",
        pubDate: "2026-12-26T00:00:00.000Z",
      })
    ).toThrow(/symlink/iu);
  });
});

describe("mirror sync helper", () => {
  afterEach(cleanupTempDirs);

  it("treats unset or empty mirror target config as a safe no-op", async () => {
    expect(parseMirrorTargets(undefined)).toStrictEqual([]);
    expect(parseMirrorTargets("")).toStrictEqual([]);
    expect(parseMirrorTargets("   \n")).toStrictEqual([]);

    const executor = vi.fn<() => void>();
    const result = await syncMirrors({
      artifactsDir: makeFixture({}),
      targets: [],
      dryRun: false,
      executor,
    });

    expect(result).toStrictEqual({
      skipped: true,
      dryRun: false,
      planned: [],
      synced: [],
    });
    expect(executor).not.toHaveBeenCalled();
  });

  it("parses valid s3, r2, and webhook-noop targets and normalizes prefixes", () => {
    const raw = JSON.stringify([
      {
        name: "cf-r2",
        type: "r2",
        bucket: "maltor-releases",
        endpoint: "https://acct.r2.cloudflarestorage.com/",
        prefix: "/v1.0.0/",
        publicBaseUrl: "https://downloads.maltorai.com/",
      },
      {
        name: "backup-s3",
        type: "s3",
        bucket: "maltor-backup",
        publicBaseUrl: "https://backup.example.com",
      },
      {
        name: "noop-hook",
        type: "webhook-noop",
        publicBaseUrl: "https://hook.example.com/releases",
      },
    ]);

    expect(parseMirrorTargets(raw)).toStrictEqual([
      {
        name: "cf-r2",
        type: "r2",
        bucket: "maltor-releases",
        endpoint: "https://acct.r2.cloudflarestorage.com",
        prefix: "v1.0.0",
        publicBaseUrl: "https://downloads.maltorai.com",
      },
      {
        name: "backup-s3",
        type: "s3",
        bucket: "maltor-backup",
        endpoint: undefined,
        prefix: "",
        publicBaseUrl: "https://backup.example.com",
      },
      {
        name: "noop-hook",
        type: "webhook-noop",
        bucket: undefined,
        endpoint: undefined,
        prefix: "",
        publicBaseUrl: "https://hook.example.com/releases",
      },
    ]);
  });

  it.each([
    { label: "malformed JSON", raw: "{not-json", pattern: /json/iu },
    { label: "non-array JSON", raw: "{}", pattern: /array/iu },
    {
      label: "unknown target type",
      raw: JSON.stringify([
        {
          name: "ftp-mirror",
          type: "ftp",
          publicBaseUrl: "https://mirror.example.com",
        },
      ]),
      pattern: /type/iu,
    },
    {
      label: "non-HTTPS endpoint",
      raw: JSON.stringify([
        {
          name: "insecure",
          type: "r2",
          bucket: "bkt",
          endpoint: "http://acct.r2.cloudflarestorage.com",
          publicBaseUrl: "https://mirror.example.com",
        },
      ]),
      pattern: /https/iu,
    },
    {
      label: "non-HTTPS publicBaseUrl",
      raw: JSON.stringify([
        {
          name: "insecure-pub",
          type: "webhook-noop",
          publicBaseUrl: "http://mirror.example.com",
        },
      ]),
      pattern: /https/iu,
    },
    {
      label: "missing bucket for s3",
      raw: JSON.stringify([
        {
          name: "s3-no-bucket",
          type: "s3",
          publicBaseUrl: "https://mirror.example.com",
        },
      ]),
      pattern: /bucket/iu,
    },
    {
      label: "missing endpoint for r2",
      raw: JSON.stringify([
        {
          name: "r2-no-endpoint",
          type: "r2",
          bucket: "bkt",
          publicBaseUrl: "https://mirror.example.com",
        },
      ]),
      pattern: /endpoint/iu,
    },
    {
      label: "path traversal in prefix",
      raw: JSON.stringify([
        {
          name: "trav",
          type: "s3",
          bucket: "bkt",
          prefix: "v1/../secret",
          publicBaseUrl: "https://mirror.example.com",
        },
      ]),
      pattern: /traversal/iu,
    },
    {
      label: "duplicate target names",
      raw: JSON.stringify([
        {
          name: "dup",
          type: "webhook-noop",
          publicBaseUrl: "https://a.example.com",
        },
        {
          name: "dup",
          type: "webhook-noop",
          publicBaseUrl: "https://b.example.com",
        },
      ]),
      pattern: /duplicate/iu,
    },
  ])("rejects $label", ({ raw, pattern }) => {
    expect(() => parseMirrorTargets(raw)).toThrow(pattern);
  });

  it("plans uploads in dry-run mode without invoking executor", async () => {
    const artifactsDir = makeFixture({
      "b.dmg": "b",
      "a.dmg": "a",
    });
    const executor = vi.fn<() => void>();
    const targets = parseMirrorTargets(
      JSON.stringify([
        {
          name: "cf-r2",
          type: "r2",
          bucket: "maltor",
          endpoint: "https://acct.r2.cloudflarestorage.com",
          prefix: "releases/v1.0.0",
          publicBaseUrl: "https://downloads.maltorai.com/releases/v1.0.0",
        },
      ])
    );

    const result = await syncMirrors({
      artifactsDir,
      targets,
      dryRun: true,
      executor,
    });

    expect(result.skipped).toBeFalsy();
    expect(result.dryRun).toBeTruthy();
    expect(result.synced).toStrictEqual([]);
    expect(result.planned.map((item) => item.objectKey)).toStrictEqual([
      "releases/v1.0.0/a.dmg",
      "releases/v1.0.0/b.dmg",
    ]);
    expect(executor).not.toHaveBeenCalled();
  });

  it("executes s3/r2 uploads via injected executor and skips webhook-noop network calls", async () => {
    const artifactsDir = makeFixture({
      "Maltor_1.0.0_aarch64.dmg": "dmg",
    });
    const executor = vi.fn<() => void>();
    const targets = parseMirrorTargets(
      JSON.stringify([
        {
          name: "r2",
          type: "r2",
          bucket: "maltor",
          endpoint: "https://acct.r2.cloudflarestorage.com",
          prefix: "v1.0.0",
          publicBaseUrl: "https://downloads.maltorai.com/v1.0.0",
        },
        {
          name: "hook",
          type: "webhook-noop",
          publicBaseUrl: "https://hook.example.com/v1.0.0",
        },
      ])
    );

    const result = await syncMirrors({
      artifactsDir,
      targets,
      dryRun: false,
      executor,
    });

    expect(executor).toHaveBeenCalledOnce();
    expect(result.synced).toHaveLength(2);
    expect(result.synced[0]?.targetName).toBe("r2");
    expect(result.synced[1]?.targetName).toBe("hook");
  });

  it("fails closed when executor fails or artifacts dir contains a symlink", async () => {
    const root = makeFixture({
      "outside.dmg": "secret",
      "artifacts/real.dmg": "real",
    });
    fs.symlinkSync(
      path.join(root, "outside.dmg"),
      path.join(root, "artifacts", "evil.dmg")
    );
    const targets = parseMirrorTargets(
      JSON.stringify([
        {
          name: "hook",
          type: "webhook-noop",
          publicBaseUrl: "https://hook.example.com",
        },
      ])
    );

    await expect(
      syncMirrors({
        artifactsDir: path.join(root, "artifacts"),
        targets,
        dryRun: true,
      })
    ).rejects.toThrow(/symlink/iu);

    const cleanDir = makeFixture({ "real.dmg": "real" });
    const failingTargets = parseMirrorTargets(
      JSON.stringify([
        {
          name: "s3",
          type: "s3",
          bucket: "maltor",
          publicBaseUrl: "https://mirror.example.com",
        },
      ])
    );
    await expect(
      syncMirrors({
        artifactsDir: cleanDir,
        targets: failingTargets,
        dryRun: false,
        executor: () => {
          throw new Error("upload failed");
        },
      })
    ).rejects.toThrow("upload failed");
  });
});
