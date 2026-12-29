import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { createDesktopLogger } from "./logger";
import {
  APP_HOST,
  APP_ORIGIN,
  APP_SCHEME,
  buildDesktopCsp,
  classifyNavigationUrl,
  classifyPopupUrl,
  DEEP_LINK_SCHEME,
  installSessionPermissionGuards,
  isAllowedExternalUrl,
  redactSensitiveText,
  sanitizeChildEnv,
  sanitizeExternalUrl,
  sanitizeOpenPathTarget,
  sanitizeOpenUrlTarget,
} from "./security";

const JS_SCHEME = "javascript";

describe("security constants and external URL validation", () => {
  it("exports canonical scheme and origin constants", () => {
    expect({
      APP_SCHEME,
      APP_HOST,
      APP_ORIGIN,
      DEEP_LINK_SCHEME,
    }).toStrictEqual({
      APP_SCHEME: "app",
      APP_HOST: "maltor",
      APP_ORIGIN: "app://maltor",
      DEEP_LINK_SCHEME: "maltor",
    });
  });

  it.each([
    [
      "https://maltorai.com/docs?tab=1#top",
      "https://maltorai.com/docs?tab=1#top",
    ],
    ["  http://127.0.0.1:4310/healthz  ", "http://127.0.0.1:4310/healthz"],
    [
      "mailto:team@maltorai.com?subject=Hello",
      "mailto:team@maltorai.com?subject=Hello",
    ],
  ])("accepts valid external URL %s", (input, expected) => {
    expect(isAllowedExternalUrl(input)).toBeTruthy();
    expect(sanitizeExternalUrl(input)).toBe(expected);
  });

  it.each([
    ["empty", ""],
    ["whitespace", "   "],
    ["file scheme", "file:///etc/passwd"],
    ["data scheme", "data:text/html,<script>alert(1)</script>"],
    ["javascript scheme", `${JS_SCHEME}:alert(1)`],
    ["tel scheme", "tel:+15551234567"],
    ["about scheme", "about:blank"],
    ["ftp scheme", "ftp://example.com/file"],
    ["embedded credentials user:pass", "https://user:secret@example.com/path"],
    ["embedded credentials user only", "https://user@example.com/path"],
    ["empty credentials @ sign", "https://@example.com/path"],
    ["hostless triple slash", "http:///foo"],
    ["hostless https triple slash", "https:///foo/bar"],
    ["missing slashes", "http:example.com"],
    ["backslash authority", "https://\\example.com"],
    ["control char CR", "https://example.com/\rfoo"],
    ["control char LF", "https://example.com/\nfoo"],
    ["control char TAB", "https://example.com/\tfoo"],
    ["control char NUL", "https://example.com/\0foo"],
    ["control char DEL", "https://example.com/\u007Ffoo"],
    ["oversized >4096", `https://example.com/${"a".repeat(4096)}`],
    ["mailto without recipient", "mailto:"],
    ["mailto with path slash", "mailto:/team@maltorai.com"],
    ["mailto with host", "mailto://team@maltorai.com"],
    ["mailto invalid address", "mailto:not-an-email"],
  ])("rejects invalid external URL (%s)", (_label, raw) => {
    expect(isAllowedExternalUrl(raw)).toBeFalsy();
    expect(sanitizeExternalUrl(raw)).toBeNull();
  });
});

describe("deep link and file open target sanitization", () => {
  it.each([
    ["maltor://thread/thr_123", "maltor://thread/thr_123"],
    ["  maltor://open?project=abc  ", "maltor://open?project=abc"],
    ["maltor:///projects/p1", "maltor:///projects/p1"],
  ])("accepts valid deep link target %s", (input, expected) => {
    expect(sanitizeOpenUrlTarget(input)).toBe(expected);
  });

  it.each([
    ["empty", ""],
    ["wrong scheme", "https://maltorai.com/thread/1"],
    ["empty target", "maltor://"],
    ["slashes only", "maltor:///"],
    ["credentials", "maltor://user:pass@thread/1"],
    ["empty credentials @", "maltor://@thread/1"],
    ["control char", "maltor://thread/1\n"],
    ["oversized >4096", `maltor://thread/${"x".repeat(4096)}`],
  ])("rejects invalid deep link target (%s)", (_label, raw) => {
    expect(sanitizeOpenUrlTarget(raw)).toBeNull();
  });

  it("accepts trimmed file paths and rejects empty, control-char, or oversized paths", () => {
    expect(sanitizeOpenPathTarget("  /Users/demo/project  ")).toBe(
      "/Users/demo/project"
    );
    expect([
      sanitizeOpenPathTarget(""),
      sanitizeOpenPathTarget("   "),
      sanitizeOpenPathTarget("/tmp/bad\0path"),
      sanitizeOpenPathTarget("/tmp/bad\npath"),
      sanitizeOpenPathTarget(`/tmp/${"a".repeat(4096)}`),
    ]).toStrictEqual([null, null, null, null, null]);
  });
});

