import fs from "node:fs";
import path from "node:path";

export const APP_SCHEME = "app";
export const APP_HOST = "maltor";
export const APP_ORIGIN = `${APP_SCHEME}://${APP_HOST}`;
export const DEFAULT_DEV_RENDERER_ORIGIN = "http://127.0.0.1:5173";

const MAX_URL_LENGTH = 4096;
const MAILTO_RECIPIENT_PATTERN = /^[^@\s/]+@[^@\s/]+/u;
const RAW_TRAVERSAL_PATTERN = /(?:^|[/\\])\.\.(?:[/\\]|$)|%2e%2e/iu;
const RAW_BACKSLASH_PATTERN = /\\|%5c/iu;
const RAW_NULL_BYTE_PATTERN = /\0|%00/iu;
const BEARER_PATTERN = /\bBearer\s+[A-Za-z0-9._~+/-]+=*/giu;
const TOKEN_KV_PATTERN =
  /(?<prefix>\b(?:token|sessionToken|MALTOR_SESSION_TOKEN|authorization)\s*[:=]\s*["']?)(?<secret>[^\s"',}]+)/giu;
const BASE_TAG_PATTERN = /<base\b/iu;
const HEAD_OPEN_TAG_PATTERN = /<head\b[^>]*>/iu;

export const ensureRootBaseHref = (html: string): string => {
  if (BASE_TAG_PATTERN.test(html)) {
    return html;
  }
  return html.replace(
    HEAD_OPEN_TAG_PATTERN,
    (match) => `${match}<base href="/" />`
  );
};

export const redactSensitiveText = (input: string): string =>
  input
    .replaceAll(BEARER_PATTERN, "Bearer [REDACTED]")
    .replaceAll(TOKEN_KV_PATTERN, "$<prefix>[REDACTED]");

export type ResolveRendererFileResult =
  | { ok: true; filePath: string }
  | { ok: false; status: 403 | 404 };

const hasControlCharacters = (input: string): boolean => {
  for (let index = 0; index < input.length; index += 1) {
    const code = input.codePointAt(index);
    if (code !== undefined && (code <= 0x1f || code === 0x7f)) {
      return true;
    }
  }
  return false;
};

/**
 * Validates and trims an external URL before handing it to `shell.openExternal`.
 * Rejects ASCII control characters and overlong values BEFORE WHATWG `new URL()`, which silently strips `\r\n\t` and C0 controls.
 */
export const sanitizeAllowedExternalUrl = (rawUrl: string): string | null => {
  if (hasControlCharacters(rawUrl)) {
    return null;
  }
  const trimmed = rawUrl.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_URL_LENGTH) {
    return null;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return trimmed;
    }
    if (parsed.protocol === "mailto:") {
      const recipient = parsed.pathname.trim();
      if (
        recipient.length > 0 &&
        !recipient.startsWith("/") &&
        MAILTO_RECIPIENT_PATTERN.test(recipient)
      ) {
        return trimmed;
      }
    }
    return null;
  } catch {
    return null;
  }
};

export const isAllowedExternalUrl = (rawUrl: string): boolean =>
  sanitizeAllowedExternalUrl(rawUrl) !== null;

export const isAllowedDeepLinkUrl = (rawUrl: string): boolean => {
  if (hasControlCharacters(rawUrl)) {
    return false;
  }
  const trimmed = rawUrl.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_URL_LENGTH) {
    return false;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "maltor:") {
      return false;
    }
    return (
      parsed.hostname.length > 0 ||
      parsed.pathname.replace(/^\/+/u, "").length > 0
    );
  } catch {
    return false;
  }
};

export const normalizeOrigin = (rawUrl: string | undefined): string | null => {
  if (rawUrl === undefined) {
    return null;
  }
  const trimmed = rawUrl.trim();
  if (trimmed.length === 0) {
    return null;
  }
  try {
    const parsed = new URL(trimmed);
    if (
      parsed.protocol !== "http:" &&
      parsed.protocol !== "https:" &&
      parsed.protocol !== `${APP_SCHEME}:`
    ) {
      return null;
    }
    if (parsed.host.length === 0) {
      return null;
    }
    return `${parsed.protocol}//${parsed.host}`.toLowerCase();
  } catch {
    return null;
  }
};

