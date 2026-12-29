import fs from "node:fs";
import path from "node:path";

import { protocol } from "electron";

import type { DesktopLogger } from "./logger";
import {
  APP_HOST,
  APP_SCHEME,
  ensureRootBaseHref,
  hasControlCharacters,
} from "./security";

const RAW_TRAVERSAL_PATTERN = /(?:^|[/\\])\.\.(?:[/\\?#]|$)|%2e%2e/iu;
const RAW_BACKSLASH_PATTERN = /\\|%5c/iu;
const RAW_NULL_BYTE_PATTERN = /\0|%00/iu;

const ERROR_STATUS_LABELS: Record<400 | 403 | 404, string> = {
  400: "Bad Request",
  403: "Forbidden",
  404: "Not Found",
};

const MIME_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".wasm": "application/wasm",
};

type ResolveAssetResult =
  | { ok: true; filePath: string; pathname: string }
  | { ok: false; status: 400 | 403 | 404 };

type ParsedAppRequest =
  | { ok: true; pathname: string; decodedPath: string }
  | { ok: false; status: 400 | 403 };

const isWithinRoot = (candidatePath: string, realRoot: string): boolean =>
  candidatePath === realRoot ||
  candidatePath.startsWith(`${realRoot}${path.sep}`);

const hasUnsafeDecodedSegments = (decodedPath: string): boolean => {
  if (decodedPath.includes("\0") || decodedPath.includes("\\")) {
    return true;
  }
  return decodedPath.split("/").some((segment) => segment === "..");
};

const resolveExistingFileInsideRoot = (
  candidatePath: string,
  realRoot: string
): { ok: true; filePath: string } | { ok: false; status: 403 | 404 } | null => {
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

  let stats: fs.Stats;
  try {
    stats = fs.statSync(realCandidate);
  } catch {
    return { ok: false, status: 404 };
  }

  if (stats.isFile()) {
    return { ok: true, filePath: realCandidate };
  }
  if (stats.isDirectory()) {
    const dirIndex = path.join(realCandidate, "index.html");
    if (fs.existsSync(dirIndex)) {
      let realIndex: string;
      try {
        realIndex = fs.realpathSync(dirIndex);
      } catch {
        return { ok: false, status: 404 };
      }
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

const parseAppRequestUrl = (requestUrl: string): ParsedAppRequest => {
  if (
    hasControlCharacters(requestUrl) ||
    RAW_NULL_BYTE_PATTERN.test(requestUrl) ||
    RAW_BACKSLASH_PATTERN.test(requestUrl) ||
    RAW_TRAVERSAL_PATTERN.test(requestUrl)
  ) {
    return { ok: false, status: 403 };
  }

  let parsed: URL;
  try {
    parsed = new URL(requestUrl);
  } catch {
    return { ok: false, status: 400 };
  }

  if (
    parsed.protocol !== `${APP_SCHEME}:` ||
    parsed.host.toLowerCase() !== APP_HOST ||
    parsed.port.length > 0 ||
    parsed.username.length > 0 ||
    parsed.password.length > 0
  ) {
    return { ok: false, status: 403 };
  }

  let decodedPath: string;
  try {
    decodedPath = decodeURIComponent(parsed.pathname);
  } catch {
    return { ok: false, status: 403 };
  }

  if (hasUnsafeDecodedSegments(decodedPath)) {
    return { ok: false, status: 403 };
  }

  return { ok: true, pathname: parsed.pathname, decodedPath };
};

const wrapFileMatch = (
  match:
    | { ok: true; filePath: string }
    | { ok: false; status: 403 | 404 }
    | null,
  pathname: string
): ResolveAssetResult => {
  if (match === null) {
    return { ok: false, status: 404 };
  }
  if (!match.ok) {
    return match;
  }
  return { ok: true, filePath: match.filePath, pathname };
};

const resolveAssetWithStatus = (
  webDistDir: string,
  requestUrl: string
): ResolveAssetResult => {
  const parsed = parseAppRequestUrl(requestUrl);
  if (!parsed.ok) {
    return parsed;
  }

  let realRoot: string;
  try {
    realRoot = fs.realpathSync(webDistDir);
  } catch {
    return { ok: false, status: 404 };
  }

  const normalizedRelative = parsed.decodedPath.replace(/^\/+/u, "");
  const indexCandidate = path.resolve(realRoot, "index.html");

  if (normalizedRelative.length === 0) {
    return wrapFileMatch(
      resolveExistingFileInsideRoot(indexCandidate, realRoot),
      parsed.pathname
    );
  }

  const candidatePath = path.resolve(realRoot, normalizedRelative);
  if (!isWithinRoot(candidatePath, realRoot)) {
    return { ok: false, status: 403 };
  }

  const directMatch = resolveExistingFileInsideRoot(candidatePath, realRoot);
  if (directMatch !== null) {
    return wrapFileMatch(directMatch, parsed.pathname);
  }

  // Missing files with an extension or leading dotfile segment return 404; extensionless routes fall back to SPA index.html.
  const basename = path.posix.basename(normalizedRelative);
  if (basename.startsWith(".") || path.posix.extname(basename).length > 0) {
    return { ok: false, status: 404 };
  }

  return wrapFileMatch(
    resolveExistingFileInsideRoot(indexCandidate, realRoot),
    parsed.pathname
  );
};

const contentTypeForPath = (filePath: string): string => {
  const ext = path.extname(filePath).toLowerCase();
  return MIME_TYPES[ext] ?? "application/octet-stream";
};

const textErrorResponse = (
  status: number,
  text: string,
  csp?: string
): Response => {
  const headers = new Headers({
    "content-type": "text/plain; charset=utf-8",
    "x-content-type-options": "nosniff",
  });
  if (csp !== undefined && csp.length > 0) {
    headers.set("content-security-policy", csp);
  }
  return new Response(text, { status, headers });
};

export const registerAppProtocolScheme = (): void => {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: APP_SCHEME,
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        corsEnabled: true,
        stream: true,
      },
    },
  ]);
};