describe("navigation and popup classification", () => {
  const devOrigin = "http://127.0.0.1:5173";

  it("allows internal navigation strictly for app://maltor, allowedDevOrigin, and about:blank", () => {
    expect(classifyNavigationUrl("app://maltor/threads/123")).toStrictEqual({
      kind: "allow-internal",
    });
    expect(classifyNavigationUrl("about:blank")).toStrictEqual({
      kind: "allow-internal",
    });
    expect(
      classifyNavigationUrl("http://127.0.0.1:5173/settings", devOrigin)
    ).toStrictEqual({
      kind: "allow-internal",
    });
  });

  it("routes valid external URLs to open-external", () => {
    expect(
      classifyNavigationUrl("https://docs.maltorai.com", devOrigin)
    ).toStrictEqual({
      kind: "open-external",
      url: "https://docs.maltorai.com",
    });
    expect(classifyNavigationUrl("mailto:hi@maltorai.com")).toStrictEqual({
      kind: "open-external",
      url: "mailto:hi@maltorai.com",
    });
  });

  it.each([
    "app://evil/index.html",
    "app://user:pass@maltor/index.html",
    "file:///etc/passwd",
    `${JS_SCHEME}:alert(1)`,
    "data:text/html,hi",
    "https://user:pass@example.com",
    "http:///foo",
    "https://example.com/\nfoo",
  ])("blocks hostile navigation URL %s", (blocked) => {
    expect(classifyNavigationUrl(blocked, devOrigin).kind).toBe("block");
  });

  it("allows about:blank and safe external URLs in popups", () => {
    expect(classifyPopupUrl("about:blank", devOrigin)).toStrictEqual({
      kind: "allow-internal",
    });
    expect(
      classifyPopupUrl("https://github.com/MaltorAI/Maltor", devOrigin)
    ).toStrictEqual({
      kind: "open-external",
      url: "https://github.com/MaltorAI/Maltor",
    });
  });

  it.each([
    "app://maltor/settings",
    "http://127.0.0.1:5173/settings",
    `${JS_SCHEME}:alert(1)`,
    "file:///tmp/a.html",
  ])("blocks internal hijack or hostile scheme in popups (%s)", (blocked) => {
    expect(classifyPopupUrl(blocked, devOrigin).kind).toBe("block");
  });
});

