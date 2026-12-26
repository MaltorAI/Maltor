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

const OUTTRUE_DISABLED_MICROMANAGEMENT_RULES: DummyRuleMap = {
  "outtrue/layout-only-classname": "off",
  "outtrue/no-rebuilt-primitives": "off",
  "outtrue/no-reach-in-selectors": "off",
  "outtrue/no-raw-values": "off",
  "outtrue/text-contrast": "off",
  "outtrue/closed-variants": "off",
  "outtrue/classname-passthrough": "off",
  "outtrue/no-duplicate-primitives": "off",
  "outtrue/primitive-naming": "off",
  "outtrue/wrapped-libraries": "off",
};

const TAILWIND_ENTRY_POINTS = [
  { files: "packages/ui/**", use: "packages/ui/src/styles/globals.css" },
  { files: "apps/web/**", use: "packages/ui/src/styles/globals.css" },
  {
    files: "apps/design-system/**",
    use: "packages/ui/src/styles/globals.css",
  },
];

const TAILWIND_RULES: DummyRuleMap = {
  "tailwindcss/no-unknown-classes": [
    "error",
    {
      allowlist: [
        "shell-titlebar-drag",
        "shell-titlebar-no-drag",
        "shell-titlebar-wco-left",
        "shell-titlebar-wco-right",
        "shell-titlebar-mac-left",
        "shell-safe-top",
        "shell-safe-bottom",
        "prose",
        "not-prose",
        "streamdown",
        "group",
        "peer",
        "dark",
        "light",
      ],
      ignorePrefixes: ["cn-"],
    },
  ],
  "tailwindcss/no-conflicting-classes": [
    "error",
    {
      // `focus-ring` applies its outline under `:focus-visible`, which outranks
      // `outline-none`; `border-hairline` overrides `border` via the HiDPI
      // `--hairline` token, which static resolution flattens to 1px.
      allow: [
        ["^outline-none$", "^focus-ring$"],
        ["^border$", "^border-hairline$"],
      ],
    },
  ],
  "tailwindcss/no-deprecated-classes": "error",
};

const REACT_BASE_PLUGINS = [
  "eslint",
  "typescript",
  "unicorn",
  "oxc",
  "import",
  "jsdoc",
  "node",
  "promise",
  ...(react.plugins ?? []),
] as const;

const BAN_CROSS_APPS_PATHS = [
  {
    name: "@maltor/daemon",
    message: "Cross-app imports are forbidden.",
  },
  {
    name: "@maltor/web",
    message: "Cross-app imports are forbidden.",
  },
  {
    name: "@maltor/desktop",
    message: "Cross-app imports are forbidden.",
  },
  {
    name: "@maltor/design-system",
    message: "Cross-app imports are forbidden.",
  },
];

