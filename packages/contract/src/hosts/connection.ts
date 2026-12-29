import type { DomainErrorEnvelope } from "../errors";
import type {
  WsChannel,
  WsClientFrame,
  WsServerEventEnvelope,
} from "../events/ws";
import { THREAD_EVENT_TYPES } from "../events/ws";
import {
  zHostStatusPayload,
  zPtyOutputPayload,
  zThreadEvent,
  zWsApprovalUpdatedPayload,
  zWsServerControlFrame,
} from "../generated/zod.gen";
import type { DaemonInstanceId, IdempotencyKey } from "../ids";
import type { HostApiClient } from "./client";
import { createHostApiClient, normalizeHttpBaseUrl } from "./client";
import type {
  ApprovalUpdatedListener,
  CancelTimer,
  ConnectionClock,
  FetchFn,
  HostLiveState,
  HostProfile,
  HostResyncListener,
  HostStateListener,
  PtyOutputListener,
  RefreshHostCredentialsFn,
  ResyncReason,
  SystemEchoOutput,
  ThreadEventListener,
  WebSocketCloseEventLike,
  WebSocketFactory,
  WebSocketLike,
  WebSocketMessageEventLike,
} from "./types";
import {
  createDefaultWebSocketFactory,
  createSystemClock,
  WS_READY_STATE_OPEN,
} from "./types";

const AUTH_ERROR_CLOSE_CODE = 4001;
const HEARTBEAT_TIMEOUT_CLOSE_CODE = 4000;
const NORMAL_DISPOSE_CLOSE_CODE = 1000;

const DEFAULT_AUTH_TIMEOUT_MS = 5000;
const DEFAULT_PING_INTERVAL_MS = 15_000;
const DEFAULT_PONG_TIMEOUT_MS = 10_000;
const DEFAULT_RECONNECT_BASE_DELAY_MS = 500;
const DEFAULT_RECONNECT_MAX_DELAY_MS = 10_000;
const DEFAULT_MAX_RECONNECT_ATTEMPTS = 6;

const ALWAYS_ON_CHANNELS: readonly WsChannel[] = ["host.status"];
const FOCUS_CHANNEL: WsChannel = "pty.output";

const THREAD_EVENT_TYPE_SET: ReadonlySet<string> = new Set<string>(
  THREAD_EVENT_TYPES
);

// Transport errors precede close; state transition occurs on close to avoid duplicate scheduling.
const handleSocketErrorNoop = (): void => {
  // Intentionally empty: handled on subsequent close event.
};

/** Derives the daemon `/ws` endpoint URL cleanly from an HTTP(S) base URL. */
export const deriveWebSocketUrl = (baseUrl: string): string => {
  const normalized = normalizeHttpBaseUrl(baseUrl);
  const parsed = new URL(normalized);
  const protocol = parsed.protocol === "https:" ? "wss:" : "ws:";
  const basePath = parsed.pathname.replace(/\/+$/u, "");
  return `${protocol}//${parsed.host}${basePath}/ws`;
};

const addListener = <T>(set: Set<T>, listener: T): (() => void) => {
  set.add(listener);
  return () => {
    set.delete(listener);
  };
};

const dispatchListeners = <TArgs extends unknown[]>(
  set: ReadonlySet<(...args: TArgs) => void>,
  ...args: TArgs
): void => {
  // Snapshot before invoking so re-entrant subscribe/unsubscribe cannot loop or skip listeners.
  const listeners = [...set];
  for (const listener of listeners) {
    listener(...args);
  }
};

const invokeAndClear = (cancel: CancelTimer | null): null => {
  cancel?.();
  return null;
};

const omitChannelCursor = (
  cursors: Partial<Record<WsChannel, number>>,
  channel: WsChannel
): Partial<Record<WsChannel, number>> => {
  const next: Partial<Record<WsChannel, number>> = {};
  for (const [key, value] of Object.entries(cursors)) {
    if (
      key !== channel &&
      value !== undefined &&
      (key === "host.status" || key === "pty.output")
    ) {
      next[key] = value;
    }
  }
  return next;
};

