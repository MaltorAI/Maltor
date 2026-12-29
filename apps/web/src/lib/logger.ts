const BEARER_PATTERN = /\bBearer\s+(?!token\b)[^\s"',}]+/giu;
const TOKEN_KV_PATTERN =
  /(?<prefix>\b(?:MALTOR_AUTH_TOKEN|MALTOR_SESSION_TOKEN|MALTOR_MCP_TOKEN|authToken|sessionToken|apiKey|api_key|authorization|password|secret|token)\s*[:=]\s*["']?)(?!Bearer\b)(?<secret>[^\s"',}]+)/giu;
const STANDALONE_HEX_TOKEN_PATTERN =
  /(?<![0-9a-fA-F-])[0-9a-fA-F]{32,}(?![0-9a-fA-F-])/gu;

/** Redacts Bearer headers, key/value secrets, and standalone 256-bit hex tokens before logging. */
export const redactWebLogText = (input: string): string =>
  input
    .replaceAll(BEARER_PATTERN, "Bearer [REDACTED]")
    .replaceAll(TOKEN_KV_PATTERN, "$<prefix>[REDACTED]")
    .replaceAll(STANDALONE_HEX_TOKEN_PATTERN, "[REDACTED]");

const sanitizeMetaValue = (value: unknown): unknown => {
  if (typeof value === "string") {
    return redactWebLogText(value);
  }
  if (value instanceof Error) {
    return {
      name: value.name,
      message: redactWebLogText(value.message),
    };
  }
  return value;
};

const sanitizeMeta = (
  meta: Record<string, unknown> | undefined
): Record<string, unknown> | undefined => {
  if (meta === undefined) {
    return undefined;
  }
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(meta)) {
    out[key] = sanitizeMetaValue(value);
  }
  return out;
};

export interface WebLogger {
  warn: (message: string, meta?: Record<string, unknown>) => void;
  error: (message: string, meta?: Record<string, unknown>) => void;
}

const isTestEnv = (): boolean =>
  typeof import.meta.env === "object" && import.meta.env.MODE === "test";

/** Single sanitized frontend logging sink replacing silent catch blocks across `apps/web`. */
export const webLogger: WebLogger = {
  warn: (message, meta) => {
    if (isTestEnv()) {
      return;
    }
    const safeMessage = `[maltor:web] ${redactWebLogText(message)}`;
    const safeMeta = sanitizeMeta(meta);
    if (safeMeta === undefined) {
      // oxlint-disable-next-line no-console -- Sole sanitized frontend warning sink.
      console.warn(safeMessage);
    } else {
      // oxlint-disable-next-line no-console -- Sole sanitized frontend warning sink.
      console.warn(safeMessage, safeMeta);
    }
  },
  error: (message, meta) => {
    if (isTestEnv()) {
      return;
    }
    const safeMessage = `[maltor:web] ${redactWebLogText(message)}`;
    const safeMeta = sanitizeMeta(meta);
    if (safeMeta === undefined) {
      // oxlint-disable-next-line no-console -- Sole sanitized frontend error sink.
      console.error(safeMessage);
    } else {
      // oxlint-disable-next-line no-console -- Sole sanitized frontend error sink.
      console.error(safeMessage, safeMeta);
    }
  },
};
