import fs from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");
const PRIMITIVES_DIR = path.join(REPO_ROOT, "packages/ui/src/components/ui");
const REGISTRY_FILE = path.join(
  REPO_ROOT,
  "apps/design-system/src/catalog/registry.ts"
);
const EXTENSION_TAG_PATTERN =
  /\/\/\s*@maltor-extension\s+(?<id>[a-z0-9-]+)\s*:/gu;

interface ParsedCatalogRecord {
  readonly slug: string;
  readonly coveredPrimitives: readonly string[];
  readonly maltorExtensionIds: readonly string[];
}

/** Strips line and block comments while preserving string literal contents. */
const stripComments = (source: string): string => {
  let result = "";
  let index = 0;
  let quote: string | null = null;

  while (index < source.length) {
    const ch = source[index] ?? "";
    const next = source[index + 1] ?? "";

    if (quote !== null) {
      result += ch;
      if (ch === "\\" && index + 1 < source.length) {
        result += next;
        index += 2;
        continue;
      }
      if (ch === quote) {
        quote = null;
      }
      index += 1;
      continue;
    }

    if (ch === '"' || ch === "'" || ch === "`") {
      quote = ch;
      result += ch;
      index += 1;
      continue;
    }

    if (ch === "/" && next === "/") {
      const newline = source.indexOf("\n", index + 2);
      index = newline === -1 ? source.length : newline;
      continue;
    }

    if (ch === "/" && next === "*") {
      const end = source.indexOf("*/", index + 2);
      index = end === -1 ? source.length : end + 2;
      continue;
    }

    result += ch;
    index += 1;
  }

  return result;
};

/** Splits top-level `{ ... }` object blocks inside an array literal string. */
const extractTopLevelObjects = (arrayBody: string): string[] => {
  const objects: string[] = [];
  let depth = 0;
  let start = -1;
  let quote: string | null = null;

  for (let index = 0; index < arrayBody.length; index += 1) {
    const ch = arrayBody[index] ?? "";

    if (quote !== null) {
      if (ch === "\\") {
        index += 1;
        continue;
      }
      if (ch === quote) {
        quote = null;
      }
      continue;
    }

    if (ch === '"' || ch === "'" || ch === "`") {
      quote = ch;
      continue;
    }

    if (ch === "{") {
      if (depth === 0) {
        start = index;
      }
      depth += 1;
    } else if (ch === "}") {
      depth -= 1;
      if (depth === 0 && start !== -1) {
        objects.push(arrayBody.slice(start, index + 1));
        start = -1;
      }
    }
  }

  return objects;
};

const extractQuotedStrings = (segment: string): string[] =>
  [...segment.matchAll(/["'](?<value>[^"']+)["']/gu)]
    .map((match) => match.groups?.value)
    .filter((value): value is string => value !== undefined);

const findMatchingBracket = (source: string, openIndex: number): number => {
  let depth = 0;
  let quote: string | null = null;
  for (let index = openIndex; index < source.length; index += 1) {
    const ch = source[index] ?? "";
    if (quote !== null) {
      if (ch === "\\") {
        index += 1;
      } else if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      quote = ch;
    } else if (ch === "[") {
      depth += 1;
    } else if (ch === "]") {
      depth -= 1;
      if (depth === 0) {
        return index;
      }
    }
  }
  return -1;
};

const extractMaltorExtensionIds = (block: string): string[] => {
  const extStart = block.indexOf("maltorExtensions");
  if (extStart === -1) {
    return [];
  }
  const extOpen = block.indexOf("[", extStart);
  const extClose = extOpen === -1 ? -1 : findMatchingBracket(block, extOpen);
  if (extOpen === -1 || extClose === -1) {
    return [];
  }
  const extBody = block.slice(extOpen + 1, extClose);
  return [...extBody.matchAll(/\bid\s*:\s*["'](?<id>[^"']+)["']/gu)]
    .map((match) => match.groups?.id)
    .filter((id): id is string => id !== undefined);
};

