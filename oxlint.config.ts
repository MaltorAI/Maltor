import outtrueRecommended from "outtrue/configs/recommended.json" with { type: "json" };
import type { AllowWarnDeny, DummyRuleMap } from "oxlint";
import { defineConfig } from "oxlint";
import core from "ultracite/oxlint/core";
import playwright from "ultracite/oxlint/playwright";
import react from "ultracite/oxlint/react";
import vitest from "ultracite/oxlint/vitest";

const words = (text: string): string[] => text.trim().split(/\s+/u);
const off = (rules: string): DummyRuleMap =>
  Object.fromEntries(words(rules).map((rule) => [rule, "off"]));
const toSeverity = (v: string): AllowWarnDeny =>
  v === "warn" || v === "off" || v === "allow" ? v : "error";

const OUTTRUE_RULES: DummyRuleMap = {
  ...Object.fromEntries(
    Object.entries(outtrueRecommended.rules).map(([r, s]) => [r, toSeverity(s)])
  ),
  ...off(`
    outtrue/layout-only-classname outtrue/no-rebuilt-primitives
    outtrue/no-reach-in-selectors outtrue/no-raw-values outtrue/text-contrast
    outtrue/closed-variants outtrue/classname-passthrough
    outtrue/no-duplicate-primitives outtrue/primitive-naming
    outtrue/wrapped-libraries
  `),
};

const UI_CSS = "packages/ui/src/styles/globals.css";
const TAILWIND_ENTRY_POINTS = [
  "packages/ui/**",
  "apps/web/**",
  "apps/design-system/**",
].map((files) => ({ files, use: UI_CSS }));

const TAILWIND_RULES: DummyRuleMap = {
  "tailwindcss/no-unknown-classes": [
    "error",
    {
      allowlist: words(`
        shell-titlebar-drag shell-titlebar-no-drag shell-titlebar-wco-left
        shell-titlebar-wco-right shell-titlebar-mac-left shell-safe-top
        shell-safe-bottom prose not-prose streamdown group peer dark light
      `),
      ignorePrefixes: ["cn-"],
    },
  ],
  "tailwindcss/no-conflicting-classes": [
    "error",
    {
      allow: [
        ["^outline-none$", "^focus-ring$"],
        ["^border$", "^border-hairline$"],
      ],
    },
  ],
  "tailwindcss/no-deprecated-classes": "error",
};

