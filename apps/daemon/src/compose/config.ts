import type { Logger } from "pino";

import type { ManagedLogger } from "#infrastructure/telemetry/logger";
import { createLogger } from "#infrastructure/telemetry/logger";
import type { DaemonConfigInput, ResolvedDaemonConfig } from "#runtime/env";
import { resolveDaemonConfig } from "#runtime/env";

export interface ComposedConfig {
  config: ResolvedDaemonConfig;
  logger: Logger;
  managedLogger: ManagedLogger;
}

export const composeConfig = (
  input: DaemonConfigInput = {}
): ComposedConfig => {
  const config = resolveDaemonConfig(input);
  const managedLogger = createLogger({
    mode: config.mode,
    dataDir: config.dataDir,
    daemonInstanceId: config.daemonInstanceId,
    level: config.logLevel,
    logToFile: config.logToFile,
  });

  return {
    config,
    logger: managedLogger.logger,
    managedLogger,
  };
};
