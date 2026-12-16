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
      log.info(message, ...args);
    },
    warn: (message, ...args) => {
      log.warn(message, ...args);
    },
    error: (message, ...args) => {
      log.error(message, ...args);
    },
    debug: (message, ...args) => {
      log.debug(message, ...args);
    },
  };
};
