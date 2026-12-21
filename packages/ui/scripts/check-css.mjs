import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { pathToFileURL } from "node:url";

const IGNORE_COMMENT_PATTERN = /^\/\*\s*css-oklch-ignore\s*\*\/$/u;
const CSS_PROPERTY_NAME_PATTERN = /^(?:--[a-zA-Z0-9_-]+|[a-zA-Z-]+)$/u;
const HEX_COLOR_PATTERN =
  /(?<![a-zA-Z0-9_-])#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{4}|[0-9a-fA-F]{3})(?![a-zA-Z0-9_-])/gu;
const FORBIDDEN_COLOR_FN_PATTERN =
  /(?<![a-zA-Z0-9_-])(?:rgba?|hsla?|hwb|lab|lch)\s*\(/giu;
const URL_FN_PATTERN = /(?<![a-zA-Z0-9_-])url\s*\(/giu;
const IGNORED_DIRS = new Set(["dist", "node_modules"]);

/**
 * @typedef {{ file: string; line: number; token: string }} CssColorViolation
 */

/**
 * Computes 1-based line numbers for arbitrary character offsets.
 *
 * @param {string} text Source text.
 * @returns {number[]} Zero-based starting offset of each line.
 */
const buildLineStarts = (text) => {
  const starts = [0];
  for (let index = 0; index < text.length; index += 1) {
    if (text[index] === "\n") {
      starts.push(index + 1);
    }
  }
  return starts;
};

/**
 * Resolves a character offset into a 1-based line number.
 *
 * @param {number[]} lineStarts Precomputed line start offsets.
 * @param {number} offset Zero-based character offset.
 * @returns {number} 1-based line number.
 */
const offsetToLine = (lineStarts, offset) => {
  let low = 0;
  let high = lineStarts.length - 1;
  while (low <= high) {
    const mid = Math.floor((low + high) / 2);
    const lineStart = lineStarts[mid] ?? 0;
    if (lineStart <= offset) {
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  return Math.max(1, high + 1);
};

/**
 * Replaces every non-newline character with a space to preserve offsets and lines.
 *
 * @param {string} slice Text slice to mask.
 * @returns {string} Masked string with identical length and line breaks.
 */
const maskPreservingNewlines = (slice) => slice.replaceAll(/[^\n]/gu, " ");

/**
 * Strips CSS block comments while preserving line numbers and recording lines
 * annotated with `/* css-oklch-ignore *\/`.
 *
 * @param {string} cssText Raw CSS content.
 * @param {number[]} lineStarts Precomputed line start offsets.
 * @returns {{ stripped: string; ignoredLines: Set<number> }} Stripped CSS and ignored line set.
 */
const stripCommentsAndCollectIgnores = (cssText, lineStarts) => {
  /** @type {Set<number>} */
  const ignoredLines = new Set();
  /** @type {string[]} */
  const output = [];
  let quote = "";
  let index = 0;

  while (index < cssText.length) {
    const char = cssText[index] ?? "";
    const next = cssText[index + 1] ?? "";

    if (quote.length > 0) {
      output.push(char);
      if (char === "\\" && index + 1 < cssText.length) {
        output.push(next);
        index += 2;
        continue;
      }
      if (char === quote) {
        quote = "";
      }
      index += 1;
      continue;
    }

    if (char === '"' || char === "'") {
      quote = char;
      output.push(char);
      index += 1;
      continue;
    }

    if (char === "/" && next === "*") {
      const closeIndex = cssText.indexOf("*/", index + 2);
      const endIndex = closeIndex === -1 ? cssText.length : closeIndex + 2;
      const comment = cssText.slice(index, endIndex);
      if (IGNORE_COMMENT_PATTERN.test(comment)) {
        ignoredLines.add(offsetToLine(lineStarts, index));
      }
      output.push(maskPreservingNewlines(comment));
      index = endIndex;
      continue;
    }

    output.push(char);
    index += 1;
  }

  return {
    stripped: output.join(""),
    ignoredLines,
  };
};

/**
 * Finds the matching closing parenthesis index for an opening `(` at `openIndex`.
 *
 * @param {string} text Source text.
 * @param {number} openIndex Index of `(`.
 * @returns {number} Index of matching `)`, or `-1` if unclosed.
 */
const findMatchingParen = (text, openIndex) => {
  let depth = 0;
  let quote = "";

  for (let index = openIndex; index < text.length; index += 1) {
    const char = text[index] ?? "";

    if (quote.length > 0) {
      if (char === "\\") {
        index += 1;
        continue;
      }
      if (char === quote) {
        quote = "";
      }
      continue;
    }

    if (char === '"' || char === "'") {
      quote = char;
      continue;
    }

    if (char === "(") {
      depth += 1;
    } else if (char === ")") {
      depth -= 1;
      if (depth === 0) {
        return index;
      }
    }
  }

  return -1;
};

/**
 * Masks string literals and `url(...)` expressions inside a declaration value
 * so SVG fragment references (`url(#clip)`) and strings are never misflagged.
 *
 * @param {string} valueText CSS property value slice.
 * @returns {string} Masked value string with preserved length and newlines.
 */
const maskNonColorValueConstructs = (valueText) => {
  const chars = Array.from(
    { length: valueText.length },
    (_unused, index) => valueText[index] ?? ""
  );

  URL_FN_PATTERN.lastIndex = 0;
  let urlMatch = URL_FN_PATTERN.exec(valueText);
  while (urlMatch !== null) {
    const { index: matchStart } = urlMatch;
    const openIndex = matchStart + urlMatch[0].length - 1;
    const closeIndex = findMatchingParen(valueText, openIndex);
    const endIndex = closeIndex === -1 ? valueText.length - 1 : closeIndex;
    for (let index = matchStart; index <= endIndex; index += 1) {
      if (chars[index] !== "\n") {
        chars[index] = " ";
      }
    }
    URL_FN_PATTERN.lastIndex = endIndex + 1;
    urlMatch = URL_FN_PATTERN.exec(valueText);
  }

  let quote = "";
  for (let index = 0; index < chars.length; index += 1) {
    const char = chars[index] ?? "";
    if (quote.length > 0) {
      if (char === "\\" && index + 1 < chars.length) {
        if (chars[index] !== "\n") {
          chars[index] = " ";
        }
        if (chars[index + 1] !== "\n") {
          chars[index + 1] = " ";
        }
        index += 1;
        continue;
      }
      if (char === quote) {
        quote = "";
      }
      if (chars[index] !== "\n") {
        chars[index] = " ";
      }
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      chars[index] = " ";
    }
  }

  return chars.join("");
};

/**
 * Finds the first top-level `:` separating property name from value.
 *
 * @param {string} declarationText Candidate declaration statement.
 * @returns {number} Index of `:`, or `-1` if not a valid declaration.
 */
const findDeclarationColon = (declarationText) => {
  let parenDepth = 0;
  let quote = "";

  for (let index = 0; index < declarationText.length; index += 1) {
    const char = declarationText[index] ?? "";
    if (quote.length > 0) {
      if (char === "\\") {
        index += 1;
        continue;
      }
      if (char === quote) {
        quote = "";
      }
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      continue;
    }
    if (char === "(") {
      parenDepth += 1;
    } else if (char === ")" && parenDepth > 0) {
      parenDepth -= 1;
    } else if (char === ":" && parenDepth === 0) {
      return declarationText[index + 1] === ":" ? -1 : index;
    }
  }

  return -1;
};

/**
 * Scans a single CSS declaration value for non-oklch color literals.
 *
 * @param {string} filePath Source file path.
 * @param {string} declarationText Candidate declaration text.
 * @param {number} startOffset Starting offset of `declarationText` in the file.
 * @param {number[]} lineStarts Precomputed line start offsets.
 * @param {Set<number>} ignoredLines Ignored 1-based line numbers.
 * @returns {CssColorViolation[]} Violations found in this declaration.
 */
const checkDeclaration = (
  filePath,
  declarationText,
  startOffset,
  lineStarts,
  ignoredLines
) => {
  const trimmedStart = declarationText.trimStart();
  if (trimmedStart.length === 0 || trimmedStart.startsWith("@")) {
    return [];
  }

  const colonIndex = findDeclarationColon(declarationText);
  if (colonIndex === -1) {
    return [];
  }

  const propertyName = declarationText.slice(0, colonIndex).trim();
  if (!CSS_PROPERTY_NAME_PATTERN.test(propertyName)) {
    return [];
  }

  const valueStartOffset = startOffset + colonIndex + 1;
  const rawValue = declarationText.slice(colonIndex + 1);
  const maskedValue = maskNonColorValueConstructs(rawValue);

  /** @type {Array<{ offset: number; token: string }>} */
  const matches = [];

  HEX_COLOR_PATTERN.lastIndex = 0;
  let hexMatch = HEX_COLOR_PATTERN.exec(maskedValue);
  while (hexMatch !== null) {
    matches.push({
      offset: valueStartOffset + hexMatch.index,
      token: hexMatch[0],
    });
    hexMatch = HEX_COLOR_PATTERN.exec(maskedValue);
  }

  FORBIDDEN_COLOR_FN_PATTERN.lastIndex = 0;
  let fnMatch = FORBIDDEN_COLOR_FN_PATTERN.exec(maskedValue);
  while (fnMatch !== null) {
    const openIndex = fnMatch.index + fnMatch[0].length - 1;
    const closeIndex = findMatchingParen(maskedValue, openIndex);
    const tokenEnd =
      closeIndex === -1 ? fnMatch.index + fnMatch[0].length : closeIndex + 1;
    matches.push({
      offset: valueStartOffset + fnMatch.index,
      token: rawValue.slice(fnMatch.index, tokenEnd).trim(),
    });
    FORBIDDEN_COLOR_FN_PATTERN.lastIndex = tokenEnd;
    fnMatch = FORBIDDEN_COLOR_FN_PATTERN.exec(maskedValue);
  }

  matches.sort((left, right) => left.offset - right.offset);

  /** @type {CssColorViolation[]} */
  const violations = [];
  for (const match of matches) {
    const line = offsetToLine(lineStarts, match.offset);
    if (!ignoredLines.has(line)) {
      violations.push({
        file: filePath,
        line,
        token: match.token,
      });
    }
  }
  return violations;
};

/**
 * Checks CSS content for non-`oklch` color literals in property values.
 *
 * @param {string} filePath Path reported in violations.
 * @param {string} cssText Raw CSS source text.
 * @returns {CssColorViolation[]} Ordered list of violations.
 */
export const checkCssContent = (filePath, cssText) => {
  const lineStarts = buildLineStarts(cssText);
  const { stripped, ignoredLines } = stripCommentsAndCollectIgnores(
    cssText,
    lineStarts
  );

  /** @type {CssColorViolation[]} */
  const violations = [];
  let statementStart = 0;
  let parenDepth = 0;
  let quote = "";

  for (let index = 0; index < stripped.length; index += 1) {
    const char = stripped[index] ?? "";

    if (quote.length > 0) {
      if (char === "\\") {
        index += 1;
        continue;
      }
      if (char === quote) {
        quote = "";
      }
      continue;
    }

    if (char === '"' || char === "'") {
      quote = char;
      continue;
    }

    if (char === "(") {
      parenDepth += 1;
      continue;
    }

    if (char === ")" && parenDepth > 0) {
      parenDepth -= 1;
      continue;
    }

    if (parenDepth > 0) {
      continue;
    }

    if (char === "{") {
      statementStart = index + 1;
    } else if (char === ";" || char === "}") {
      const statement = stripped.slice(statementStart, index);
      violations.push(
        ...checkDeclaration(
          filePath,
          statement,
          statementStart,
          lineStarts,
          ignoredLines
        )
      );
      statementStart = index + 1;
    }
  }

  return violations;
};

/**
 * Recursively scans a directory for `.css` files and checks each one for
 * non-`oklch` color literals.
 *
 * @param {string} dirPath Directory to scan.
 * @returns {CssColorViolation[]} Ordered list of violations across all CSS files.
 */
export const checkCssDirectory = (dirPath) => {
  /** @type {CssColorViolation[]} */
  const violations = [];
  const entries = fs
    .readdirSync(dirPath, { withFileTypes: true })
    .toSorted((left, right) => left.name.localeCompare(right.name));

  for (const entry of entries) {
    if (IGNORED_DIRS.has(entry.name)) {
      continue;
    }
    const fullPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      violations.push(...checkCssDirectory(fullPath));
    } else if (entry.isFile() && entry.name.endsWith(".css")) {
      const content = fs.readFileSync(fullPath, "utf-8");
      violations.push(...checkCssContent(fullPath, content));
    }
  }

  return violations;
};

/**
 * Returns true only when this module is executed directly as a CLI entrypoint.
 *
 * @returns {boolean} Whether the script was invoked directly.
 */
const isDirectExecution = () => {
  const [, entry] = process.argv;
  if (entry === undefined || entry.length === 0) {
    return false;
  }
  return import.meta.url === pathToFileURL(path.resolve(entry)).href;
};

const runCli = () => {
  const defaultTargetDir = path.resolve(import.meta.dirname, "..", "src");
  const rawArgs = process.argv.slice(2).filter((arg) => arg.length > 0);
  const targetDirs =
    rawArgs.length > 0
      ? rawArgs.map((arg) => path.resolve(arg))
      : [defaultTargetDir];

  /** @type {CssColorViolation[]} */
  const violations = [];
  for (const targetDir of targetDirs) {
    violations.push(...checkCssDirectory(targetDir));
  }
  if (violations.length > 0) {
    for (const violation of violations) {
      process.stderr.write(
        `${violation.file}:${violation.line}: disallowed non-oklch color "${violation.token}" (use oklch() or a semantic CSS variable)\n`
      );
    }
    process.exitCode = 1;
    return;
  }

  process.stdout.write("css:check passed (pure oklch tokens verified)\n");
};

if (isDirectExecution()) {
  runCli();
}
