import type {
  AgentConnection,
  AgentDriver,
  AgentSpawnSpec,
} from "@maltor/agents";
import { createAcpV1Driver } from "@maltor/agents";
import type { Thread } from "@maltor/contract";
import { DomainError } from "@maltor/contract";
import { createProcessSpawner, ProcessRegistry } from "@maltor/process";
import type { Logger } from "pino";

import type {
  AgentSessionLease,
  AgentSessionProvider,
} from "#features/runs/index";
import { PtyPool } from "#infrastructure/pty/pool";
import type { ResolvedDaemonConfig } from "#runtime/env";

export type AgentSpawnSpecResolver = (context: {
  thread: Thread;
  cwd: string;
}) => Omit<AgentSpawnSpec, "onPermissionRequest">;

export interface ComposeAcpOptions {
  config: ResolvedDaemonConfig;
  logger: Logger;
  agentDriver?: AgentDriver;
  resolveAgentSpawnSpec?: AgentSpawnSpecResolver;
  agentSessionProvider?: AgentSessionProvider;
}

export interface ComposedAcp {
  processRegistry: ProcessRegistry;
  ptyPool: PtyPool;
  acpV1Driver: AgentDriver;
  sessionProvider: AgentSessionProvider;
  closeAllConnections: () => Promise<void>;
}

const parseEnvArgs = (rawArgs: string | undefined): string[] => {
  if (rawArgs === undefined || rawArgs.trim().length === 0) {
    return [];
  }
  const trimmed = rawArgs.trim();
  if (trimmed.startsWith("[")) {
    const parsed: unknown = JSON.parse(trimmed);
    if (
      Array.isArray(parsed) &&
      parsed.every((item) => typeof item === "string")
    ) {
      return parsed;
    }
  }
  return trimmed.split(/\s+/u).filter((part) => part.length > 0);
};

const defaultResolveAgentSpawnSpec: AgentSpawnSpecResolver = ({
  thread,
  cwd,
}) => {
  const command = process.env.MALTOR_ACP_COMMAND?.trim();
  if (command === undefined || command.length === 0) {
    throw new DomainError({
      code: "DAEMON_UNAVAILABLE",
      message: `No ACP v1 agent command configured for driver "${thread.agentDriver}". Set MALTOR_ACP_COMMAND or inject resolveAgentSpawnSpec.`,
      retryable: false,
    });
  }
  return {
    command,
    args: parseEnvArgs(process.env.MALTOR_ACP_ARGS),
    cwd,
  };
};

export const composeAcp = (options: ComposeAcpOptions): ComposedAcp => {
  const { config, logger } = options;
  const processRegistry = new ProcessRegistry();
  const ptyPool = new PtyPool({ logger });
  const activeConnections = new Set<AgentConnection>();

  const rawDriver =
    options.agentDriver ??
    createAcpV1Driver({
      daemonInstanceId: config.daemonInstanceId,
      processSpawner: createProcessSpawner(processRegistry),
      logger,
      defaultClientVersion: config.version,
    });

  const trackedDriver: AgentDriver = {
    protocolName: rawDriver.protocolName,
    connect: async (spec: AgentSpawnSpec): Promise<AgentConnection> => {
      const conn = await rawDriver.connect(spec);
      const originalClose = conn.close;
      const wrapped: AgentConnection = {
        ...conn,
        close: async (graceMs?: number) => {
          activeConnections.delete(wrapped);
          await originalClose(graceMs);
        },
      };
      activeConnections.add(wrapped);
      return wrapped;
    },
  };

  const resolveSpawnSpec =
    options.resolveAgentSpawnSpec ?? defaultResolveAgentSpawnSpec;

  const defaultSessionProvider: AgentSessionProvider = async (
    context
  ): Promise<AgentSessionLease> => {
    const cwd = context.projectDirectories[0] ?? process.cwd();
    const baseSpec = resolveSpawnSpec({
      thread: context.thread,
      cwd,
    });
    const sessionCwd = baseSpec.cwd ?? cwd;

    const connection = await trackedDriver.connect({
      ...baseSpec,
      cwd: sessionCwd,
      onPermissionRequest: context.onPermissionRequest,
    });

    try {
      const session = await connection.createSession({
        cwd: sessionCwd,
      });
      return {
        session,
        close: async () => {
          await connection.close();
        },
      };
    } catch (error) {
      await connection.close();
      throw error;
    }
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
    sessionProvider: options.agentSessionProvider ?? defaultSessionProvider,
    closeAllConnections,
  };
};
