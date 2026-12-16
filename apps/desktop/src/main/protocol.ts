import fs from "node:fs";
import path from "node:path";

import { protocol } from "electron";

import {
  APP_HOST,
  APP_SCHEME,
  ensureRootBaseHref,
  resolveRendererFilePath,
} from "./security";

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

const contentTypeForPath = (filePath: string): string => {
  const ext = path.extname(filePath).toLowerCase();
  return MIME_TYPES[ext] ?? "application/octet-stream";
};

const textErrorResponse = (status: number, text: string): Response =>
  new Response(text, {
    status,
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "x-content-type-options": "nosniff",
    },
  });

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

export const mountAppProtocolHandler = (rendererRoot: string): void => {
  protocol.handle(APP_SCHEME, async (request) => {
    const method = request.method.toUpperCase();
    if (method !== "GET" && method !== "HEAD") {
      return textErrorResponse(405, "Method Not Allowed");
    }

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(request.url);
    } catch {
      return textErrorResponse(400, "Bad Request");
    }

    if (parsedUrl.host.toLowerCase() !== APP_HOST) {
      return textErrorResponse(403, "Forbidden");
    }

    const resolved = resolveRendererFilePath(rendererRoot, parsedUrl.pathname);
    if (!resolved.ok) {
      return textErrorResponse(
        resolved.status,
        resolved.status === 403 ? "Forbidden" : "Not Found"
      );
    }

    const headers = new Headers({
      "content-type": contentTypeForPath(resolved.filePath),
      "x-content-type-options": "nosniff",
    });

    const isHtml = resolved.filePath.endsWith(".html");
    if (isHtml) {
      headers.set("cache-control", "no-cache");
    }

    if (method === "HEAD") {
      return new Response(null, {
        status: 200,
        headers,
      });
    }

    if (
      isHtml &&
      parsedUrl.pathname !== "/" &&
      parsedUrl.pathname !== "/index.html"
    ) {
      const html = await fs.promises.readFile(resolved.filePath, "utf-8");
      return new Response(ensureRootBaseHref(html), {
        status: 200,
        headers,
      });
    }

    const body = await fs.promises.readFile(resolved.filePath);
    return new Response(body, {
      status: 200,
      headers,
    });
  });
};
