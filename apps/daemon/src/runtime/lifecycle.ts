import type { DaemonInstanceId } from "@maltor/contract";
import type { Logger } from "pino";

import type { SystemMetaRepository } from "#infrastructure/sqlite/client";

export interface ReconciliationHook {
  name: string;
  run: () => Promise<void> | void;
}

const runHooksSequentially = async (
  hooks: readonly ReconciliationHook[],
  index: number,
  logger: Logger
): Promise<void> => {
  const hook = hooks[index];
  if (!hook) {
    return;
  }
  logger.debug({ hook: hook.name }, "running startup reconciliation");
  await hook.run();
  await runHooksSequentially(hooks, index + 1, logger);
};

export const runStartupReconciliation = async (options: {
  hooks: readonly ReconciliationHook[];
  systemMeta: SystemMetaRepository;
  daemonInstanceId: DaemonInstanceId;
  logger: Logger;
}): Promise<void> => {
  await runHooksSequentially(options.hooks, 0, options.logger);

  const now = new Date().toISOString();
  options.systemMeta.set("last_boot_at", now, now);
  options.systemMeta.set(
    "last_daemon_instance_id",
    options.daemonInstanceId,
    now
  );
};

export interface ShutdownSteps {
  stopPublishers: () => void;
  closeWsHub: () => Promise<void> | void;
  closeMcp: () => Promise<void>;
  closeAcpConnections: () => Promise<void>;
  destroyAllPtys: () => void;
  reapProcesses: () => Promise<void>;
  closeHttpServer: () => Promise<void>;
  closeDb: () => void;
  cleanupRuntimeMetadata: () => void;
  releaseLock: () => void;
  flushLogger: () => Promise<void>;
  logger: Logger;
}

export interface LifecycleController {
  isReady: () => boolean;
  markReady: () => void;
  shutdown: (reason: string) => Promise<void>;
}

const runStepSafely = async (
  logger: Logger,
  stepName: string,
  fn: () => Promise<void> | void
): Promise<void> => {
  try {
    await fn();
  } catch (error) {
    logger.warn({ step: stepName, err: error }, "shutdown step failed");
  }
};

export const createLifecycleController = (
  steps: ShutdownSteps
): LifecycleController => {
  let ready = false;
  let shutdownPromise: Promise<void> | null = null;

  const performShutdown = async (reason: string): Promise<void> => {
    // Phase 1: Drain readiness, streams, MCP, ACP, PTYs, and child process trees.
    ready = false;
    steps.logger.info({ reason }, "starting daemon shutdown phase 1");

    await runStepSafely(steps.logger, "stopPublishers", steps.stopPublishers);
    await runStepSafely(steps.logger, "closeWsHub", steps.closeWsHub);
    await runStepSafely(steps.logger, "closeMcp", steps.closeMcp);
    await runStepSafely(
      steps.logger,
      "closeAcpConnections",
      steps.closeAcpConnections
    );
    await runStepSafely(steps.logger, "destroyAllPtys", steps.destroyAllPtys);
    await runStepSafely(steps.logger, "reapProcesses", steps.reapProcesses);

    // Phase 2: Close HTTP server, SQLite, runtime metadata, lock, and flush logs.
    steps.logger.info({ reason }, "starting daemon shutdown phase 2");
    await runStepSafely(steps.logger, "closeHttpServer", steps.closeHttpServer);
    await runStepSafely(steps.logger, "closeDb", steps.closeDb);
    await runStepSafely(
      steps.logger,
      "cleanupRuntimeMetadata",
      steps.cleanupRuntimeMetadata
    );
    await runStepSafely(steps.logger, "releaseLock", steps.releaseLock);
    await runStepSafely(steps.logger, "flushLogger", steps.flushLogger);
  };

  return {
    isReady: () => ready,
    markReady: () => {
      if (!shutdownPromise) {
        ready = true;
      }
    },
    shutdown: async (reason: string): Promise<void> => {
      shutdownPromise ??= performShutdown(reason);
      await shutdownPromise;
    },
  };
};