describe("CSP, secret redaction, child env sanitization, and logger", () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir !== undefined) {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
  });

  it("builds strict production CSP locking script-src and connect-src", () => {
    const prodCsp = buildDesktopCsp({ isDev: false });
    expect(prodCsp).toContain("default-src 'self' app://maltor");
    expect(prodCsp).toContain("script-src 'self' 'wasm-unsafe-eval'");
    expect(prodCsp).not.toContain("'unsafe-eval'");
    expect(prodCsp).toContain("object-src 'none'");
    expect(prodCsp).toContain(
      "connect-src 'self' app://maltor http://127.0.0.1:* http://localhost:* http://[::1]:* ws://127.0.0.1:* ws://localhost:* ws://[::1]:* https: wss:"
    );
  });

  it("scopes production CSP loopback origins to the active daemonOrigin when provided", () => {
    const scopedCsp = buildDesktopCsp({
      isDev: false,
      daemonOrigin: "http://127.0.0.1:4310",
    });
    expect(scopedCsp).toContain(
      "connect-src 'self' app://maltor http://127.0.0.1:4310 ws://127.0.0.1:4310 https: wss:"
    );
    expect(scopedCsp).toContain(
      "img-src 'self' data: blob: https: http://127.0.0.1:4310"
    );
    expect(scopedCsp).not.toContain("127.0.0.1:*");
    expect(scopedCsp).not.toContain("localhost:*");
    expect(scopedCsp).not.toContain("[::1]:*");
  });

  it("installs deny-all session permission guards by default", () => {
    const captured: {
      request?:
        | ((
            wc: unknown,
            permission: string,
            respond: (granted: boolean) => void
          ) => void)
        | null;
      check?: ((wc: unknown, permission: string) => boolean) | null;
      device?: ((details: unknown) => boolean) | null;
    } = {};

    installSessionPermissionGuards({
      setPermissionRequestHandler: (handler) => {
        captured.request = handler;
      },
      setPermissionCheckHandler: (handler) => {
        captured.check = handler;
      },
      setDevicePermissionHandler: (handler) => {
        captured.device = handler;
      },
    });

    const decisions: boolean[] = [];
    for (const perm of [
      "media",
      "geolocation",
      "notifications",
      "clipboard-read",
      "clipboard-sanitized-write",
    ]) {
      captured.request?.({}, perm, (granted: boolean) => {
        decisions.push(granted);
      });
    }

    expect({
      decisions,
      checkMedia: captured.check?.({}, "media"),
      checkGeo: captured.check?.({}, "geolocation"),
      checkClipboardRead: captured.check?.({}, "clipboard-read"),
      checkClipboardWrite: captured.check?.({}, "clipboard-sanitized-write"),
      deviceUsb: captured.device?.({ deviceType: "usb" }),
    }).toStrictEqual({
      decisions: [false, false, false, false, true],
      checkMedia: false,
      checkGeo: false,
      checkClipboardRead: false,
      checkClipboardWrite: true,
      deviceUsb: false,
    });
  });

  it("builds dev-origin-scoped development CSP", () => {
    const devCsp = buildDesktopCsp({
      isDev: true,
      devOrigin: "http://127.0.0.1:5173",
    });
    expect(devCsp).toContain("http://127.0.0.1:5173");
    expect(devCsp).toContain("ws://127.0.0.1:5173");
    expect(devCsp).toContain("'unsafe-eval'");
  });

  it("redacts bearer tokens, hex tokens, API keys, and MALTOR_AUTH_TOKEN while preserving UUIDs", () => {
    const hexSecret = "a".repeat(64);
    const uuid = "550e8400-e29b-41d4-a716-446655440000";
    const input = [
      "Authorization: Bearer abc123._-+/=XYZ",
      `MALTOR_AUTH_TOKEN=${hexSecret}`,
      "OPENAI_API_KEY=sk-proj-secret1234567890abcdef",
      "GH=ghp_1234567890abcdef1234567890abcdef1234",
      `rawHex=${hexSecret}`,
      `daemonInstanceId=${uuid}`,
    ].join(" ");

    const redacted = redactSensitiveText(input);
    expect([
      redacted.includes("abc123._-+/=XYZ"),
      redacted.includes(hexSecret),
      redacted.includes("sk-proj-secret1234567890abcdef"),
      redacted.includes("ghp_1234567890abcdef1234567890abcdef1234"),
    ]).toStrictEqual([false, false, false, false]);
    expect(redacted).toContain("Bearer [REDACTED]");
    expect(redacted).toContain(uuid);
  });

  it("strips ELECTRON_RUN_AS_NODE and hostile Node inspect/loader flags from child env", () => {
    const sanitized = sanitizeChildEnv({
      PATH: "/usr/bin:/bin",
      ELECTRON_RUN_AS_NODE: "1",
      NODE_OPTIONS:
        "--inspect=9229 --inspect-brk --require ./evil.js --max-old-space-size=4096",
      NODE_INSPECT_RESUME_ON_START: "1",
      "": "empty-key",
      MALTOR_DATA_DIR: "/tmp/maltor",
    });

    expect(sanitized).toStrictEqual({
      PATH: "/usr/bin:/bin",
      NODE_OPTIONS: "--max-old-space-size=4096",
      MALTOR_DATA_DIR: "/tmp/maltor",
    });

    const allHostile = sanitizeChildEnv({
      NODE_OPTIONS: "--inspect --debug-brk=5858",
    });
    expect(allHostile.NODE_OPTIONS).toBeUndefined();
  });

  it("writes redacted logs via createDesktopLogger without leaking secrets", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "maltor-logger-test-"));
    tempDirs.push(dir);
    const logFile = path.join(dir, "desktop.log");
    const logger = createDesktopLogger(logFile);

    const secret = "f".repeat(64);
    logger.info(`Bearer ${secret}`, {
      token: secret,
      nested: { header: `MALTOR_AUTH_TOKEN=${secret}` },
    });
    logger.warn("warn message");
    logger.error("error message", { err: new Error(`Bearer ${secret}`) });

    const written = fs.readFileSync(logFile, "utf-8");
    expect(written).not.toContain(secret);
    expect(written).toContain("[REDACTED]");
  });
});
