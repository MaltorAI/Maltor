import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import {
  analyzeTestDiff,
  checkEvidenceReceipt,
  checkLockedAcs,
  checkProtectedPaths,
  parseSpec,
  runVerifySpec,
  validateLedger,
} from "./verify-spec.mjs";

const tempDirs: string[] = [];

const makeTempDir = (): string => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "maltor-verify-spec-"));
  tempDirs.push(dir);
  return dir;
};

const runGit = (cwd: string, args: string[]): string =>
  execFileSync("git", args, { cwd, encoding: "utf-8" });

const initGitRepo = (files: Record<string, string>): string => {
  const root = makeTempDir();
  runGit(root, ["init"]);
  runGit(root, ["config", "user.email", "test@maltor.local"]);
  runGit(root, ["config", "user.name", "Maltor Test"]);

  for (const [relPath, content] of Object.entries(files)) {
    const absPath = path.join(root, relPath);
    fs.mkdirSync(path.dirname(absPath), { recursive: true });
    fs.writeFileSync(absPath, content, "utf-8");
  }

  runGit(root, ["add", "."]);
  runGit(root, ["commit", "-m", "chore: initial fixture"]);
  return root;
};

const makeSpec = ({
  status = "Spec Ready",
  acs = [
    "- [ ] **AC-1（能力）**：返回真实状态",
    "- [ ] **AC-2（边界）**：拒绝非法输入",
  ],
  evidence = [
    "- **AC-1**: TBD",
    "- **AC-2**: TBD",
    "- **TDD Receipt**: TBD",
    "- **Compromises / Uncovered**: None",
  ],
}: {
  status?: string;
  acs?: string[];
  evidence?: string[];
} = {}): string => `# FEAT-01: Sample Feature

- Status: ${status}
- Tier: T2
- Packages: \`apps/daemon\`
- Out of Scope: Desktop packaging

## Acceptance Criteria

${acs.join("\n")}

## Verification Evidence

${evidence.join("\n")}
`;

