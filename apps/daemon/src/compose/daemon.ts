import { once } from "node:events";
import { Server as HttpServer } from "node:http";
import type { AddressInfo } from "node:net";

import type { ServerType } from "@hono/node-server";
import { createAdaptorServer } from "@hono/node-server";
import type { DaemonInstanceId, SystemCapabilities } from "@maltor/contract";
import type { Hono } from "hono";
import type { Logger } from "pino";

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
import type { WsHub } from "#transport/ws";

import type { ComposedAcp } from "./acp";
import { composeAcp } from "./acp";
import { composeAuth } from "./auth";
import { composeConfig } from "./config";
import type { ComposedDb } from "./db";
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

export const startDaemon = async (
  options: DaemonOptions = {}
): Promise<DaemonHandle> => {
  const startedAtMs = Date.now();
  const startedAtIso = new Date(startedAtMs).toISOString();

  const { config, logger, managedLogger } = composeConfig(options);

  let lock: DaemonLockHandle | null = null;
  let dbModule: ComposedDb | null = null;
  let acpModule: ComposedAcp | null = null;
  let wsModule: ComposedWs | null = null;
  let httpModule: ComposedHttp | null = null;
  let server: ServerType | null = null;
  let runtimeMetadataPath: string | null = null;

  const lifecycle = createLifecycleController({
    stopPublishers: () => {
      wsModule?.stopPublishers();
      wsModule?.disposeBridge();
    },
    closeWsHub: async () => {
      await wsModule?.wsHub.close();
    },
    closeMcp: async () => {
      await httpModule?.httpHost.closeMcp();
    },
    closeAcpConnections: async () => {
      await acpModule?.closeAllConnections();
    },
    destroyAllPtys: () => {
      acpModule?.ptyPool.destroyAll();
    },
    reapProcesses: async () => {
      await acpModule?.processRegistry.reapAll();
    },
    closeHttpServer: async () => {
      if (server !== null) {
        await closeHttpServerSafely(server);
      }
    },
    closeDb: () => {
      dbModule?.close();
    },
    cleanupRuntimeMetadata: () => {
      if (runtimeMetadataPath !== null) {
        removeOwnedRuntimeMetadata(config.dataDir, config.daemonInstanceId);
      }
    },
    releaseLock: () => {
      lock?.release();
    },
    flushLogger: async () => {
      await managedLogger.flushAndClose();
    },
    logger,
  });

  try {
    lock = acquireDaemonLock(config.dataDir, config.daemonInstanceId);

    const composedDb = await composeDb(config, logger);
    dbModule = composedDb;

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

    const composedHttp = composeHttp({
      config,
      originHostPolicy: authModule.originHostPolicy,
      tokenStore: authModule.tokenStore,
      isReady: () => lifecycle.isReady(),
      logger,
    });
    httpModule = composedHttp;

    await runStartupReconciliation({
      hooks: options.reconciliationHooks ?? [],
      systemMeta: composedDb.systemMeta,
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

    lifecycle.markReady();

    const stop = async (reason = "manual"): Promise<void> => {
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
      systemMeta: composedDb.systemMeta,
      logger,
      runtimeMetadataPath,
      stop,
    };
  } catch (error) {
    await lifecycle.shutdown("startup_failed");
    throw error;
  }
};
