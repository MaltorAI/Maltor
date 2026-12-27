import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import {
  checkGateScripts,
  checkLedgerLinks,
  checkLicenses,
  checkPackageBoundaries,
  runVerifySpec,
} from "./verify-spec.mjs";

const tempDirs: string[] = [];

const makeRepo = (files: Record<string, string>): string => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "maltor-verify-spec-"));
  tempDirs.push(root);
  for (const [relPath, content] of Object.entries(files)) {
    const absPath = path.join(root, relPath);
    fs.mkdirSync(path.dirname(absPath), { recursive: true });
    fs.writeFileSync(absPath, content, "utf-8");
  }
  return root;
};

const validScripts = {
  "rust:check": "cargo fmt --all -- --check && cargo clippy && cargo test",
  "contract:check": "pnpm contract:check",
  build: "pnpm -r build",
  "build:design": "pnpm --filter @maltor/design-system build",
  "fmt:check": "oxfmt --check",
  lint: "oxlint",
  knip: "knip",
  "test:unit": "vitest run",
  "spec:check": "node scripts/verify-spec.mjs",
  check:
    "pnpm rust:check && pnpm contract:check && pnpm build && pnpm build:design && pnpm fmt:check && pnpm lint && pnpm knip && pnpm test:unit && pnpm spec:check",
};

const validPackageJson = JSON.stringify({
  scripts: validScripts,
});

const validOxlint = [
  'rules: { "no-restricted-imports": createImportRestrictions() }',
  'name: "@maltor/contract"',
  'name: "@maltor/ui"',
].join("\n");

const validLicenseMatrix = [
  "# Maltor Licensing",
  "",
  "| Path | SPDX identifier | License text |",
  "| --- | --- | --- |",
  "| `packages/ui` | `Apache-2.0` | [`LICENSE-APACHE`](./LICENSE-APACHE) |",
  "| `crates/*` | `AGPL-3.0-only` | [`LICENSE-AGPL-3.0`](./LICENSE-AGPL-3.0) |",
  "| `apps/web` | `AGPL-3.0-only` | [`LICENSE-AGPL-3.0`](./LICENSE-AGPL-3.0) |",
  "",
].join("\n");

const validLicenseFiles: Record<string, string> = {
  LICENSE: validLicenseMatrix,
  "LICENSE-APACHE": "Apache License 2.0\n",
  "LICENSE-AGPL-3.0": "GNU AGPL v3.0\n",
  "Cargo.toml": '[workspace.package]\nlicense = "AGPL-3.0-only"\n',
  "crates/core/Cargo.toml":
    '[package]\nname = "core"\nlicense.workspace = true\n',
  "packages/ui/package.json": JSON.stringify({
    name: "@maltor/ui",
    license: "Apache-2.0",
  }),
  "apps/web/package.json": JSON.stringify({
    name: "@maltor/web",
    license: "AGPL-3.0-only",
    dependencies: { "@maltor/ui": "workspace:*" },
  }),
};

