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

const BAN_NODE_PTY_PATHS: RestrictedPathRule[] = [
  {
    name: "node-pty",
    message:
      "node-pty is allowed only in apps/daemon/src/infrastructure/pty/**.",
  },
];

const BAN_NODE_PTY_PATTERNS: RestrictedPatternRule[] = [
  {
    group: ["node-pty/*"],
    message:
      "node-pty is allowed only in apps/daemon/src/infrastructure/pty/**.",
  },
];

const BAN_PROCESS_APIS_PATHS: RestrictedPathRule[] = [
  {
    name: "node:child_process",
    message:
      "Process spawning is allowed only in packages/process/src/** and apps/daemon/src/infrastructure/{git,process}/**.",
  },
  {
    name: "child_process",
    message:
      "Process spawning is allowed only in packages/process/src/** and apps/daemon/src/infrastructure/{git,process}/**.",
  },
  {
    name: "execa",
    message:
      "execa is allowed only in apps/daemon/src/infrastructure/{git,process}/**.",
  },
];

const BAN_RAW_ACP_SDK_PATHS: RestrictedPathRule[] = [
  {
    name: "@agentclientprotocol/sdk",
    message:
      "Raw @agentclientprotocol/sdk imports are allowed only in packages/agents/src/drivers/acp-v1/**.",
  },
];

const BAN_RAW_ACP_SDK_PATTERNS: RestrictedPatternRule[] = [
  {
    group: ["@agentclientprotocol/sdk/*"],
    message:
      "Raw @agentclientprotocol/sdk imports are allowed only in packages/agents/src/drivers/acp-v1/**.",
  },
];

const BAN_NODE_BUILTINS_PATTERNS: RestrictedPatternRule[] = [
  {
    group: ["node:*"],
    message: "Node.js built-in modules are forbidden in this package.",
  },
];

const BAN_NODE_SQLITE_PATHS: RestrictedPathRule[] = [
  {
    name: "node:sqlite",
    message: "node:sqlite is forbidden in this package.",
  },
];

const BAN_ELECTRON_AND_DRIZZLE_PATHS: RestrictedPathRule[] = [
  {
    name: "electron",
    message: "electron is forbidden in this package.",
  },
  {
    name: "drizzle-orm",
    message: "drizzle-orm is forbidden in this package.",
  },
];

const BAN_ELECTRON_AND_DRIZZLE_PATTERNS: RestrictedPatternRule[] = [
  {
    group: ["electron/*", "drizzle-orm/*"],
    message: "electron and drizzle-orm are forbidden in this package.",
  },
];

const BAN_DAEMON_RUNTIME_LIBS_PATHS: RestrictedPathRule[] = [
  {
    name: "hono",
    message: "hono is forbidden in this package.",
  },
  {
    name: "ws",
    message: "ws is forbidden in this package.",
  },
  {
    name: "pino",
    message: "pino is forbidden in this package.",
  },
  {
    name: "pino-roll",
    message: "pino-roll is forbidden in this package.",
  },
];

const BAN_DAEMON_RUNTIME_LIBS_PATTERNS: RestrictedPatternRule[] = [
  {
    group: [
      "hono/*",
      "ws/*",
      "pino/*",
      "pino-roll/*",
      "@hono/*",
      "@orpc/*",
      "@modelcontextprotocol/*",
    ],
    message:
      "Daemon transport and runtime dependencies are forbidden in this package.",
  },
];

const BAN_CONTRACT_PACKAGE_PATHS: RestrictedPathRule[] = [
  {
    name: "@maltor/contract",
    message:
      "This package is parallel-decoupled and must not depend on @maltor/contract.",
  },
];

const BAN_CONTRACT_PACKAGE_PATTERNS: RestrictedPatternRule[] = [
  {
    group: ["@maltor/contract/*"],
    message:
      "This package is parallel-decoupled and must not depend on @maltor/contract.",
  },
];

const BAN_AGENTS_PACKAGE_PATHS: RestrictedPathRule[] = [
  {
    name: "@maltor/agents",
    message: "Only @maltor/daemon may depend on @maltor/agents.",
  },
];

const BAN_AGENTS_PACKAGE_PATTERNS: RestrictedPatternRule[] = [
  {
    group: ["@maltor/agents/*"],
    message: "Only @maltor/daemon may depend on @maltor/agents.",
  },
];

const BAN_PROCESS_PACKAGE_PATHS: RestrictedPathRule[] = [
  {
    name: "@maltor/process",
    message:
      "Only @maltor/daemon may depend on @maltor/process; inject ProcessSpawner where needed.",
  },
];

const BAN_PROCESS_PACKAGE_PATTERNS: RestrictedPatternRule[] = [
  {
    group: ["@maltor/process/*"],
    message:
      "Only @maltor/daemon may depend on @maltor/process; inject ProcessSpawner where needed.",
  },
];

