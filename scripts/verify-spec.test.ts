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
  "fmt:check": "oxfmt --check",
  build: "pnpm -r build",
  lint: "oxlint",
  "db:check": "pnpm db:check",
  knip: "knip",
  "test:unit": "vitest run",
  check:
    "pnpm fmt:check && pnpm build && pnpm lint && pnpm db:check && pnpm knip && pnpm test:unit",
};

const validPackageJson = JSON.stringify({
  scripts: validScripts,
});

const validOxlint = [
  'rules: { "no-restricted-imports": createImportRestrictions() }',
  'name: "@maltor/contract"',
  'name: "@maltor/process"',
  'name: "@maltor/agents"',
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

  it("requires every root gate script and verifies check runs each one", () => {
    expect(checkGateScripts(JSON.parse(validPackageJson))).toStrictEqual([]);
    const errors = checkGateScripts({
      scripts: { check: "pnpm build:design" },
    });
    expect(errors).toContain('Missing gate script "fmt:check".');
    expect(errors).toContain('skips "pnpm build".');
  });

  it("recognizes gate scripts invoked in parallel via run-p or npm-run-all --parallel", () => {
    expect(
      checkGateScripts({
        scripts: {
          ...validScripts,
          check:
            "pnpm rust:check && pnpm contract:check && pnpm build && run-p fmt:check lint db:check knip test:unit",
        },
      })
    ).toStrictEqual([]);
    expect(
      checkGateScripts({
        scripts: {
          ...validScripts,
          check:
            "pnpm build && npm-run-all --parallel --continue-on-error fmt:check lint db:check knip test:unit",
        },
      })
    ).toStrictEqual([]);
    expect(
      checkGateScripts({
        scripts: {
          ...validScripts,
          check:
            "run-p --print-label build:design fmt:check lint db:check knip test:unit",
        },
      })
    ).toContain('skips "pnpm build".');
  });

  it("requires no-restricted-imports package boundaries in oxlint.config.ts", () => {
    expect(checkPackageBoundaries(validOxlint)).toStrictEqual([]);
    expect(
      checkPackageBoundaries('rules: { "no-restricted-imports": [] }')
    ).toContain("Missing package boundary for @maltor/contract.");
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

  it("passes for a valid repository and reports a missing ledger", () => {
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
  });
});
