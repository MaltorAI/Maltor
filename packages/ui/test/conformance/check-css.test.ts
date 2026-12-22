import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import {
  checkCssContent,
  checkCssDirectory,
} from "../../scripts/check-css.mjs";
import { buttonVariants } from "../../src/components/ui/button";
import { toggleVariants } from "../../src/components/ui/toggle";
import { OFFICIAL_SANS_PRESETS } from "../../src/fonts/presets";
import {
  DEFAULT_LIGHT_TOKENS,
  DEFAULT_DARK_TOKENS,
} from "../../src/theme/contrast";
import { ALLOWED_THEME_TOKEN_KEYS } from "../../src/theme/types";

const uiRoot = path.resolve(import.meta.dirname, "../..");
const realGlobalsCssPath = path.join(uiRoot, "src", "styles", "globals.css");
const removedCodeThemesCssPath = path.join(
  uiRoot,
  "src",
  "styles",
  "code-themes.css"
);

const tempDirs: string[] = [];

const hasAll = (classes: readonly string[], expected: readonly string[]) =>
  expected.every((token) => classes.includes(token));

const hasNone = (classes: readonly string[], forbidden: readonly string[]) =>
  forbidden.every((token) => !classes.includes(token));

const resolveAliases = (declarations: Record<string, string>) => {
  const resolving = new Set<string>();
  const resolve = (key: string): string => {
    const value = declarations[key];
    if (value === undefined || resolving.has(key)) {
      return value ?? "";
    }
    const alias = /^var\(--(?<key>[a-z-]+)\)$/u.exec(value.trim())?.groups?.key;
    if (alias === undefined) {
      return value.trim();
    }
    resolving.add(key);
    const resolved = resolve(alias);
    resolving.delete(key);
    return resolved;
  };
  return Object.fromEntries(
    Object.keys(declarations).map((key) => [key, resolve(key)])
  );
};

const createTempDir = (): string => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "maltor-check-css-"));
  tempDirs.push(dir);
  return dir;
};

describe("theme token contrast defaults", () => {
  it.each([
    [":root", DEFAULT_LIGHT_TOKENS, "oklch(0.577 0.245 27.325)", "light"],
    [".dark", DEFAULT_DARK_TOKENS, "oklch(0.704 0.191 22.216)", "dark"],
  ] as const)(
    "mirrors every whitelisted theme token from globals.css %s",
    (selector, tokens, expectedDestructive, expectedColorScheme) => {
      const block =
        fs
          .readFileSync(realGlobalsCssPath, "utf-8")
          .split(`${selector} {`)[1]
          ?.split("}")[0] ?? "";
      const declarations: Record<string, string> = {};
      for (const match of block.matchAll(
        /--(?<key>[a-z-]+):\s*(?<value>[^;]+);/gu
      )) {
        if (
          match.groups?.key !== undefined &&
          match.groups.value !== undefined
        ) {
          declarations[match.groups.key] = match.groups.value;
        }
      }
      expect(Object.keys(tokens).toSorted()).toStrictEqual(
        [...ALLOWED_THEME_TOKEN_KEYS].toSorted()
      );
      const resolved = resolveAliases(declarations);
      expect(tokens).toStrictEqual(
        Object.fromEntries(
          ALLOWED_THEME_TOKEN_KEYS.map((key) => [key, resolved[key]])
        )
      );
      expect(declarations.destructive).toBe(expectedDestructive);
      expect(block).toMatch(
        new RegExp(String.raw`color-scheme:\s*${expectedColorScheme};`, "u")
      );
    }
  );

  it("removes custom code-themes.css and keeps globals.css free of custom code/diff/terminal/shiki palette tokens", () => {
    const globalsCss = fs.readFileSync(realGlobalsCssPath, "utf-8");
    const forbiddenMatches = [
      ...globalsCss.matchAll(
        /code-themes\.css|--(?:color-)?(?:code|diff|terminal)-[a-z0-9-]+|--shiki-[a-z0-9-]+/gu
      ),
    ].map((match) => match[0]);

    expect({
      codeThemesCssExists: fs.existsSync(removedCodeThemesCssPath),
      forbiddenMatches,
    }).toStrictEqual({
      codeThemesCssExists: false,
      forbiddenMatches: [],
    });
  });
});

