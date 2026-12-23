/**
 * Parsed target for a controlled local `file://` Markdown link.
 * Workspace-root whitelisting and authorization are enforced by the host callback (`onFileOpen`).
 */
export interface MarkdownFileLinkTarget {
  readonly path: string;
  readonly line?: number | undefined;
  readonly endLine?: number | undefined;
  readonly column?: number | undefined;
  readonly rawHref: string;
}

const FILE_HIERARCHICAL_PREFIX_PATTERN = /^file:\/\//iu;
const ENCODED_CONTROL_CHAR_PATTERN = /%(?:0[0-9a-f]|1[0-9a-f]|7f)/iu;
const SLASH_ONLY_PATTERN = /^\/+$/u;
const WINDOWS_DRIVE_PREFIX_PATTERN = /^\/[A-Za-z]:(?:\/|$)/u;
const BARE_WINDOWS_DRIVE_PATTERN = /^[A-Za-z]:\/*$/u;
const POSITIVE_INT_PATTERN = /^[1-9]\d*$/u;
const HASH_LINE_PATTERN =
  /^#L(?<line>[1-9]\d*)(?:(?:-L?(?<endLine>[1-9]\d*))|(?:C(?<column>[1-9]\d*)))?$/iu;
const PATH_LINE_PATTERN = /^(?<base>.+?):(?<line>\d+)(?::(?<column>\d+))?$/u;

const hasAsciiControlChar = (value: string): boolean => {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.codePointAt(index);
    if (code !== undefined && (code <= 0x1f || code === 0x7f)) {
      return true;
    }
  }
  return false;
};

const parsePositiveSafeInt = (raw: string | undefined): number | undefined => {
  if (raw === undefined || !POSITIVE_INT_PATTERN.test(raw)) {
    return undefined;
  }
  const value = Number(raw);
  return Number.isSafeInteger(value) && value >= 1 ? value : undefined;
};

const isBareRootPath = (filePath: string): boolean =>
  filePath.length === 0 ||
  SLASH_ONLY_PATTERN.test(filePath) ||
  BARE_WINDOWS_DRIVE_PATTERN.test(filePath);

const parseLocalFileUrl = (trimmed: string): URL | null => {
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  const hostname = parsed.hostname.toLowerCase();
  const isLocalHost = hostname.length === 0 || hostname === "localhost";
  const hasInvalidAuthorityOrQuery =
    parsed.protocol !== "file:" ||
    parsed.username.length > 0 ||
    parsed.password.length > 0 ||
    parsed.port.length > 0 ||
    parsed.search.length > 0 ||
    !isLocalHost;

  return hasInvalidAuthorityOrQuery ? null : parsed;
};

const decodeNormalizedLocalPath = (pathname: string): string | null => {
  let decodedPath: string;
  try {
    decodedPath = decodeURIComponent(pathname);
  } catch {
    return null;
  }

  // Reject decoded control characters, UNC/SMB double-slash smuggling,
  // backslash separators, and slash-only roots before Windows drive normalization.
  if (
    hasAsciiControlChar(decodedPath) ||
    decodedPath.startsWith("//") ||
    decodedPath.includes("\\") ||
    SLASH_ONLY_PATTERN.test(decodedPath)
  ) {
    return null;
  }

  const normalized = WINDOWS_DRIVE_PREFIX_PATTERN.test(decodedPath)
    ? decodedPath.slice(1)
    : decodedPath;

  return isBareRootPath(normalized) ? null : normalized;
};

type HashLocationResult =
  | {
      readonly ok: true;
      readonly line?: number | undefined;
      readonly endLine?: number | undefined;
      readonly column?: number | undefined;
    }
  | { readonly ok: false };

const parseHashLocation = (hash: string): HashLocationResult => {
  if (hash.length === 0) {
    return { ok: true };
  }
  const hashMatch = HASH_LINE_PATTERN.exec(hash);
  if (hashMatch === null) {
    return { ok: false };
  }

  const line = parsePositiveSafeInt(hashMatch.groups?.line);
  if (line === undefined) {
    return { ok: false };
  }

  const rawEndLine = hashMatch.groups?.endLine;
  const endLine = parsePositiveSafeInt(rawEndLine);
  if (rawEndLine !== undefined && (endLine === undefined || endLine < line)) {
    return { ok: false };
  }

  const rawColumn = hashMatch.groups?.column;
  const column = parsePositiveSafeInt(rawColumn);
  if (rawColumn !== undefined && column === undefined) {
    return { ok: false };
  }

  return { ok: true, line, endLine, column };
};

type TrailingPathLocationResult =
  | {
      readonly ok: true;
      readonly path: string;
      readonly line?: number | undefined;
      readonly column?: number | undefined;
    }
  | { readonly ok: false };

const extractTrailingPathLocation = (
  filePath: string
): TrailingPathLocationResult => {
  const pathMatch = PATH_LINE_PATTERN.exec(filePath);
  if (pathMatch === null) {
    return { ok: true, path: filePath };
  }
  const base = pathMatch.groups?.base ?? "";
  const line = parsePositiveSafeInt(pathMatch.groups?.line);
  const rawColumn = pathMatch.groups?.column;
  const column = parsePositiveSafeInt(rawColumn);
  const isValid =
    !isBareRootPath(base) &&
    line !== undefined &&
    (rawColumn === undefined || column !== undefined);

  return isValid ? { ok: true, path: base, line, column } : { ok: false };
};

/**
 * Strictly parses a hierarchical local `file://` href into a normalized file path and optional line/range/column.
 * Rejects non-hierarchical `file:` URIs, remote/SMB hosts, UNC/backslash pathname smuggling, credentials,
 * ports, query strings, empty/slash-only/bare-drive roots, control characters, null bytes,
 * malformed percent-encoding, non-line hashes, and zero-based, inverted, or overflowed line/column suffixes.
 */