export const isAllowedRendererOrigin = (
  frameUrl: string | undefined,
  devOrigin?: string
): boolean => {
  const normalizedFrameOrigin = normalizeOrigin(frameUrl);
  if (normalizedFrameOrigin === null) {
    return false;
  }
  if (normalizedFrameOrigin === APP_ORIGIN) {
    return true;
  }
  if (devOrigin !== undefined && devOrigin.trim().length > 0) {
    const normalizedDevOrigin = normalizeOrigin(devOrigin);
    if (
      normalizedDevOrigin !== null &&
      normalizedFrameOrigin === normalizedDevOrigin
    ) {
      return true;
    }
  }
  return false;
};

const isWithinRoot = (candidatePath: string, realRoot: string): boolean =>
  candidatePath === realRoot ||
  candidatePath.startsWith(`${realRoot}${path.sep}`);

const hasUnsafePathSegments = (decodedPath: string): boolean => {
  if (decodedPath.includes("\0") || decodedPath.includes("\\")) {
    return true;
  }
  return decodedPath.split("/").some((segment) => segment === "..");
};

const resolveSafeExistingFile = (
  candidatePath: string,
  realRoot: string
): ResolveRendererFileResult | null => {
  if (!fs.existsSync(candidatePath)) {
    return null;
  }
  let realCandidate: string;
  try {
    realCandidate = fs.realpathSync(candidatePath);
  } catch {
    return { ok: false, status: 404 };
  }
  if (!isWithinRoot(realCandidate, realRoot)) {
    return { ok: false, status: 403 };
  }
  const stats = fs.statSync(realCandidate);
  if (stats.isFile()) {
    return { ok: true, filePath: realCandidate };
  }
  if (stats.isDirectory()) {
    const dirIndex = path.join(realCandidate, "index.html");
    if (fs.existsSync(dirIndex)) {
      const realIndex = fs.realpathSync(dirIndex);
      if (!isWithinRoot(realIndex, realRoot)) {
        return { ok: false, status: 403 };
      }
      if (fs.statSync(realIndex).isFile()) {
        return { ok: true, filePath: realIndex };
      }
    }
  }
  return null;
};

export const resolveRendererFilePath = (
  rendererRoot: string,
  requestPathname: string
): ResolveRendererFileResult => {
  if (
    RAW_NULL_BYTE_PATTERN.test(requestPathname) ||
    RAW_BACKSLASH_PATTERN.test(requestPathname) ||
    RAW_TRAVERSAL_PATTERN.test(requestPathname)
  ) {
    return { ok: false, status: 403 };
  }

  let decodedPath: string;
  try {
    decodedPath = decodeURIComponent(requestPathname);
  } catch {
    return { ok: false, status: 403 };
  }

  if (hasUnsafePathSegments(decodedPath)) {
    return { ok: false, status: 403 };
  }

  let realRoot: string;
  try {
    realRoot = fs.realpathSync(rendererRoot);
  } catch {
    return { ok: false, status: 404 };
  }

  const normalizedRelative = decodedPath.replace(/^\/+/u, "");
  const indexCandidate = path.resolve(realRoot, "index.html");

  if (normalizedRelative.length === 0) {
    return (
      resolveSafeExistingFile(indexCandidate, realRoot) ?? {
        ok: false,
        status: 404,
      }
    );
  }

  const candidatePath = path.resolve(realRoot, normalizedRelative);
  if (!isWithinRoot(candidatePath, realRoot)) {
    return { ok: false, status: 403 };
  }

  const directMatch = resolveSafeExistingFile(candidatePath, realRoot);
  if (directMatch !== null) {
    return directMatch;
  }

  // Missing files with an explicit file extension return 404; extensionless routes fall back to SPA index.html.
  const basename = path.posix.basename(normalizedRelative);
  if (path.posix.extname(basename).length > 0) {
    return { ok: false, status: 404 };
  }

  return (
    resolveSafeExistingFile(indexCandidate, realRoot) ?? {
      ok: false,
      status: 404,
    }
  );
};
