import fs from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");
const PRIMITIVES_DIR = path.join(REPO_ROOT, "packages/ui/src/components/ui");
const DESIGN_SYSTEM_SRC_DIR = path.join(REPO_ROOT, "apps/design-system/src");
const FIXTURES_DIR = path.join(DESIGN_SYSTEM_SRC_DIR, "fixtures");
const STRICT_EXTENSION_LINE_PATTERN =
  /^\/\/\s*@maltor-extension\s+(?<id>[a-z0-9-]+)\s*:\s*(?<reason>\S.*)$/u;
const FORBIDDEN_PRIMITIVE_IMPORT_PATTERN =
  /(?:(?:from|import)\s+["']|import\s*\(\s*["']|require\s*\(\s*["'])(?<specifier>@radix-ui\/[^"']+|lucide-react(?:\/[^"']+)?|@ai-sdk\/[^"']+)["']/gu;

interface LineComment {
  readonly lineNumber: number;
  readonly text: string;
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

const listPrimitiveFiles = (): string[] =>
  fs
    .readdirSync(PRIMITIVES_DIR)
    .filter((name) => name.endsWith(".tsx"))
    .toSorted();

const listFixtureFiles = (dir: string): string[] => {
  const results: string[] = [];
  if (!fs.existsSync(dir)) {
    return results;
  }
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...listFixtureFiles(fullPath));
    } else if (entry.name.endsWith(".fixture.tsx")) {
      results.push(path.relative(FIXTURES_DIR, fullPath).replaceAll("\\", "/"));
    }
  }
  return results.toSorted();
};

/**
 * Cross-workspace UI primitive hygiene and lightweight fixture workbench guard:
 * 1. Forbids `@radix-ui/*`, `lucide-react`, and `@ai-sdk/*` imports in `packages/ui/src/components/ui/*.tsx`.
 * 2. Validates every inline `// @maltor-extension <id>: <why>` comment syntax and per-file ID uniqueness.
 * 3. Verifies `apps/design-system` uses auto-discovered `src/fixtures/<group>/*.fixture.tsx` with zero manual registry or i18n overhead.
 */
describe("UI primitives hygiene and fixture workbench invariants", () => {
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

  it("keeps apps/design-system auto-discovered under fixtures/<group>/*.fixture.tsx without registry or i18n", () => {
    const fixtureFiles = listFixtureFiles(FIXTURES_DIR);
    const groups = new Set(
      fixtureFiles
        .map((relativePath) => relativePath.split("/")[0])
        .filter((group): group is string => group !== undefined)
    );

    expect({
      hasCoreGroups: [
        "foundations",
        "primitives",
        "components",
        "blocks",
        "layouts",
      ].every((group) => groups.has(group)),
      hasLegacyRegistry: fs.existsSync(
        path.join(DESIGN_SYSTEM_SRC_DIR, "catalog/registry.ts")
      ),
      hasLegacyI18n: fs.existsSync(path.join(DESIGN_SYSTEM_SRC_DIR, "i18n")),
    }).toStrictEqual({
      hasCoreGroups: true,
      hasLegacyRegistry: false,
      hasLegacyI18n: false,
    });
  });

  it("catches side-effect forbidden imports and ignores non-line-comment extension tokens", () => {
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

    expect({
      forbiddenImports: findForbiddenPrimitiveImports(syntheticSource),
      lineCommentIds,
    }).toStrictEqual({
      forbiddenImports: ["@radix-ui/react-dialog", "lucide-react"],
      lineCommentIds: ["real-ext"],
    });
  });
});