export interface HostConnectionOptions {
  profile: HostProfile;
  isFocused?: boolean;
  isVisible?: boolean;
  isOnline?: boolean;
  webSocketFactory?: WebSocketFactory;
  fetch?: FetchFn;
  clock?: ConnectionClock;
  refreshCredentials?: RefreshHostCredentialsFn;
  authTimeoutMs?: number;
  pingIntervalMs?: number;
  pongTimeoutMs?: number;
  reconnectBaseDelayMs?: number;
  reconnectMaxDelayMs?: number;
  maxReconnectAttempts?: number;
}

interface AttachedSocket {
  socket: WebSocketLike;
  onOpen: (event: unknown) => void;
  onMessage: (event: WebSocketMessageEventLike) => void;
  onError: (event: unknown) => void;
  onClose: (event: WebSocketCloseEventLike) => void;
}

/**
 * UI-free per-host WebSocket + OpenAPI v1 connection state machine.
 * Maintains monotonic per-channel replay cursors, focus-tiered channel subscriptions,
 * WKWebView-safe visibility heartbeat suspension, and bounded exponential reconnect backoff.
 */
export class HostConnection {
  private baseUrl: string;
  private wsUrl: string;
  private readonly webSocketFactory: WebSocketFactory;
  private readonly clock: ConnectionClock;
  private readonly refreshCredentials: RefreshHostCredentialsFn | undefined;
  private readonly authTimeoutMs: number;
  private readonly pingIntervalMs: number;
  private readonly pongTimeoutMs: number;
  private readonly reconnectBaseDelayMs: number;
  private readonly reconnectMaxDelayMs: number;
  private readonly maxReconnectAttempts: number;
  private readonly client: HostApiClient;

  private token: string;
  private isVisible: boolean;
  private isOnline: boolean;
  private authenticated = false;
  private authExpired = false;
  private authRefreshAttempted = false;
  private connectEpoch = 0;
  private disposed = false;

  private attached: AttachedSocket | null = null;
  private cancelAuthTimer: CancelTimer | null = null;
  private cancelPingTimer: CancelTimer | null = null;
  private cancelPongTimer: CancelTimer | null = null;
  private cancelReconnectTimer: CancelTimer | null = null;

  private readonly subscribedSet = new Set<WsChannel>();
  private channelCursors: Partial<Record<WsChannel, number>> = {};
  private state: HostLiveState;

  private readonly stateListeners = new Set<HostStateListener>();
  private readonly resyncListeners = new Set<HostResyncListener>();
  private readonly ptyOutputListeners = new Set<PtyOutputListener>();
  private readonly threadEventListeners = new Set<ThreadEventListener>();
  private readonly approvalUpdatedListeners =
    new Set<ApprovalUpdatedListener>();

  constructor(options: HostConnectionOptions) {
    const normalizedBaseUrl = normalizeHttpBaseUrl(options.profile.baseUrl);
    this.baseUrl = normalizedBaseUrl;
    this.wsUrl = deriveWebSocketUrl(normalizedBaseUrl);
    this.token = options.profile.token;
    this.isVisible = options.isVisible ?? true;
    this.isOnline = options.isOnline ?? true;
    this.webSocketFactory =
      options.webSocketFactory ?? createDefaultWebSocketFactory();
    this.clock = options.clock ?? createSystemClock();
    this.refreshCredentials = options.refreshCredentials;
    this.authTimeoutMs = options.authTimeoutMs ?? DEFAULT_AUTH_TIMEOUT_MS;
    this.pingIntervalMs = options.pingIntervalMs ?? DEFAULT_PING_INTERVAL_MS;
    this.pongTimeoutMs = options.pongTimeoutMs ?? DEFAULT_PONG_TIMEOUT_MS;
    this.reconnectBaseDelayMs =
      options.reconnectBaseDelayMs ?? DEFAULT_RECONNECT_BASE_DELAY_MS;
    this.reconnectMaxDelayMs =
      options.reconnectMaxDelayMs ?? DEFAULT_RECONNECT_MAX_DELAY_MS;
    this.maxReconnectAttempts =
      options.maxReconnectAttempts ?? DEFAULT_MAX_RECONNECT_ATTEMPTS;

    this.client = createHostApiClient({
      baseUrl: () => this.baseUrl,
      token: () => this.token,
      ...(options.fetch === undefined ? {} : { fetch: options.fetch }),
    });

    this.state = {
      hostId: options.profile.hostId,
      label: options.profile.label,
      baseUrl: normalizedBaseUrl,
      isLocal: options.profile.isLocal ?? false,
      state: this.isOnline ? "connecting" : "offline",
      isFocused: options.isFocused ?? false,
      daemonInstanceId: null,
      lastSeqByChannel: this.channelCursors,
      subscribedChannels: [],
      heartbeatCount: 0,
      lastHeartbeat: null,
      lastHeartbeatAt: null,
      lastError: null,
      lastResyncReason: null,
      lastEcho: null,
      reconnectAttempt: 0,
    };
  }

