import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import {
  bumpReleaseVersion,
  replaceWorkspaceCargoVersion,
} from "./version-bump.mjs";

const tempDirs: string[] = [];

const makeTempWorkspace = (
  cargoToml: string,
  desktopPkg: Record<string, unknown>
): string => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "maltor-version-bump-"));
  tempDirs.push(root);
  fs.writeFileSync(path.join(root, "Cargo.toml"), cargoToml, "utf-8");
  fs.mkdirSync(path.join(root, "apps/desktop"), { recursive: true });
  fs.writeFileSync(
    path.join(root, "apps/desktop/package.json"),
    `${JSON.stringify(desktopPkg, null, 2)}\n`,
    "utf-8"
  );
  return root;
};

describe("version-bump", () => {
  afterEach(() => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir !== undefined) {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
  });

  it("updates [workspace.package].version without touching dependency versions", () => {
    const cargo = [
      "[workspace]",
      'members = ["crates/contract"]',
      "",
      "[workspace.package]",
      'version = "0.1.0"',
      'edition = "2024"',
      "",
      "[workspace.dependencies]",
      'axum = { version = "0.8.9" }',
      "",
    ].join("\n");

    const { updated, previous } = replaceWorkspaceCargoVersion(
      cargo,
      "0.2.0-rc.1"
    );
    expect(previous).toBe("0.1.0");
    expect(updated).toContain('version = "0.2.0-rc.1"');
    expect(updated).toContain('axum = { version = "0.8.9" }');
  });

  it("synchronizes Cargo.toml and apps/desktop/package.json and accepts leading v", () => {
    const root = makeTempWorkspace('[workspace.package]\nversion = "0.1.0"\n', {
      name: "@maltor/desktop",
      version: "0.1.0",
    });

    const summary = bumpReleaseVersion("v0.3.1", {
      root,
      syncCargoLock: false,
    });
    expect(summary).toStrictEqual({
      previousCargoVersion: "0.1.0",
      previousDesktopVersion: "0.1.0",
      version: "0.3.1",
    });
    expect(fs.readFileSync(path.join(root, "Cargo.toml"), "utf-8")).toBe(
      '[workspace.package]\nversion = "0.3.1"\n'
    );
    const updatedPkg: unknown = JSON.parse(
      fs.readFileSync(path.join(root, "apps/desktop/package.json"), "utf-8")
    );
    expect(updatedPkg).toMatchObject({ version: "0.3.1" });
  });

  it.each(["not-a-version", "0.1", "01.2.3", " 0.2.0 ", "0.2.0\t", ""])(
    "rejects invalid SemVer input %j",
    (badVersion) => {
      const root = makeTempWorkspace(
        '[workspace.package]\nversion = "0.1.0"\n',
        { name: "@maltor/desktop", version: "0.1.0" }
      );
      expect(() =>
        bumpReleaseVersion(badVersion, { root, syncCargoLock: false })
      ).toThrow(/Invalid SemVer/u);
    }
  );
});