const BAN_ALL_MALTOR_PACKAGES_PATTERNS: RestrictedPatternRule[] = [
  {
    group: ["@maltor/*", "@maltor/*/*"],
    message:
      "@maltor/process must use Node.js built-ins only and must not depend on workspace packages.",
  },
];

const BAN_CROSS_FEATURE_PRIVATE_PATTERNS = [
  {
    group: ["#features/*/*"],
    message:
      "Cross-feature private imports are forbidden; import from the feature public entry only.",
  },
];

const BAN_WEB_FEATURE_PRIVATE_PATTERNS = [
  {
    group: ["@/features/*/*", "@/features/*/**"],
    message:
      "Import features via their public entry (@/features/<name>) or use relative imports within the same feature.",
  },
];

const BAN_WEB_MOCK_IMPORTS_PATHS = [
  {
    name: "msw",
    message: "msw may only be imported inside apps/web/src/mocks/**.",
  },
];

const BAN_WEB_MOCK_IMPORTS_PATTERNS = [
  {
    group: ["msw/*", "@/mocks", "@/mocks/*", "@/mocks/**", "**/mocks/*"],
    message:
      "Mock modules may only be imported inside apps/web/src/mocks/** or lazily in apps/web/src/main.tsx behind import.meta.env.DEV && import.meta.env.VITE_MSW.",
  },
];

const BAN_WEB_UI_IMPURE_PATHS = [
  {
    name: "@maltor/contract",
    message:
      "UI primitives under src/components/ui/** must stay domain-agnostic; do not import @maltor/contract.",
  },
  {
    name: "@/i18n",
    message:
      "UI primitives under src/components/ui/** must stay domain-agnostic; pass localized labels via props.",
  },
  {
    name: "@/lib/theme",
    message:
      "UI primitives under src/components/ui/** must stay pure; do not import @/lib/theme.",
  },
  {
    name: "@/lib/focus-scope",
    message:
      "UI primitives under src/components/ui/** must stay pure; do not import @/lib/focus-scope.",
  },
  {
    name: "@/lib/viewport",
    message:
      "UI primitives under src/components/ui/** must stay pure; do not import @/lib/viewport.",
  },
];

const BAN_WEB_UI_IMPURE_PATTERNS = [
  {
    group: [
      "@maltor/contract/*",
      "@/features",
      "@/features/*",
      "@/features/**",
      "@/pages",
      "@/pages/*",
      "@/pages/**",
      "@/components/layout",
      "@/components/layout/*",
      "@/components/layout/**",
      "@/i18n/*",
      "@/i18n/**",
      "@/mocks",
      "@/mocks/*",
      "@/mocks/**",
      "@/hooks",
      "@/hooks/*",
      "@/hooks/**",
    ],
    message:
      "UI primitives under src/components/ui/** may only import @/lib/utils, sibling ./ primitives, and external UI/icon/React packages.",
  },
];

const BAN_WEB_SCRIPT_NODE_BUILTINS_PATTERNS = [
  {
    group: ["node:*", "!node:fs", "!node:path", "!node:process", "!node:url"],
    message:
      "apps/web/scripts/** may only use node:fs, node:path, node:process, and node:url.",
  },
];

interface RestrictedPathRule {
  name: string;
  message: string;
  allowTypeImports?: boolean;
}

interface RestrictedPatternRule {
  group: string[];
  message: string;
}

