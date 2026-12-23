import fs from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");
const PRIMITIVES_DIR = path.join(REPO_ROOT, "packages/ui/src/components/ui");
const REGISTRY_FILE = path.join(
  REPO_ROOT,
  "apps/design-system/src/catalog/registry.ts"
);
const STRICT_EXTENSION_LINE_PATTERN =
  /^\/\/\s*@maltor-extension\s+(?<id>[a-z0-9-]+)\s*:\s*(?<reason>\S.*)$/u;
const FORBIDDEN_PRIMITIVE_IMPORT_PATTERN =
  /(?:(?:from|import)\s+["']|import\s*\(\s*["']|require\s*\(\s*["'])(?<specifier>@radix-ui\/[^"']+|lucide-react(?:\/[^"']+)?|@ai-sdk\/[^"']+)["']/gu;

interface LineComment {
  readonly lineNumber: number;
  readonly text: string;
}

interface ParsedCatalogRecord {
  readonly slug: string;
  readonly coveredPrimitives: readonly string[];
  readonly maltorExtensionIds: readonly string[];
}

const countNewlines = (text: string, start: number, end: number): number => {
  let count = 0;
  for (let cursor = start; cursor < end; cursor += 1) {
    if (text[cursor] === "\n") {
      count += 1;
    }
  }
  return count;
};

const skipQuotedLiteral = (
  source: string,
  start: number,
  quote: string
): { readonly nextIndex: number; readonly newlines: number } => {
  let index = start + 1;
  let newlines = 0;

  while (index < source.length) {
    const ch = source[index] ?? "";
    if (ch === "\\" && index + 1 < source.length) {
      if (source[index + 1] === "\n") {
        newlines += 1;
      }
      index += 2;
      continue;
    }
    if (ch === "\n") {
      newlines += 1;
      // Guard against stray apostrophes in JSX text; JS single/double strings cannot span raw newlines.
      if (quote !== "`") {
        return { nextIndex: index + 1, newlines };
      }
    } else if (ch === quote) {
      return { nextIndex: index + 1, newlines };
    }
    index += 1;
  }

  return { nextIndex: source.length, newlines };
};

/**
 * Extracts only actual `//` line comments outside string literals and `/* ... *\/` block comments
 * so `@maltor-extension` tokens inside strings or block comments are never mistaken for tags.
 */
const extractLineComments = (source: string): LineComment[] => {
  const comments: LineComment[] = [];
  let index = 0;
  let lineNumber = 1;

  while (index < source.length) {
    const ch = source[index] ?? "";
    const next = source[index + 1] ?? "";

    if (ch === "\n") {
      lineNumber += 1;
      index += 1;
    } else if (ch === '"' || ch === "'" || ch === "`") {
      const skipped = skipQuotedLiteral(source, index, ch);
      lineNumber += skipped.newlines;
      index = skipped.nextIndex;
    } else if (ch === "/" && next === "/") {
      const newline = source.indexOf("\n", index + 2);
      const end = newline === -1 ? source.length : newline;
      const rawText = source.slice(index, end).replace(/\r$/u, "");
      comments.push({ lineNumber, text: rawText });
      index = end;
    } else if (ch === "/" && next === "*") {
      const end = source.indexOf("*/", index + 2);
      const stop = end === -1 ? source.length : end + 2;
      lineNumber += countNewlines(source, index + 2, stop);
      index = stop;
    } else {
      index += 1;
    }
  }

  return comments;
};

const findForbiddenPrimitiveImports = (source: string): string[] => {
  const stripped = stripComments(source);
  const specifiers: string[] = [];
  for (const match of stripped.matchAll(FORBIDDEN_PRIMITIVE_IMPORT_PATTERN)) {
    const specifier = match.groups?.specifier;
    if (specifier !== undefined) {
      specifiers.push(specifier);
    }
  }
  return specifiers;
};

const validateCatalogSubsets = (
  catalogRecords: readonly ParsedCatalogRecord[],
  diskPrimitives: ReadonlySet<string>,
  diskExtensions: ReadonlySet<string>
): {
  readonly missingPrimitives: string[];
  readonly missingExtensions: string[];
} => {
  const missingPrimitives: string[] = [];
  const missingExtensions: string[] = [];

  for (const entry of catalogRecords) {
    for (const primitive of entry.coveredPrimitives) {
      if (!diskPrimitives.has(primitive)) {
        missingPrimitives.push(`${entry.slug}:${primitive}`);
      }
    }
    const candidatePrimitives =
      entry.coveredPrimitives.length > 0
        ? entry.coveredPrimitives
        : [entry.slug];
    for (const extId of entry.maltorExtensionIds) {
      const hasMatch = candidatePrimitives.some((primitive) =>
        diskExtensions.has(`${primitive}:${extId}`)
      );
      if (!hasMatch) {
        missingExtensions.push(
          `${entry.slug}:[${candidatePrimitives.join(",")}]:${extId}`
        );
      }
    }
  }

  return { missingPrimitives, missingExtensions };
};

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

const listPrimitiveFiles = (): string[] =>
  fs
    .readdirSync(PRIMITIVES_DIR)
    .filter((name) => name.endsWith(".tsx"))
    .toSorted();

/**
 * Cross-workspace UI primitive hygiene and lightweight showcase subset gate:
 * 1. Forbids `@radix-ui/*`, `lucide-react`, and `@ai-sdk/*` imports in `packages/ui/src/components/ui/*.tsx`.
 * 2. Validates every inline `// @maltor-extension <id>: <why>` comment syntax and per-file ID uniqueness.
 * 3. Guarantees any primitives/extensions showcased in `apps/design-system/src/catalog/registry.ts`
 *    exist on disk (subset integrity without requiring 100% showcase coverage for newly added primitives).
 */
describe("UI primitives hygiene and lightweight design-system subset integrity", () => {
  it("forbids @radix-ui/*, lucide-react, and @ai-sdk/* imports in packages/ui/src/components/ui/*.tsx", () => {
    const violations: string[] = [];

    for (const fileName of listPrimitiveFiles()) {
      const source = fs.readFileSync(
        path.join(PRIMITIVES_DIR, fileName),
        "utf-8"
      );
      for (const specifier of findForbiddenPrimitiveImports(source)) {
        violations.push(`${fileName}:${specifier}`);
      }
    }

    expect(violations).toStrictEqual([]);
  });

  it("enforces strict // @maltor-extension <id>: <reason> syntax with zero duplicate IDs per primitive file", () => {
    const malformedLines: string[] = [];
    const duplicateIds: string[] = [];

    for (const fileName of listPrimitiveFiles()) {
      const source = fs.readFileSync(
        path.join(PRIMITIVES_DIR, fileName),
        "utf-8"
      );
      const seenIds = new Set<string>();

      for (const comment of extractLineComments(source)) {
        if (!comment.text.includes("@maltor-extension")) {
          continue;
        }
        const match = STRICT_EXTENSION_LINE_PATTERN.exec(comment.text);
        const extensionId = match?.groups?.id;
        if (extensionId === undefined) {
          malformedLines.push(
            `${fileName}:${comment.lineNumber}:${comment.text.trim()}`
          );
          continue;
        }
        if (seenIds.has(extensionId)) {
          duplicateIds.push(`${fileName}:${extensionId}`);
        } else {
          seenIds.add(extensionId);
        }
      }
    }

    expect({ malformedLines, duplicateIds }).toStrictEqual({
      malformedLines: [],
      duplicateIds: [],
    });
  });

  it("verifies catalog coveredPrimitives and maltorExtensions are truthful subsets of disk primitives and tags", () => {
    const diskPrimitives = new Set(
      listPrimitiveFiles().map((name) => name.slice(0, -4))
    );
    const diskExtensions = new Set<string>();

    for (const fileName of listPrimitiveFiles()) {
      const primitiveName = fileName.slice(0, -4);
      const source = fs.readFileSync(
        path.join(PRIMITIVES_DIR, fileName),
        "utf-8"
      );
      for (const comment of extractLineComments(source)) {
        const match = STRICT_EXTENSION_LINE_PATTERN.exec(comment.text);
        const extensionId = match?.groups?.id;
        if (extensionId !== undefined) {
          diskExtensions.add(`${primitiveName}:${extensionId}`);
        }
      }
    }

    const catalogRecords = parseCatalogRegistry();
    expect(catalogRecords.length).toBeGreaterThan(0);

    expect(
      validateCatalogSubsets(catalogRecords, diskPrimitives, diskExtensions)
    ).toStrictEqual({
      missingPrimitives: [],
      missingExtensions: [],
    });
  });

  it("catches side-effect forbidden imports, ignores non-line-comment extension tokens, and checks all coveredPrimitives", () => {
    const syntheticSource = [
      'import "@radix-ui/react-dialog";',
      'import "lucide-react";',
      'const literal = "// @maltor-extension fake-in-string: ignored";',
      "/* // @maltor-extension fake-in-block: ignored */",
      "// @maltor-extension real-ext: actual line comment",
    ].join("\n");

    const lineCommentIds = extractLineComments(syntheticSource)
      .map(
        (comment) =>
          STRICT_EXTENSION_LINE_PATTERN.exec(comment.text)?.groups?.id
      )
      .filter((id): id is string => id !== undefined);

    const subsetResult = validateCatalogSubsets(
      [
        {
          slug: "components/input",
          coveredPrimitives: ["input", "field", "label"],
          maltorExtensionIds: ["field-ext", "missing-ext"],
        },
      ],
      new Set(["input", "field", "label"]),
      new Set(["field:field-ext"])
    );

    expect({
      forbiddenImports: findForbiddenPrimitiveImports(syntheticSource),
      lineCommentIds,
      subsetResult,
    }).toStrictEqual({
      forbiddenImports: ["@radix-ui/react-dialog", "lucide-react"],
      lineCommentIds: ["real-ext"],
      subsetResult: {
        missingPrimitives: [],
        missingExtensions: ["components/input:[input,field,label]:missing-ext"],
      },
    });
  });
});
