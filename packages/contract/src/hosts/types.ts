import type { DomainErrorEnvelope } from "../errors";
import type {
  HostConnectionState,
  HostStatusPayload,
  PtyOutputPayload,
  ThreadEvent,
  WsApprovalUpdatedPayload,
  WsChannel,
  WsServerEventEnvelope,
} from "../events/ws";
import type { Config as GeneratedClientConfig } from "../generated/client";
import type { SystemEchoOutput } from "../generated/types.gen";
import type { DaemonInstanceId, HostId } from "../ids";

export type { SystemEchoOutput } from "../generated/types.gen";

/** Portable fetch signature compatible with browsers, Expo React Native, and Node 24+. */
export type FetchFn = NonNullable<GeneratedClientConfig["fetch"]>;

export interface HostProfile {
  hostId: HostId;
  label: string;
  baseUrl: string;
  token: string;
  isLocal?: boolean;
}

export type ResyncReason = "replay_too_old" | "instance_mismatch";

export interface HostLiveState {
  readonly hostId: HostId;
  readonly label: string;
  readonly baseUrl: string;
  readonly isLocal: boolean;
  readonly state: HostConnectionState;
  readonly isFocused: boolean;
  readonly daemonInstanceId: DaemonInstanceId | null;
  readonly lastSeqByChannel: Partial<Record<WsChannel, number>>;
  readonly subscribedChannels: readonly WsChannel[];
  readonly heartbeatCount: number;
  readonly lastHeartbeat: HostStatusPayload | null;
  readonly lastHeartbeatAt: string | null;
  readonly lastError: DomainErrorEnvelope | null;
  readonly lastResyncReason: ResyncReason | null;
  readonly lastEcho: SystemEchoOutput | null;
  readonly reconnectAttempt: number;
}

export interface HostPoolSnapshot {
  readonly activeHostId: HostId | null;
  readonly hosts: readonly HostLiveState[];
  readonly byHostId: Readonly<Record<string, HostLiveState>>;
}

export interface WebSocketMessageEventLike {
  readonly data: unknown;
}

export interface WebSocketCloseEventLike {
  readonly code?: number;
  readonly reason?: string;
  readonly wasClean?: boolean;
}

export interface WebSocketEventMapLike {
  open: unknown;
  message: WebSocketMessageEventLike;
  error: unknown;
  close: WebSocketCloseEventLike;
}

/**
 * Minimal cross-platform WebSocket contract satisfied by browser, Expo React Native,
 * and standard WHATWG WebSocket implementations without requiring DOM lib globals.
 */
export interface WebSocketLike {
  readonly readyState: number;
  send: (data: string) => void;
  close: (code?: number, reason?: string) => void;
  addEventListener: <K extends keyof WebSocketEventMapLike>(
    type: K,
    listener: (event: WebSocketEventMapLike[K]) => void
  ) => void;
  removeEventListener: <K extends keyof WebSocketEventMapLike>(
    type: K,
    listener: (event: WebSocketEventMapLike[K]) => void
  ) => void;
}

export type WebSocketFactory = (url: string) => WebSocketLike;

export type CancelTimer = () => void;

export interface ConnectionClock {
  now: () => number;
  setTimeout: (callback: () => void, delayMs: number) => CancelTimer;
  setInterval: (callback: () => void, intervalMs: number) => CancelTimer;
}

export interface RefreshedHostCredentials {
  readonly baseUrl: string;
  readonly token: string;
}

export type RefreshHostCredentialsFn = (
  hostId: HostId
) => Promise<RefreshedHostCredentials | null>;

export type HostStateListener = (state: HostLiveState) => void;

export type PoolSnapshotListener = (snapshot: HostPoolSnapshot) => void;

export type HostResyncListener = (hostId: HostId, reason: ResyncReason) => void;

export type PtyOutputListener = (
  hostId: HostId,
  payload: PtyOutputPayload,
  envelope: WsServerEventEnvelope
) => void;

export type ThreadEventListener = (
  hostId: HostId,
  event: ThreadEvent,
  envelope: WsServerEventEnvelope
) => void;

export type ApprovalUpdatedListener = (
  hostId: HostId,
  payload: WsApprovalUpdatedPayload,
  envelope: WsServerEventEnvelope
) => void;

/** Standard WebSocket readyState OPEN constant (RFC 6455). */
export const WS_READY_STATE_OPEN = 1;

export const createSystemClock = (): ConnectionClock => ({
  now: () => Date.now(),
  setTimeout: (callback, delayMs) => {
    const handle = globalThis.setTimeout(callback, delayMs);
    return () => {
      globalThis.clearTimeout(handle);
    };
  },
  setInterval: (callback, intervalMs) => {
    const handle = globalThis.setInterval(callback, intervalMs);
    return () => {
      globalThis.clearInterval(handle);
    };
  },
});

export const createDefaultWebSocketFactory = (): WebSocketFactory => (url) => {
  if (typeof globalThis.WebSocket !== "function") {
    throw new TypeError(
      "Global WebSocket constructor is unavailable; provide a custom webSocketFactory."
    );
  }
  return new globalThis.WebSocket(url);
};
