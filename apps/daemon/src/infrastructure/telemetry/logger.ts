import { EventEmitter, once } from "node:events";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import type { DestinationStream, LevelWithSilent, Logger } from "pino";
import pino from "pino";

import { getLogContext } from "./context";

export type DaemonLogMode = "development" | "production" | "test";

export interface CreateLoggerOptions {
  mode: DaemonLogMode;
  dataDir: string;
  daemonInstanceId: string;
  level?: LevelWithSilent;
  logToFile?: boolean;
  destination?: DestinationStream;
}

export interface ManagedLogger {
  logger: Logger;
  flushAndClose: () => Promise<void>;
}

const REDACT_PATHS = [
  "req.headers.authorization",
  "headers.authorization",
  "authorization",
  "token",
  "*.token",
];

const tryCallMethod = (target: object, methodName: string): boolean => {
  const fn: unknown = Reflect.get(target, methodName);
  if (typeof fn === "function") {
    Reflect.apply(fn, target, []);
    return true;
  }
  return false;
};

const closeTransportStream = async (stream: object): Promise<void> => {
  tryCallMethod(stream, "flushSync");
  if (stream instanceof EventEmitter) {
    const controller = new AbortController();
    try {
      const waitClose = once(stream, "close", {
        signal: controller.signal,
      }).catch(() => {
        // Ignore abort when timeout elapses first.
      });
      const ended = tryCallMethod(stream, "end");
      if (ended) {
        const timeout = delay(1000, undefined, {
          signal: controller.signal,
          ref: false,
        }).catch(() => {
          // Ignore abort when stream closes first.
        });
        await Promise.race([waitClose, timeout]);
      }
    } finally {
      controller.abort();
    }
    return;
  }
  tryCallMethod(stream, "end");
};

export const createLogger = (options: CreateLoggerOptions): ManagedLogger => {
  const defaultLevel: LevelWithSilent =
    options.mode === "test" ? "silent" : "info";
  const level = options.level ?? defaultLevel;

  const baseOptions: pino.LoggerOptions = {
    level,
    base: {
      service: "maltord",
      daemonInstanceId: options.daemonInstanceId,
    },
    redact: {
      paths: REDACT_PATHS,
      censor: "[REDACTED]",
    },
    mixin: () => ({ ...getLogContext() }),
  };

  if (options.destination) {
    const { destination } = options;
    const logger = pino(baseOptions, destination);
    return {
      logger,
      flushAndClose: async () => {
        tryCallMethod(destination, "flushSync");
        await Promise.resolve();
      },
    };
  }

  const useFileTransport =
    options.mode !== "test" && (options.logToFile ?? true);

  if (useFileTransport) {
    const rollOptions = {
      file: path.join(options.dataDir, "logs", "daemon.log"),
      frequency: "daily",
      limit: { count: 7 },
      mkdir: true,
    };

    const devTargets: pino.TransportTargetOptions[] = [
      {
        target: "pino-roll",
        ...(level === "silent" ? {} : { level }),
        options: rollOptions,
      },
      {
        target: "pino/file",
        ...(level === "silent" ? {} : { level }),
        options: {
          destination: 1,
        },
      },
    ];

    const transport: DestinationStream =
      options.mode === "development"
        ? pino.transport({ targets: devTargets })
        : pino.transport({
            target: "pino-roll",
            options: rollOptions,
          });

    const logger = pino(baseOptions, transport);
    return {
      logger,
      flushAndClose: async () => {
        await closeTransportStream(transport);
      },
    };
  }

  const syncDest = pino.destination({ sync: true });
  const logger = pino(baseOptions, syncDest);
  return {
    logger,
    flushAndClose: async () => {
      syncDest.flushSync();
      await Promise.resolve();
    },
  };
};