const parseCatalogBlock = (block: string): ParsedCatalogRecord | null => {
  const slug = /\bslug\s*:\s*["'](?<slug>[^"']+)["']/u.exec(block)?.groups
    ?.slug;
  if (slug === undefined) {
    return null;
  }
  const coveredBody = /\bcoveredPrimitives\s*:\s*\[(?<body>[^\]]*)\]/u.exec(
    block
  )?.groups?.body;
  const coveredPrimitives =
    coveredBody === undefined ? [] : extractQuotedStrings(coveredBody);
  const maltorExtensionIds = extractMaltorExtensionIds(block);
  return { slug, coveredPrimitives, maltorExtensionIds };
};

/**
 * Parses `CATALOG_ENTRIES` from `apps/design-system/src/catalog/registry.ts` via file read
 * so this root conformance test avoids cross-app TS imports prohibited by ADR 001.
 */
const parseCatalogRegistry = (): ParsedCatalogRecord[] => {
  const cleaned = stripComments(fs.readFileSync(REGISTRY_FILE, "utf-8"));
  const marker = cleaned.indexOf("CATALOG_ENTRIES");
  if (marker === -1) {
    throw new Error("Unable to locate CATALOG_ENTRIES in registry.ts");
  }
  const openBracket = cleaned.indexOf("[", cleaned.indexOf("=", marker));
  if (openBracket === -1) {
    throw new Error("Unable to locate CATALOG_ENTRIES array start");
  }
  const closeBracket = findMatchingBracket(cleaned, openBracket);
  if (closeBracket === -1) {
    throw new Error("Unable to locate CATALOG_ENTRIES array end");
  }

  return extractTopLevelObjects(cleaned.slice(openBracket + 1, closeBracket))
    .map(parseCatalogBlock)
    .filter((record): record is ParsedCatalogRecord => record !== null);
};

/**
 * Cross-workspace anti-drift gate guaranteeing:
 * 1. Every `packages/ui/src/components/ui/*.tsx` primitive is documented in `apps/design-system`.
 * 2. Every `// @maltor-extension <id>:` tag in a primitive matches a documented `maltorExtensions` entry 1:1.
 */
describe("UI primitives and design-system catalog parity", () => {
  it("covers 100% of packages/ui/src/components/ui/*.tsx files in CATALOG_ENTRIES", () => {
    const diskPrimitives = fs
      .readdirSync(PRIMITIVES_DIR)
      .filter((name) => name.endsWith(".tsx"))
      .map((name) => name.slice(0, -4))
      .toSorted();

    const catalogRecords = parseCatalogRegistry();
    expect(catalogRecords.length).toBeGreaterThan(20);

    const catalogPrimitives = catalogRecords
      .flatMap((entry) => entry.coveredPrimitives)
      .toSorted();

    expect(catalogPrimitives).toStrictEqual(diskPrimitives);
  });

  it("matches every @maltor-extension tag in packages/ui primitives 1:1 with catalog metadata", () => {
    const diskExtensions: string[] = [];

    for (const fileName of fs.readdirSync(PRIMITIVES_DIR).toSorted()) {
      if (!fileName.endsWith(".tsx")) {
        continue;
      }
      const primitiveName = fileName.slice(0, -4);
      const source = fs.readFileSync(
        path.join(PRIMITIVES_DIR, fileName),
        "utf-8"
      );
      for (const match of source.matchAll(EXTENSION_TAG_PATTERN)) {
        const extensionId = match.groups?.id;
        if (extensionId !== undefined) {
          diskExtensions.push(`${primitiveName}:${extensionId}`);
        }
      }
    }

    const catalogExtensions: string[] = [];
    for (const entry of parseCatalogRegistry()) {
      const primaryPrimitive = entry.coveredPrimitives[0] ?? entry.slug;
      for (const extId of entry.maltorExtensionIds) {
        catalogExtensions.push(`${primaryPrimitive}:${extId}`);
      }
    }

    expect(catalogExtensions.toSorted()).toStrictEqual(
      diskExtensions.toSorted()
    );
  });
});
