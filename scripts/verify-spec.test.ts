import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import {
  checkGateScripts,
  checkLedgerLinks,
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
  "fmt:check": "oxfmt --check",
  lint: "oxlint",
  knip: "knip",
  "test:unit": "vitest run",
  "spec:check": "node scripts/verify-spec.mjs",
  "license:check": "node scripts/verify-licenses.mjs",
  check:
    "pnpm rust:check && pnpm contract:check && pnpm build && pnpm fmt:check && pnpm lint && pnpm knip && pnpm test:unit && pnpm spec:check && pnpm license:check",
};

const validPackageJson = JSON.stringify({
  scripts: validScripts,
});

const validOxlint = [
  'rules: { "no-restricted-imports": createImportRestrictions() }',
  'name: "@maltor/contract"',
  'name: "@maltor/ui"',
].join("\n");

describe("verify-spec governance guard", () => {
  afterEach(() => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir !== undefined) {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
  });

  it("requires all 9 root gate scripts (without retired db:check) and verifies check runs each one", () => {
    expect(checkGateScripts(JSON.parse(validPackageJson))).toStrictEqual([]);
    const errors = checkGateScripts({
      scripts: { check: "pnpm build:design" },
    });
    expect(errors).toStrictEqual([
      'Missing gate script "rust:check".',
      'skips "pnpm rust:check".',
      'Missing gate script "contract:check".',
      'skips "pnpm contract:check".',
      'Missing gate script "build".',
      'skips "pnpm build".',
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
      'Missing gate script "license:check".',
      'skips "pnpm license:check".',
    ]);
    expect(errors).not.toContain('Missing gate script "db:check".');
  });

  it("recognizes all 9 gate scripts invoked via sequential pnpm and parallel run-p / npm-run-all", () => {
    expect(
      checkGateScripts({
        scripts: {
          ...validScripts,
          check:
            "pnpm rust:check && pnpm contract:check && pnpm build && run-p fmt:check lint knip test:unit spec:check license:check",
        },
      })
    ).toStrictEqual([]);
    expect(
      checkGateScripts({
        scripts: {
          ...validScripts,
          check:
            "pnpm rust:check && pnpm contract:check && pnpm build && npm-run-all --parallel --continue-on-error fmt:check lint knip test:unit spec:check license:check",
        },
      })
    ).toStrictEqual([]);
    const skippedErrors = checkGateScripts({
      scripts: {
        ...validScripts,
        check:
          "pnpm rust:check && run-p --print-label build:design fmt:check lint knip test:unit spec:check",
      },
    });
    expect(skippedErrors).toContain('skips "pnpm contract:check".');
    expect(skippedErrors).toContain('skips "pnpm build".');
    expect(skippedErrors).toContain('skips "pnpm license:check".');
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

  it("passes for a valid repository and reports missing ledger or oxlint config", () => {
    const root = makeRepo({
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