  getClient(): HostApiClient {
    return this.client;
  }

  getState(): HostLiveState {
    return this.state;
  }

  connect(): void {
    if (this.disposed || this.attached !== null) {
      return;
    }
    if (!this.isOnline) {
      this.updateState({ state: "offline", subscribedChannels: [] });
      return;
    }
    if (this.authExpired) {
      return;
    }
    this.updateState({ state: "connecting", lastError: null });
    this.openSocket();
  }

  reconnect(): void {
    if (this.disposed) {
      return;
    }
    this.connectEpoch += 1;
    this.authExpired = false;
    this.authRefreshAttempted = false;
    this.clearAllTimers();
    this.detachAndCloseSocket();
    this.authenticated = false;
    this.subscribedSet.clear();

    if (!this.isOnline) {
      this.updateState({
        state: "offline",
        reconnectAttempt: 0,
        subscribedChannels: [],
      });
      return;
    }

    this.updateState({
      state: "connecting",
      reconnectAttempt: 0,
      lastError: null,
      subscribedChannels: [],
    });
    this.openSocket();
  }

  updateToken(token: string): void {
    if (this.disposed) {
      return;
    }
    this.token = token;
    this.authExpired = false;
    if (this.isOnline) {
      this.reconnect();
    }
  }

  async echo(
    message: string,
    idempotencyKey?: IdempotencyKey
  ): Promise<SystemEchoOutput> {
    const result = await this.client.system.echo({
      message,
      ...(idempotencyKey === undefined ? {} : { idempotencyKey }),
    });
    if (!this.disposed) {
      this.updateState({ lastEcho: result });
    }
    return result;
  }

  setFocused(focused: boolean): void {
    if (this.disposed || this.state.isFocused === focused) {
      return;
    }
    if (this.authenticated && this.isSocketOpen()) {
      if (focused) {
        this.subscribeChannel(FOCUS_CHANNEL);
      } else {
        this.unsubscribeChannel(FOCUS_CHANNEL);
      }
    }
    this.updateState({
      isFocused: focused,
      subscribedChannels: [...this.subscribedSet],
    });
  }

  setVisible(visible: boolean): void {
    if (this.disposed) {
      return;
    }
    if (!visible) {
      if (!this.isVisible) {
        return;
      }
      this.isVisible = false;
      // Suspend ping/pong timers while hidden so WKWebView / mobile OS timer freezing
      // cannot trigger spurious degraded/disconnect transitions in the background.
      this.clearHeartbeatTimers();
      return;
    }

    this.isVisible = true;
    this.wakeOrProbe();
  }

  wakeOrProbe(): void {
    if (this.disposed) {
      return;
    }
    this.isVisible = true;
    if (!this.isOnline) {
      return;
    }
    if (this.authenticated && this.isSocketOpen()) {
      this.ensurePingLoop();
      if (this.cancelPongTimer === null) {
        this.sendPing();
      }
      return;
    }
    if (this.attached === null && this.state.state !== "auth-expired") {
      this.clearReconnectTimer();
      this.state = {
        ...this.state,
        reconnectAttempt: 0,
      };
      this.connect();
    }
  }

  setOnline(online: boolean): void {
    if (this.disposed || this.isOnline === online) {
      return;
    }
    this.isOnline = online;
    if (!online) {
      this.clearAllTimers();
      this.detachAndCloseSocket();
      this.authenticated = false;
      this.subscribedSet.clear();
      if (!this.authExpired) {
        this.updateState({
          state: "offline",
          subscribedChannels: [],
        });
      }
      return;
    }

    if (this.authExpired) {
      return;
    }
    this.reconnect();
  }

