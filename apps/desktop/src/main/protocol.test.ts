import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  installAppProtocolHandler,
  registerAppProtocolScheme,
  resolveSafeAppAssetPath,
} from "./protocol";

type ProtocolHandler = (request: Request) => Promise<Response>;

const electronProtocolMock = vi.hoisted(() => ({
  registerSchemesAsPrivileged: vi.fn<(...args: unknown[]) => void>(),
  handle: vi.fn<(scheme: string, handler: ProtocolHandler) => void>(),
}));

// Electron's runtime module cannot be imported in Node Vitest, and a partial `protocol` fake avoids unused members.
// oxlint-disable-next-line vitest/prefer-import-in-mock
vi.mock("electron", () => ({
  protocol: electronProtocolMock,
}));

const installAndGetHandler = (
  webDistDir: string,
  csp: string
): ProtocolHandler => {
  installAppProtocolHandler({ webDistDir, csp });
  const [firstCall] = electronProtocolMock.handle.mock.calls;
  if (firstCall === undefined) {
    throw new Error("Expected protocol handler to be registered");
  }
  return firstCall[1];
};

describe("app://maltor static protocol", () => {
  let rootDir: string;
  let webDistDir: string;
  let outsideDir: string;
  let symlinkSupported: boolean;
  const csp = "default-src 'self' app://maltor; object-src 'none'";

  beforeEach(() => {
    electronProtocolMock.registerSchemesAsPrivileged.mockReset();
    electronProtocolMock.handle.mockReset();

    rootDir = fs.mkdtempSync(path.join(os.tmpdir(), "maltor-protocol-test-"));
    webDistDir = path.join(rootDir, "web-dist");
    outsideDir = path.join(rootDir, "outside");
    fs.mkdirSync(path.join(webDistDir, "assets"), { recursive: true });
    fs.mkdirSync(outsideDir, { recursive: true });

    fs.writeFileSync(
      path.join(webDistDir, "index.html"),
      "<!doctype html><html><head><title>Maltor</title></head><body>ok</body></html>"
    );
    fs.writeFileSync(
      path.join(webDistDir, "assets", "app.js"),
      "console.log('maltor');"
    );
    fs.writeFileSync(
      path.join(webDistDir, "assets", "style.css"),
      "body { margin: 0; }"
    );
    fs.writeFileSync(path.join(outsideDir, "secret.txt"), "top-secret");

    symlinkSupported = true;
    try {
      fs.symlinkSync(
        path.join(outsideDir, "secret.txt"),
        path.join(webDistDir, "escape.txt")
      );
    } catch (error) {
      const code =
        error instanceof Error && "code" in error ? error.code : undefined;
      if (code === "EPERM" || code === "ENOTSUP") {
        symlinkSupported = false;
      } else {
        throw error;
      }
    }
  });

  afterEach(() => {
    fs.rmSync(rootDir, { recursive: true, force: true });
  });

  it("registers app scheme as privileged with standard/secure/fetch/cors/stream flags", () => {
    registerAppProtocolScheme();
    expect(
      electronProtocolMock.registerSchemesAsPrivileged
    ).toHaveBeenCalledWith([
      {
        scheme: "app",
        privileges: {
          standard: true,
          secure: true,
          supportFetchAPI: true,
          corsEnabled: true,
          stream: true,
        },
      },
    ]);
  });

  it("resolves safe asset paths and SPA extensionless fallbacks under app://maltor", () => {
    const realWebDist = fs.realpathSync(webDistDir);

    expect(resolveSafeAppAssetPath(webDistDir, "app://maltor/")).toBe(
      path.join(realWebDist, "index.html")
    );
    expect(
      resolveSafeAppAssetPath(webDistDir, "app://maltor/assets/app.js")
    ).toBe(path.join(realWebDist, "assets", "app.js"));
    expect(
      resolveSafeAppAssetPath(webDistDir, "app://maltor/threads/thr_123")
    ).toBe(path.join(realWebDist, "index.html"));
  });

  it.each([
    ["wrong host", "app://evil/index.html"],
    ["wrong scheme", "https://maltor/index.html"],
    ["credentials", "app://user:pass@maltor/index.html"],
    ["explicit port", "app://maltor:8080/index.html"],
    ["dotdot traversal", "app://maltor/../outside/secret.txt"],
    ["encoded dotdot traversal", "app://maltor/%2e%2e/outside/secret.txt"],
    ["backslash traversal", "app://maltor/..\\outside\\secret.txt"],
    ["encoded backslash", "app://maltor/%5coutside%5csecret.txt"],
    ["null byte", "app://maltor/index.html%00.js"],
    ["control char", "app://maltor/assets/app.js\n"],
    ["malformed percent encoding", "app://maltor/%E0%A4%A"],
    ["missing file with extension", "app://maltor/assets/missing.js"],
    ["missing dotfile", "app://maltor/.env"],
  ])("rejects unsafe or missing asset URL (%s)", (_label, url) => {
    expect(resolveSafeAppAssetPath(webDistDir, url)).toBeNull();
  });

  it("rejects symlink escape outside webDistDir with null and 403", async (ctx) => {
    if (!symlinkSupported) {
      ctx.skip();
      return;
    }
    expect(
      resolveSafeAppAssetPath(webDistDir, "app://maltor/escape.txt")
    ).toBeNull();

    const handler = installAndGetHandler(webDistDir, csp);
    const symlinkRes = await handler(new Request("app://maltor/escape.txt"));
    expect(symlinkRes.status).toBe(403);
    await expect(symlinkRes.text()).resolves.not.toContain("top-secret");
  });

  it("returns null when webDistDir does not exist", () => {
    expect(
      resolveSafeAppAssetPath(
        path.join(rootDir, "nonexistent"),
        "app://maltor/"
      )
    ).toBeNull();
  });

  it("serves static JS and CSS assets with accurate MIME, CSP, and nosniff headers", async () => {
    const handler = installAndGetHandler(webDistDir, csp);
    expect(electronProtocolMock.handle).toHaveBeenCalledOnce();

    const jsRes = await handler(new Request("app://maltor/assets/app.js"));
    expect({
      status: jsRes.status,
      contentType: jsRes.headers.get("content-type"),
      csp: jsRes.headers.get("content-security-policy"),
      nosniff: jsRes.headers.get("x-content-type-options"),
    }).toStrictEqual({
      status: 200,
      contentType: "text/javascript; charset=utf-8",
      csp,
      nosniff: "nosniff",
    });
    await expect(jsRes.text()).resolves.toContain("console.log('maltor')");

    const cssRes = await handler(new Request("app://maltor/assets/style.css"));
    expect({
      status: cssRes.status,
      contentType: cssRes.headers.get("content-type"),
    }).toStrictEqual({
      status: 200,
      contentType: "text/css; charset=utf-8",
    });
  });

  it("serves SPA fallback HTML with root base href and handles HEAD/405 methods", async () => {
    const handler = installAndGetHandler(webDistDir, csp);

    const spaRes = await handler(new Request("app://maltor/threads/thr_123"));
    expect({
      status: spaRes.status,
      contentType: spaRes.headers.get("content-type"),
      cacheControl: spaRes.headers.get("cache-control"),
    }).toStrictEqual({
      status: 200,
      contentType: "text/html; charset=utf-8",
      cacheControl: "no-cache",
    });
    await expect(spaRes.text()).resolves.toContain('<base href="/" />');

    const headRes = await handler(
      new Request("app://maltor/assets/app.js", { method: "HEAD" })
    );
    expect(headRes.status).toBe(200);
    await expect(headRes.text()).resolves.toBe("");

    const postRes = await handler(
      new Request("app://maltor/assets/app.js", { method: "POST" })
    );
    expect(postRes.status).toBe(405);
  });

  it("fails closed with 403/404 on wrong host, traversal, and missing files", async () => {
    const handler = installAndGetHandler(webDistDir, csp);

    const wrongHostRes = await handler(new Request("app://evil/index.html"));
    const backslashRes = await handler(
      new Request("app://maltor/%5coutside%5csecret.txt")
    );
    const missingRes = await handler(
      new Request("app://maltor/assets/missing.js")
    );
    const normalizedTraversalRes = await handler(
      new Request("app://maltor/%2e%2e/outside/secret.txt")
    );

    expect({
      wrongHostStatus: wrongHostRes.status,
      wrongHostNosniff: wrongHostRes.headers.get("x-content-type-options"),
      backslashStatus: backslashRes.status,
      missingStatus: missingRes.status,
    }).toStrictEqual({
      wrongHostStatus: 403,
      wrongHostNosniff: "nosniff",
      backslashStatus: 403,
      missingStatus: 404,
    });
    expect([403, 404]).toContain(normalizedTraversalRes.status);
    await expect(normalizedTraversalRes.text()).resolves.not.toContain(
      "top-secret"
    );
  });
});