interface ImportRestrictionOptions {
  allowNodePty?: boolean;
  allowProcessApis?: boolean;
  allowNodeChildProcessMessage?: string;
  allowNodeChildProcessTypeOnly?: boolean;
  allowRawAcpSdk?: boolean;
  banNodeBuiltins?: boolean;
  allowWebScriptNodeBuiltinsOnly?: boolean;
  banNodeSqlite?: boolean;
  banElectronAndDrizzle?: boolean;
  banDaemonRuntimeLibs?: boolean;
  banContractPackage?: boolean;
  banAgentsPackage?: boolean;
  banProcessPackage?: boolean;
  banAllMaltorPackages?: boolean;
  banCrossFeaturePrivate?: boolean;
  banWebFeaturePrivate?: boolean;
  banWebMocks?: boolean;
  banWebUiImpure?: boolean;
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
    patterns.push(...BAN_NODE_PTY_PATTERNS);
  }
  if (options.allowProcessApis !== true) {
    if (options.allowNodeChildProcessTypeOnly === true) {
      paths.push(
        {
          name: "node:child_process",
          message:
            "Runtime node:child_process imports are forbidden in @maltor/agents; inject ProcessSpawner and use type-only imports only.",
          allowTypeImports: true,
        },
        {
          name: "child_process",
          message:
            "Process spawning is allowed only in packages/process/src/** and apps/daemon/src/infrastructure/{git,process}/**.",
        },
        {
          name: "execa",
          message:
            "execa is allowed only in apps/daemon/src/infrastructure/{git,process}/**.",
        }
      );
    } else if (options.allowNodeChildProcessMessage === undefined) {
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
            "execa is allowed only in apps/daemon/src/infrastructure/{git,process}/**.",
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
  } else if (options.allowWebScriptNodeBuiltinsOnly === true) {
    patterns.push(...BAN_WEB_SCRIPT_NODE_BUILTINS_PATTERNS);
  }
  if (options.banNodeSqlite === true) {
    paths.push(...BAN_NODE_SQLITE_PATHS);
  }
  if (options.banElectronAndDrizzle === true) {
    paths.push(...BAN_ELECTRON_AND_DRIZZLE_PATHS);
    patterns.push(...BAN_ELECTRON_AND_DRIZZLE_PATTERNS);
  }
  if (options.banDaemonRuntimeLibs === true) {
    paths.push(...BAN_DAEMON_RUNTIME_LIBS_PATHS);
    patterns.push(...BAN_DAEMON_RUNTIME_LIBS_PATTERNS);
  }
  if (options.banContractPackage === true) {
    paths.push(...BAN_CONTRACT_PACKAGE_PATHS);
    patterns.push(...BAN_CONTRACT_PACKAGE_PATTERNS);
  }
  if (options.banAgentsPackage === true) {
    paths.push(...BAN_AGENTS_PACKAGE_PATHS);
    patterns.push(...BAN_AGENTS_PACKAGE_PATTERNS);
  }
  if (options.banProcessPackage === true) {
    paths.push(...BAN_PROCESS_PACKAGE_PATHS);
    patterns.push(...BAN_PROCESS_PACKAGE_PATTERNS);
  }
  if (options.banAllMaltorPackages === true) {
    patterns.push(...BAN_ALL_MALTOR_PACKAGES_PATTERNS);
  }
  if (options.banCrossFeaturePrivate === true) {
    patterns.push(...BAN_CROSS_FEATURE_PRIVATE_PATTERNS);
  }
  if (options.banWebFeaturePrivate === true) {
    patterns.push(...BAN_WEB_FEATURE_PRIVATE_PATTERNS);
  }
  if (options.banWebMocks === true) {
    paths.push(...BAN_WEB_MOCK_IMPORTS_PATHS);
    patterns.push(...BAN_WEB_MOCK_IMPORTS_PATTERNS);
  }
  if (options.banWebUiImpure === true) {
    paths.push(...BAN_WEB_UI_IMPURE_PATHS);
    patterns.push(...BAN_WEB_UI_IMPURE_PATTERNS);
  }

  return ["error", { paths, patterns }];
};

const PROCESS_PACKAGE_RESTRICTIONS: ImportRestrictionOptions = {
  banAllMaltorPackages: true,
  banContractPackage: true,
  banAgentsPackage: true,
  banNodeSqlite: true,
  banElectronAndDrizzle: true,
  banDaemonRuntimeLibs: true,
};

const AGENTS_PACKAGE_RESTRICTIONS: ImportRestrictionOptions = {
  banContractPackage: true,
  banProcessPackage: true,
  banNodeSqlite: true,
  banElectronAndDrizzle: true,
  banDaemonRuntimeLibs: true,
};

const WEB_BASE_RESTRICTIONS: ImportRestrictionOptions = {
  banElectronAndDrizzle: true,
  banAgentsPackage: true,
  banProcessPackage: true,
};