const REACT_PLUGINS = [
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
const REACT_JS_PLUGINS = [
  ...outtrueRecommended.jsPlugins,
  "oxlint-tailwindcss",
];
const REACT_RULES: DummyRuleMap = {
  ...react.rules,
  ...OUTTRUE_RULES,
  ...TAILWIND_RULES,
};

interface RestrictedPath {
  name: string;
  message: string;
}
interface RestrictedPattern {
  group: string[];
  message: string;
}
interface Spec {
  paths?: readonly RestrictedPath[];
  patterns?: readonly RestrictedPattern[];
}

const pat = (group: string[], message: string): RestrictedPattern => ({
  group,
  message,
});
const ban = (
  names: readonly string[],
  group: string[],
  message: string
): Spec => ({
  paths: names.map((name) => ({ name, message })),
  patterns: group.length > 0 ? [pat(group, message)] : [],
});

const BAN_CROSS_APPS = ban(
  ["@maltor/desktop", "@maltor/web", "@maltor/design-system", "@maltor/mobile"],
  words(
    "**/apps/desktop/** **/apps/web/** **/apps/design-system/** **/apps/mobile/** @maltor/desktop/* @maltor/web/* @maltor/design-system/* @maltor/mobile/*"
  ),
  "Cross-app imports are forbidden."
);

// Preserve literal `name: "@maltor/ui"` and `name: "@maltor/contract"` for scripts/verify-spec.mjs.
const BAN_UI_PACKAGE: Spec = {
  paths: [
    { name: "@maltor/ui", message: "Only UI apps may import @maltor/ui." },
  ],
  patterns: [pat(["@maltor/ui/*"], "Only UI apps may import @maltor/ui.")],
};
const BAN_CONTRACT_PACKAGE: Spec = {
  paths: [
    {
      name: "@maltor/contract",
      message:
        "Parallel-decoupled package must not depend on @maltor/contract.",
    },
  ],
  patterns: [
    pat(
      ["@maltor/contract/*"],
      "Parallel-decoupled package must not depend on @maltor/contract."
    ),
  ],
};
const BAN_RAW_UI_SRC = ban(
  [],
  ["**/packages/ui/src/**"],
  "Import @maltor/ui via its public package exports."
);
const BAN_NODE_BUILTINS = ban(
  [],
  ["node:*"],
  "Node.js built-in modules are forbidden in this package."
);
const BAN_REACT_DOM = ban(
  ["react", "react-dom"],
  ["react/*", "react-dom/*"],
  "@maltor/contract must stay runtime-agnostic (zero React/DOM)."
);
const BAN_UI_BOUNDARY: Spec = {
  paths: [
    ...(BAN_CONTRACT_PACKAGE.paths ?? []),
    ...words("i18next react-i18next zustand msw").map((name) => ({
      name,
      message: "@maltor/ui must stay pure presentational.",
    })),
  ],
  patterns: [
    ...(BAN_CONTRACT_PACKAGE.patterns ?? []),
    pat(
      ["@maltor/*", "@maltor/*/*", "!@maltor/ui", "!@maltor/ui/*"],
      "@maltor/ui may only self-reference @maltor/ui/*."
    ),
    pat(
      words("i18next/* react-i18next/* zustand/* @tanstack/* msw/*"),
      "@maltor/ui must stay pure presentational (zero i18n, zustand, router/query, or msw)."
    ),
  ],
};
const BAN_UI_PRIMITIVES = ban(
  words("lucide-react cmdk sonner clsx tailwind-merge"),
  words("@radix-ui/* lucide-react/* @hugeicons/* @ai-sdk/*"),
  "packages/ui/src/components/ui/** must use Base UI, Tabler icons, and cn."
);
const BAN_WEB_FEATURE_PRIVATE = ban(
  [],
  ["@/features/*/*", "@/features/*/**"],
  "Import features via their public entry (@/features/<name>)."
);
const BAN_WEB_MOCKS = ban(
  ["msw"],
  words("msw/* @/mocks @/mocks/* @/mocks/** **/mocks/*"),
  "Mock modules are allowed only in apps/web/src/mocks/** or lazily in apps/web/src/main.tsx."
);

const restrict = (
  ...specs: readonly Spec[]
): ["error", { paths: RestrictedPath[]; patterns: RestrictedPattern[] }] => [
  "error",
  {
    paths: [
      ...(BAN_CROSS_APPS.paths ?? []),
      ...specs.flatMap((s) => s.paths ?? []),
    ],
    patterns: [
      ...(BAN_CROSS_APPS.patterns ?? []),
      ...specs.flatMap((s) => s.patterns ?? []),
    ],
  },
];

const restrictOverride = (files: string[], ...specs: readonly Spec[]) => ({
  files,
  rules: { "no-restricted-imports": restrict(...specs) },
});

const reactOverride = (files: string[], rules: DummyRuleMap) => ({
  files,
  plugins: [...REACT_PLUGINS],
  jsPlugins: REACT_JS_PLUGINS,
  rules: { ...REACT_RULES, ...rules },
});

export default defineConfig({
  extends: [core, vitest, playwright],
  ignorePatterns: [
    ...(core.ignorePatterns ?? []),
    ...words(
      ".agents/** .claude/** target/** crates/** **/dist/** apps/desktop/out/** apps/desktop/packaged/** packages/contract/src/generated/**"
    ),
  ],
  options: { typeAware: true, typeCheck: true },
  settings: {
    tailwindcss: { entryPoint: TAILWIND_ENTRY_POINTS },
    outtrue: {
      primitives: "@maltor/ui/components/ui",
      alias: { "@/": "src/" },
      theme: ["src/styles/globals.css", "src/index.css"],
    },
  },
  rules: {
    "typescript/no-floating-promises": "error",
    "typescript/no-explicit-any": "error",
    "typescript/ban-ts-comment": "error",
    "no-restricted-imports": restrict(BAN_UI_PACKAGE),
  },
  overrides: [
    restrictOverride(
      ["packages/contract/src/**"],
      BAN_UI_PACKAGE,
      BAN_NODE_BUILTINS,
      BAN_REACT_DOM
    ),
    restrictOverride(["packages/ui/**"], BAN_UI_BOUNDARY, BAN_NODE_BUILTINS),
    reactOverride(["packages/ui/**/*.{ts,tsx,js,jsx}"], {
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
          layers: words(
            "src/components/ui src/components src/blocks src/layouts"
          ),
        },
      ],
    }),
    {
      files: ["packages/ui/src/components/ui/*.tsx"],
      plugins: ["react", "jsx-a11y", "unicorn", "promise"],
      jsPlugins: REACT_JS_PLUGINS,
      rules: off(`
        eslint/eqeqeq eslint/func-style eslint/no-empty-function
        eslint/no-use-before-define eslint/prefer-destructuring
        eslint/require-unicode-regexp import/consistent-type-specifier-style
        jsx-a11y/label-has-associated-control jsx-a11y/no-noninteractive-tabindex
        jsx-a11y/prefer-tag-over-role outtrue/no-important outtrue/prefer-shorthand
        promise/prefer-await-to-then react/jsx-no-constructed-context-values
        react/no-array-index-key react/no-object-type-as-default-prop react/todo
        tailwindcss/no-conflicting-classes typescript/array-type
        typescript/consistent-return typescript/no-confusing-void-expression
        typescript/no-import-type-side-effects typescript/no-unsafe-type-assertion
        typescript/prefer-nullish-coalescing typescript/promise-function-async
        typescript/strict-boolean-expressions unicorn/prefer-export-from
      `),
    },
    restrictOverride(
      ["packages/ui/src/components/ui/**"],
      BAN_UI_BOUNDARY,
      BAN_NODE_BUILTINS,
      BAN_UI_PRIMITIVES
    ),
    restrictOverride(["packages/ui/*.config.ts"], BAN_UI_BOUNDARY),
    {
      files: words(
        "packages/contract/src/index.ts packages/ui/src/theme/index.ts apps/web/src/features/*/index.ts"
      ),
      rules: { "oxc/no-barrel-file": "off" },
    },
    restrictOverride(["apps/desktop/**"], BAN_UI_PACKAGE),
    restrictOverride(["apps/web/**"], BAN_RAW_UI_SRC, BAN_NODE_BUILTINS),
    reactOverride(["apps/web/**/*.{ts,tsx,js,jsx}"], {
      "outtrue/semantic-tokens-only": "error",
      "outtrue/no-theme-overrides": "error",
      "outtrue/no-cross-surface-imports": [
        "error",
        { surfaces: ["src/features"] },
      ],
      "outtrue/dev-only-imports": [
        "error",
        { allowIn: ["src/mocks"], packages: ["msw"] },
      ],
      "outtrue/one-way-imports": [
        "error",
        { layers: ["src/features", "src/pages"] },
      ],
      "no-restricted-imports": restrict(
        BAN_RAW_UI_SRC,
        BAN_NODE_BUILTINS,
        BAN_WEB_FEATURE_PRIVATE,
        BAN_WEB_MOCKS
      ),
    }),
    restrictOverride(
      ["apps/web/src/mocks/**", "apps/web/src/main.tsx"],
      BAN_RAW_UI_SRC,
      BAN_NODE_BUILTINS,
      BAN_WEB_FEATURE_PRIVATE
    ),
    {
      files: ["apps/web/src/i18n/resources/*.ts"],
      rules: { "unicorn/filename-case": "off" },
    },
    restrictOverride(["apps/web/*.config.ts"], BAN_RAW_UI_SRC),
    restrictOverride(
      ["apps/design-system/**"],
      BAN_UI_BOUNDARY,
      BAN_RAW_UI_SRC,
      BAN_WEB_MOCKS,
      BAN_NODE_BUILTINS
    ),
    reactOverride(["apps/design-system/**/*.{ts,tsx,js,jsx}"], {
      "outtrue/semantic-tokens-only": "error",
      "outtrue/no-theme-overrides": "error",
    }),
    restrictOverride(
      ["apps/design-system/*.config.ts"],
      BAN_UI_BOUNDARY,
      BAN_RAW_UI_SRC,
      BAN_WEB_MOCKS
    ),
    {
      files: ["**/*.{test,spec}.{ts,tsx,js,jsx,mts,cts,mjs,cjs}"],
      rules: { "vitest/prefer-describe-function-title": "off" },
    },
    {
      files: ["e2e/**"],
      plugins: ["vitest"],
      rules: {
        "no-empty-pattern": [
          "error",
          { allowObjectPatternsAsParameters: true },
        ],
        ...off(`
          vitest/consistent-test-filename vitest/consistent-test-it
          vitest/expect-expect vitest/max-expects vitest/no-conditional-expect
          vitest/no-standalone-expect vitest/require-top-level-describe
          vitest/valid-expect
        `),
      },
    },
  ],
});
