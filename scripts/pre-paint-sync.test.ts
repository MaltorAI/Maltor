import fs from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { DESKTOP_WINDOW_BACKGROUND } from "../packages/contract/src/desktop-bridge";
import { BUILTIN_THEME_PACKS } from "../packages/ui/src/theme/catalog";
import { oklchToHex } from "../packages/ui/src/theme/color-math";
import {
  DEFAULT_DARK_TOKENS,
  DEFAULT_LIGHT_TOKENS,
  evaluateThemePackContrast,
  parseGlobalsCssTokens,
} from "../packages/ui/src/theme/contrast";
import { createThemeStore } from "../packages/ui/src/theme/store";
import type {
  RootElementLike,
  StorageLike,
} from "../packages/ui/src/theme/types";

const repoRoot = path.resolve(import.meta.dirname, "..");

const APP_TARGETS = [
  {
    name: "@maltor/web",
    htmlPath: path.join(repoRoot, "apps", "web", "index.html"),
    entryPath: path.join(repoRoot, "apps", "web", "src", "main.tsx"),
    renderMarker: "boot()",
  },
  {
    name: "@maltor/design-system",
    htmlPath: path.join(repoRoot, "apps", "design-system", "index.html"),
    entryPath: path.join(repoRoot, "apps", "design-system", "src", "main.tsx"),
    renderMarker: "createRoot(",
  },
] as const;

const createFakeDomEnvironment = (initialStorage: Record<string, string>) => {
  const storageMap = new Map(Object.entries(initialStorage));
  const storage: StorageLike = {
    getItem: (key) => storageMap.get(key) ?? null,
    setItem: (key, value) => {
      storageMap.set(key, value);
    },
  };
  const classes = new Set<string>();
  const styles = new Map<string, string>();
  const dataset: Record<string, string | undefined> = {};
  const rootElement: RootElementLike = {
    classList: {
      toggle: (className, force) => {
        const shouldAdd = force ?? !classes.has(className);
        if (shouldAdd) {
          classes.add(className);
        } else {
          classes.delete(className);
        }
        return shouldAdd;
      },
    },
    style: {
      setProperty: (name, value) => {
        styles.set(name, value);
      },
      removeProperty: (name) => {
        const previous = styles.get(name) ?? "";
        styles.delete(name);
        return previous;
      },
    },
    dataset,
  };
  return { storage, classes, styles, dataset, rootElement };
};

const findInlineScriptTags = (html: string): string[] => {
  const matches: string[] = [];
  for (const match of html.matchAll(
    /<script(?<attrs>[^>]*)>(?<body>[\s\S]*?)<\/script>/giu
  )) {
    const attrs = match.groups?.attrs ?? "";
    const body = match.groups?.body ?? "";
    const hasSrc = /\bsrc\s*=/iu.test(attrs);
    if (!hasSrc || body.trim().length > 0) {
      matches.push(match[0]);
    }
  }
  return matches;
};

describe("CSP-safe synchronous theme and font bootstrap", () => {
  it.each(APP_TARGETS)(
    "keeps $name HTML free of inline scripts",
    ({ htmlPath }) => {
      const html = fs.readFileSync(htmlPath, "utf-8");

      expect(findInlineScriptTags(html)).toStrictEqual([]);
    }
  );

  it.each(APP_TARGETS)(
    "imports @maltor/ui/theme and initializes fontStore before render in $name",
    ({ entryPath, renderMarker }) => {
      const source = fs.readFileSync(entryPath, "utf-8");
      const themeImportIdx = source.indexOf('"@maltor/ui/theme"');
      const fontInitIdx = source.indexOf("fontStore.initialize()");
      const renderIdx = source.indexOf(renderMarker);

      expect({
        importsThemeBeforeRender:
          themeImportIdx !== -1 && themeImportIdx < renderIdx,
        callsFontBeforeRender: fontInitIdx !== -1 && fontInitIdx < renderIdx,
      }).toStrictEqual({
        importsThemeBeforeRender: true,
        callsFontBeforeRender: true,
      });
    }
  );

  it("applies persisted dark mode and code theme attributes synchronously during createThemeStore() before any getSnapshot() or initialize() call", () => {
    const env = createFakeDomEnvironment({
      "maltor.web.theme": "dark",
      "maltor.web.theme.code": "github",
    });

    createThemeStore({
      storage: env.storage,
      matchMedia: null,
      rootElement: env.rootElement,
    });

    expect(env.classes.has("dark")).toBeTruthy();
    expect(env.dataset.codeTheme).toBe("github");
  });

  it("follows system dark preference synchronously and clears dark class when switched to light", () => {
    const env = createFakeDomEnvironment({
      "maltor.web.theme": "system",
    });

    const store = createThemeStore({
      storage: env.storage,
      matchMedia: () => ({
        matches: true,
        addEventListener: () => {
          // No-op in synchronous bootstrap test.
        },
      }),
      rootElement: env.rootElement,
    });

    expect(env.classes.has("dark")).toBeTruthy();
    store.setTheme("light");
    expect(env.classes.has("dark")).toBeFalsy();
  });

  it("keeps contrast.ts baseline tokens 1:1 in sync with packages/ui/src/styles/globals.css", () => {
    const globalsCssPath = path.join(
      repoRoot,
      "packages",
      "ui",
      "src",
      "styles",
      "globals.css"
    );
    const cssText = fs.readFileSync(globalsCssPath, "utf-8");
    const parsed = parseGlobalsCssTokens(cssText);

    expect(parsed.light).toMatchObject(DEFAULT_LIGHT_TOKENS);
    expect(parsed.dark).toMatchObject(DEFAULT_DARK_TOKENS);
    expect({
      light: oklchToHex(parsed.light.background ?? ""),
      dark: oklchToHex(parsed.dark.background ?? ""),
    }).toStrictEqual(DESKTOP_WINDOW_BACKGROUND);
    for (const pack of BUILTIN_THEME_PACKS) {
      expect(evaluateThemePackContrast(pack, parsed)).toStrictEqual([]);
    }
  });
});