describe("checkCssContent (pure oklch CSS gate)", () => {
  it.each([
    [
      "oklch token declaration",
      ":root {\n  --primary: oklch(0.205 0 0);\n  --border: oklch(1 0 0 / 10%);\n}\n",
    ],
    [
      "CSS custom property reference",
      ".card {\n  background: var(--card);\n  color: var(--card-foreground);\n}\n",
    ],
    [
      "transparent and currentColor keywords",
      ".badge {\n  background: transparent;\n  border-color: currentColor;\n}\n",
    ],
    [
      "ID selectors including hex-like IDs",
      "#root, #abc, #112233 {\n  color: var(--foreground);\n}\n",
    ],
    [
      "SVG fragment URL references",
      ".clip {\n  clip-path: url(#clip);\n  mask: url(#abc123);\n}\n",
    ],
    [
      "forbidden tokens inside single-line and multi-line comments",
      "/* #fff rgb(0 0 0) hsl(210 100% 50%) */\n/*\n * rgba(0, 0, 0, 0.5)\n * lab(50% 40 59.5) lch(52.2% 72.2 50) hwb(194 0% 0%)\n */\n.box {\n  color: oklch(0.985 0 0);\n}\n",
    ],
    [
      "single-line css-oklch-ignore escape hatch",
      ".legacy {\n  color: #fff; /* css-oklch-ignore */\n  /* css-oklch-ignore */ background: rgba(0, 0, 0, 0.5);\n}\n",
    ],
  ])("passes for %s", (_label, cssText) => {
    expect(checkCssContent("fixture.css", cssText)).toStrictEqual([]);
  });

  it.each([
    ["3-digit hex", ".a {\n  color: #fff;\n}\n", 2, "#fff"],
    ["6-digit hex", ".a {\n  background: #0a0a0a;\n}\n", 2, "#0a0a0a"],
    ["8-digit hex", ".a {\n  border-color: #11223344;\n}\n", 2, "#11223344"],
    ["rgb()", ".a {\n  color: rgb(0 0 0);\n}\n", 2, "rgb(0 0 0)"],
    [
      "rgba()",
      ".a {\n  background: rgba(0, 0, 0, 0.5);\n}\n",
      2,
      "rgba(0, 0, 0, 0.5)",
    ],
    ["hsl()", ".a {\n  color: hsl(210 100% 50%);\n}\n", 2, "hsl(210 100% 50%)"],
    [
      "hsla()",
      ".a {\n  color: hsla(210, 100%, 50%, 0.5);\n}\n",
      2,
      "hsla(210, 100%, 50%, 0.5)",
    ],
    ["hwb()", ".a {\n  color: hwb(194 0% 0%);\n}\n", 2, "hwb(194 0% 0%)"],
    ["lab()", ".a {\n  color: lab(50% 40 59.5);\n}\n", 2, "lab(50% 40 59.5)"],
    [
      "lch()",
      ".a {\n  color: lch(52.2% 72.2 50);\n}\n",
      2,
      "lch(52.2% 72.2 50)",
    ],
  ])(
    "rejects %s in CSS property values with file, line, and offending token",
    (_label, cssText, expectedLine, expectedToken) => {
      const violations = checkCssContent("src/theme.css", cssText);

      expect(violations).toStrictEqual([
        {
          file: "src/theme.css",
          line: expectedLine,
          token: expectedToken,
        },
      ]);
    }
  );

  it("applies css-oklch-ignore only to the annotated line", () => {
    const cssText = [
      ".panel {",
      "  color: #fff; /* css-oklch-ignore */",
      "  background: #0a0a0a;",
      "}",
    ].join("\n");

    expect(checkCssContent("src/panel.css", cssText)).toStrictEqual([
      {
        file: "src/panel.css",
        line: 3,
        token: "#0a0a0a",
      },
    ]);
  });

  it("passes on the real packages/ui/src/styles/globals.css without any ignore directives", () => {
    const realCss = fs.readFileSync(realGlobalsCssPath, "utf-8");

    expect(realCss).not.toContain("css-oklch-ignore");
    expect(checkCssContent(realGlobalsCssPath, realCss)).toStrictEqual([]);
  });

  it("wires Streamdown Tailwind v4 @source scanning, keeps KaTeX CSS lazy, fixes prose overflow/table radius, and keeps markdown entry lazy", () => {
    const globalsCss = fs.readFileSync(realGlobalsCssPath, "utf-8");
    const proseCssPath = path.join(uiRoot, "src", "styles", "prose.css");
    const proseCss = fs.readFileSync(proseCssPath, "utf-8");
    const markdownEntry = fs.readFileSync(
      path.join(uiRoot, "src", "blocks", "markdown", "markdown.tsx"),
      "utf-8"
    );
    const streamdownView = fs.readFileSync(
      path.join(uiRoot, "src", "blocks", "markdown", "streamdown-view.tsx"),
      "utf-8"
    );

    expect({
      globalsScansStreamdown: globalsCss.includes(
        '@source "../../node_modules/streamdown/dist/*.js";'
      ),
      globalsAvoidsStaticKatexCss: !globalsCss.includes("katex"),
      prosePureOklch: checkCssContent(proseCssPath, proseCss),
      proseHasNoIgnoreDirective: !proseCss.includes("css-oklch-ignore"),
      proseUsesSeparateBorders:
        proseCss.includes("border-collapse: separate;") &&
        !proseCss.includes("border-collapse: collapse;"),
      proseWrapsLongUrls: proseCss.includes("overflow-wrap: anywhere;"),
      proseHarmonizesStreamdownTables: proseCss.includes(
        '[data-streamdown="table-wrapper"]'
      ),
      markdownEntryIsLazyAndPure:
        markdownEntry.includes('import("./streamdown-view")') &&
        !/from\s+["'](?:streamdown|@streamdown\/|mermaid|katex|shiki|zustand|i18next)/u.test(
          markdownEntry
        ) &&
        !markdownEntry.includes("themeStore") &&
        !markdownEntry.includes("aria-live"),
      streamdownViewAvoidsStoresAndAriaLive:
        !streamdownView.includes("themeStore") &&
        !streamdownView.includes("aria-live") &&
        streamdownView.includes('import("@streamdown/mermaid")') &&
        streamdownView.includes('import("katex/dist/katex.min.css")'),
    }).toStrictEqual({
      globalsScansStreamdown: true,
      globalsAvoidsStaticKatexCss: true,
      prosePureOklch: [],
      proseHasNoIgnoreDirective: true,
      proseUsesSeparateBorders: true,
      proseWrapsLongUrls: true,
      proseHarmonizesStreamdownTables: true,
      markdownEntryIsLazyAndPure: true,
      streamdownViewAvoidsStoresAndAriaLive: true,
    });
  });

  it("defines a single unified @utility focus-ring with inset variant and applies it only to borderless focusables", () => {
    const realCss = fs.readFileSync(realGlobalsCssPath, "utf-8");
    const utilityNames = [
      ...realCss.matchAll(/@utility\s+(?<name>[a-z0-9-]+)/gu),
    ].map((match) => match.groups?.name);

    const focusRingBlock =
      /@utility\s+focus-ring\s*\{(?<body>[\s\S]*?)\n\}/u.exec(realCss)?.groups
        ?.body ?? "";

    const toggleDefaultClasses = toggleVariants({ variant: "default" }).split(
      /\s+/u
    );
    const toggleOutlineClasses = toggleVariants({ variant: "outline" }).split(
      /\s+/u
    );
    const buttonSidebarClasses = buttonVariants({ variant: "sidebar" }).split(
      /\s+/u
    );
    const buttonDefaultClasses = buttonVariants({ variant: "default" }).split(
      /\s+/u
    );
    const buttonOutlineClasses = buttonVariants({ variant: "outline" }).split(
      /\s+/u
    );

    const requiredFocusRingTokens = [
      "&:focus-visible",
      '&[data-focus-ring="inset"]:focus-visible',
      "outline-solid",
      "outline-ring",
      "outline-offset-0",
      "-outline-offset-1",
      "ring-ring/50",
      "ring-4",
      "ring-inset",
    ];

    expect({
      buttonDefaultUsesUpstreamBorderRing:
        hasNone(buttonDefaultClasses, ["focus-ring"]) &&
        hasAll(buttonDefaultClasses, ["focus-visible:border-ring"]),
      buttonOutlineUsesUpstreamBorderRing:
        hasNone(buttonOutlineClasses, ["focus-ring"]) &&
        hasAll(buttonOutlineClasses, ["focus-visible:border-ring"]),
      buttonSidebarUsesFocusRingWithoutRestingBorder: hasAll(
        buttonSidebarClasses,
        ["focus-ring", "focus-visible:ring-4", "border-0"]
      ),
      focusRingComposesTailwindRingVariables:
        requiredFocusRingTokens.every((token) =>
          focusRingBlock.includes(token)
        ) && !focusRingBlock.includes("box-shadow:"),
      toggleDefaultUsesFocusRingWithoutRestingBorder:
        hasAll(toggleDefaultClasses, ["focus-ring", "focus-visible:ring-4"]) &&
        hasNone(toggleDefaultClasses, ["border", "border-input"]),
      toggleOutlineUsesUpstreamBorderRing:
        hasNone(toggleOutlineClasses, ["focus-ring"]) &&
        hasAll(toggleOutlineClasses, ["border", "focus-visible:border-ring"]),
      utilityNames,
    }).toStrictEqual({
      buttonDefaultUsesUpstreamBorderRing: true,
      buttonOutlineUsesUpstreamBorderRing: true,
      buttonSidebarUsesFocusRingWithoutRestingBorder: true,
      focusRingComposesTailwindRingVariables: true,
      toggleDefaultUsesFocusRingWithoutRestingBorder: true,
      toggleOutlineUsesUpstreamBorderRing: true,
      utilityNames: ["focus-ring"],
    });
  });

  it.each(
    OFFICIAL_SANS_PRESETS.filter((preset) => preset.id !== "system").map(
      (preset) => preset.id
    )
  )("provides an italic font face source for sans preset %s", (presetId) => {
    const fontsDir = path.join(uiRoot, "src", "fonts");
    const checks: Record<string, boolean> = {
      inter: fs
        .readFileSync(realGlobalsCssPath, "utf-8")
        .includes('@import "@fontsource-variable/inter/opsz-italic.css";'),
      geist: fs
        .readFileSync(path.join(fontsDir, "loader.ts"), "utf-8")
        .includes('import("@fontsource-variable/geist/wght-italic.css")'),
      "ibm-plex-sans": (() => {
        const ibmCss = fs.readFileSync(
          path.join(fontsDir, "ibm-plex-sans-latin.css"),
          "utf-8"
        );
        return (
          ibmCss.includes("ibm-plex-sans-latin-wght-italic.woff2") &&
          ibmCss.includes("ibm-plex-sans-latin-ext-wght-italic.woff2") &&
          /font-style:\s*italic;/u.test(ibmCss) &&
          !/cyrillic|greek|vietnamese/iu.test(ibmCss)
        );
      })(),
    };

    expect(checks[presetId]).toBeTruthy();
  });
});

describe("checkCssDirectory (recursive CSS scan)", () => {
  afterEach(() => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir !== undefined) {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
  });

  it("recursively checks .css files and reports violations with file paths and lines", () => {
    const dir = createTempDir();
    const nestedDir = path.join(dir, "nested");
    fs.mkdirSync(nestedDir, { recursive: true });
    fs.writeFileSync(
      path.join(dir, "good.css"),
      ":root { --bg: oklch(1 0 0); }\n"
    );
    const badPath = path.join(nestedDir, "bad.css");
    fs.writeFileSync(badPath, ".bad {\n  color: rgb(255 0 0);\n}\n");
    fs.writeFileSync(path.join(dir, "ignored.ts"), 'export const c = "#fff";');

    expect(checkCssDirectory(dir)).toStrictEqual([
      {
        file: badPath,
        line: 2,
        token: "rgb(255 0 0)",
      },
    ]);
  });
});
