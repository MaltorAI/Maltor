import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import {
  checkArchitectureFitness,
  checkGateScripts,
  checkLedgerLinks,
  checkLicenses,
  checkRepoHygiene,
  checkWorkflowSecurity,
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
  "LICENSING.md": validLicenseMatrix,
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

const gha = (expr: string): string => ["$", "{{ ", expr, " }}"].join("");

const validRustToolchain =
  '[toolchain]\nchannel = "1.101.0"\ncomponents = ["rustfmt", "clippy"]\n';

const validCiYml = [
  "name: CI",
  "concurrency:",
  `  group: ci-${gha("github.ref")}`,
  `  cancel-in-progress: ${gha("github.event_name == 'pull_request'")}`,
  "jobs:",
  "  build-js:",
  "    steps:",
  "      - run: pnpm build",
  "  ci-gate:",
  "    if: always()",
  "    steps:",
  "      - run: echo ok",
].join("\n");

const validReleaseYml = [
  "name: Release",
  "jobs:",
  "  build-artifacts-pr:",
  "    if: github.event_name == 'pull_request'",
  "    steps:",
  "      - env:",
  '          CSC_IDENTITY_AUTO_DISCOVERY: "false"',
  "        run: echo unsigned",
  "  build-artifacts-release:",
  "    if: github.event_name != 'pull_request'",
  "    environment: release",
  "    steps:",
  "      - env:",
  `          APPLE_CERTIFICATE: ${gha("secrets.APPLE_CERTIFICATE")}`,
  "        run: echo signed",
].join("\n");

const validRootPackageJson = JSON.stringify({
  name: "maltor",
  scripts: {
    "rust:check":
      "cargo fmt --all -- --check && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace",
    lint: "oxlint --type-aware --type-check",
    knip: "knip --include-subpath-exports",
    check:
      "pnpm rust:check && pnpm contract:check && pnpm build && pnpm build:design && run-p fmt:check lint knip test:unit spec:check",
  },
});

const validWorkflowFiles: Record<string, string> = {
  "package.json": validRootPackageJson,
  "rust-toolchain.toml": validRustToolchain,
  ".github/workflows/ci.yml": validCiYml,
  ".github/workflows/release.yml": validReleaseYml,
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
        files["LICENSING.md"] = validLicenseMatrix.replace(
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
  ])("license guard fails closed on $label", ({ mutate, expected }) => {
    const files = { ...validLicenseFiles };
    mutate(files);
    const errors = checkLicenses(makeRepo(files));
    expect(errors.join("\n")).toMatch(expected);
  });

  it("enforces core CI/release workflow security and pinned toolchain invariants via YAML AST", () => {
    expect(checkWorkflowSecurity(makeRepo(validWorkflowFiles))).toStrictEqual(
      []
    );
  });

  it.each([
    {
      label: "floating rust-toolchain.toml channel",
      mutate: (files: Record<string, string>) => {
        files["rust-toolchain.toml"] = '[toolchain]\nchannel = "stable"\n';
      },
      expected: /rust-toolchain\.toml.*pinned/iu,
    },
    {
      label: "ci.yml cancel-in-progress unconditionally true",
      mutate: (files: Record<string, string>) => {
        files[".github/workflows/ci.yml"] = validCiYml.replace(
          `cancel-in-progress: ${gha("github.event_name == 'pull_request'")}`,
          "cancel-in-progress: true"
        );
      },
      expected: /cancel-in-progress/iu,
    },
    {
      label: "ci.yml cancel-in-progress inverted (!= pull_request)",
      mutate: (files: Record<string, string>) => {
        files[".github/workflows/ci.yml"] = validCiYml.replace(
          `cancel-in-progress: ${gha("github.event_name == 'pull_request'")}`,
          `cancel-in-progress: ${gha("github.event_name != 'pull_request'")}`
        );
      },
      expected: /cancel-in-progress/iu,
    },
    {
      label: "ci.yml missing ci-gate aggregator job",
      mutate: (files: Record<string, string>) => {
        files[".github/workflows/ci.yml"] = validCiYml.replace(
          /\n {2}ci-gate:[\s\S]*$/u,
          ""
        );
      },
      expected: /ci-gate.*aggregator/iu,
    },
    {
      label: "ci.yml ci-gate bypassed with if: always() && false",
      mutate: (files: Record<string, string>) => {
        files[".github/workflows/ci.yml"] = validCiYml.replace(
          "    if: always()",
          "    if: always() && false"
        );
      },
      expected: /ci-gate.*if: always\(\)/iu,
    },
    {
      label: "ci.yml ci-gate with step-level if: always() only",
      mutate: (files: Record<string, string>) => {
        files[".github/workflows/ci.yml"] = validCiYml
          .replace("    if: always()\n", "")
          .replace(
            "      - run: echo ok",
            "      - if: always()\n        run: echo ok"
          );
      },
      expected: /ci-gate.*if: always\(\)/iu,
    },
    {
      label: "release.yml signing secret injected into PR job",
      mutate: (files: Record<string, string>) => {
        files[".github/workflows/release.yml"] = validReleaseYml.replace(
          'CSC_IDENTITY_AUTO_DISCOVERY: "false"',
          `APPLE_CERTIFICATE: ${gha("secrets.APPLE_CERTIFICATE")}`
        );
      },
      expected: /PR job.*build-artifacts-pr.*secrets/iu,
    },
    {
      label: "release.yml signing secret in workflow-level env",
      mutate: (files: Record<string, string>) => {
        files[".github/workflows/release.yml"] = validReleaseYml.replace(
          "jobs:\n",
          `env:\n  APPLE_ID: ${gha("secrets.APPLE_ID")}\njobs:\n`
        );
      },
      expected: /workflow-level env/iu,
    },
    {
      label: "release.yml signing secret without environment: release",
      mutate: (files: Record<string, string>) => {
        files[".github/workflows/release.yml"] = validReleaseYml.replace(
          "    environment: release\n",
          ""
        );
      },
      expected: /without "environment: release"/iu,
    },
  ])(
    "workflow security guard fails closed on $label",
    ({ mutate, expected }) => {
      const files = { ...validWorkflowFiles };
      mutate(files);
      const errors = checkWorkflowSecurity(makeRepo(files));
      expect(errors.join("\n")).toMatch(expected);
    }
  );

  it("enforces DAG architecture boundaries (cross-app imports and parallel crate/package independence)", () => {
    const cleanRoot = makeRepo({
      "apps/web/src/main.ts": 'import { cn } from "cn";\nexport { cn };\n',
      "apps/desktop/src/main/index.ts":
        'import type { MaltorDesktopBridge } from "@maltor/contract";\nexport type { MaltorDesktopBridge };\n',
      "crates/contract/Cargo.toml":
        '[package]\nname = "maltor-contract"\n[dependencies]\nserde = "1"\n',
      "crates/process/Cargo.toml":
        '[package]\nname = "maltor-process"\n[dependencies]\ntokio = "1"\n',
      "packages/contract/package.json": JSON.stringify({
        name: "@maltor/contract",
        dependencies: { zod: "4" },
      }),
      "packages/ui/package.json": JSON.stringify({
        name: "@maltor/ui",
        dependencies: { cn: "0.5" },
      }),
    });
    expect(checkArchitectureFitness(cleanRoot)).toStrictEqual([]);
  });

  it.each([
    {
      label: "cross-app import via @maltor/* package specifier",
      files: {
        "apps/web/src/bad.ts":
          'import { boot } from "@maltor/desktop/main";\nexport { boot };\n',
      },
      expected: /Cross-app import forbidden.*apps\/web\/src\/bad\.ts/u,
    },
    {
      label:
        "relative-path, template-literal, and apps/*/scripts cross-app imports",
      files: {
        "apps/web/src/rel.ts":
          'import { x } from "../../desktop/src/main/ipc";\nexport { x };\n',
        "apps/web/src/tpl.ts":
          "export const load = () => import(`../../design-system/src/app`);\n",
        "apps/desktop/scripts/bad.mjs":
          'const w = require("../../web/src/main");\nexport { w };\n',
      },
      expected:
        /Cross-app import forbidden.*rel\.ts[\s\S]*tpl\.ts[\s\S]*bad\.mjs/u,
    },
    {
      label: "parallel Rust crate depending on sibling crate",
      files: {
        "crates/agents/Cargo.toml":
          '[package]\nname = "maltor-agents"\n[dependencies]\nmaltor-contract = { path = "../contract" }\n',
      },
      expected: /Parallel crate boundary violated.*maltor-contract/u,
    },
    {
      label: "parallel TS package depending on sibling package",
      files: {
        "packages/ui/package.json": JSON.stringify({
          name: "@maltor/ui",
          dependencies: { "@maltor/contract": "workspace:*" },
        }),
      },
      expected: /Parallel package boundary violated.*@maltor\/contract/u,
    },
  ])("architecture fitness fails closed on $label", ({ files, expected }) => {
    const errors = checkArchitectureFitness(makeRepo(files));
    expect(errors.join("\n")).toMatch(expected);
  });

  it("enforces anti-tamper root quality-gate scripts", () => {
    expect(
      checkGateScripts(makeRepo({ "package.json": validRootPackageJson }))
    ).toStrictEqual([]);

    const weakened = JSON.stringify({
      name: "maltor",
      scripts: {
        "rust:check": "cargo test --workspace",
        lint: "oxlint",
        knip: "knip",
        check: "pnpm build && pnpm test:unit",
      },
    });
    const errors = checkGateScripts(makeRepo({ "package.json": weakened }));
    expect(errors.join("\n")).toMatch(/scripts\.check.*rust:check/u);
    expect(errors.join("\n")).toMatch(/--include-subpath-exports/u);
    expect(errors.join("\n")).toMatch(/--type-aware/u);
    expect(errors.join("\n")).toMatch(/clippy -D warnings/u);
  });

  it("blocks forbidden root scratch documents and oversized AGENTS.md files", () => {
    expect(
      checkRepoHygiene(
        makeRepo({
          "AGENTS.md": "# Root\n",
          "packages/ui/AGENTS.md": "# UI\n",
        })
      )
    ).toStrictEqual([]);

    const errors = checkRepoHygiene(
      makeRepo({
        "PLAN.md": "# stray plan\n",
        "AGENTS.md": "x".repeat(5000),
        "packages/ui/AGENTS.md": "y".repeat(2000),
      })
    );
    expect(errors.join("\n")).toMatch(/PLAN\.md/u);
    expect(errors.join("\n")).toMatch(/Root AGENTS\.md/u);
    expect(errors.join("\n")).toMatch(/packages\/ui\/AGENTS\.md/u);
  });

  it("passes for a valid repository and reports missing ledger", () => {
    const validRoot = makeRepo({
      ...validLicenseFiles,
      ...validWorkflowFiles,
      "specs/LEDGER.md": "# Ledger\n\n- [Spec](./FEAT-01-a.md)\n",
      "specs/FEAT-01-a.md": "# FEAT-01\n",
    });
    expect(runVerifySpec(validRoot)).toStrictEqual([]);

    const missingLedgerRoot = makeRepo({
      ...validLicenseFiles,
      ...validWorkflowFiles,
    });
    expect(runVerifySpec(missingLedgerRoot)).toStrictEqual([
      "Missing specs/LEDGER.md.",
    ]);
  });
});