  subscribe(listener: HostStateListener): () => void {
    return addListener(this.stateListeners, listener);
  }

  onResync(listener: HostResyncListener): () => void {
    return addListener(this.resyncListeners, listener);
  }

  onPtyOutput(listener: PtyOutputListener): () => void {
    return addListener(this.ptyOutputListeners, listener);
  }

  onThreadEvent(listener: ThreadEventListener): () => void {
    return addListener(this.threadEventListeners, listener);
  }

  onApprovalUpdated(listener: ApprovalUpdatedListener): () => void {
    return addListener(this.approvalUpdatedListeners, listener);
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.connectEpoch += 1;
    this.clearAllTimers();
    this.detachAndCloseSocket(NORMAL_DISPOSE_CLOSE_CODE, "Disposed");
    this.authenticated = false;
    this.subscribedSet.clear();
    this.stateListeners.clear();
    this.resyncListeners.clear();
    this.ptyOutputListeners.clear();
    this.threadEventListeners.clear();
    this.approvalUpdatedListeners.clear();
  }

  private isSocketOpen(): boolean {
    return (
      this.attached !== null &&
      this.attached.socket.readyState === WS_READY_STATE_OPEN
    );
  }

  private desiredChannels(): readonly WsChannel[] {
    return this.state.isFocused
      ? [...ALWAYS_ON_CHANNELS, FOCUS_CHANNEL]
      : ALWAYS_ON_CHANNELS;
  }

  private openSocket(): void {
    if (this.disposed || !this.isOnline || this.authExpired) {
      return;
    }
    this.connectEpoch += 1;
    this.clearReconnectTimer();
    this.clearAuthTimer();
    this.clearHeartbeatTimers();
    this.detachAndCloseSocket();

    let socket: WebSocketLike;
    try {
      socket = this.webSocketFactory(this.wsUrl);
    } catch (error) {
      this.updateState({
        lastError: {
          code: "DAEMON_UNAVAILABLE",
          message:
            error instanceof Error
              ? error.message
              : "Failed to create WebSocket connection",
          retryable: true,
        },
      });
      this.scheduleReconnect();
      return;
    }

    const onOpen = (): void => {
      if (this.disposed || this.attached?.socket !== socket) {
        return;
      }
      this.sendFrame({ type: "auth", token: this.token });
      this.clearAuthTimer();
      this.cancelAuthTimer = this.clock.setTimeout(() => {
        this.cancelAuthTimer = null;
        if (
          this.disposed ||
          this.attached?.socket !== socket ||
          this.authenticated
        ) {
          return;
        }
        // Detach before notifying listeners so a re-entrant reconnect() owns the new socket.
        this.detachAndCloseSocket(HEARTBEAT_TIMEOUT_CLOSE_CODE, "Auth timeout");
        this.updateState({
          lastError: {
            code: "DAEMON_UNAVAILABLE",
            message: "WebSocket authentication timed out",
            retryable: true,
          },
        });
        if (!this.disposed && this.attached === null) {
          this.scheduleReconnect();
        }
      }, this.authTimeoutMs);
    };

    const onMessage = (event: WebSocketMessageEventLike): void => {
      if (this.disposed || this.attached?.socket !== socket) {
        return;
      }
      this.handleMessage(event.data);
    };

    const onClose = (event: WebSocketCloseEventLike): void => {
      if (this.disposed || this.attached?.socket !== socket) {
        return;
      }
      this.handleClose(event);
    };

    this.attached = {
      socket,
      onOpen,
      onMessage,
      onError: handleSocketErrorNoop,
      onClose,
    };
    socket.addEventListener("open", onOpen);
    socket.addEventListener("message", onMessage);
    socket.addEventListener("error", handleSocketErrorNoop);
    socket.addEventListener("close", onClose);
  }

  private detachAndCloseSocket(code?: number, reason?: string): void {
    const current = this.attached;
    if (current === null) {
      return;
    }
    this.attached = null;
    current.socket.removeEventListener("open", current.onOpen);
    current.socket.removeEventListener("message", current.onMessage);
    current.socket.removeEventListener("error", current.onError);
    current.socket.removeEventListener("close", current.onClose);
    try {
      current.socket.close(code, reason);
    } catch {
      // Socket may already be closed or terminated.
    }
  }