describe("verify-spec ledger, AC lock, gate protection, and evidence checks", () => {
  afterEach(() => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir !== undefined) {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
  });

  it("accepts an empty or well-linked ledger and rejects duplicate IDs or missing spec paths", () => {
    const root = makeTempDir();
    fs.mkdirSync(path.join(root, "specs"), { recursive: true });
    fs.writeFileSync(path.join(root, "specs", "FEAT-01-demo.md"), makeSpec());

    const validLedger = `# Maltor Feature Ledger

## 1. Inbox

## 2. Active

| ID | Type | Title | Status | Tier | Spec |
| --- | --- | --- | --- | --- | --- |

## 3. Verified
`;
    expect(validateLedger(validLedger, root)).toStrictEqual([]);

    const linkedLedger = `# Maltor Feature Ledger

## 1. Inbox

- IDEA-01: Initial idea

## 2. Active

| ID | Type | Title | Status | Tier | Spec |
| --- | --- | --- | --- | --- | --- |
| FEAT-01 | Feature | Demo | Spec Ready | T2 | [FEAT-01](./FEAT-01-demo.md) |

## 3. Verified
`;
    expect(validateLedger(linkedLedger, root)).toStrictEqual([]);

    const invalidLedger = `# Maltor Feature Ledger

## 1. Inbox

- BUG-01: Duplicate bug

## 2. Active

| ID | Type | Title | Status | Tier | Spec |
| --- | --- | --- | --- | --- | --- |
| BUG-01 | Bug | Broken link | Spec Ready | T2 | [BUG-01](./BUG-01-missing.md) |
| FEAT-02 | Feature | Blank spec | Spec Ready | T2 | |
| FEAT-03 | Feature | Nested spec | Spec Ready | T2 | [FEAT-03](./sub/FEAT-03-nested.md) |

## 3. Verified
`;
    const errors = validateLedger(invalidLedger, root);
    expect(errors).toStrictEqual([
      expect.stringMatching(/duplicate.*BUG-01/iu),
      expect.stringMatching(/BUG-01-missing\.md/u),
      expect.stringMatching(/FEAT-02.*missing a spec file link/u),
      expect.stringMatching(/FEAT-03.*flat specs\/\{FEAT,BUG\}-\*\.md/u),
    ]);
  });

  it.each([
    {
      label: "reworded AC",
      base: makeSpec({ status: "Spec Ready" }),
      current: makeSpec({
        status: "In Progress",
        acs: [
          "- [ ] **AC-1（能力）**：返回假状态",
          "- [ ] **AC-2（边界）**：拒绝非法输入",
        ],
      }),
      pattern: /wording was modified/u,
    },
    {
      label: "deleted AC",
      base: makeSpec({ status: "In Progress" }),
      current: makeSpec({
        status: "In Progress",
        acs: ["- [ ] **AC-1（能力）**：返回真实状态"],
      }),
      pattern: /count changed/u,
    },
    {
      label: "added AC",
      base: makeSpec({ status: "Spec Ready" }),
      current: makeSpec({
        status: "In Progress",
        acs: [
          "- [ ] **AC-1（能力）**：返回真实状态",
          "- [ ] **AC-2（边界）**：拒绝非法输入",
          "- [ ] **AC-3（新增）**：额外条款",
        ],
      }),
      pattern: /count changed/u,
    },
    {
      label: "renumbered AC",
      base: makeSpec({ status: "In Progress" }),
      current: makeSpec({
        status: "In Progress",
        acs: [
          "- [ ] **AC-1（能力）**：返回真实状态",
          "- [ ] **AC-3（边界）**：拒绝非法输入",
        ],
      }),
      pattern: /renumbered/u,
    },
    {
      label: "checked off before Verified",
      base: makeSpec({ status: "Spec Ready" }),
      current: makeSpec({
        status: "In Audit",
        acs: [
          "- [x] **AC-1（能力）**：返回真实状态",
          "- [ ] **AC-2（边界）**：拒绝非法输入",
        ],
      }),
      pattern: /cannot be checked \[x\]/u,
    },
    {
      label: "unchecked from Verified",
      base: makeSpec({
        status: "Verified",
        acs: [
          "- [x] **AC-1（能力）**：返回真实状态",
          "- [x] **AC-2（边界）**：拒绝非法输入",
        ],
      }),
      current: makeSpec({
        status: "Verified",
        acs: [
          "- [x] **AC-1（能力）**：返回真实状态",
          "- [ ] **AC-2（边界）**：拒绝非法输入",
        ],
      }),
      pattern: /cannot be unchecked/u,
    },
    {
      label: "invalid status downgrade",
      base: makeSpec({ status: "In Progress" }),
      current: makeSpec({ status: "Draft" }),
      pattern: /Invalid or missing Status/u,
    },
  ])("rejects locked AC tampering ($label)", ({ base, current, pattern }) => {
    const errors = checkLockedAcs({
      baseSpec: parseSpec(base),
      currentSpec: parseSpec(current),
      specPath: "specs/FEAT-01-demo.md",
    });
    expect(errors.some((msg) => pattern.test(msg))).toBeTruthy();
  });

  it("allows checking off ACs [ ] -> [x] when Status transitions to Verified", () => {
    const errors = checkLockedAcs({
      baseSpec: parseSpec(makeSpec({ status: "In Audit" })),
      currentSpec: parseSpec(
        makeSpec({
          status: "Verified",
          acs: [
            "- [x] **AC-1（能力）**：返回真实状态",
            "- [x] **AC-2（边界）**：拒绝非法输入",
          ],
        })
      ),
      specPath: "specs/FEAT-01-demo.md",
    });
    expect(errors).toStrictEqual([]);
  });

  it("blocks protected gate config and gate script edits unless --allow-gate-edit is set, while permitting non-gate package.json edits", () => {
    const basePkg = JSON.stringify({
      name: "maltor",
      scripts: {
        dev: "node scripts/dev.mjs web",
        check: "pnpm fmt:check && pnpm test:unit",
        lint: "oxlint --type-aware --type-check",
        spec: "old",
      },
    });

    const nonGatePkgRoot = makeTempDir();
    fs.writeFileSync(
      path.join(nonGatePkgRoot, "package.json"),
      JSON.stringify({
        name: "maltor",
        scripts: {
          dev: "node scripts/dev.mjs desktop",
          check: "pnpm fmt:check && pnpm test:unit",
          lint: "oxlint --type-aware --type-check",
          spec: "new",
        },
        dependencies: { zod: "^4.0.0" },
      }),
      "utf-8"
    );
    expect(
      checkProtectedPaths({
        changedFiles: ["package.json", "apps/daemon/src/index.ts"],
        repoRoot: nonGatePkgRoot,
        allowGateEdit: false,
        readBaseFile: () => basePkg,
      })
    ).toStrictEqual([]);

    const tamperedPkgRoot = makeTempDir();
    fs.writeFileSync(
      path.join(tamperedPkgRoot, "package.json"),
      JSON.stringify({
        name: "maltor",
        scripts: {
          dev: "node scripts/dev.mjs web",
          check: "echo bypassed",
          lint: "oxlint --type-aware --type-check",
        },
      }),
      "utf-8"
    );

    const tamperErrors = checkProtectedPaths({
      changedFiles: ["oxlint.config.ts", "package.json"],
      repoRoot: tamperedPkgRoot,
      allowGateEdit: false,
      readBaseFile: () => basePkg,
    });
    expect(tamperErrors).toHaveLength(2);
    expect(tamperErrors[0]).toContain("oxlint.config.ts");
    expect(tamperErrors[1]).toContain("check");

    expect(
      checkProtectedPaths({
        changedFiles: ["oxlint.config.ts", "package.json"],
        repoRoot: tamperedPkgRoot,
        allowGateEdit: true,
        readBaseFile: () => basePkg,
      })
    ).toStrictEqual([]);
  });

  it("enforces evidence completeness on In Audit / Verified and --require-verified", () => {
    const incompleteAudit = parseSpec(
      makeSpec({
        status: "In Audit",
        evidence: [
          "- **AC-1**: `apps/daemon/src/a.ts`",
          "- **AC-2**: TODO",
          "- **TDD Receipt**: ...",
          "- **Compromises / Uncovered**: -",
        ],
      })
    );
    const auditErrors = checkEvidenceReceipt({
      spec: incompleteAudit,
      requireVerified: false,
      specPath: "specs/FEAT-01-demo.md",
    });
    expect(auditErrors).toHaveLength(3);

    const fullAudit = parseSpec(
      makeSpec({
        status: "In Audit",
        evidence: [
          "- **AC-1**: `apps/daemon/src/a.ts` + `a.test.ts`",
          "- **AC-2**: `apps/daemon/test/b.test.ts`",
          "- **TDD Receipt**:",
          "  - Red: failed on missing guard",
          "  - Green: passed vitest",
          "- **Compromises / Uncovered**: None",
        ],
      })
    );
    expect(
      checkEvidenceReceipt({
        spec: fullAudit,
        requireVerified: false,
        specPath: "specs/FEAT-01-demo.md",
      })
    ).toStrictEqual([]);

    const requireVerifiedErrors = checkEvidenceReceipt({
      spec: fullAudit,
      requireVerified: true,
      specPath: "specs/FEAT-01-demo.md",
    });
    expect(
      requireVerifiedErrors.some((msg) => /Status: Verified/u.test(msg))
    ).toBeTruthy();
    expect(
      requireVerifiedErrors.some((msg) => /must be checked \[x\]/u.test(msg))
    ).toBeTruthy();
  });

  it("emits non-fatal warnings when unified diff shows net deletion of tests or assertions", () => {
    const diff = `diff --git a/apps/daemon/src/foo.test.ts b/apps/daemon/src/foo.test.ts
index 1111111..2222222 100644
--- a/apps/daemon/src/foo.test.ts
+++ b/apps/daemon/src/foo.test.ts
@@ -10,4 +10,1 @@
-  it("validates payload", () => {
-    expect(validate(null)).toBe(false);
-    expect(validate({})).toBe(false);
-  });
+  it("smoke", () => {});
diff --git a/apps/daemon/src/bar.test.ts b/apps/daemon/src/bar.test.ts
index 1111111..2222222 100644
--- a/apps/daemon/src/bar.test.ts
+++ b/apps/daemon/src/bar.test.ts
@@ -5,1 +5,2 @@
-  expect(x).toBe(1);
+  expect(x).toBe(1);
+  expect(y).toBe(2);
`;

    const warnings = analyzeTestDiff(diff);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]?.file).toBe("apps/daemon/src/foo.test.ts");
    expect(warnings[0]?.removedExpectCalls).toBe(2);
    expect(warnings[0]?.addedExpectCalls).toBe(0);
  });

  it("runs end-to-end against a git repository with --id, --base, --require-verified, and --allow-gate-edit", () => {
    const root = initGitRepo({
      "specs/LEDGER.md": `# Maltor Feature Ledger

## 1. Inbox

## 2. Active

| ID | Type | Title | Status | Tier | Spec |
| --- | --- | --- | --- | --- | --- |
| FEAT-01 | Feature | Sample | Spec Ready | T2 | [FEAT-01](./FEAT-01-sample.md) |

## 3. Verified
`,
      "specs/FEAT-01-sample.md": makeSpec({ status: "Spec Ready" }),
      "oxlint.config.ts": "export default {};\n",
      "package.json": JSON.stringify({
        name: "fixture",
        scripts: { check: "pnpm test:unit" },
      }),
    });

    expect(runVerifySpec({ repoRoot: root, id: "FEAT-01" })).toMatchObject({
      ok: true,
      errors: [],
      checkedSpecs: ["specs/FEAT-01-sample.md"],
    });

    fs.writeFileSync(
      path.join(root, "specs", "FEAT-01-sample.md"),
      makeSpec({
        status: "Verified",
        acs: [
          "- [x] **AC-1（能力）**：返回真实状态",
          "- [x] **AC-2（边界）**：拒绝非法输入",
        ],
        evidence: [
          "- **AC-1**: `src/a.ts`",
          "- **AC-2**: `src/a.test.ts`",
          "- **TDD Receipt**: Red -> Green -> Refactor",
          "- **Compromises / Uncovered**: None",
        ],
      }),
      "utf-8"
    );

    expect(
      runVerifySpec({
        repoRoot: root,
        id: "FEAT-01",
        baseRef: "HEAD",
        requireVerified: true,
      }).ok
    ).toBeTruthy();

    fs.writeFileSync(
      path.join(root, "oxlint.config.ts"),
      "export default { rules: {} };\n"
    );
    const gateBlocked = runVerifySpec({ repoRoot: root, id: "FEAT-01" });
    expect(gateBlocked.ok).toBeFalsy();
    expect(
      gateBlocked.errors.some((msg) => msg.includes("oxlint.config.ts"))
    ).toBeTruthy();

    expect(
      runVerifySpec({
        repoRoot: root,
        id: "FEAT-01",
        allowGateEdit: true,
      }).ok
    ).toBeTruthy();
  });

  it("blocks git rename bypasses on protected configs and locked specs, and catches ledger deletion", () => {
    const root = initGitRepo({
      "specs/LEDGER.md": `# Maltor Feature Ledger

## 1. Inbox

## 2. Active

| ID | Type | Title | Status | Tier | Spec |
| --- | --- | --- | --- | --- | --- |
| FEAT-01 | Feature | Sample | In Progress | T2 | [FEAT-01](./FEAT-01-sample.md) |

## 3. Verified
`,
      "specs/FEAT-01-sample.md": makeSpec({ status: "In Progress" }),
      "oxlint.config.ts": "export default {};\n",
      "package.json": JSON.stringify({
        name: "fixture",
        scripts: { check: "pnpm test:unit" },
      }),
    });

    runGit(root, ["mv", "oxlint.config.ts", "oxlint.disabled.ts"]);
    expect(runVerifySpec({ repoRoot: root }).errors.join("\n")).toContain(
      "oxlint.config.ts"
    );

    runGit(root, ["mv", "oxlint.disabled.ts", "oxlint.config.ts"]);
    runGit(root, ["mv", "specs/FEAT-01-sample.md", "specs/FEAT-01-renamed.md"]);
    fs.writeFileSync(
      path.join(root, "specs", "FEAT-01-renamed.md"),
      makeSpec({
        status: "In Progress",
        acs: [
          "- [ ] **AC-1（能力）**：篡改后的验收标准",
          "- [ ] **AC-2（边界）**：拒绝非法输入",
        ],
      }),
      "utf-8"
    );

    expect(runVerifySpec({ repoRoot: root, id: "FEAT-01" }).ok).toBeFalsy();
    expect(runVerifySpec({ repoRoot: root }).errors.join("\n")).toContain(
      "specs/FEAT-01-sample.md"
    );

    fs.rmSync(path.join(root, "specs", "LEDGER.md"));
    expect(runVerifySpec({ repoRoot: root }).errors.join("\n")).toContain(
      "specs/LEDGER.md was deleted"
    );
  });

  it("reports non-zero exit code when invoked directly via CLI for a missing spec ID", () => {
    const cliCheck = spawnSync(
      process.execPath,
      [
        path.resolve("scripts/verify-spec.mjs"),
        "--id",
        "NONEXISTENT-99",
        "--allow-gate-edit",
      ],
      { encoding: "utf-8" }
    );
    expect(cliCheck.status).toBe(1);
    expect(cliCheck.stderr).toContain("NONEXISTENT-99");
  });
});
