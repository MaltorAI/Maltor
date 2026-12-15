import { once } from "node:events";
import { Server as HttpServer } from "node:http";
import type { AddressInfo } from "node:net";

import type { ServerType } from "@hono/node-server";
import { createAdaptorServer } from "@hono/node-server";
import type { DaemonInstanceId, SystemCapabilities } from "@maltor/contract";
import type { Hono } from "hono";
import type { Logger } from "pino";

import type { WsHub } from "#host/ws";
import type { AgentDriver } from "#infrastructure/acp/driver";
import type { OriginHostPolicy } from "#infrastructure/auth/origin-host";
import type { TokenStore } from "#infrastructure/auth/token";
import type { ProcessRegistry } from "#infrastructure/process/process-group";
import type { PtyPool } from "#infrastructure/pty/pty-pool";
import type { SystemMetaRepository } from "#infrastructure/sqlite/client";
import type { DaemonConfigInput, ResolvedDaemonConfig } from "#runtime/env";
import { removeOwnedRuntimeMetadata, writeRuntimeMetadata } from "#runtime/env";
import type { ReconciliationHook } from "#runtime/lifecycle";
import {
  createLifecycleController,
  runStartupReconciliation,
} from "#runtime/lifecycle";
import type { DaemonLockHandle } from "#runtime/lock";
import { acquireDaemonLock } from "#runtime/lock";

import type { ComposedAcp } from "./acp";
import { composeAcp } from "./acp";
import { composeAuth } from "./auth";
import { composeConfig } from "./config";
import { composeDb } from "./db";
import type { ComposedHttp } from "./http";
import { composeHttp } from "./http";
import type { ComposedWs } from "./ws";
import { composeWs } from "./ws";

export interface DaemonOptions extends DaemonConfigInput {
  reconciliationHooks?: readonly ReconciliationHook[];
}

export interface DaemonHandle {
  readonly config: ResolvedDaemonConfig;
  readonly daemonInstanceId: DaemonInstanceId;
  readonly host: string;
  readonly port: number;
  readonly baseUrl: string;
  readonly wsUrl: string;
  readonly token: string;
  readonly capabilities: SystemCapabilities;
  readonly app: Hono;
  readonly wsHub: WsHub;
  readonly ptyPool: PtyPool;
  readonly acpV1Driver: AgentDriver;
  readonly processRegistry: ProcessRegistry;
  readonly tokenStore: TokenStore;
  readonly originHostPolicy: OriginHostPolicy;
  readonly systemMeta: SystemMetaRepository;
  readonly logger: Logger;
  readonly runtimeMetadataPath: string | null;
  stop: (reason?: string) => Promise<void>;
}

const noop = (): void => {
  // Intentional no-op placeholder.
};

const formatHostForUrl = (host: string): string =>
  host.includes(":") && !host.startsWith("[") ? `[${host}]` : host;

const listenServer = async (
  server: ServerType,
  host: string,
  port: number
): Promise<AddressInfo> => {
  const ready = once(server, "listening");
  server.listen(port, host);
  await ready;
  const addr = server.address();
  if (addr === null || typeof addr === "string") {
    throw new Error("Unexpected server address type");
  }
  return addr;
};

const closeHttpServerSafely = async (server: ServerType): Promise<void> => {
  if (!server.listening) {
    return;
  }
  const closed = once(server, "close");
  server.close();
  if (
    "closeAllConnections" in server &&
    typeof server.closeAllConnections === "function"
  ) {
    server.closeAllConnections();
  }
  await closed;
};

const runCleanupStepSafely = async (
  logger: Logger,
  stepName: string,
  fn: () => Promise<void> | void
): Promise<void> => {
  try {
    await fn();
  } catch (cleanupError) {
    logger.warn(
      { step: stepName, err: cleanupError },
      "startup failure cleanup step failed"
    );
  }
};

