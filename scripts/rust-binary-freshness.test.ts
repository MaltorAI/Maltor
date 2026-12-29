import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import {
  assertRustBinariesFreshForSkip,
  checkRustBinariesFreshness,
} from "./rust-binary-freshness.mjs";

const tempDirs: string[] = [];

const makeRepo = (
  files: Record<string, { content: string; mtimeSec: number }>
): string => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "maltor-freshness-"));
  tempDirs.push(root);
  for (const [relPath, spec] of Object.entries(files)) {
    const absPath = path.join(root, relPath);
    fs.mkdirSync(path.dirname(absPath), { recursive: true });
    fs.writeFileSync(absPath, spec.content, "utf-8");
    const ts = new Date(spec.mtimeSec * 1000);
    fs.utimesSync(absPath, ts, ts);
  }
  return root;
};

describe("rust binary freshness guard", () => {
  afterEach(() => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir !== undefined) {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
  });

  it("passes when binaries are newer than all watched Rust sources and manifests", () => {
    const root = makeRepo({
      "Cargo.toml": { content: "[workspace]\n", mtimeSec: 1_700_000_010 },
      "Cargo.lock": { content: "# lock\n", mtimeSec: 1_700_000_015 },
      "crates/contract/src/lib.rs": {
        content: "pub fn ok() {}\n",
        mtimeSec: 1_700_000_020,
      },
      "apps/daemon/src/main.rs": {
        content: "fn main() {}\n",
        mtimeSec: 1_700_000_025,
      },
      "target/debug/maltord": {
        content: "bin",
        mtimeSec: 1_700_000_100,
      },
    });
    const bin = path.join(root, "target/debug/maltord");
    expect(
      checkRustBinariesFreshness({ repoRoot: root, binaries: [bin] })
    ).toMatchObject({ fresh: true, reason: "up-to-date" });
    expect(() =>
      assertRustBinariesFreshForSkip({
        repoRoot: root,
        binaries: [bin],
        env: { MALTOR_SKIP_CARGO_BUILD: "1" },
      })
    ).not.toThrow();
  });

  it("fails closed when any watched Rust source is newer than the binary under MALTOR_SKIP_CARGO_BUILD=1", () => {
    const root = makeRepo({
      "Cargo.toml": { content: "[workspace]\n", mtimeSec: 1_700_000_010 },
      "crates/contract/src/lib.rs": {
        content: "pub fn changed() {}\n",
        mtimeSec: 1_700_000_200,
      },
      "target/debug/export_contract": {
        content: "old-bin",
        mtimeSec: 1_700_000_100,
      },
    });
    const bin = path.join(root, "target/debug/export_contract");
    expect(
      checkRustBinariesFreshness({ repoRoot: root, binaries: [bin] })
    ).toMatchObject({
      fresh: false,
      reason: "stale",
      newestSourcePath: "crates/contract/src/lib.rs",
    });
    expect(() =>
      assertRustBinariesFreshForSkip({
        repoRoot: root,
        binaries: [bin],
        env: { MALTOR_SKIP_CARGO_BUILD: "1" },
      })
    ).toThrow(/stale Rust binary.*crates\/contract\/src\/lib\.rs/iu);
  });

  it("fails closed on missing binaries even when MALTOR_CI_PREBUILT=1, and allows CI prebuilt when present", () => {
    const root = makeRepo({
      "crates/contract/src/lib.rs": {
        content: "pub fn newer() {}\n",
        mtimeSec: 1_700_000_200,
      },
      "target/debug/maltord": {
        content: "prebuilt-bin",
        mtimeSec: 1_700_000_100,
      },
    });
    const existing = path.join(root, "target/debug/maltord");
    const missing = path.join(root, "target/debug/export_contract");

    expect(() =>
      assertRustBinariesFreshForSkip({
        repoRoot: root,
        binaries: [existing],
        env: { MALTOR_SKIP_CARGO_BUILD: "1", MALTOR_CI_PREBUILT: "1" },
      })
    ).not.toThrow();

    expect(() =>
      assertRustBinariesFreshForSkip({
        repoRoot: root,
        binaries: [missing],
        env: { MALTOR_SKIP_CARGO_BUILD: "1", MALTOR_CI_PREBUILT: "1" },
      })
    ).toThrow(/missing Rust binary/iu);
  });

  it("ignores target/ artifacts and exposes a fail-closed CLI entrypoint", () => {
    const root = makeRepo({
      "crates/contract/src/lib.rs": {
        content: "pub fn ok() {}\n",
        mtimeSec: 1_700_000_050,
      },
      "crates/contract/target/tmp.rs": {
        content: "ignored",
        mtimeSec: 1_700_000_500,
      },
      "target/debug/maltord": {
        content: "bin",
        mtimeSec: 1_700_000_100,
      },
    });
    const bin = path.join(root, "target/debug/maltord");
    const scriptPath = path.resolve(
      import.meta.dirname,
      "rust-binary-freshness.mjs"
    );

    expect(() =>
      execFileSync(process.execPath, [scriptPath, "--repo-root", root, bin], {
        env: { ...process.env, MALTOR_CI_PREBUILT: "0" },
        stdio: "pipe",
      })
    ).not.toThrow();

    // Touch source newer than binary and assert CLI exits non-zero.
    const newer = new Date(1_700_000_300 * 1000);
    fs.utimesSync(path.join(root, "crates/contract/src/lib.rs"), newer, newer);
    expect(() =>
      execFileSync(process.execPath, [scriptPath, "--repo-root", root, bin], {
        env: { ...process.env, MALTOR_CI_PREBUILT: "0" },
        stdio: "pipe",
      })
    ).toThrow(/stale Rust binary/iu);
  });
});
