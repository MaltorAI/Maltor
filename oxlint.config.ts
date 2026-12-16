import outtrueRecommended from "outtrue/configs/recommended.json" with { type: "json" };
import type { AllowWarnDeny, DummyRuleMap } from "oxlint";
import { defineConfig } from "oxlint";
import core from "ultracite/oxlint/core";
import playwright from "ultracite/oxlint/playwright";
import react from "ultracite/oxlint/react";
import vitest from "ultracite/oxlint/vitest";

const toRuleSeverity = (value: string): AllowWarnDeny => {
  if (value === "warn" || value === "off" || value === "allow") {
    return value;
  }
  return "error";
};

const OUTTRUE_RECOMMENDED_RULES: DummyRuleMap = Object.fromEntries(
  Object.entries(outtrueRecommended.rules).map(([rule, severity]) => [
    rule,
    toRuleSeverity(severity),
  ])
);

const BAN_CROSS_APPS_PATHS = [
  {
    name: "@maltor/daemon",
    message:
      "Cross-app imports are forbidden. Depend only on @maltor/contract.",
  },
  {
    name: "@maltor/web",
    message:
      "Cross-app imports are forbidden. Depend only on @maltor/contract.",
  },
  {
    name: "@maltor/desktop",
    message:
      "Cross-app imports are forbidden. Depend only on @maltor/contract.",
  },
];

const BAN_CROSS_APPS_PATTERNS = [
  {
    group: [
      "**/apps/daemon/**",
      "**/apps/web/**",
      "**/apps/desktop/**",
      "@maltor/daemon/*",
      "@maltor/web/*",
      "@maltor/desktop/*",
    ],
    message:
      "Cross-app imports are forbidden. Depend only on @maltor/contract.",
  },
];

const BAN_NODE_PTY_PATHS = [
  {
    name: "node-pty",
    message:
      "node-pty is allowed only in apps/daemon/src/infrastructure/pty/**.",
  },
];

const BAN_PROCESS_APIS_PATHS = [
  {
    name: "node:child_process",
    message:
      "Process spawning is allowed only in apps/daemon/src/infrastructure/{acp,git,process}/**.",
  },
  {
    name: "child_process",
    message:
      "Process spawning is allowed only in apps/daemon/src/infrastructure/{acp,git,process}/**.",
  },
  {
    name: "execa",
    message:
      "execa is allowed only in apps/daemon/src/infrastructure/{acp,git,process}/**.",
  },
];

const BAN_RAW_ACP_SDK_PATHS = [
  {
    name: "@agentclientprotocol/sdk",
    message:
      "Raw @agentclientprotocol/sdk imports are allowed only in apps/daemon/src/infrastructure/acp/**.",
  },
];

const BAN_RAW_ACP_SDK_PATTERNS = [
  {
    group: ["@agentclientprotocol/sdk/*"],
    message:
      "Raw @agentclientprotocol/sdk imports are allowed only in apps/daemon/src/infrastructure/acp/**.",
  },
];

const BAN_NODE_BUILTINS_PATTERNS = [
  {
    group: ["node:*"],
    message: "Node.js built-in modules are forbidden in this package.",
  },
];

const BAN_ELECTRON_AND_DRIZZLE_PATHS = [
  {
    name: "electron",
    message: "electron is forbidden in this package.",
  },
  {
    name: "drizzle-orm",
    message: "drizzle-orm is forbidden in this package.",
  },
];

const BAN_ELECTRON_AND_DRIZZLE_PATTERNS = [
  {
    group: ["electron/*", "drizzle-orm/*"],
    message: "electron and drizzle-orm are forbidden in this package.",
  },
];

const BAN_CROSS_FEATURE_PRIVATE_PATTERNS = [
  {
    group: ["#features/*/*"],
    message:
      "Cross-feature private imports are forbidden; import from the feature public entry only.",
  },
];

interface RestrictedPathRule {
  name: string;
  message: string;
}

interface RestrictedPatternRule {
  group: string[];
  message: string;
}

interface ImportRestrictionOptions {
  allowNodePty?: boolean;
  allowProcessApis?: boolean;
  allowNodeChildProcessMessage?: string;
  allowRawAcpSdk?: boolean;
  banNodeBuiltins?: boolean;
  banElectronAndDrizzle?: boolean;
  banCrossFeaturePrivate?: boolean;
}

const createImportRestrictions = (
  options: ImportRestrictionOptions = {}
): [
  "error",
  { paths: RestrictedPathRule[]; patterns: RestrictedPatternRule[] },
] => {
  const paths: RestrictedPathRule[] = [...BAN_CROSS_APPS_PATHS];
  const patterns: RestrictedPatternRule[] = [...BAN_CROSS_APPS_PATTERNS];

  if (options.allowNodePty !== true) {
    paths.push(...BAN_NODE_PTY_PATHS);
  }
  if (options.allowProcessApis !== true) {
    if (options.allowNodeChildProcessMessage === undefined) {
      paths.push(...BAN_PROCESS_APIS_PATHS);
    } else {
      paths.push(
        {
          name: "child_process",
          message: options.allowNodeChildProcessMessage,
        },
        {
          name: "execa",
          message:
            "execa is allowed only in apps/daemon/src/infrastructure/{acp,git,process}/**.",
        }
      );
    }
  }
  if (options.allowRawAcpSdk !== true) {
    paths.push(...BAN_RAW_ACP_SDK_PATHS);
    patterns.push(...BAN_RAW_ACP_SDK_PATTERNS);
  }
  if (options.banNodeBuiltins === true) {
    patterns.push(...BAN_NODE_BUILTINS_PATTERNS);
  }
  if (options.banElectronAndDrizzle === true) {
    paths.push(...BAN_ELECTRON_AND_DRIZZLE_PATHS);
    patterns.push(...BAN_ELECTRON_AND_DRIZZLE_PATTERNS);
  }
  if (options.banCrossFeaturePrivate === true) {
    patterns.push(...BAN_CROSS_FEATURE_PRIVATE_PATTERNS);
  }

  return ["error", { paths, patterns }];
};