  private sendFrame(frame: WsClientFrame): void {
    if (!this.isSocketOpen() || this.attached === null) {
      return;
    }
    this.attached.socket.send(JSON.stringify(frame));
  }

  private subscribeChannel(
    channel: WsChannel,
    options?: {
      daemonInstanceId?: DaemonInstanceId | null;
      omitCursor?: boolean;
      force?: boolean;
    }
  ): void {
    if (options?.force !== true && this.subscribedSet.has(channel)) {
      return;
    }
    const daemonInstanceId =
      options?.daemonInstanceId === undefined
        ? this.state.daemonInstanceId
        : options.daemonInstanceId;
    const lastSeq =
      options?.omitCursor === true
        ? undefined
        : this.state.lastSeqByChannel[channel];
    this.sendFrame({
      type: "subscribe",
      channel,
      ...(daemonInstanceId === null ? {} : { daemonInstanceId }),
      ...(lastSeq === undefined ? {} : { lastSeq }),
    });
    this.subscribedSet.add(channel);
  }

  private unsubscribeChannel(channel: WsChannel): void {
    if (!this.subscribedSet.has(channel)) {
      return;
    }
    this.sendFrame({ type: "unsubscribe", channel });
    this.subscribedSet.delete(channel);
  }

  private handleMessage(rawData: unknown): void {
    if (typeof rawData !== "string") {
      this.recordMalformedFrame("Expected UTF-8 JSON WebSocket text frame");
      return;
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(rawData);
    } catch {
      this.recordMalformedFrame("Malformed WebSocket JSON frame");
      return;
    }

    const parsed = zWsServerControlFrame.safeParse(parsedJson);
    if (!parsed.success) {
      this.recordMalformedFrame("Invalid WebSocket control frame");
      return;
    }

    const frame = parsed.data;
    switch (frame.type) {
      case "auth_ok": {
        this.handleAuthOk(frame.daemonInstanceId);
        break;
      }
      case "auth_error": {
        this.handleAuthError(frame.error);
        break;
      }
      case "pong": {
        this.clearPongTimer();
        if (this.state.state === "degraded") {
          this.updateState({ state: "connected", lastError: null });
        }
        break;
      }
      case "replay_complete": {
        const previous = this.channelCursors[frame.channel];
        const nextSeq =
          previous === undefined
            ? frame.latestSeq
            : Math.max(previous, frame.latestSeq);
        const nextCursors: Partial<Record<WsChannel, number>> = {
          ...this.channelCursors,
          ...(nextSeq > 0 || previous !== undefined
            ? { [frame.channel]: nextSeq }
            : {}),
        };
        this.channelCursors = nextCursors;
        this.updateState({
          lastSeqByChannel: nextCursors,
          ...(this.state.state === "replay-too-old"
            ? { state: "connected" as const }
            : {}),
        });
        break;
      }
      case "replay_too_old": {
        this.handleReplayTooOld(frame.channel);
        break;
      }
      case "instance_mismatch": {
        const actualInstanceId = frame.actualDaemonInstanceId;
        this.channelCursors = {};
        this.subscribedSet.clear();
        for (const channel of this.desiredChannels()) {
          this.subscribeChannel(channel, {
            daemonInstanceId: actualInstanceId,
            omitCursor: true,
          });
        }
        this.updateState({
          daemonInstanceId: actualInstanceId,
          lastSeqByChannel: this.channelCursors,
          lastResyncReason: "instance_mismatch",
          subscribedChannels: [...this.subscribedSet],
        });
        this.emitResync("instance_mismatch");
        break;
      }
      case "event": {
        this.handleServerEvent(frame.event);
        break;
      }
      default: {
        break;
      }
    }
  }