describe("verify-spec governance guard", () => {
  afterEach(() => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir !== undefined) {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
  });

  it("requires all 9 root gate scripts and verifies check runs each one", () => {
    expect(checkGateScripts(JSON.parse(validPackageJson))).toStrictEqual([]);
    const errors = checkGateScripts({
      scripts: { check: "pnpm fmt" },
    });
    expect(errors).toStrictEqual([
      'Missing gate script "rust:check".',
      'skips "pnpm rust:check".',
      'Missing gate script "contract:check".',
      'skips "pnpm contract:check".',
      'Missing gate script "build".',
      'skips "pnpm build".',
      'Missing gate script "build:design".',
      'skips "pnpm build:design".',
      'Missing gate script "fmt:check".',
      'skips "pnpm fmt:check".',
      'Missing gate script "lint".',
      'skips "pnpm lint".',
      'Missing gate script "knip".',
      'skips "pnpm knip".',
      'Missing gate script "test:unit".',
      'skips "pnpm test:unit".',
      'Missing gate script "spec:check".',
      'skips "pnpm spec:check".',
    ]);
    expect(errors).not.toContain('Missing gate script "license:check".');
  });

  it("recognizes all 9 gate scripts invoked via sequential pnpm and parallel run-p / npm-run-all", () => {
    expect(
      checkGateScripts({
        scripts: {
          ...validScripts,
          check:
            "pnpm rust:check && pnpm contract:check && pnpm build && pnpm build:design && run-p fmt:check lint knip test:unit spec:check",
        },
      })
    ).toStrictEqual([]);
    expect(
      checkGateScripts({
        scripts: {
          ...validScripts,
          check:
            "pnpm rust:check && pnpm contract:check && pnpm build && pnpm build:design && npm-run-all --parallel --continue-on-error fmt:check lint knip test:unit spec:check",
        },
      })
    ).toStrictEqual([]);
    const skippedErrors = checkGateScripts({
      scripts: {
        ...validScripts,
        check:
          "pnpm rust:check && run-p --print-label fmt:check lint knip test:unit spec:check",
      },
    });
    expect(skippedErrors).toContain('skips "pnpm contract:check".');
    expect(skippedErrors).toContain('skips "pnpm build".');
    expect(skippedErrors).toContain('skips "pnpm build:design".');
  });

  it("requires no-restricted-imports and active @maltor/contract + @maltor/ui boundaries in oxlint.config.ts", () => {
    expect(checkPackageBoundaries(validOxlint)).toStrictEqual([]);
    expect(
      checkPackageBoundaries('rules: { "no-restricted-imports": [] }')
    ).toStrictEqual([
      "Missing package boundary for @maltor/contract.",
      "Missing package boundary for @maltor/ui.",
    ]);
    expect(checkPackageBoundaries('name: "@maltor/contract"')).toContain(
      "oxlint.config.ts missing no-restricted-imports."
    );
  });

  it("resolves local relative markdown links and ignores external or anchor links", () => {
    const root = makeRepo({
      "specs/FEAT-01-demo.md": "# Demo\n",
      "docs/README.md": "# Docs\n",
    });
    const ledger = [
      "[Demo](./FEAT-01-demo.md)",
      "[Docs](../docs/README.md)",
      "[External](https://example.com)",
      "[Anchor](#inbox)",
      "[Missing](./FEAT-99-missing.md)",
    ].join("\n");
    expect(checkLedgerLinks(ledger, root)).toStrictEqual([
      "Broken local link: ./FEAT-99-missing.md",
    ]);
  });

  it("validates layered SPDX licenses and workspace dependency boundaries", () => {
    expect(checkLicenses(makeRepo(validLicenseFiles))).toStrictEqual([]);
  });

  it.each([
    {
      label: "missing LICENSE-AGPL-3.0",
      mutate: (files: Record<string, string>) => {
        delete files["LICENSE-AGPL-3.0"];
      },
      expected: /LICENSE-AGPL-3\.0/u,
    },
    {
      label: "unmapped Rust crate",
      mutate: (files: Record<string, string>) => {
        files.LICENSE = validLicenseMatrix.replace(
          "| `crates/*` | `AGPL-3.0-only` | [`LICENSE-AGPL-3.0`](./LICENSE-AGPL-3.0) |\n",
          ""
        );
      },
      expected: /unmapped.*crates\/core/iu,
    },
    {
      label: "mismatched SPDX in Cargo.toml",
      mutate: (files: Record<string, string>) => {
        files["crates/core/Cargo.toml"] =
          '[package]\nname = "core"\nlicense = "MIT"\n';
      },
      expected: /crates\/core\/Cargo\.toml.*MIT.*AGPL-3\.0-only/u,
    },
    {
      label: "mismatched SPDX in package.json",
      mutate: (files: Record<string, string>) => {
        files["packages/ui/package.json"] = JSON.stringify({
          name: "@maltor/ui",
          license: "MIT",
        });
      },
      expected: /packages\/ui\/package\.json.*MIT.*Apache-2\.0/u,
    },
    {
      label: "Apache-2.0 depending on AGPL-3.0-only workspace package",
      mutate: (files: Record<string, string>) => {
        files["packages/ui/package.json"] = JSON.stringify({
          name: "@maltor/ui",
          license: "Apache-2.0",
          dependencies: { "@maltor/web": "workspace:*" },
        });
      },
      expected: /Apache-2\.0.*@maltor\/ui.*AGPL-3\.0-only.*@maltor\/web/u,
    },
  ])("fails closed on $label", ({ mutate, expected }) => {
    const files = { ...validLicenseFiles };
    mutate(files);
    const errors = checkLicenses(makeRepo(files));
    expect(errors.join("\n")).toMatch(expected);
  });

  it("passes for a valid repository and reports missing ledger or oxlint config", () => {
    const root = makeRepo({
      ...validLicenseFiles,
      "package.json": validPackageJson,
      "oxlint.config.ts": validOxlint,
      "specs/LEDGER.md": "[Demo](./FEAT-01-demo.md)\n",
      "specs/FEAT-01-demo.md": "# Demo\n",
    });
    expect(runVerifySpec(root)).toStrictEqual({ ok: true, errors: [] });

    fs.rmSync(path.join(root, "specs", "LEDGER.md"));
    expect(runVerifySpec(root)).toStrictEqual({
      ok: false,
      errors: ["Missing specs/LEDGER.md."],
    });

    fs.rmSync(path.join(root, "oxlint.config.ts"));
    expect(runVerifySpec(root)).toStrictEqual({
      ok: false,
      errors: ["Missing oxlint.config.ts.", "Missing specs/LEDGER.md."],
    });
  });
});
