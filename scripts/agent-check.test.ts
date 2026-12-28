import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import {
  buildAgentCheckPlan,
  classifyChangedFiles,
  parsePorcelainFiles,
} from "./agent-check.mjs";
import { ensurePrerequisites } from "./e2e.mjs";

describe("agent-check planner", () => {
  it("parses git status --porcelain entries including renames and quoted paths", () => {
    const sample = [
      " M crates/contract/src/lib.rs",
      "?? scripts/agent-check.mjs",
      "R  old/path.ts -> apps/web/src/new-path.ts",
      'M  "packages/ui/src/button.tsx"',
      "",
    ].join("\n");

    expect(parsePorcelainFiles(sample)).toStrictEqual([
      "apps/web/src/new-path.ts",
      "crates/contract/src/lib.rs",
      "packages/ui/src/button.tsx",
      "scripts/agent-check.mjs",
    ]);
  });

  it("maps each Rust crate directory to its cargo package and deduplicates", () => {
    const info = classifyChangedFiles([
      "./crates/contract/src/a.rs",
      "crates/contract/src/b.rs",
      "crates/process/src/lib.rs",
      "crates/agents/src/acp.rs",
      "crates/daemon-core/src/storage.rs",
      "apps/daemon/src/main.rs",
    ]);

    expect(info.rustWorkspace).toBeFalsy();
    expect(info.rustPackages).toStrictEqual([
      "maltor-agents",
      "maltor-contract",
      "maltor-daemon-core",
      "maltor-process",
      "maltord",
    ]);
  });

  it("uses nextest agent profile when available and falls back to cargo test --quiet", () => {
    const files = ["crates/contract/src/lib.rs", "apps/daemon/src/http.rs"];

    const nextestPlan = buildAgentCheckPlan(files, { hasNextest: true });
    expect(nextestPlan).toStrictEqual([
      {
        id: "rust-test",
        cmd: "cargo",
        args: [
          "nextest",
          "run",
          "-P",
          "agent",
          "-p",
          "maltor-contract",
          "-p",
          "maltord",
        ],
        label: "Rust tests (nextest agent: maltor-contract, maltord)",
      },
    ]);

    const fallbackPlan = buildAgentCheckPlan(files, { hasNextest: false });
    expect(fallbackPlan).toStrictEqual([
      {
        id: "rust-test",
        cmd: "cargo",
        args: ["test", "-p", "maltor-contract", "-p", "maltord", "--quiet"],
        label: "Rust tests (cargo test: maltor-contract, maltord)",
      },
    ]);
  });

  it("escalates to --workspace when Cargo.toml or Cargo.lock changes", () => {
    const cargoLockPlan = buildAgentCheckPlan(
      ["Cargo.lock", "crates/agents/src/lib.rs"],
      { hasNextest: true }
    );
    expect(cargoLockPlan[0]?.args).toStrictEqual([
      "nextest",
      "run",
      "-P",
      "agent",
      "--workspace",
    ]);

    const cargoTomlPlan = buildAgentCheckPlan(["Cargo.toml"], {
      hasNextest: false,
    });
    expect(cargoTomlPlan[0]?.args).toStrictEqual([
      "test",
      "--workspace",
      "--quiet",
    ]);
  });

  it("routes TS/JS/CSS/JSON/MD changes to oxfmt, oxlint, and vitest related", () => {
    const plan = buildAgentCheckPlan([
      "apps/web/src/app.tsx",
      "packages/ui/src/styles/globals.css",
      "docs/README.md",
    ]);

    expect(plan.map((s) => s.id)).toStrictEqual([
      "fmt-check",
      "lint",
      "vitest-related",
    ]);
    expect(plan[0]?.args).toStrictEqual([
      "exec",
      "oxfmt",
      "--check",
      "apps/web/src/app.tsx",
      "docs/README.md",
      "packages/ui/src/styles/globals.css",
    ]);
    expect(plan[1]?.args).toStrictEqual([
      "exec",
      "oxlint",
      "--type-aware",
      "--type-check",
    ]);
    expect(plan[2]?.args).toStrictEqual([
      "exec",
      "vitest",
      "related",
      "--run",
      "--reporter=dot",
      "apps/web/src/app.tsx",
    ]);
  });

  it("triggers spec:check when governance, workflow, license, or spec files change", () => {
    const triggers = [
      ".github/workflows/ci.yml",
      "rust-toolchain.toml",
      "LICENSING.md",
      "LICENSE-APACHE",
      "specs/HARNESS-3A-agent-test-harness-and-fitness-gates.md",
      "package.json",
      "scripts/verify-spec.mjs",
    ];
    for (const file of triggers) {
      const plan = buildAgentCheckPlan([file], { hasNextest: false });
      expect(plan.some((s) => s.id === "spec-check")).toBeTruthy();
    }
  });

  it("returns an empty plan when there are no changed files", () => {
    expect(buildAgentCheckPlan([], { hasNextest: false })).toStrictEqual([]);
  });
});

describe("e2e prerequisite bootstrap", () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir !== undefined) {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
  });

  const makeE2eRepo = (
    files: Record<string, { content: string; mtimeSec: number }>
  ): string => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "maltor-e2e-boot-"));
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

  it("fails closed on stale/missing maltord under MALTOR_SKIP_CARGO_BUILD=1 and skips rebuild under MALTOR_CI_PREBUILT=1", () => {
    const binRel =
      process.platform === "win32"
        ? "target/debug/maltord.exe"
        : "target/debug/maltord";
    const root = makeE2eRepo({
      "apps/web/dist/index.html": {
        content: "<html></html>",
        mtimeSec: 1_700_000_100,
      },
      "crates/contract/src/lib.rs": {
        content: "pub fn changed() {}\n",
        mtimeSec: 1_700_000_200,
      },
      [binRel]: { content: "old-bin", mtimeSec: 1_700_000_100 },
    });

    const invoked: string[] = [];
    const run = (cmd: string, args: readonly string[]): void => {
      invoked.push(`${cmd} ${args.join(" ")}`);
    };

    expect(() => {
      ensurePrerequisites("web", {
        root,
        env: { MALTOR_SKIP_CARGO_BUILD: "1" },
        run,
      });
    }).toThrow(/stale Rust binary/iu);
    expect(invoked).toStrictEqual([]);

    expect(() => {
      ensurePrerequisites("web", {
        root,
        env: { MALTOR_SKIP_CARGO_BUILD: "1", MALTOR_CI_PREBUILT: "1" },
        run,
      });
    }).not.toThrow();
    expect(invoked).toStrictEqual([]);
  });
});