export default defineConfig({
  extends: [core, vitest, playwright],
  ignorePatterns: [...(core.ignorePatterns ?? []), ".agents/**", ".claude/**"],
  options: {
    typeAware: true,
    typeCheck: true,
  },
  settings: {
    outtrue: {
      primitives: "src/components/ui",
      alias: {
        "@/": "src/",
      },
      theme: ["src/index.css"],
    },
  },
  rules: {
    "typescript/no-floating-promises": "error",
    "typescript/no-explicit-any": "error",
    "typescript/ban-ts-comment": "error",
    "no-restricted-imports": createImportRestrictions(),
  },
  overrides: [
    {
      files: ["packages/contract/**"],
      rules: {
        "no-restricted-imports": createImportRestrictions({
          banNodeBuiltins: true,
          banElectronAndDrizzle: true,
        }),
      },
    },
    {
      files: ["packages/contract/src/index.ts", "apps/daemon/src/index.ts"],
      rules: {
        "oxc/no-barrel-file": "off",
      },
    },
    {
      files: ["apps/daemon/test/fixtures/**"],
      rules: {
        "typescript/no-unsafe-argument": "off",
        "typescript/no-unsafe-assignment": "off",
        "typescript/no-unsafe-call": "off",
        "typescript/no-unsafe-member-access": "off",
        "typescript/no-unsafe-return": "off",
        "typescript/restrict-template-expressions": "off",
        "typescript/strict-boolean-expressions": "off",
        "promise/avoid-new": "off",
        "promise/prefer-await-to-then": "off",
        "unicorn/text-encoding-identifier-case": "off",
        "no-restricted-imports": createImportRestrictions({
          allowNodeChildProcessMessage:
            "Use node:child_process in test fixtures.",
        }),
      },
    },
    {
      files: ["apps/web/**/*.{ts,tsx,js,jsx}"],
      plugins: [
        "eslint",
        "typescript",
        "unicorn",
        "oxc",
        "import",
        "jsdoc",
        "node",
        "promise",
        ...(react.plugins ?? []),
      ],
      jsPlugins: outtrueRecommended.jsPlugins,
      rules: {
        ...react.rules,
        ...OUTTRUE_RECOMMENDED_RULES,
        "outtrue/one-way-imports": [
          "error",
          {
            layers: ["src/components/ui", "src/components", "src/routes"],
          },
        ],
        "no-restricted-imports": createImportRestrictions({
          banNodeBuiltins: true,
          banElectronAndDrizzle: true,
        }),
      },
    },
    {
      files: ["apps/web/*.config.ts"],
      rules: {
        "no-restricted-imports": createImportRestrictions({
          banElectronAndDrizzle: true,
        }),
      },
    },
    {
      files: ["apps/daemon/src/infrastructure/pty/**"],
      rules: {
        "no-restricted-imports": createImportRestrictions({
          allowNodePty: true,
        }),
      },
    },
    {
      files: ["apps/daemon/src/infrastructure/{git,process}/**"],
      rules: {
        "no-restricted-imports": createImportRestrictions({
          allowProcessApis: true,
        }),
      },
    },
    {
      files: ["apps/daemon/src/infrastructure/acp/**"],
      rules: {
        "no-restricted-imports": createImportRestrictions({
          allowProcessApis: true,
          allowRawAcpSdk: true,
        }),
      },
    },
    {
      files: ["apps/daemon/src/features/**"],
      rules: {
        "no-restricted-imports": createImportRestrictions({
          banCrossFeaturePrivate: true,
        }),
      },
    },
    {
      files: ["apps/desktop/scripts/**"],
      rules: {
        "no-restricted-imports": createImportRestrictions({
          allowNodeChildProcessMessage:
            "Use node:child_process in desktop staging scripts.",
        }),
      },
    },
    {
      files: ["scripts/**"],
      rules: {
        "no-restricted-imports": createImportRestrictions({
          allowNodeChildProcessMessage:
            "Use node:child_process in root developer scripts.",
        }),
      },
    },
    {
      files: ["apps/daemon/scripts/**"],
      rules: {
        "no-restricted-imports": createImportRestrictions({
          allowNodeChildProcessMessage:
            "Use node:child_process in daemon tooling scripts.",
        }),
      },
    },
    {
      files: ["**/*.{test,spec}.{ts,tsx,js,jsx,mts,cts,mjs,cjs}"],
      rules: {
        "vitest/prefer-describe-function-title": "off",
      },
    },
    {
      files: ["e2e/**"],
      plugins: ["vitest"],
      rules: {
        "no-empty-pattern": [
          "error",
          { allowObjectPatternsAsParameters: true },
        ],
        "no-restricted-imports": createImportRestrictions({
          allowNodeChildProcessMessage: "Use node:child_process in E2E tests.",
        }),
        "vitest/consistent-test-filename": "off",
        "vitest/consistent-test-it": "off",
        "vitest/expect-expect": "off",
        "vitest/max-expects": "off",
        "vitest/no-conditional-expect": "off",
        "vitest/no-standalone-expect": "off",
        "vitest/require-top-level-describe": "off",
        "vitest/valid-expect": "off",
      },
    },
  ],
});
