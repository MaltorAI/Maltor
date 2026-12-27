import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { runVerifyLicenses } from "./verify-licenses.mjs";

const tempDirs: string[] = [];

const makeRepo = (files: Record<string, string>): string => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "maltor-license-test-"));
  tempDirs.push(root);
  for (const [relPath, content] of Object.entries(files)) {
    const absPath = path.join(root, relPath);
    fs.mkdirSync(path.dirname(absPath), { recursive: true });
    fs.writeFileSync(absPath, content, "utf-8");
  }
  return root;
};

const VALID_LICENSE = `# Maltor Licensing

## Path-level matrix

| Path | SPDX identifier | License text |
| --- | --- | --- |
| \`packages/contract\` | \`Apache-2.0\` | [\`LICENSE-APACHE\`](./LICENSE-APACHE) |
| \`packages/ui\` | \`Apache-2.0\` | [\`LICENSE-APACHE\`](./LICENSE-APACHE) |
| \`apps/design-system\` | \`Apache-2.0\` | [\`LICENSE-APACHE\`](./LICENSE-APACHE) |
| \`crates/*\` | \`AGPL-3.0-only\` | [\`LICENSE-AGPL-3.0\`](./LICENSE-AGPL-3.0) |
| \`apps/daemon\` | \`AGPL-3.0-only\` | [\`LICENSE-AGPL-3.0\`](./LICENSE-AGPL-3.0) |
| \`apps/desktop\` | \`AGPL-3.0-only\` | [\`LICENSE-AGPL-3.0\`](./LICENSE-AGPL-3.0) |
| \`apps/web\` | \`AGPL-3.0-only\` | [\`LICENSE-AGPL-3.0\`](./LICENSE-AGPL-3.0) |
`;

const ROOT_CARGO = `[workspace]
resolver = "3"
members = ["crates/core", "apps/daemon", "apps/desktop"]

[workspace.package]
version = "0.1.0"
license = "AGPL-3.0-only"
`;

const makeValidRepoFiles = (
  overrides: Record<string, string> = {}
): Record<string, string> => ({
  LICENSE: VALID_LICENSE,
  "LICENSE-APACHE": "Apache License 2.0\n",
  "LICENSE-AGPL-3.0": "GNU AFFERO GENERAL PUBLIC LICENSE\n",
  "Cargo.toml": ROOT_CARGO,
  "packages/contract/package.json": JSON.stringify({
    name: "@maltor/contract",
    license: "Apache-2.0",
    dependencies: { zod: "^4.0.0" },
  }),
  "packages/ui/package.json": JSON.stringify({
    name: "@maltor/ui",
    license: "Apache-2.0",
    dependencies: {},
  }),
  "apps/design-system/package.json": JSON.stringify({
    name: "@maltor/design-system",
    license: "Apache-2.0",
    dependencies: { "@maltor/ui": "workspace:*" },
  }),
  "apps/web/package.json": JSON.stringify({
    name: "@maltor/web",
    license: "AGPL-3.0-only",
    dependencies: {
      "@maltor/contract": "workspace:*",
      "@maltor/ui": "workspace:*",
    },
  }),
  "apps/daemon/Cargo.toml": `[package]
name = "maltord"
license.workspace = true
`,
  "apps/desktop/Cargo.toml": `[package]
name = "maltor-desktop"
license = { workspace = true }
`,
  "crates/core/Cargo.toml": `[package]
name = "maltor-core"
license = "AGPL-3.0-only"

[dependencies]
serde = "1"
`,
  ...overrides,
});

