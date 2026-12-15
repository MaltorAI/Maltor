import log from "electron-log/main";

import { redactSensitiveText } from "./security";

const redactLogValue = (value: unknown): unknown => {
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
  return value;
};

export interface DesktopLogger {
  info: (message: string, ...args: unknown[]) => void;
  warn: (message: string, ...args: unknown[]) => void;
  error: (message: string, ...args: unknown[]) => void;
  debug: (message: string, ...args: unknown[]) => void;
}

let initialized = false;

export const initDesktopLogger = (): DesktopLogger => {
  if (!initialized) {
    initialized = true;
    try {
      log.initialize();
    } catch {
      // Allow logger usage outside a live Electron app lifecycle (for example, unit tests).
    }
    log.hooks.push((message) => ({
      ...message,
      data: message.data.map(redactLogValue),
    }));
  }

  return {
    info: (message, ...args) => {
      log.info(redactSensitiveText(message), ...args.map(redactLogValue));
    },
    warn: (message, ...args) => {
      log.warn(redactSensitiveText(message), ...args.map(redactLogValue));
    },
    error: (message, ...args) => {
      log.error(redactSensitiveText(message), ...args.map(redactLogValue));
    },
    debug: (message, ...args) => {
      log.debug(redactSensitiveText(message), ...args.map(redactLogValue));
    },
  };
};