const DESKTOP_BASE_RESTRICTIONS: ImportRestrictionOptions = {
  banAgentsPackage: true,
  banProcessPackage: true,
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
          banAgentsPackage: true,
          banProcessPackage: true,
        }),
      },
    },
    {
      files: ["packages/process/**"],
      rules: {
        "no-restricted-imports": createImportRestrictions(
          PROCESS_PACKAGE_RESTRICTIONS
        ),
      },
    },
    {
      files: ["packages/process/src/**"],
      rules: {
        "no-restricted-imports": createImportRestrictions({
          ...PROCESS_PACKAGE_RESTRICTIONS,
          allowNodeChildProcessMessage:
            "Use node:child_process inside packages/process/src/**.",
        }),
      },
    },
    {
      files: ["packages/agents/**"],
      rules: {
        "no-restricted-imports": createImportRestrictions(
          AGENTS_PACKAGE_RESTRICTIONS
        ),
      },
    },
    {
      files: ["packages/agents/src/drivers/acp-v1/**"],
      rules: {
        "no-restricted-imports": createImportRestrictions({
          ...AGENTS_PACKAGE_RESTRICTIONS,
          allowRawAcpSdk: true,
          allowNodeChildProcessTypeOnly: true,
        }),
      },
    },
    {
      files: ["packages/agents/test/**"],
      rules: {
        "no-restricted-imports": createImportRestrictions({
          ...AGENTS_PACKAGE_RESTRICTIONS,
          allowNodeChildProcessMessage:
            "Use node:child_process in @maltor/agents tests.",
        }),
      },
    },
    {
      files: ["packages/agents/test/conformance/fake-acp-agent.mjs"],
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
      },
    },
    {
      files: [
        "packages/contract/src/index.ts",
        "apps/daemon/src/index.ts",
        "apps/web/src/features/*/index.ts",
      ],
      rules: {
        "oxc/no-barrel-file": "off",
      },
    },
    {
      files: ["apps/web/**"],
      rules: {
        "no-restricted-imports": createImportRestrictions({
          ...WEB_BASE_RESTRICTIONS,
          banNodeBuiltins: true,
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
        "outtrue/semantic-tokens-only": "error",
        "outtrue/no-theme-overrides": "error",
        "outtrue/no-cross-surface-imports": [
          "error",
          {
            surfaces: ["src/features"],
          },
        ],
        "outtrue/dev-only-imports": [
          "error",
          {
            allowIn: ["src/mocks"],
            packages: ["msw"],
          },
        ],
        "outtrue/one-way-imports": [
          "error",
          {
            layers: [
              "src/components/ui",
              "src/components",
              "src/features",
              "src/pages",
            ],
          },
        ],
        "no-restricted-imports": createImportRestrictions({
          ...WEB_BASE_RESTRICTIONS,
          banNodeBuiltins: true,
          banWebFeaturePrivate: true,
          banWebMocks: true,
        }),
      },
    },
    {
      files: ["apps/web/src/mocks/**", "apps/web/src/main.tsx"],
      rules: {
        "no-restricted-imports": createImportRestrictions({
          ...WEB_BASE_RESTRICTIONS,
          banNodeBuiltins: true,
          banWebFeaturePrivate: true,
        }),
      },
    },
    {
      files: ["apps/web/src/i18n/resources/*.ts"],
      rules: {
        "unicorn/filename-case": "off",
      },
    },
    {
      files: ["apps/web/src/components/ui/**"],
      rules: {
        "no-restricted-imports": createImportRestrictions({
          ...WEB_BASE_RESTRICTIONS,
          banNodeBuiltins: true,
          banWebFeaturePrivate: true,
          banWebMocks: true,
          banWebUiImpure: true,
        }),
      },
    },
    {
      files: ["apps/web/src/components/ui/*.tsx"],
      plugins: ["react", "jsx-a11y"],
      rules: {
        "eslint/eqeqeq": "off",
        "eslint/func-style": "off",
        "eslint/prefer-destructuring": "off",
        "import/consistent-type-specifier-style": "off",
        "jsx-a11y/label-has-associated-control": "off",
        "jsx-a11y/prefer-tag-over-role": "off",
        "outtrue/layout-only-classname": "off",
        "outtrue/no-important": "off",
        "outtrue/no-raw-values": "off",
        "outtrue/no-reach-in-selectors": "off",
        "outtrue/text-contrast": "off",
        "react/no-object-type-as-default-prop": "off",
        "react/todo": "off",
        "typescript/array-type": "off",
        "typescript/promise-function-async": "off",
        "typescript/strict-boolean-expressions": "off",
      },
    },
    {
      files: ["apps/web/scripts/**"],
      rules: {
        "no-restricted-imports": createImportRestrictions({
          ...WEB_BASE_RESTRICTIONS,
          allowWebScriptNodeBuiltinsOnly: true,
        }),
      },
    },
    {
      files: ["apps/web/test/conformance/check-css.test.ts"],
      rules: {
        "no-restricted-imports": createImportRestrictions({
          ...WEB_BASE_RESTRICTIONS,
          banWebFeaturePrivate: true,
          banWebMocks: true,
        }),
      },
    },
    {
      files: ["apps/web/*.config.ts"],
      rules: {
        "no-restricted-imports": createImportRestrictions({
          ...WEB_BASE_RESTRICTIONS,
        }),
      },
    },
    {
      files: ["apps/desktop/**"],
      rules: {
        "no-restricted-imports": createImportRestrictions(
          DESKTOP_BASE_RESTRICTIONS
        ),
      },
    },
    {
      files: ["apps/desktop/scripts/**"],
      rules: {
        "no-restricted-imports": createImportRestrictions({
          ...DESKTOP_BASE_RESTRICTIONS,
          allowNodeChildProcessMessage:
            "Use node:child_process in desktop staging scripts.",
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
      files: ["apps/daemon/src/features/**"],
      rules: {
        "no-restricted-imports": createImportRestrictions({
          banCrossFeaturePrivate: true,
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