  private handleReplayTooOld(channel: WsChannel): void {
    const currentSocket = this.attached?.socket;
    const nextCursors = omitChannelCursor(this.channelCursors, channel);
    this.channelCursors = nextCursors;
    this.subscribedSet.delete(channel);
    this.updateState({
      lastSeqByChannel: nextCursors,
      lastResyncReason: "replay_too_old",
      subscribedChannels: [...this.subscribedSet],
    });
    if (this.disposed || this.attached?.socket !== currentSocket) {
      return;
    }
    this.emitResync("replay_too_old");
    if (
      !this.disposed &&
      this.attached?.socket === currentSocket &&
      this.desiredChannels().includes(channel)
    ) {
      this.subscribeChannel(channel, {
        omitCursor: true,
        force: true,
      });
      this.updateState({ subscribedChannels: [...this.subscribedSet] });
    } else {
      this.subscribedSet.delete(channel);
    }
  }

  private handleAuthOk(nextInstanceId: DaemonInstanceId): void {
    const currentSocket = this.attached?.socket;
    if (currentSocket === undefined) {
      return;
    }
    this.clearAuthTimer();
    this.authenticated = true;
    this.authRefreshAttempted = false;

    const instanceChanged =
      this.state.daemonInstanceId !== null &&
      this.state.daemonInstanceId !== nextInstanceId;
    const nextCursors: Partial<Record<WsChannel, number>> = instanceChanged
      ? {}
      : { ...this.channelCursors };
    this.channelCursors = nextCursors;

    this.subscribedSet.clear();
    // Subscribe and arm heartbeats before emitting "connected" so re-entrant listeners
    // see the final subscription set and never trigger duplicate subscribe frames.
    for (const channel of this.desiredChannels()) {
      this.subscribeChannel(channel, {
        daemonInstanceId: nextInstanceId,
        omitCursor: instanceChanged,
      });
    }
    if (this.isVisible) {
      this.startPingLoop();
    }
    this.updateState({
      state: "connected",
      daemonInstanceId: nextInstanceId,
      lastSeqByChannel: nextCursors,
      reconnectAttempt: 0,
      lastError: null,
      ...(instanceChanged
        ? { lastResyncReason: "instance_mismatch" as const }
        : {}),
      subscribedChannels: [...this.subscribedSet],
    });

    if (this.disposed || this.attached?.socket !== currentSocket) {
      return;
    }
    if (instanceChanged) {
      this.emitResync("instance_mismatch");
    }
  }

  private handleAuthError(error: DomainErrorEnvelope): void {
    this.clearAllTimers();
    this.authenticated = false;
    this.subscribedSet.clear();
    this.detachAndCloseSocket(AUTH_ERROR_CLOSE_CODE, "Unauthorized");
    if (
      this.refreshCredentials !== undefined &&
      !this.authRefreshAttempted &&
      this.isOnline
    ) {
      this.authRefreshAttempted = true;
      this.updateState({
        state: "reconnecting",
        lastError: error,
        subscribedChannels: [],
      });
      void this.refreshAndOpenSocket(true, error);
      return;
    }
    this.authExpired = true;
    this.updateState({
      state: "auth-expired",
      lastError: error,
      subscribedChannels: [],
    });
  }