export const startDaemon = async (
  options: DaemonOptions = {}
): Promise<DaemonHandle> => {
  const startedAtMs = Date.now();
  const startedAtIso = new Date(startedAtMs).toISOString();

  const { config, logger, managedLogger } = composeConfig(options);

  let lock: DaemonLockHandle | null = null;
  let dbClosed = false;
  let closeDbSafely: () => void = noop;
  let acpModule: ComposedAcp | null = null;
  let wsModule: ComposedWs | null = null;
  let httpModule: ComposedHttp | null = null;
  let server: ServerType | null = null;
  let runtimeMetadataPath: string | null = null;

  try {
    lock = acquireDaemonLock(config.dataDir, config.daemonInstanceId);

    const dbModule = await composeDb(config, logger);
    closeDbSafely = () => {
      if (!dbClosed) {
        dbClosed = true;
        dbModule.close();
      }
    };

    const authModule = composeAuth(config);
    const composedAcp = composeAcp(config, logger);
    acpModule = composedAcp;
    const composedWs = composeWs({
      config,
      originHostPolicy: authModule.originHostPolicy,
      tokenStore: authModule.tokenStore,
      ptyPool: composedAcp.ptyPool,
      logger,
      startedAtMs,
    });
    wsModule = composedWs;

    let readyFlag = false;
    const composedHttp = composeHttp({
      config,
      originHostPolicy: authModule.originHostPolicy,
      tokenStore: authModule.tokenStore,
      isReady: () => readyFlag,
      logger,
    });
    httpModule = composedHttp;

    await runStartupReconciliation({
      hooks: options.reconciliationHooks ?? [],
      systemMeta: dbModule.systemMeta,
      daemonInstanceId: config.daemonInstanceId,
      logger,
    });

    const adaptorServer = createAdaptorServer({
      fetch: composedHttp.httpHost.app.fetch,
    });
    server = adaptorServer;

    if (adaptorServer instanceof HttpServer) {
      adaptorServer.on("upgrade", (request, socket, head) => {
        composedWs.wsHub.handleUpgrade(request, socket, head);
      });
    }

    const boundAddress = await listenServer(
      adaptorServer,
      config.host,
      config.port
    );
    const boundPort = boundAddress.port;

    authModule.originHostPolicy.updateBoundAddress(config.host, boundPort);

    const urlHost = formatHostForUrl(config.host);
    const baseUrl = `http://${urlHost}:${boundPort}`;
    const wsUrl = `ws://${urlHost}:${boundPort}/ws`;

    if (config.mode === "development") {
      runtimeMetadataPath = writeRuntimeMetadata(config.dataDir, {
        baseUrl,
        host: config.host,
        port: boundPort,
        token: config.sessionToken,
        daemonInstanceId: config.daemonInstanceId,
        pid: process.pid,
        startedAt: startedAtIso,
      });
    }

    const ownedLock = lock;
    const ownedRuntimeMetadataPath = runtimeMetadataPath;
    const lifecycle = createLifecycleController({
      stopPublishers: () => {
        composedWs.stopPublishers();
        composedWs.disposeBridge();
      },
      closeWsHub: async () => {
        await composedWs.wsHub.close();
      },
      closeMcp: async () => {
        await composedHttp.httpHost.closeMcp();
      },
      closeAcpConnections: async () => {
        await composedAcp.closeAllConnections();
      },
      destroyAllPtys: () => {
        composedAcp.ptyPool.destroyAll();
      },
      reapProcesses: async () => {
        await composedAcp.processRegistry.reapAll();
      },
      closeHttpServer: async () => {
        await closeHttpServerSafely(adaptorServer);
      },
      closeDb: closeDbSafely,
      cleanupRuntimeMetadata: () => {
        if (ownedRuntimeMetadataPath !== null) {
          removeOwnedRuntimeMetadata(config.dataDir, config.daemonInstanceId);
        }
      },
      releaseLock: () => {
        ownedLock.release();
      },
      flushLogger: async () => {
        await managedLogger.flushAndClose();
      },
      logger,
    });

    lifecycle.markReady();
    readyFlag = lifecycle.isReady();

    const stop = async (reason = "manual"): Promise<void> => {
      readyFlag = false;
      await lifecycle.shutdown(reason);
    };

    composedWs.startPublishers();

    logger.info(
      {
        host: config.host,
        port: boundPort,
        mode: config.mode,
        webStatic: composedHttp.httpHost.capabilities.webStatic,
      },
      "maltord started"
    );

    return {
      config,
      daemonInstanceId: config.daemonInstanceId,
      host: config.host,
      port: boundPort,
      baseUrl,
      wsUrl,
      token: config.sessionToken,
      capabilities: composedHttp.httpHost.capabilities,
      app: composedHttp.httpHost.app,
      wsHub: composedWs.wsHub,
      ptyPool: composedAcp.ptyPool,
      acpV1Driver: composedAcp.acpV1Driver,
      processRegistry: composedAcp.processRegistry,
      tokenStore: authModule.tokenStore,
      originHostPolicy: authModule.originHostPolicy,
      systemMeta: dbModule.systemMeta,
      logger,
      runtimeMetadataPath: ownedRuntimeMetadataPath,
      stop,
    };
  } catch (error) {
    if (wsModule !== null) {
      const wsToClean = wsModule;
      await runCleanupStepSafely(logger, "stopPublishers", () => {
        wsToClean.stopPublishers();
        wsToClean.disposeBridge();
      });
      await runCleanupStepSafely(logger, "closeWsHub", async () => {
        await wsToClean.wsHub.close();
      });
    }
    if (httpModule !== null) {
      const httpToClean = httpModule;
      await runCleanupStepSafely(logger, "closeMcp", async () => {
        await httpToClean.httpHost.closeMcp();
      });
    }
    if (acpModule !== null) {
      const acpToClean = acpModule;
      await runCleanupStepSafely(logger, "closeAcpConnections", async () => {
        await acpToClean.closeAllConnections();
      });
      await runCleanupStepSafely(logger, "destroyAllPtys", () => {
        acpToClean.ptyPool.destroyAll();
      });
      await runCleanupStepSafely(logger, "reapProcesses", async () => {
        await acpToClean.processRegistry.reapAll();
      });
    }
    if (server !== null) {
      const serverToClean = server;
      await runCleanupStepSafely(logger, "closeHttpServer", async () => {
        await closeHttpServerSafely(serverToClean);
      });
    }
    if (runtimeMetadataPath !== null) {
      await runCleanupStepSafely(logger, "cleanupRuntimeMetadata", () => {
        removeOwnedRuntimeMetadata(config.dataDir, config.daemonInstanceId);
      });
    }
    await runCleanupStepSafely(logger, "closeDb", closeDbSafely);
    if (lock !== null) {
      const lockToClean = lock;
      await runCleanupStepSafely(logger, "releaseLock", () => {
        lockToClean.release();
      });
    }
    await runCleanupStepSafely(logger, "flushLogger", async () => {
      await managedLogger.flushAndClose();
    });
    throw error;
  }
};
