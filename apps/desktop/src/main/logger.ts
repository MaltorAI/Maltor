import crypto from "node:crypto";

import log from "electron-log/main";

import { redactSensitiveText } from "./security";

export interface DesktopLogger {
  info: (message: string, meta?: Record<string, unknown>) => void;
  warn: (message: string, meta?: Record<string, unknown>) => void;
  error: (message: string, meta?: Record<string, unknown>) => void;
}

const redactValue = (value: unknown, seen: WeakSet<object>): unknown => {
  if (typeof value === "string") {
    return redactSensitiveText(value);
  }
  if (value instanceof Error) {
    return {
      name: value.name,
      message: redactSensitiveText(value.message),
      ...(value.stack === undefined
        ? {}
        : { stack: redactSensitiveText(value.stack) }),
    };
  }
  if (Array.isArray(value)) {
    if (seen.has(value)) {
      return "[Circular]";
    }
    seen.add(value);
    return value.map((item) => redactValue(item, seen));
  }
  if (typeof value === "object" && value !== null) {
    if (seen.has(value)) {
      return "[Circular]";
    }
    seen.add(value);
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value)) {
      out[key] = redactValue(entry, seen);
    }
    return out;
  }
  return value;
};

const redactMeta = (
  meta: Record<string, unknown> | undefined
): Record<string, unknown> | undefined => {
  if (meta === undefined) {
    return undefined;
  }
  const seen = new WeakSet<object>([meta]);
  const redacted: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(meta)) {
    redacted[key] = redactValue(value, seen);
  }
  return redacted;
};

let defaultLoggerInitialized = false;

const attachRedactionHook = (target: typeof log): void => {
  target.hooks.push((message) => ({
    ...message,
    data: message.data.map((entry: unknown) =>
      redactValue(entry, new WeakSet<object>())
    ),
  }));
};

export const createDesktopLogger = (logFilePath?: string): DesktopLogger => {
  let target = log;

  if (logFilePath !== undefined && logFilePath.trim().length > 0) {
    const resolvedPath = logFilePath.trim();
    const isolated = log.create({
      logId: `maltor-desktop-${crypto.randomUUID()}`,
    });
    isolated.transports.file.resolvePathFn = () => resolvedPath;
    isolated.transports.file.sync = true;
    isolated.transports.console.level = false;
    attachRedactionHook(isolated);
    target = isolated;
  } else if (!defaultLoggerInitialized) {
    defaultLoggerInitialized = true;
    try {
      log.initialize();
    } catch {
      // Allow logger usage outside a live Electron app lifecycle (for example, unit tests).
    }
    attachRedactionHook(log);
  }

  return {
    info: (message, meta) => {
      const safeMessage = redactSensitiveText(message);
      const safeMeta = redactMeta(meta);
      if (safeMeta === undefined) {
        target.info(safeMessage);
      } else {
        target.info(safeMessage, safeMeta);
      }
    },
    warn: (message, meta) => {
      const safeMessage = redactSensitiveText(message);
      const safeMeta = redactMeta(meta);
      if (safeMeta === undefined) {
        target.warn(safeMessage);
      } else {
        target.warn(safeMessage, safeMeta);
      }
    },
    error: (message, meta) => {
      const safeMessage = redactSensitiveText(message);
      const safeMeta = redactMeta(meta);
      if (safeMeta === undefined) {
        target.error(safeMessage);
      } else {
        target.error(safeMessage, safeMeta);
      }
    },
  };
};