describe("verify-licenses guard", () => {
  afterEach(() => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir !== undefined) {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
  });

  it("passes when LICENSE matrix, texts, manifests, and dependency boundaries align", () => {
    const root = makeRepo(makeValidRepoFiles());
    expect(runVerifyLicenses(root)).toStrictEqual({ ok: true, errors: [] });
  });

  it("allows AGPL-3.0-only apps to depend on Apache-2.0 packages and Apache-2.0 devDependencies", () => {
    const root = makeRepo(
      makeValidRepoFiles({
        "apps/design-system/package.json": JSON.stringify({
          name: "@maltor/design-system",
          license: "Apache-2.0",
          dependencies: { "@maltor/ui": "workspace:*" },
          devDependencies: { "@maltor/web": "workspace:*" },
        }),
      })
    );
    expect(runVerifyLicenses(root)).toStrictEqual({ ok: true, errors: [] });
  });

  it.each([
    {
      label: "missing LICENSE file",
      mutate: (root: string) => {
        fs.rmSync(path.join(root, "LICENSE"));
      },
      expectedFragment: "LICENSE",
    },
    {
      label: "malformed LICENSE matrix table",
      overrides: {
        LICENSE: "# Maltor Licensing\n\nNo matrix table here.\n",
      },
      expectedFragment: "matrix",
    },
    {
      label: "invalid LICENSE matrix row with path traversal",
      overrides: {
        LICENSE: `${VALID_LICENSE}| \`../escape\` | \`Apache-2.0\` | [\`LICENSE-APACHE\`](./LICENSE-APACHE) |\n`,
      },
      expectedFragment: "traversal",
    },
    {
      label: "missing LICENSE-AGPL-3.0 text",
      mutate: (root: string) => {
        fs.rmSync(path.join(root, "LICENSE-AGPL-3.0"));
      },
      expectedFragment: "LICENSE-AGPL-3.0",
    },
    {
      label: "empty LICENSE-APACHE text",
      overrides: {
        "LICENSE-APACHE": "   \n",
      },
      expectedFragment: "LICENSE-APACHE",
    },
    {
      label: "mismatched package.json license",
      overrides: {
        "packages/contract/package.json": JSON.stringify({
          name: "@maltor/contract",
          license: "MIT",
        }),
      },
      expectedFragment: "packages/contract/package.json",
    },
    {
      label: "mismatched Cargo.toml direct license",
      overrides: {
        "crates/core/Cargo.toml": `[package]
name = "maltor-core"
license = "Apache-2.0"
`,
      },
      expectedFragment: "crates/core/Cargo.toml",
    },
    {
      label: "workspace-inherited Cargo.toml license mismatch",
      overrides: {
        "Cargo.toml": `[workspace]
members = ["apps/daemon"]

[workspace.package]
license = "MIT"
`,
      },
      expectedFragment: "apps/daemon/Cargo.toml",
    },
    {
      label: "unmapped orphaned workspace package",
      overrides: {
        "packages/rogue/package.json": JSON.stringify({
          name: "@maltor/rogue",
          license: "Apache-2.0",
        }),
      },
      expectedFragment: "packages/rogue",
    },
    {
      label: "unmapped orphaned Rust app crate",
      overrides: {
        "apps/rogue/Cargo.toml": `[package]
name = "rogue"
license = "AGPL-3.0-only"
`,
      },
      expectedFragment: "apps/rogue",
    },
  ])("fails closed on $label", ({ overrides, mutate, expectedFragment }) => {
    const root = makeRepo(makeValidRepoFiles(overrides));
    if (mutate !== undefined) {
      mutate(root);
    }

    const result = runVerifyLicenses(root);
    expect(result.ok).toBeFalsy();
    expect(result.errors.join("\n")).toContain(expectedFragment);
  });

  it.each(["dependencies", "optionalDependencies", "peerDependencies"])(
    "blocks Apache-2.0 packages from listing AGPL-3.0-only workspace deps in %s",
    (field) => {
      const root = makeRepo(
        makeValidRepoFiles({
          "packages/ui/package.json": JSON.stringify({
            name: "@maltor/ui",
            license: "Apache-2.0",
            [field]: { "@maltor/web": "workspace:*" },
          }),
        })
      );

      const result = runVerifyLicenses(root);
      expect(result.ok).toBeFalsy();
      expect(result.errors.join("\n")).toContain("@maltor/ui");
      expect(result.errors.join("\n")).toContain("@maltor/web");
    }
  );
});