  private handleServerEvent(envelope: WsServerEventEnvelope): void {
    const prevSeq = this.channelCursors[envelope.stream];
    if (prevSeq !== undefined && envelope.seq <= prevSeq) {
      return;
    }

    if (envelope.type === "host.status") {
      const parsedStatus = zHostStatusPayload.safeParse(envelope.payload);
      if (!parsedStatus.success) {
        this.recordMalformedFrame("Invalid host.status event payload");
        return;
      }
      const nextCursors: Partial<Record<WsChannel, number>> = {
        ...this.channelCursors,
        [envelope.stream]: envelope.seq,
      };
      this.channelCursors = nextCursors;
      this.updateState({
        lastSeqByChannel: nextCursors,
        heartbeatCount: this.state.heartbeatCount + 1,
        lastHeartbeat: parsedStatus.data,
        lastHeartbeatAt: envelope.occurredAt,
      });
      return;
    }

    if (envelope.type === "approval.updated") {
      const parsedApproval = zWsApprovalUpdatedPayload.safeParse(
        envelope.payload
      );
      if (!parsedApproval.success) {
        this.recordMalformedFrame("Invalid approval.updated event payload");
        return;
      }
      this.channelCursors[envelope.stream] = envelope.seq;
      dispatchListeners(
        this.approvalUpdatedListeners,
        this.state.hostId,
        parsedApproval.data,
        envelope
      );
      return;
    }

    if (THREAD_EVENT_TYPE_SET.has(envelope.type)) {
      const parsedThread = zThreadEvent.safeParse(envelope.payload);
      if (!parsedThread.success) {
        this.recordMalformedFrame(`Invalid ${envelope.type} event payload`);
        return;
      }
      this.channelCursors[envelope.stream] = envelope.seq;
      dispatchListeners(
        this.threadEventListeners,
        this.state.hostId,
        parsedThread.data,
        envelope
      );
      return;
    }

    if (envelope.stream === "pty.output" && envelope.type === "pty.output") {
      const parsedPty = zPtyOutputPayload.safeParse(envelope.payload);
      if (!parsedPty.success) {
        this.recordMalformedFrame("Invalid pty.output event payload");
        return;
      }
      this.channelCursors[envelope.stream] = envelope.seq;
      dispatchListeners(
        this.ptyOutputListeners,
        this.state.hostId,
        parsedPty.data,
        envelope
      );
      return;
    }

    this.recordMalformedFrame(
      `Unsupported WebSocket event type "${envelope.type}" on stream "${envelope.stream}"`
    );
  }

  private handleClose(event: WebSocketCloseEventLike): void {
    this.clearAuthTimer();
    this.clearHeartbeatTimers();
    this.detachAndCloseSocket();
    this.authenticated = false;
    this.subscribedSet.clear();

    if (this.authExpired || event.code === AUTH_ERROR_CLOSE_CODE) {
      const authError: DomainErrorEnvelope = this.state.lastError ?? {
        code: "UNAUTHORIZED",
        message:
          event.reason !== undefined && event.reason.length > 0
            ? event.reason
            : "WebSocket authentication rejected",
        retryable: false,
      };
      if (
        !this.authExpired &&
        this.refreshCredentials !== undefined &&
        !this.authRefreshAttempted &&
        this.isOnline
      ) {
        this.authRefreshAttempted = true;
        this.updateState({
          state: "reconnecting",
          subscribedChannels: [],
          lastError: authError,
        });
        void this.refreshAndOpenSocket(true, authError);
        return;
      }
      this.authExpired = true;
      this.updateState({
        state: "auth-expired",
        subscribedChannels: [],
        lastError: authError,
      });
      return;
    }

    if (!this.isOnline) {
      this.updateState({ state: "offline", subscribedChannels: [] });
      return;
    }

    this.scheduleReconnect();
  }

  private applyCredentials(next: { baseUrl: string; token: string }): void {
    const normalizedBaseUrl = normalizeHttpBaseUrl(next.baseUrl);
    const changed =
      normalizedBaseUrl !== this.baseUrl || next.token !== this.token;
    this.baseUrl = normalizedBaseUrl;
    this.wsUrl = deriveWebSocketUrl(normalizedBaseUrl);
    this.token = next.token;
    if (changed && this.state.baseUrl !== normalizedBaseUrl) {
      this.updateState({ baseUrl: normalizedBaseUrl });
    }
  }

  private async refreshAndOpenSocket(
    requireFresh: boolean,
    fallbackAuthError?: DomainErrorEnvelope
  ): Promise<void> {
    const refresh = this.refreshCredentials;
    if (refresh === undefined) {
      this.openSocket();
      return;
    }
    const myEpoch = this.connectEpoch;
    let fresh: { baseUrl: string; token: string } | null = null;
    try {
      fresh = await refresh(this.state.hostId);
    } catch {
      fresh = null;
    }
    if (
      this.disposed ||
      myEpoch !== this.connectEpoch ||
      !this.isOnline ||
      this.authExpired
    ) {
      return;
    }
    if (fresh !== null) {
      try {
        this.applyCredentials(fresh);
      } catch {
        fresh = null;
      }
    }
    if (fresh === null && requireFresh) {
      this.authExpired = true;
      this.updateState({
        state: "auth-expired",
        subscribedChannels: [],
        lastError: fallbackAuthError ?? {
          code: "UNAUTHORIZED",
          message: "WebSocket authentication rejected",
          retryable: false,
        },
      });
      return;
    }
    this.openSocket();
  }

