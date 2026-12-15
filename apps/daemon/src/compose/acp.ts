import type { Logger } from "pino";

import type {
  AgentConnection,
  AgentDriver,
  AgentSpawnSpec,
} from "#infrastructure/acp/driver";
import { createAcpV1Driver } from "#infrastructure/acp/v1/driver";
import { ProcessRegistry } from "#infrastructure/process/process-group";
import { PtyPool } from "#infrastructure/pty/pty-pool";
import type { ResolvedDaemonConfig } from "#runtime/env";

export interface ComposedAcp {
  processRegistry: ProcessRegistry;
  ptyPool: PtyPool;
  acpV1Driver: AgentDriver;
  closeAllConnections: () => Promise<void>;
}

export const composeAcp = (
  config: ResolvedDaemonConfig,
  logger: Logger
): ComposedAcp => {
  const processRegistry = new ProcessRegistry();
  const ptyPool = new PtyPool({ logger });
  const activeConnections = new Set<AgentConnection>();

  const rawDriver = createAcpV1Driver({
    daemonInstanceId: config.daemonInstanceId,
    processRegistry,
    logger,
    defaultClientVersion: config.version,
  });

  const trackedDriver: AgentDriver = {
    protocolName: rawDriver.protocolName,
    connect: async (spec: AgentSpawnSpec): Promise<AgentConnection> => {
      const conn = await rawDriver.connect(spec);
      activeConnections.add(conn);
      const originalClose = conn.close;
      const wrapped: AgentConnection = {
        ...conn,
        close: async (graceMs?: number) => {
          activeConnections.delete(wrapped);
          await originalClose(graceMs);
        },
      };
      activeConnections.delete(conn);
      activeConnections.add(wrapped);
      return wrapped;
    },
  };

  const closeAllConnections = async (): Promise<void> => {
    const snapshot = [...activeConnections];
    activeConnections.clear();
    await Promise.allSettled(
      snapshot.map(async (conn) => {
        await conn.close();
      })
    );
  };

  return {
    processRegistry,
    ptyPool,
    acpV1Driver: trackedDriver,
    closeAllConnections,
  };
};