export const parseControlledFileLink = (
  href: string
): MarkdownFileLinkTarget | null => {
  const trimmed = href.trim();
  if (
    trimmed.length === 0 ||
    !FILE_HIERARCHICAL_PREFIX_PATTERN.test(trimmed) ||
    hasAsciiControlChar(trimmed) ||
    ENCODED_CONTROL_CHAR_PATTERN.test(trimmed)
  ) {
    return null;
  }

  const parsed = parseLocalFileUrl(trimmed);
  if (parsed === null) {
    return null;
  }

  const normalizedPath = decodeNormalizedLocalPath(parsed.pathname);
  if (normalizedPath === null) {
    return null;
  }

  const hashLocation = parseHashLocation(parsed.hash);
  if (!hashLocation.ok) {
    return null;
  }

  const resolved: TrailingPathLocationResult =
    hashLocation.line === undefined
      ? extractTrailingPathLocation(normalizedPath)
      : {
          ok: true,
          path: normalizedPath,
          line: hashLocation.line,
          column: hashLocation.column,
        };

  if (!resolved.ok) {
    return null;
  }

  return {
    path: resolved.path,
    ...(resolved.line === undefined ? {} : { line: resolved.line }),
    ...(hashLocation.endLine === undefined
      ? {}
      : { endLine: hashLocation.endLine }),
    ...(resolved.column === undefined ? {} : { column: resolved.column }),
    rawHref: trimmed,
  };
};

/** Formats optional line, range, or line:column suffix (e.g. `":12"`, `":12–34"`, `":12:5"`). */
export const formatFileLinkLocation = (
  target: MarkdownFileLinkTarget
): string => {
  if (target.line === undefined) {
    return "";
  }
  if (target.endLine !== undefined && target.endLine > target.line) {
    return `:${target.line}–${target.endLine}`;
  }
  if (target.column !== undefined) {
    return `:${target.line}:${target.column}`;
  }
  return `:${target.line}`;
};

/** Formats the decoded full path with any line/range/column suffix for accessible tooltips. */
export const formatFileLinkTitle = (target: MarkdownFileLinkTarget): string =>
  `${target.path}${formatFileLinkLocation(target)}`;

/** Extracts the trailing file/directory name from a normalized slash-separated path. */
export const getFileLinkBasename = (filePath: string): string => {
  const segments = filePath.split("/").filter((segment) => segment.length > 0);
  return segments.at(-1) ?? filePath;
};

/**
 * Prevents duplicating a `:line` / `:line–endLine` / `:line:col` suffix when the link's
 * plain-text label already ends with an equivalent line reference (e.g. `[options.ts:76](...)`).
 */
export const shouldAppendFileLinkLocation = (
  labelText: string | null,
  target: MarkdownFileLinkTarget,
  location: string
): boolean => {
  if (location.length === 0 || target.line === undefined) {
    return false;
  }
  if (labelText === null) {
    return true;
  }
  const normalized = labelText.trim();
  if (normalized.length === 0) {
    return true;
  }
  const { line } = target;
  const redundantSuffixes = [location, `:${line}`, `#L${line}`];
  if (target.endLine !== undefined) {
    redundantSuffixes.push(
      `:${line}-${target.endLine}`,
      `#L${line}-L${target.endLine}`,
      `#L${line}-${target.endLine}`
    );
  }
  if (target.column !== undefined) {
    redundantSuffixes.push(`#L${line}C${target.column}`);
  }
  const lower = normalized.toLowerCase();
  return !redundantSuffixes.some((suffix) =>
    lower.endsWith(suffix.toLowerCase())
  );
};