const BAN_CROSS_APPS_PATTERNS = [
  {
    group: [
      "**/apps/daemon/**",
      "**/apps/web/**",
      "**/apps/desktop/**",
      "**/apps/design-system/**",
      "@maltor/daemon/*",
      "@maltor/web/*",
      "@maltor/desktop/*",
      "@maltor/design-system/*",
    ],
    message: "Cross-app imports are forbidden.",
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

const BAN_UI_PACKAGE_PATHS: RestrictedPathRule[] = [
  {
    name: "@maltor/ui",
    message:
      "Only UI apps (@maltor/web, @maltor/design-system) may depend on @maltor/ui.",
  },
];

const BAN_UI_PACKAGE_PATTERNS: RestrictedPatternRule[] = [
  {
    group: ["@maltor/ui/*"],
    message:
      "Only UI apps (@maltor/web, @maltor/design-system) may depend on @maltor/ui.",
  },
];

const BAN_ALL_MALTOR_PACKAGES_PATTERNS: RestrictedPatternRule[] = [
  {
    group: ["@maltor/*", "@maltor/*/*"],
    message:
      "This capability package is parallel-decoupled and must not depend on workspace packages.",
  },
];

const BAN_OTHER_MALTOR_PACKAGES_FOR_UI_PATTERNS: RestrictedPatternRule[] = [
  {
    group: ["@maltor/*", "@maltor/*/*", "!@maltor/ui", "!@maltor/ui/*"],
    message:
      "@maltor/ui is parallel-decoupled and may only self-reference @maltor/ui/*.",
  },
];

const BAN_UI_APP_RUNTIME_PATHS: RestrictedPathRule[] = [
  {
    name: "i18next",
    message:
      "@maltor/ui must stay pure presentational; pass localized strings via props.",
  },
  {
    name: "react-i18next",
    message:
      "@maltor/ui must stay pure presentational; pass localized strings via props.",
  },
  {
    name: "zustand",
    message: "@maltor/ui must stay pure presentational; do not import zustand.",
  },
  {
    name: "msw",
    message: "@maltor/ui must not import msw.",
  },
];

const BAN_UI_APP_RUNTIME_PATTERNS: RestrictedPatternRule[] = [
  {
    group: [
      "i18next/*",
      "react-i18next/*",
      "zustand/*",
      "@tanstack/*",
      "@orpc/*",
      "msw/*",
    ],
    message:
      "@maltor/ui must stay pure presentational (zero i18n, zustand, router/query, oRPC, or msw imports).",
  },
];

const BAN_UI_PRIMITIVE_LIBRARIES_PATHS: RestrictedPathRule[] = [
  {
    name: "lucide-react",
    message:
      "packages/ui/src/components/ui/** must use Hugeicons and Base UI, not lucide-react.",
  },
];

const BAN_UI_PRIMITIVE_LIBRARIES_PATTERNS: RestrictedPatternRule[] = [
  {
    group: ["@radix-ui/*", "lucide-react/*", "@ai-sdk/*"],
    message:
      "packages/ui/src/components/ui/** must use Base UI, Hugeicons, and shadcn primitives; @radix-ui/*, lucide-react, and @ai-sdk/* are forbidden.",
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

const BAN_UI_SCRIPT_NODE_BUILTINS_PATTERNS = [
  {
    group: ["node:*", "!node:fs", "!node:path", "!node:process", "!node:url"],
    message:
      "packages/ui/scripts/** may only use node:fs, node:path, node:process, and node:url.",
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
  allowUiPackage?: boolean;
  banNodeBuiltins?: boolean;
  allowUiScriptNodeBuiltinsOnly?: boolean;
  banNodeSqlite?: boolean;
  banElectronAndDrizzle?: boolean;
  banDaemonRuntimeLibs?: boolean;
  banContractPackage?: boolean;
  banAgentsPackage?: boolean;
  banProcessPackage?: boolean;
  banAllMaltorPackages?: boolean;
  banOtherMaltorPackagesForUi?: boolean;
  banUiAppRuntime?: boolean;
  banUiPrimitiveLibraries?: boolean;
  banCrossFeaturePrivate?: boolean;
  banWebFeaturePrivate?: boolean;
  banWebMocks?: boolean;
}

const appendProcessApiRestrictions = (
  options: ImportRestrictionOptions,
  paths: RestrictedPathRule[]
): void => {
  if (options.allowProcessApis === true) {
    return;
  }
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
    return;
  }
  if (options.allowNodeChildProcessMessage === undefined) {
    paths.push(...BAN_PROCESS_APIS_PATHS);
    return;
  }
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
};

interface BooleanRestrictionEntry {
  key: keyof ImportRestrictionOptions;
  paths?: readonly RestrictedPathRule[];
  patterns?: readonly RestrictedPatternRule[];
}

const BOOLEAN_RESTRICTION_ENTRIES: readonly BooleanRestrictionEntry[] = [
  { key: "banNodeSqlite", paths: BAN_NODE_SQLITE_PATHS },
  {
    key: "banElectronAndDrizzle",
    paths: BAN_ELECTRON_AND_DRIZZLE_PATHS,
    patterns: BAN_ELECTRON_AND_DRIZZLE_PATTERNS,
  },
  {
    key: "banDaemonRuntimeLibs",
    paths: BAN_DAEMON_RUNTIME_LIBS_PATHS,
    patterns: BAN_DAEMON_RUNTIME_LIBS_PATTERNS,
  },
  {
    key: "banContractPackage",
    paths: BAN_CONTRACT_PACKAGE_PATHS,
    patterns: BAN_CONTRACT_PACKAGE_PATTERNS,
  },
  {
    key: "banAgentsPackage",
    paths: BAN_AGENTS_PACKAGE_PATHS,
    patterns: BAN_AGENTS_PACKAGE_PATTERNS,
  },
  {
    key: "banProcessPackage",
    paths: BAN_PROCESS_PACKAGE_PATHS,
    patterns: BAN_PROCESS_PACKAGE_PATTERNS,
  },
  { key: "banAllMaltorPackages", patterns: BAN_ALL_MALTOR_PACKAGES_PATTERNS },
  {
    key: "banOtherMaltorPackagesForUi",
    patterns: BAN_OTHER_MALTOR_PACKAGES_FOR_UI_PATTERNS,
  },
  {
    key: "banUiAppRuntime",
    paths: BAN_UI_APP_RUNTIME_PATHS,
    patterns: BAN_UI_APP_RUNTIME_PATTERNS,
  },
  {
    key: "banUiPrimitiveLibraries",
    paths: BAN_UI_PRIMITIVE_LIBRARIES_PATHS,
    patterns: BAN_UI_PRIMITIVE_LIBRARIES_PATTERNS,
  },
  {
    key: "banCrossFeaturePrivate",
    patterns: BAN_CROSS_FEATURE_PRIVATE_PATTERNS,
  },
  { key: "banWebFeaturePrivate", patterns: BAN_WEB_FEATURE_PRIVATE_PATTERNS },
  {
    key: "banWebMocks",
    paths: BAN_WEB_MOCK_IMPORTS_PATHS,
    patterns: BAN_WEB_MOCK_IMPORTS_PATTERNS,
  },
];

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
  appendProcessApiRestrictions(options, paths);
  if (options.allowRawAcpSdk !== true) {
    paths.push(...BAN_RAW_ACP_SDK_PATHS);
    patterns.push(...BAN_RAW_ACP_SDK_PATTERNS);
  }
  if (options.allowUiPackage !== true) {
    paths.push(...BAN_UI_PACKAGE_PATHS);
    patterns.push(...BAN_UI_PACKAGE_PATTERNS);
  }
  if (options.banNodeBuiltins === true) {
    patterns.push(...BAN_NODE_BUILTINS_PATTERNS);
  } else if (options.allowUiScriptNodeBuiltinsOnly === true) {
    patterns.push(...BAN_UI_SCRIPT_NODE_BUILTINS_PATTERNS);
  }

  for (const entry of BOOLEAN_RESTRICTION_ENTRIES) {
    if (options[entry.key] === true) {
      if (entry.paths !== undefined) {
        paths.push(...entry.paths);
      }
      if (entry.patterns !== undefined) {
        patterns.push(...entry.patterns);
      }
    }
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

const UI_PACKAGE_RESTRICTIONS: ImportRestrictionOptions = {
  allowUiPackage: true,
  banOtherMaltorPackagesForUi: true,
  banContractPackage: true,
  banAgentsPackage: true,
  banProcessPackage: true,
  banNodeSqlite: true,
  banElectronAndDrizzle: true,
  banDaemonRuntimeLibs: true,
  banUiAppRuntime: true,
};

const WEB_BASE_RESTRICTIONS: ImportRestrictionOptions = {
  allowUiPackage: true,
  banElectronAndDrizzle: true,
  banAgentsPackage: true,
  banProcessPackage: true,
};

const DESIGN_SYSTEM_BASE_RESTRICTIONS: ImportRestrictionOptions = {
  allowUiPackage: true,
  banContractPackage: true,
  banElectronAndDrizzle: true,
  banDaemonRuntimeLibs: true,
  banAgentsPackage: true,
  banProcessPackage: true,
  banUiAppRuntime: true,
  banWebMocks: true,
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
    tailwindcss: {
      entryPoint: TAILWIND_ENTRY_POINTS,
    },
    outtrue: {
      primitives: "@maltor/ui/components/ui",
      alias: {
        "@/": "src/",
      },
      theme: ["src/styles/globals.css", "src/index.css"],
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
      files: ["packages/contract/test/conformance/generated-parity.test.ts"],
      rules: {
        "no-restricted-imports": createImportRestrictions({
          banElectronAndDrizzle: true,
          banAgentsPackage: true,
          banProcessPackage: true,
          allowNodeChildProcessMessage:
            "Use node:child_process in contract codegen parity tests.",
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
      files: ["packages/ui/**"],
      rules: {
        "no-restricted-imports": createImportRestrictions({
          ...UI_PACKAGE_RESTRICTIONS,
          banNodeBuiltins: true,
        }),
      },
    },
    {
      files: ["packages/ui/**/*.{ts,tsx,js,jsx}"],
      plugins: [...REACT_BASE_PLUGINS],
      jsPlugins: [...outtrueRecommended.jsPlugins, "oxlint-tailwindcss"],
      rules: {
        ...react.rules,
        ...OUTTRUE_RECOMMENDED_RULES,
        ...OUTTRUE_DISABLED_MICROMANAGEMENT_RULES,
        ...TAILWIND_RULES,
        "outtrue/semantic-tokens-only": [
          "error",
          { primitives: "src/components/ui" },
        ],
        "outtrue/no-theme-overrides": [
          "error",
          { primitives: "src/components/ui" },
        ],
        "outtrue/one-way-imports": [
          "error",
          {
            layers: [
              "src/components/ui",
              "src/components",
              "src/blocks",
              "src/layouts",
            ],
          },
        ],
        "no-restricted-imports": createImportRestrictions({
          ...UI_PACKAGE_RESTRICTIONS,
          banNodeBuiltins: true,
        }),
      },
    },
    {
      files: ["packages/ui/src/components/ui/*.tsx"],
      plugins: ["react", "jsx-a11y", "unicorn", "promise"],
      jsPlugins: [...outtrueRecommended.jsPlugins, "oxlint-tailwindcss"],
      rules: {
        "eslint/eqeqeq": "off",
        "eslint/func-style": "off",
        "eslint/no-empty-function": "off",
        "eslint/no-use-before-define": "off",
        "eslint/prefer-destructuring": "off",
        "eslint/require-unicode-regexp": "off",
        "import/consistent-type-specifier-style": "off",
        "jsx-a11y/label-has-associated-control": "off",
        "jsx-a11y/no-noninteractive-tabindex": "off",
        "jsx-a11y/prefer-tag-over-role": "off",
        "outtrue/no-important": "off",
        "outtrue/prefer-shorthand": "off",
        "promise/prefer-await-to-then": "off",
        "react/jsx-no-constructed-context-values": "off",
        "react/no-array-index-key": "off",
        "react/no-object-type-as-default-prop": "off",
        "react/todo": "off",
        "tailwindcss/no-conflicting-classes": "off",
        "typescript/array-type": "off",
        "typescript/consistent-return": "off",
        "typescript/no-confusing-void-expression": "off",
        "typescript/no-import-type-side-effects": "off",
        "typescript/no-unsafe-type-assertion": "off",
        "typescript/prefer-nullish-coalescing": "off",
        "typescript/promise-function-async": "off",
        "typescript/strict-boolean-expressions": "off",
        "unicorn/prefer-export-from": "off",
      },
    },
    {
      files: ["packages/ui/src/components/ui/**"],
      rules: {
        "no-restricted-imports": createImportRestrictions({
          ...UI_PACKAGE_RESTRICTIONS,
          banNodeBuiltins: true,
          banUiPrimitiveLibraries: true,
        }),
      },
    },
    {
      files: ["packages/ui/scripts/**"],
      rules: {
        "no-restricted-imports": createImportRestrictions({
          ...UI_PACKAGE_RESTRICTIONS,
          allowUiScriptNodeBuiltinsOnly: true,
        }),
      },
    },
    {
      files: ["packages/ui/*.config.ts"],
      rules: {
        "no-restricted-imports": createImportRestrictions({
          ...UI_PACKAGE_RESTRICTIONS,
        }),
      },
    },
    {
      files: [
        "packages/contract/src/index.ts",
        "packages/ui/src/theme/index.ts",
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
      plugins: [...REACT_BASE_PLUGINS],
      jsPlugins: [...outtrueRecommended.jsPlugins, "oxlint-tailwindcss"],
      rules: {
        ...react.rules,
        ...OUTTRUE_RECOMMENDED_RULES,
        ...OUTTRUE_DISABLED_MICROMANAGEMENT_RULES,
        ...TAILWIND_RULES,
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
            layers: ["src/features", "src/pages"],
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
      files: ["apps/web/*.config.ts"],
      rules: {
        "no-restricted-imports": createImportRestrictions({
          ...WEB_BASE_RESTRICTIONS,
        }),
      },
    },
    {
      files: ["apps/design-system/**"],
      rules: {
        "no-restricted-imports": createImportRestrictions({
          ...DESIGN_SYSTEM_BASE_RESTRICTIONS,
          banNodeBuiltins: true,
        }),
      },
    },
    {
      files: ["apps/design-system/**/*.{ts,tsx,js,jsx}"],
      plugins: [...REACT_BASE_PLUGINS],
      jsPlugins: [...outtrueRecommended.jsPlugins, "oxlint-tailwindcss"],
      rules: {
        ...react.rules,
        ...OUTTRUE_RECOMMENDED_RULES,
        ...OUTTRUE_DISABLED_MICROMANAGEMENT_RULES,
        ...TAILWIND_RULES,
        "outtrue/semantic-tokens-only": "error",
        "outtrue/no-theme-overrides": "error",
        "no-restricted-imports": createImportRestrictions({
          ...DESIGN_SYSTEM_BASE_RESTRICTIONS,
          banNodeBuiltins: true,
        }),
      },
    },
    {
      files: ["apps/design-system/*.config.ts"],
      rules: {
        "no-restricted-imports": createImportRestrictions({
          ...DESIGN_SYSTEM_BASE_RESTRICTIONS,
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
