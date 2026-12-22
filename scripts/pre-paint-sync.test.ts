import fs from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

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
    "bootstraps themeStore and fontStore synchronously before render in $name",
    ({ entryPath, renderMarker }) => {
      const source = fs.readFileSync(entryPath, "utf-8");
      const themeImportIdx = source.indexOf('from "@maltor/ui/theme"');
      const themeInitIdx = source.indexOf("themeStore.getSnapshot()");
      const fontInitIdx = source.indexOf("fontStore.initialize()");
      const renderIdx = source.indexOf(renderMarker);

      expect({
        importsThemeStore: themeImportIdx !== -1,
        callsThemeBeforeRender: themeInitIdx !== -1 && themeInitIdx < renderIdx,
        callsFontBeforeRender: fontInitIdx !== -1 && fontInitIdx < renderIdx,
      }).toStrictEqual({
        importsThemeStore: true,
        callsThemeBeforeRender: true,
        callsFontBeforeRender: true,
      });
    }
  );
});
