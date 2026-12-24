import type {
  DaemonInstanceId,
  DomainErrorEnvelope,
  HostConnectionState,
  HostId,
  HostStatusPayload,
  PtyOutputPayload,
  SystemEchoOutput,
  ThreadEvent,
  WsApprovalUpdatedPayload,
  WsChannel,
} from "@maltor/contract";

export interface HostProfile {
  hostId: HostId;
  label: string;
  baseUrl: string;
  token: string;
  isLocal?: boolean;
}

export type ResyncReason = "replay_too_old" | "instance_mismatch";

export interface HostLiveState {
  hostId: HostId;
  label: string;
  baseUrl: string;
  isLocal: boolean;
  state: HostConnectionState;
  isFocused: boolean;
  daemonInstanceId: DaemonInstanceId | null;
  lastSeqByChannel: Partial<Record<WsChannel, number>>;
  subscribedChannels: readonly WsChannel[];
  heartbeatCount: number;
  lastHeartbeat: HostStatusPayload | null;
  lastHeartbeatAt: string | null;
  lastError: DomainErrorEnvelope | null;
  lastResyncReason: ResyncReason | null;
  lastEcho: SystemEchoOutput | null;
  reconnectAttempt: number;
}

export type PtyOutputListener = (payload: PtyOutputPayload) => void;
export type ThreadEventListener = (event: ThreadEvent) => void;
export type ApprovalUpdatedListener = (
  payload: WsApprovalUpdatedPayload
) => void;

export interface WebSocketMessageLike {
  readonly data: unknown;
}

export interface WebSocketEventMapLike {
  open: unknown;
  message: WebSocketMessageLike;
  error: unknown;
  close: unknown;
}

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
  setInterval: (callback: () => void, delayMs: number) => CancelTimer;
}