export const resolveSafeAppAssetPath = (
  webDistDir: string,
  requestUrl: string
): string | null => {
  const resolved = resolveAssetWithStatus(webDistDir, requestUrl);
  return resolved.ok ? resolved.filePath : null;
};

export const installAppProtocolHandler = (options: {
  webDistDir: string;
  csp: string | (() => string);
  logger?: DesktopLogger;
}): void => {
  const resolveCsp = (): string =>
    typeof options.csp === "function" ? options.csp() : options.csp;

  protocol.handle(APP_SCHEME, async (request) => {
    const csp = resolveCsp();
    const method = request.method.toUpperCase();
    if (method !== "GET" && method !== "HEAD") {
      return textErrorResponse(405, "Method Not Allowed", csp);
    }

    const resolved = resolveAssetWithStatus(options.webDistDir, request.url);
    if (!resolved.ok) {
      if (resolved.status === 403) {
        options.logger?.warn("Blocked unsafe app:// protocol request", {
          url: request.url,
        });
      }
      return textErrorResponse(
        resolved.status,
        ERROR_STATUS_LABELS[resolved.status],
        csp
      );
    }

    const headers = new Headers({
      "content-type": contentTypeForPath(resolved.filePath),
      "content-security-policy": csp,
      "x-content-type-options": "nosniff",
    });

    const isHtml = resolved.filePath.endsWith(".html");
    if (isHtml) {
      headers.set("cache-control", "no-cache");
    }

    if (method === "HEAD") {
      return new Response(null, { status: 200, headers });
    }

    try {
      if (
        isHtml &&
        resolved.pathname !== "/" &&
        resolved.pathname !== "/index.html"
      ) {
        const html = await fs.promises.readFile(resolved.filePath, "utf-8");
        return new Response(ensureRootBaseHref(html), {
          status: 200,
          headers,
        });
      }

      const body = await fs.promises.readFile(resolved.filePath);
      return new Response(body, { status: 200, headers });
    } catch (error) {
      options.logger?.error("Failed to read app:// static asset", {
        filePath: resolved.filePath,
        error,
      });
      return textErrorResponse(404, "Not Found", csp);
    }
  });
};
