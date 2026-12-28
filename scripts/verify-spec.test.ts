import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import {
  checkArchitectureFitness,
  checkGateScripts,
  checkLedgerLinks,
  checkLicenses,
  checkPackageBoundaries,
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

const gha = (expr: string): string => ["$", "{{ ", expr, " }}"].join("");
const shVar = (name: string): string => ["$", "{", name, "}"].join("");

const validRustToolchain =
  '[toolchain]\nchannel = "1.101.0"\ncomponents = ["rustfmt", "clippy"]\n';

const validCiYml = [
  "name: CI",
  "concurrency:",
  `  group: ci-${gha("github.ref")}`,
  `  cancel-in-progress: ${gha("github.event_name == 'pull_request'")}`,
  "jobs:",
  "  static:",
  "    timeout-minutes: 20",
  "    steps:",
  "      - uses: Swatinem/rust-cache@d1527c8f67ef9af357290475d4af4b0fab8f12e0",
  "        with:",
  '          shared-key: "v2-static"',
  "  rust:",
  "    timeout-minutes: 30",
  "    steps:",
  "      - uses: Swatinem/rust-cache@d1527c8f67ef9af357290475d4af4b0fab8f12e0",
  "        with:",
  `          shared-key: "v2-rust-${gha("matrix.os")}"`,
  "      - env:",
  '          MALTOR_VERIFY_EMBED_WEB: "1"',
  "        run: cargo clippy -p maltord --features embed-web",
  "  ci-gate:",
  "    if: always()",
  "    timeout-minutes: 5",
  "    steps:",
  "      - run: echo ok",
].join("\n");

const validReleaseYml = [
  "name: Release",
  "jobs:",
  "  preflight-web:",
  "    timeout-minutes: 15",
  "    steps:",
  "      - run: echo ok",
  "  build-artifacts-pr:",
  "    if: github.event_name == 'pull_request'",
  "    timeout-minutes: 45",
  "    steps:",
  "      - uses: Swatinem/rust-cache@d1527c8f67ef9af357290475d4af4b0fab8f12e0",
  "        with:",
  '          cache-targets: "false"',
  "      - env:",
  '          CSC_IDENTITY_AUTO_DISCOVERY: "false"',
  "        run: echo unsigned",
  "  build-artifacts-release:",
  "    if: github.event_name != 'pull_request'",
  "    environment: release",
  "    timeout-minutes: 45",
  "    steps:",
  "      - uses: Swatinem/rust-cache@d1527c8f67ef9af357290475d4af4b0fab8f12e0",
  "        with:",
  '          cache-targets: "false"',
  "      - env:",
  `          APPLE_CERTIFICATE: ${gha("secrets.APPLE_CERTIFICATE")}`,
  "        run: echo signed",
  "  publish:",
  "    environment: release",
  "    timeout-minutes: 15",
  "    steps:",
  "      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1",
  "        with:",
  "          persist-credentials: false",
  "      - run: node scripts/release.mjs --expect-platforms all --expect-daemons all --pub-date 2026-12-28T00:00:00Z",
  "      - uses: actions/attest-build-provenance@4d101475d8b20a2381f78447822ac1eab6504dd8",
  "      - env:",
  `          RELEASE_SKIP_R2: ${gha("vars.RELEASE_SKIP_R2")}`,
  "        run: |",
  `          if [ "${shVar("RELEASE_SKIP_R2:-")}" = "true" ]; then exit 0; fi`,
  `          if [ -z "${shVar("R2_BUCKET")}" ]; then exit 1; fi`,
  "      - env:",
  `          RELEASE_SKIP_PAGES: ${gha("vars.RELEASE_SKIP_PAGES")}`,
  "        run: |",
  `          if [ "${shVar("RELEASE_SKIP_PAGES:-")}" = "true" ]; then exit 0; fi`,
  `          if [ -z "${shVar("CLOUDFLARE_API_TOKEN")}" ]; then exit 1; fi`,
  "          pnpm dlx wrangler@4.177.0 pages deploy apps/web/dist",
].join("\n");

const validWorkflowFiles: Record<string, string> = {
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

  it("enforces CI/release workflow security and toolchain hygiene guardrails", () => {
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
      label: "ci.yml ci-gate missing if: always()",
      mutate: (files: Record<string, string>) => {
        files[".github/workflows/ci.yml"] = validCiYml.replace(
          "    if: always()\n",
          ""
        );
      },
      expected: /ci-gate.*if: always\(\)/iu,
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
      label:
        "ci.yml cancel-in-progress inverted to cancel main (!= pull_request)",
      mutate: (files: Record<string, string>) => {
        files[".github/workflows/ci.yml"] = validCiYml.replace(
          `cancel-in-progress: ${gha("github.event_name == 'pull_request'")}`,
          `cancel-in-progress: ${gha("github.event_name != 'pull_request'")}`
        );
      },
      expected: /cancel-in-progress/iu,
    },
    {
      label: "ci.yml job missing timeout-minutes",
      mutate: (files: Record<string, string>) => {
        files[".github/workflows/ci.yml"] = validCiYml.replace(
          "    timeout-minutes: 30\n",
          ""
        );
      },
      expected: /ci\.yml.*rust.*timeout-minutes/iu,
    },
    {
      label: "ci.yml duplicate rust-cache key across jobs",
      mutate: (files: Record<string, string>) => {
        files[".github/workflows/ci.yml"] = validCiYml.replace(
          `shared-key: "v2-rust-${gha("matrix.os")}"`,
          'shared-key: "v2-static"'
        );
      },
      expected: /duplicate rust-cache key/iu,
    },
    {
      label: "ci.yml missing MALTOR_VERIFY_EMBED_WEB",
      mutate: (files: Record<string, string>) => {
        files[".github/workflows/ci.yml"] = validCiYml.replace(
          'MALTOR_VERIFY_EMBED_WEB: "1"',
          'OTHER_VAR: "1"'
        );
      },
      expected: /embed-web/iu,
    },
    {
      label: "release.yml signing secret injected into non-release-env PR job",
      mutate: (files: Record<string, string>) => {
        files[".github/workflows/release.yml"] = validReleaseYml.replace(
          'CSC_IDENTITY_AUTO_DISCOVERY: "false"',
          `APPLE_CERTIFICATE: ${gha("secrets.APPLE_CERTIFICATE")}`
        );
      },
      expected: /build-artifacts-pr.*environment: release/iu,
    },
    {
      label:
        "release.yml APPLE_ID notarization secret in PR job or workflow-level env",
      mutate: (files: Record<string, string>) => {
        files[".github/workflows/release.yml"] = [
          "name: Release",
          "env:",
          `  APPLE_TEAM_ID: ${gha("secrets.APPLE_TEAM_ID")}`,
          validReleaseYml.replace(
            'CSC_IDENTITY_AUTO_DISCOVERY: "false"',
            `APPLE_ID: ${gha("secrets.APPLE_ID")}`
          ),
        ].join("\n");
      },
      expected: /workflow-level[\s\S]*build-artifacts-pr/iu,
    },
    {
      label: "release.yml publish missing persist-credentials: false",
      mutate: (files: Record<string, string>) => {
        files[".github/workflows/release.yml"] = validReleaseYml.replace(
          "          persist-credentials: false\n",
          ""
        );
      },
      expected: /persist-credentials: false/iu,
    },
    {
      label: "release.yml floating wrangler@4 version",
      mutate: (files: Record<string, string>) => {
        files[".github/workflows/release.yml"] = validReleaseYml.replace(
          "wrangler@4.177.0",
          "wrangler@4"
        );
      },
      expected: /wrangler/iu,
    },
    {
      label: "release.yml floating wrangler@latest or wrangler@4.177",
      mutate: (files: Record<string, string>) => {
        files[".github/workflows/release.yml"] = validReleaseYml.replace(
          "wrangler@4.177.0",
          "wrangler@latest"
        );
      },
      expected: /wrangler/iu,
    },
    {
      label: "release.yml silent exit 0 on missing Cloudflare credentials",
      mutate: (files: Record<string, string>) => {
        files[".github/workflows/release.yml"] = validReleaseYml.replace(
          `if [ -z "${shVar("R2_BUCKET")}" ]; then exit 1; fi`,
          `if [ -z "${shVar("R2_BUCKET")}" ]; then exit 0; fi`
        );
      },
      expected: /fail closed.*exit 1/iu,
    },
    {
      label: "release.yml rust-cache missing cache-targets: false",
      mutate: (files: Record<string, string>) => {
        files[".github/workflows/release.yml"] = validReleaseYml.replace(
          '          cache-targets: "false"\n',
          ""
        );
      },
      expected: /cache-targets/iu,
    },
    {
      label: "release.yml missing attest-build-provenance or --expect-daemons",
      mutate: (files: Record<string, string>) => {
        files[".github/workflows/release.yml"] = validReleaseYml
          .replace("actions/attest-build-provenance@", "actions/noop@")
          .replace("--expect-daemons all", "");
      },
      expected: /--expect-daemons[\s\S]*attest-build-provenance/iu,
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

  it("enforces architecture fitness functions for clean repos", () => {
    const root = makeRepo({
      "apps/web/src/main.tsx":
        'import { App } from "./app";\nexport { App };\n',
      "apps/desktop/src/main.ts": "export const ok = true;\n",
      "crates/contract/Cargo.toml":
        '[package]\nname = "maltor-contract"\n[dependencies]\nserde = "1"\n',
      "crates/process/Cargo.toml":
        '[package]\nname = "maltor-process"\n[dependencies]\ntokio = "1"\n',
      "crates/agents/Cargo.toml":
        '[package]\nname = "maltor-agents"\n[dependencies]\nserde_json = "1"\n',
      "packages/contract/package.json": JSON.stringify({
        name: "@maltor/contract",
        dependencies: { zod: "4" },
      }),
      "packages/ui/package.json": JSON.stringify({
        name: "@maltor/ui",
        dependencies: { react: "19" },
      }),
      "packages/ui/test/helpers/render.ts": "export const render = () => {};\n",
      "specs/LEDGER.md": [
        "## 2. Active",
        "| HARNESS-3A | Infra | Title | `In Progress` | `T2` | [HARNESS-3A](./HARNESS-3A-demo.md) |",
        "## 3. Verified",
        "| WAVE-1A | Arch | Title | `2026-12-26` | [WAVE-1A](./WAVE-1A-demo.md) |",
      ].join("\n"),
      "specs/HARNESS-3A-demo.md":
        "# Demo\n\n## Acceptance Criteria\n- ok\n\n## Verification Evidence\n- ok\n",
      "specs/WAVE-1A-demo.md":
        "# Wave\n\n## Acceptance Criteria\n- ok\n\n## Verification Evidence\n- ok\n",
    });
    expect(checkArchitectureFitness(root)).toStrictEqual([]);
  });

  it.each([
    {
      label: "cross-app import via @maltor/* package specifier",
      files: {
        "apps/web/src/bad.ts": 'import { x } from "@maltor/desktop/main";\n',
      },
      expected:
        /Cross-app import forbidden.*apps\/web\/src\/bad\.ts.*@maltor\/desktop\/main/u,
    },
    {
      label: "cross-app dynamic import via apps/<other>/ path",
      files: {
        "apps/design-system/src/bad.tsx":
          'export const load = () => import("../../apps/web/src/main");\n',
      },
      expected:
        /Cross-app import forbidden.*apps\/design-system\/src\/bad\.tsx/u,
    },
    {
      label:
        "relative-path cross-app import, template dynamic import, and app scripts require",
      files: {
        "apps/web/src/rel.ts":
          'import { x } from "../../desktop/src/main/foo";\nexport { x };\n',
        "apps/web/src/tpl.ts":
          "export const load = () => import(`@maltor/desktop`);\n",
        "apps/desktop/scripts/bad.mjs":
          'const w = require("@maltor/web");\nexport default w;\n',
      },
      expected:
        /apps\/web\/src\/rel\.ts[\s\S]*apps\/web\/src\/tpl\.ts[\s\S]*apps\/desktop\/scripts\/bad\.mjs/u,
    },
    {
      label: "parallel Rust crate depending on sibling crate",
      files: {
        "crates/agents/Cargo.toml":
          '[package]\nname = "maltor-agents"\n[dependencies]\nmaltor-contract = { workspace = true }\n',
      },
      expected:
        /Parallel crate independence violated.*crates\/agents\/Cargo\.toml.*maltor-contract/u,
    },
    {
      label: "parallel TS package depending on sibling package",
      files: {
        "packages/ui/package.json": JSON.stringify({
          name: "@maltor/ui",
          peerDependencies: { "@maltor/contract": "workspace:*" },
        }),
      },
      expected:
        /Parallel package independence violated.*packages\/ui\/package\.json.*@maltor\/contract/u,
    },
    {
      label: "forbidden bucket file utils.ts or helpers.tsx inside src/",
      files: {
        "packages/ui/src/utils.ts": "export const a = 1;\n",
        "apps/web/src/lib/helpers.tsx": "export const b = 2;\n",
        "apps/desktop/src/common.ts": "export const c = 3;\n",
        "apps/web/src/misc.ts": "export const d = 4;\n",
      },
      expected:
        /Forbidden bucket filename.*common\.ts[\s\S]*helpers\.tsx[\s\S]*misc\.ts[\s\S]*utils\.ts/u,
    },
    {
      label:
        "tracked ledger spec missing Acceptance Criteria and Verification Evidence",
      files: {
        "specs/LEDGER.md": [
          "## 2. Active",
          "| FEAT-10 | Feat | Demo | `In Progress` | `T2` | [FEAT-10](./FEAT-10-demo.md) |",
        ].join("\n"),
        "specs/FEAT-10-demo.md": "# Incomplete spec\n",
      },
      expected: /Acceptance Criteria[\s\S]*Verification Evidence/u,
    },
    {
      label:
        "tracked ledger spec with empty Acceptance Criteria and Verification Evidence sections",
      files: {
        "specs/LEDGER.md": [
          "## 2. Active",
          "| FEAT-11 | Feat | EmptyBody | `In Progress` | `T2` | [FEAT-11](./FEAT-11-empty.md) |",
        ].join("\n"),
        "specs/FEAT-11-empty.md": [
          "# Empty bodies",
          "",
          "## Acceptance Criteria",
          "",
          "## Verification Evidence",
          "",
        ].join("\n"),
      },
      expected:
        /missing or empty "## Acceptance Criteria"[\s\S]*missing or empty "## Verification Evidence"/u,
    },
    {
      label: "tracked ledger spec empty or missing",
      files: {
        "specs/LEDGER.md": [
          "## 3. Verified",
          "| BUG-01 | Bug | Demo | `2026-12-28` | [BUG-01](./BUG-01-demo.md) |",
        ].join("\n"),
        "specs/BUG-01-demo.md": "   \n",
      },
      expected: /Tracked ledger spec missing or empty: specs\/BUG-01-demo\.md/u,
    },
  ])("architecture fitness fails closed on $label", ({ files, expected }) => {
    const errors = checkArchitectureFitness(makeRepo(files));
    expect(errors.join("\n")).toMatch(expected);
  });

  it("passes for a valid repository and reports missing ledger or oxlint config", () => {
    const root = makeRepo({
      ...validLicenseFiles,
      ...validWorkflowFiles,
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
