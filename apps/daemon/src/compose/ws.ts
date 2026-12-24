import type { ThreadEvent, WsServerEventEnvelope } from "@maltor/contract";
import type { Logger } from "pino";

import type { OriginHostPolicy } from "#infrastructure/auth/origin-host";
import type { TokenStore } from "#infrastructure/auth/token";
import type { PtyPool } from "#infrastructure/pty/pool";
import type { ResolvedDaemonConfig } from "#runtime/env";
import type { WsHub } from "#transport/ws";
import { createWsHub } from "#transport/ws";

export interface ComposedWs {
  wsHub: WsHub;
  publishThreadEvent: (event: ThreadEvent) => WsServerEventEnvelope;
  startPublishers: () => void;
  stopPublishers: () => void;
  disposeBridge: () => void;
}

export const composeWs = (options: {
  config: ResolvedDaemonConfig;
  originHostPolicy: OriginHostPolicy;
  tokenStore: TokenStore;
  ptyPool: PtyPool;
  logger: Logger;
  startedAtMs: number;
  getActiveRunCount?: () => number;
  getPendingApprovalCount?: () => number;
}): ComposedWs => {
  const wsHub = createWsHub({
    daemonInstanceId: options.config.daemonInstanceId,
    originHostPolicy: options.originHostPolicy,
    tokenStore: options.tokenStore,
    logger: options.logger,
    ringCapacity: options.config.wsRingCapacity,
    authTimeoutMs: options.config.wsAuthTimeoutMs,
    ptyCoalesceMs: options.config.wsPtyCoalesceMs,
  });

  const unsubscribeData = options.ptyPool.onData(({ ptyId, data }) => {
    wsHub.enqueuePtyOutput(ptyId, data);
  });

  const unsubscribeExit = options.ptyPool.onExit(({ ptyId }) => {
    wsHub.flushPtyOutput(ptyId);
  });

  const publishThreadEvent = (event: ThreadEvent): WsServerEventEnvelope =>
    wsHub.publish("host.status", event.type, event);

  const startPublishers = (): void => {
    wsHub.startStatusPublisher(options.config.hostStatusIntervalMs, () => ({
      activeRuns: options.getActiveRunCount?.() ?? 0,
      pendingApprovals: options.getPendingApprovalCount?.() ?? 0,
      uptimeMs: Math.max(0, Date.now() - options.startedAtMs),
    }));
  };

  const stopPublishers = (): void => {
    wsHub.stopStatusPublisher();
  };

  const disposeBridge = (): void => {
    unsubscribeData();
    unsubscribeExit();
  };

  return {
    wsHub,
    publishThreadEvent,
    startPublishers,
    stopPublishers,
    disposeBridge,
  };
};