  private scheduleReconnect(): void {
    if (this.disposed || !this.isOnline || this.authExpired) {
      return;
    }
    const nextAttempt = this.state.reconnectAttempt + 1;
    if (nextAttempt > this.maxReconnectAttempts) {
      this.clearReconnectTimer();
      this.updateState({
        state: "offline",
        subscribedChannels: [],
      });
      return;
    }

    const delayMs = Math.min(
      this.reconnectMaxDelayMs,
      this.reconnectBaseDelayMs * 2 ** (nextAttempt - 1)
    );
    this.updateState({
      state: "reconnecting",
      reconnectAttempt: nextAttempt,
      subscribedChannels: [],
    });

    this.clearReconnectTimer();
    this.cancelReconnectTimer = this.clock.setTimeout(() => {
      this.cancelReconnectTimer = null;
      if (this.disposed || !this.isOnline || this.authExpired) {
        return;
      }
      if (this.refreshCredentials === undefined) {
        this.openSocket();
      } else {
        void this.refreshAndOpenSocket(false);
      }
    }, delayMs);
  }

  private ensurePingLoop(): void {
    if (this.cancelPingTimer !== null) {
      return;
    }
    this.startPingLoop();
  }

  private startPingLoop(): void {
    this.clearPingTimer();
    if (!this.isVisible || !this.authenticated || !this.isSocketOpen()) {
      return;
    }
    this.cancelPingTimer = this.clock.setInterval(() => {
      this.sendPing();
    }, this.pingIntervalMs);
  }

  private sendPing(): void {
    if (
      this.disposed ||
      !this.isVisible ||
      !this.authenticated ||
      !this.isSocketOpen()
    ) {
      return;
    }
    this.sendFrame({
      type: "ping",
      timestamp: new Date(this.clock.now()).toISOString(),
    });
    if (this.cancelPongTimer !== null) {
      return;
    }
    this.cancelPongTimer = this.clock.setTimeout(() => {
      this.cancelPongTimer = null;
      this.handlePongTimeout();
    }, this.pongTimeoutMs);
  }

  private handlePongTimeout(): void {
    if (this.disposed || !this.isVisible || !this.authenticated) {
      return;
    }
    this.clearHeartbeatTimers();
    this.authenticated = false;
    this.subscribedSet.clear();
    // Detach before notifying listeners so a re-entrant reconnect() keeps its new socket open.
    this.detachAndCloseSocket(
      HEARTBEAT_TIMEOUT_CLOSE_CODE,
      "Heartbeat timeout"
    );
    this.updateState({
      state: "degraded",
      lastError: {
        code: "DAEMON_UNAVAILABLE",
        message: "WebSocket heartbeat pong timed out",
        retryable: true,
      },
      subscribedChannels: [],
    });
    if (!this.disposed && this.attached === null) {
      this.scheduleReconnect();
    }
  }

  private recordMalformedFrame(message: string): void {
    this.updateState({
      lastError: {
        code: "INVALID_INPUT",
        message,
        retryable: false,
      },
    });
  }

  private emitResync(reason: ResyncReason): void {
    dispatchListeners(this.resyncListeners, this.state.hostId, reason);
  }

  private updateState(patch: Partial<HostLiveState>): void {
    this.state = {
      ...this.state,
      ...patch,
    };
    dispatchListeners(this.stateListeners, this.state);
  }

  private clearAuthTimer(): void {
    this.cancelAuthTimer = invokeAndClear(this.cancelAuthTimer);
  }

  private clearPingTimer(): void {
    this.cancelPingTimer = invokeAndClear(this.cancelPingTimer);
  }

  private clearPongTimer(): void {
    this.cancelPongTimer = invokeAndClear(this.cancelPongTimer);
  }

  private clearHeartbeatTimers(): void {
    this.clearPingTimer();
    this.clearPongTimer();
  }

  private clearReconnectTimer(): void {
    this.cancelReconnectTimer = invokeAndClear(this.cancelReconnectTimer);
  }

  private clearAllTimers(): void {
    this.clearAuthTimer();
    this.clearHeartbeatTimers();
    this.clearReconnectTimer();
  }
}
