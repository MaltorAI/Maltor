export const APP_SCHEME = "app";
export const APP_HOST = "maltor";
export const APP_ORIGIN = `${APP_SCHEME}://${APP_HOST}`;
export const DEEP_LINK_SCHEME = "maltor";

const MAX_URL_LENGTH = 4096;
const MAILTO_RECIPIENT_PATTERN = /^[^@\s/:]+@[^@\s/:]+$/u;
const HTTP_AUTHORITY_PREFIX_PATTERN = /^https?:\/\/(?<authority>[^/\\?#]+)/iu;
const DEEP_LINK_PREFIX_PATTERN = /^maltor:\/\//iu;
const BEARER_PATTERN = /\bBearer\s+(?!token\b)[^\s"',}]+/giu;
const TOKEN_KV_PATTERN =
  /(?<prefix>\b(?:MALTOR_AUTH_TOKEN|MALTOR_SESSION_TOKEN|MALTOR_MCP_TOKEN|authToken|sessionToken|apiKey|api_key|authorization|password|secret|token)\s*[:=]\s*["']?)(?!Bearer\b)(?<secret>[^\s"',}]+)/giu;
const KNOWN_API_KEY_PATTERN =
  /\b(?:sk-(?:proj-|ant-|live-|test-)?[A-Za-z0-9_-]{16,}|ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AIza[0-9A-Za-z_-]{20,}|xox[baprs]-[0-9A-Za-z-]{16,}|AKIA[0-9A-Z]{16})\b/gu;
// Matches standalone >=32-char hex tokens (e.g. 256-bit bearer secrets) while leaving hyphenated UUIDs intact.
const STANDALONE_HEX_TOKEN_PATTERN =
  /(?<![0-9a-fA-F-])[0-9a-fA-F]{32,}(?![0-9a-fA-F-])/gu;
const BASE_TAG_PATTERN = /<base\b/iu;
const HEAD_OPEN_TAG_PATTERN = /<head\b[^>]*>/iu;

const STRIPPED_ENV_KEYS = new Set([
  "electron_run_as_node",
  "node_inspect_resume_on_start",
  "v8_inspector_options",
]);

const HOSTILE_NODE_FLAG_PREFIXES = [
  "--inspect",
  "--inspect-brk",
  "--inspect-port",
  "--inspect-publish-uid",
  "--debug",
  "--debug-brk",
  "--debug-port",
  "--require",
  "--import",
  "--loader",
  "--experimental-loader",
  "--eval",
  "--print",
];

const HOSTILE_NODE_SHORT_FLAGS = new Set(["-r", "-e", "-p"]);

const FLAGS_WITH_SEPARATE_VALUE = new Set([
  "--require",
  "--import",
  "--loader",
  "--experimental-loader",
  "--eval",
  "--print",
  "--inspect-port",
  "--debug-port",
  "-r",
  "-e",
  "-p",
]);

export type NavigationDecision =
  | { kind: "allow-internal" }
  | { kind: "open-external"; url: string }
  | { kind: "block"; reason: string };

export const hasControlCharacters = (input: string): boolean => {
  for (let index = 0; index < input.length; index += 1) {
    const code = input.codePointAt(index);
    if (code !== undefined && (code <= 0x1f || code === 0x7f)) {
      return true;
    }
  }
  return false;
};

export const hasAuthorityAtSign = (rawUrl: string): boolean => {
  const schemeSep = rawUrl.indexOf("://");
  if (schemeSep === -1) {
    return false;
  }
  const rest = rawUrl.slice(schemeSep + 3);
  const endIndex = rest.search(/[/\\?#]/u);
  const authority = endIndex === -1 ? rest : rest.slice(0, endIndex);
  return authority.includes("@");
};

const normalizeExactOrigin = (
  rawUrl: string | null | undefined
): string | null => {
  if (rawUrl === undefined || rawUrl === null) {
    return null;
  }
  if (hasControlCharacters(rawUrl)) {
    return null;
  }
  const trimmed = rawUrl.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_URL_LENGTH) {
    return null;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.username.length > 0 || parsed.password.length > 0) {
      return null;
    }
    if (hasAuthorityAtSign(trimmed)) {
      return null;
    }
    if (parsed.protocol === `${APP_SCHEME}:`) {
      if (parsed.host.toLowerCase() !== APP_HOST) {
        return null;
      }
      return APP_ORIGIN;
    }
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      if (!HTTP_AUTHORITY_PREFIX_PATTERN.test(trimmed)) {
        return null;
      }
      if (parsed.hostname.length === 0) {
        return null;
      }
      return `${parsed.protocol}//${parsed.host}`.toLowerCase();
    }
    return null;
  } catch {
    return null;
  }
};

const isInternalOriginUrl = (
  trimmedUrl: string,
  allowedDevOrigin?: string | null
): boolean => {
  const candidateOrigin = normalizeExactOrigin(trimmedUrl);
  if (candidateOrigin === null) {
    return false;
  }
  if (candidateOrigin === APP_ORIGIN) {
    return true;
  }
  const normalizedDevOrigin = normalizeExactOrigin(allowedDevOrigin);
  return (
    normalizedDevOrigin !== null &&
    normalizedDevOrigin !== APP_ORIGIN &&
    candidateOrigin === normalizedDevOrigin
  );
};

export const ensureRootBaseHref = (html: string): string => {
  if (BASE_TAG_PATTERN.test(html)) {
    return html;
  }
  return html.replace(
    HEAD_OPEN_TAG_PATTERN,
    (match) => `${match}<base href="/" />`
  );
};

/**
 * Validates and trims an external URL before handing it to `shell.openExternal`.
 * Rejects control characters BEFORE WHATWG `new URL()` because it silently strips `\r\n\t` and C0 controls.
 */
export const sanitizeExternalUrl = (raw: string): string | null => {
  if (hasControlCharacters(raw) || raw.length > MAX_URL_LENGTH) {
    return null;
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_URL_LENGTH) {
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol === "http:" || parsed.protocol === "https:") {
    // Reject hostless forms like `http:///foo` or `http:example.com` that WHATWG URL auto-corrects.
    if (!HTTP_AUTHORITY_PREFIX_PATTERN.test(trimmed)) {
      return null;
    }
    if (
      parsed.hostname.length === 0 ||
      parsed.username.length > 0 ||
      parsed.password.length > 0 ||
      hasAuthorityAtSign(trimmed)
    ) {
      return null;
    }
    return trimmed;
  }

  if (parsed.protocol === "mailto:") {
    if (
      parsed.username.length > 0 ||
      parsed.password.length > 0 ||
      parsed.hostname.length > 0
    ) {
      return null;
    }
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
};

export const isAllowedExternalUrl = (raw: string): boolean =>
  sanitizeExternalUrl(raw) !== null;

export const sanitizeOpenUrlTarget = (raw: string): string | null => {
  if (hasControlCharacters(raw) || raw.length > MAX_URL_LENGTH) {
    return null;
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_URL_LENGTH) {
    return null;
  }
  if (!DEEP_LINK_PREFIX_PATTERN.test(trimmed)) {
    return null;
  }
  if (hasAuthorityAtSign(trimmed)) {
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (
    parsed.protocol !== `${DEEP_LINK_SCHEME}:` ||
    parsed.username.length > 0 ||
    parsed.password.length > 0
  ) {
    return null;
  }

  const hasTarget =
    parsed.hostname.length > 0 ||
    parsed.pathname.replace(/^\/+/u, "").length > 0;
  return hasTarget ? trimmed : null;
};

export const sanitizeOpenPathTarget = (raw: string): string | null => {
  if (hasControlCharacters(raw) || raw.length > MAX_URL_LENGTH) {
    return null;
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_URL_LENGTH) {
    return null;
  }
  return trimmed;
};

export const classifyNavigationUrl = (
  raw: string,
  allowedDevOrigin?: string | null
): NavigationDecision => {
  if (hasControlCharacters(raw) || raw.length > MAX_URL_LENGTH) {
    return {
      kind: "block",
      reason: "URL contains control characters or exceeds max length",
    };
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return { kind: "block", reason: "URL is empty" };
  }
  if (trimmed === "about:blank") {
    return { kind: "allow-internal" };
  }
  if (isInternalOriginUrl(trimmed, allowedDevOrigin)) {
    return { kind: "allow-internal" };
  }
  const external = sanitizeExternalUrl(trimmed);
  if (external !== null) {
    return { kind: "open-external", url: external };
  }
  return { kind: "block", reason: "Disallowed navigation URL" };
};

export const classifyPopupUrl = (
  raw: string,
  allowedDevOrigin?: string | null
): NavigationDecision => {
  if (hasControlCharacters(raw) || raw.length > MAX_URL_LENGTH) {
    return {
      kind: "block",
      reason: "Popup URL contains control characters or exceeds max length",
    };
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return { kind: "block", reason: "Popup URL is empty" };
  }
  if (trimmed === "about:blank") {
    return { kind: "allow-internal" };
  }
  if (isInternalOriginUrl(trimmed, allowedDevOrigin)) {
    return {
      kind: "block",
      reason: "Popup navigation to internal origin is blocked",
    };
  }
  const external = sanitizeExternalUrl(trimmed);
  if (external !== null) {
    return { kind: "open-external", url: external };
  }
  return { kind: "block", reason: "Disallowed popup URL" };
};

export const buildDesktopCsp = (options: {
  isDev: boolean;
  devOrigin?: string | null;
  daemonOrigin?: string | null;
}): string => {
  const normalizedDevOrigin = options.isDev
    ? normalizeExactOrigin(options.devOrigin)
    : null;
  const devHttpOrigin =
    normalizedDevOrigin !== null && normalizedDevOrigin !== APP_ORIGIN
      ? normalizedDevOrigin
      : null;
  const devWsOrigin =
    devHttpOrigin === null
      ? null
      : devHttpOrigin.replace(/^http:/u, "ws:").replace(/^https:/u, "wss:");

  const normalizedDaemonOrigin = options.isDev
    ? null
    : normalizeExactOrigin(options.daemonOrigin);
  const daemonHttpOrigin =
    normalizedDaemonOrigin !== null && normalizedDaemonOrigin !== APP_ORIGIN
      ? normalizedDaemonOrigin
      : null;
  const daemonWsOrigin =
    daemonHttpOrigin === null
      ? null
      : daemonHttpOrigin.replace(/^http:/u, "ws:").replace(/^https:/u, "wss:");

  const devTokens = devHttpOrigin === null ? [] : [devHttpOrigin];
  const connectDevTokens = [
    ...(devHttpOrigin === null ? [] : [devHttpOrigin]),
    ...(devWsOrigin === null ? [] : [devWsOrigin]),
  ];

  const loopbackImgTokens =
    daemonHttpOrigin === null
      ? ["http://127.0.0.1:*", "http://localhost:*", "http://[::1]:*"]
      : [daemonHttpOrigin];
  const loopbackConnectTokens =
    daemonHttpOrigin === null
      ? [
          "http://127.0.0.1:*",
          "http://localhost:*",
          "http://[::1]:*",
          "ws://127.0.0.1:*",
          "ws://localhost:*",
          "ws://[::1]:*",
        ]
      : [
          daemonHttpOrigin,
          ...(daemonWsOrigin === null ? [] : [daemonWsOrigin]),
        ];

  const defaultSrc = ["'self'", APP_ORIGIN, ...devTokens];
  const scriptSrc = options.isDev
    ? ["'self'", "'unsafe-inline'", "'unsafe-eval'", ...devTokens]
    : ["'self'", "'wasm-unsafe-eval'"];
  const styleSrc = ["'self'", "'unsafe-inline'", ...devTokens];
  const imgSrc = [
    "'self'",
    "data:",
    "blob:",
    "https:",
    ...loopbackImgTokens,
    ...devTokens,
  ];
  const fontSrc = ["'self'", "data:", ...devTokens];
  const workerSrc = ["'self'", "blob:"];
  const connectSrc = [
    "'self'",
    APP_ORIGIN,
    ...loopbackConnectTokens,
    "https:",
    "wss:",
    ...connectDevTokens,
  ];

  return [
    `default-src ${defaultSrc.join(" ")}`,
    "base-uri 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "form-action 'self'",
    `script-src ${scriptSrc.join(" ")}`,
    `style-src ${styleSrc.join(" ")}`,
    `img-src ${imgSrc.join(" ")}`,
    `font-src ${fontSrc.join(" ")}`,
    `worker-src ${workerSrc.join(" ")}`,
    `connect-src ${connectSrc.join(" ")}`,
  ].join("; ");
};

export interface SessionPermissionGuardTarget {
  setPermissionRequestHandler: (
    handler:
      | ((
          webContents: unknown,
          permission: string,
          respond: (permissionGranted: boolean) => void
        ) => void)
      | null
  ) => void;
  setPermissionCheckHandler?: (
    handler: ((webContents: unknown, permission: string) => boolean) | null
  ) => void;
  setDevicePermissionHandler?: (
    handler: ((details: unknown) => boolean) | null
  ) => void;
}

// Allow sanitized clipboard writes (`navigator.clipboard.writeText` for Copy buttons)
// while keeping clipboard-read, media, geolocation, notifications, and device APIs denied.
const ALLOWED_SESSION_PERMISSIONS = new Set<string>([
  "clipboard-sanitized-write",
]);

/**
 * Installs deny-by-default Electron session permission handlers across Web APIs,
 * allowing only `clipboard-sanitized-write` for user-initiated copy actions.
 * Voice/microphone input will opt in selectively when dictation is wired into `apps/web`.
 */
export const installSessionPermissionGuards = (
  targetSession: SessionPermissionGuardTarget
): void => {
  targetSession.setPermissionRequestHandler((_wc, permission, respond) => {
    respond(ALLOWED_SESSION_PERMISSIONS.has(permission));
  });
  targetSession.setPermissionCheckHandler?.((_wc, permission) =>
    ALLOWED_SESSION_PERMISSIONS.has(permission)
  );
  targetSession.setDevicePermissionHandler?.(() => false);
};

export const redactSensitiveText = (input: string): string =>
  input
    .replaceAll(BEARER_PATTERN, "Bearer [REDACTED]")
    .replaceAll(TOKEN_KV_PATTERN, "$<prefix>[REDACTED]")
    .replaceAll(KNOWN_API_KEY_PATTERN, "[REDACTED]")
    .replaceAll(STANDALONE_HEX_TOKEN_PATTERN, "[REDACTED]");

const isHostileNodeFlag = (token: string): boolean => {
  const lower = token.toLowerCase();
  if (HOSTILE_NODE_SHORT_FLAGS.has(lower)) {
    return true;
  }
  return HOSTILE_NODE_FLAG_PREFIXES.some(
    (prefix) => lower === prefix || lower.startsWith(`${prefix}=`)
  );
};

const sanitizeNodeOptions = (raw: string): string | undefined => {
  const tokens = raw.trim().split(/\s+/u).filter(Boolean);
  const kept: string[] = [];

  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (token === undefined) {
      continue;
    }
    if (isHostileNodeFlag(token)) {
      const lower = token.toLowerCase();
      if (!lower.includes("=") && FLAGS_WITH_SEPARATE_VALUE.has(lower)) {
        index += 1;
      }
      continue;
    }
    kept.push(token);
  }

  return kept.length > 0 ? kept.join(" ") : undefined;
};

export const sanitizeChildEnv = (env: NodeJS.ProcessEnv): NodeJS.ProcessEnv => {
  const sanitized: NodeJS.ProcessEnv = {};

  for (const [key, value] of Object.entries(env)) {
    if (key.trim().length === 0 || value === undefined) {
      continue;
    }
    const lowerKey = key.toLowerCase();
    if (STRIPPED_ENV_KEYS.has(lowerKey)) {
      continue;
    }
    if (lowerKey === "node_options") {
      const cleaned = sanitizeNodeOptions(value);
      if (cleaned !== undefined) {
        sanitized[key] = cleaned;
      }
      continue;
    }
    sanitized[key] = value;
  }

  return sanitized;
};
