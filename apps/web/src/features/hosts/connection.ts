import type {
  DaemonInstanceId,
  HostId,
  WsChannel,
  WsClientFrame,
  WsServerControlFrame,
} from "@maltor/contract";
import {
  HostStatusPayloadSchema,
  PtyOutputPayloadSchema,
  THREAD_EVENT_TYPES,
  ThreadEventSchema,
  WS_CHANNELS,
  WsApprovalUpdatedPayloadSchema,
  WsServerControlFrameSchema,
} from "@maltor/contract";
import type { StoreApi } from "zustand/vanilla";

import type {
  ApprovalUpdatedListener,
  CancelTimer,
  ConnectionClock,
  HostLiveState,
  HostProfile,
  PtyOutputListener,
  ResyncReason,
  ThreadEventListener,
  WebSocketFactory,
  WebSocketLike,
  WebSocketMessageLike,
} from "./types";

const THREAD_EVENT_TYPE_SET = new Set<string>(THREAD_EVENT_TYPES);

const WS_OPEN_READY_STATE = 1;
const DEFAULT_HEARTBEAT_INTERVAL_MS = 15_000;
const DEFAULT_PONG_TIMEOUT_MS = 5000;
const DEFAULT_RECONNECT_BASE_MS = 500;
const DEFAULT_RECONNECT_MAX_MS = 10_000;
const DEFAULT_MAX_RECONNECT_ATTEMPTS = 6;

const DEFAULT_CLOCK: ConnectionClock = {
  now: () => Date.now(),
  setTimeout: (callback, delayMs) => {
    const handle = globalThis.setTimeout(callback, delayMs);
    return () => {
      globalThis.clearTimeout(handle);
    };
  },
  setInterval: (callback, delayMs) => {
    const handle = globalThis.setInterval(callback, delayMs);
    return () => {
      globalThis.clearInterval(handle);
    };
  },
};

const defaultWebSocketFactory: WebSocketFactory = (url) => {
  if (globalThis.WebSocket === undefined) {
    throw new TypeError("Global WebSocket constructor is not available");
  }
  return new globalThis.WebSocket(url);
};

const handleSocketError = () => {
  // Close event handles state transition and reconnect backoff.
};

const omitChannelCursor = (
  current: Partial<Record<WsChannel, number>>,
  channel: WsChannel
): Partial<Record<WsChannel, number>> => {
  const next: Partial<Record<WsChannel, number>> = {};
  for (const candidate of WS_CHANNELS) {
    const value = current[candidate];
    if (candidate !== channel && value !== undefined) {
      next[candidate] = value;
    }
  }
  return next;
};

export const toWebSocketUrl = (baseUrl: string): string => {
  const parsed = new URL(baseUrl);
  parsed.protocol = parsed.protocol === "https:" ? "wss:" : "ws:";
  const trimmedPath = parsed.pathname.replace(/\/+$/u, "");
  parsed.pathname = `${trimmedPath}/ws`;
  parsed.search = "";
  parsed.hash = "";
  return parsed.toString();
};

export interface HostConnectionOptions {
  profile: HostProfile;
  store: StoreApi<HostLiveState>;
  webSocketFactory?: WebSocketFactory;
  clock?: ConnectionClock;
  isOnline?: () => boolean;
  onRequireFullResync?: (hostId: HostId, reason: ResyncReason) => void;
  heartbeatIntervalMs?: number;
  pongTimeoutMs?: number;
  reconnectBaseDelayMs?: number;
  reconnectMaxDelayMs?: number;
  maxReconnectAttemptsBeforeUnavailable?: number;
}

export class HostConnection {
  readonly hostId: HostId;
  private readonly baseUrl: string;
  private token: string;
  private readonly store: StoreApi<HostLiveState>;
  private readonly webSocketFactory: WebSocketFactory;
  private readonly clock: ConnectionClock;
  private readonly isOnline: () => boolean;
  private readonly onRequireFullResync:
    | ((hostId: HostId, reason: ResyncReason) => void)
    | undefined;
  private readonly heartbeatIntervalMs: number;
  private readonly pongTimeoutMs: number;
  private readonly reconnectBaseDelayMs: number;
  private readonly reconnectMaxDelayMs: number;
  private readonly maxReconnectAttemptsBeforeUnavailable: number;

  private socket: WebSocketLike | null = null;
  private detachSocketListeners: (() => void) | null = null;
  private authenticated = false;
  private isFocused = false;
  private isPageHidden = false;
  private disposed = false;
  private autoReconnectDisabled = false;
  private cancelReconnectTimer: CancelTimer | null = null;
  private cancelHeartbeatInterval: CancelTimer | null = null;
  private cancelPongTimeout: CancelTimer | null = null;
  private readonly activeChannels = new Set<WsChannel>();
  private readonly pendingSubscribes = new Set<WsChannel>();
  private readonly ptyListeners = new Set<PtyOutputListener>();
  private readonly threadEventListeners = new Set<ThreadEventListener>();
  private readonly approvalUpdatedListeners =
    new Set<ApprovalUpdatedListener>();

  constructor(options: HostConnectionOptions) {
    this.hostId = options.profile.hostId;
    this.baseUrl = options.profile.baseUrl;
    this.token = options.profile.token;
    this.store = options.store;
    this.webSocketFactory = options.webSocketFactory ?? defaultWebSocketFactory;
    this.clock = options.clock ?? DEFAULT_CLOCK;
    this.isOnline =
      options.isOnline ??
      (() =>
        typeof globalThis.navigator?.onLine === "boolean"
          ? globalThis.navigator.onLine
          : true);
    this.onRequireFullResync = options.onRequireFullResync;
    this.heartbeatIntervalMs =
      options.heartbeatIntervalMs ?? DEFAULT_HEARTBEAT_INTERVAL_MS;
    this.pongTimeoutMs = options.pongTimeoutMs ?? DEFAULT_PONG_TIMEOUT_MS;
    this.reconnectBaseDelayMs =
      options.reconnectBaseDelayMs ?? DEFAULT_RECONNECT_BASE_MS;
    this.reconnectMaxDelayMs =
      options.reconnectMaxDelayMs ?? DEFAULT_RECONNECT_MAX_MS;
    this.maxReconnectAttemptsBeforeUnavailable =
      options.maxReconnectAttemptsBeforeUnavailable ??
      DEFAULT_MAX_RECONNECT_ATTEMPTS;
  }

  getToken(): string {
    return this.token;
  }

  connect(): void {
    if (this.disposed) {
      return;
    }

    this.clearReconnectTimer();

    if (!this.isOnline()) {
      this.store.setState({ state: "offline" });
      return;
    }

    if (this.socket !== null) {
      this.closeCurrentSocket();
    }

    this.authenticated = false;
    this.clearChannels();

    const currentAttempt = this.store.getState().reconnectAttempt;
    this.store.setState({
      state: currentAttempt > 0 ? "reconnecting" : "connecting",
      subscribedChannels: [],
    });

    let ws: WebSocketLike;
    try {
      ws = this.webSocketFactory(toWebSocketUrl(this.baseUrl));
    } catch {
      this.handleUnexpectedClose();
      return;
    }

    this.socket = ws;

    const handleOpen = () => {
      if (this.socket !== ws || this.disposed) {
        return;
      }
      this.sendFrame({
        type: "auth",
        token: this.token,
      });
    };

    const handleMessage = (event: WebSocketMessageLike) => {
      if (this.socket !== ws || this.disposed) {
        return;
      }
      this.handleRawMessage(event.data);
    };

    const handleClose = () => {
      if (this.socket !== ws) {
        return;
      }
      this.detachSocketListeners?.();
      this.detachSocketListeners = null;
      this.socket = null;
      this.authenticated = false;
      this.clearHeartbeatTimers();
      this.clearChannels();
      this.store.setState({ subscribedChannels: [] });

      if (this.disposed || this.autoReconnectDisabled) {
        return;
      }

      this.handleUnexpectedClose();
    };

    ws.addEventListener("open", handleOpen);
    ws.addEventListener("message", handleMessage);
    ws.addEventListener("error", handleSocketError);
    ws.addEventListener("close", handleClose);

    this.detachSocketListeners = () => {
      ws.removeEventListener("open", handleOpen);
      ws.removeEventListener("message", handleMessage);
      ws.removeEventListener("error", handleSocketError);
      ws.removeEventListener("close", handleClose);
    };
  }

  reconnect(): void {
    if (this.disposed) {
      return;
    }
    this.autoReconnectDisabled = false;
    this.store.setState({
      reconnectAttempt: 0,
      lastError: null,
    });
    this.connect();
  }

  updateToken(nextToken: string): void {
    this.token = nextToken;
    this.reconnect();
  }

  setFocusMode(focused: boolean): void {
    if (this.isFocused === focused) {
      return;
    }
    this.isFocused = focused;
    this.store.setState({ isFocused: focused });

    if (!this.authenticated || this.socket === null) {
      return;
    }

    if (focused) {
      if (
        !this.activeChannels.has("pty.output") &&
        !this.pendingSubscribes.has("pty.output")
      ) {
        this.sendSubscribe("pty.output", true);
      }
    } else if (
      this.activeChannels.has("pty.output") ||
      this.pendingSubscribes.has("pty.output")
    ) {
      this.activeChannels.delete("pty.output");
      this.pendingSubscribes.delete("pty.output");
      this.syncSubscribedChannels();
      this.sendFrame({
        type: "unsubscribe",
        channel: "pty.output",
      });
    }
  }

  onPtyOutput(listener: PtyOutputListener): () => void {
    this.ptyListeners.add(listener);
    return () => {
      this.ptyListeners.delete(listener);
    };
  }

  onThreadEvent(listener: ThreadEventListener): () => void {
    this.threadEventListeners.add(listener);
    return () => {
      this.threadEventListeners.delete(listener);
    };
  }

  onApprovalUpdated(listener: ApprovalUpdatedListener): () => void {
    this.approvalUpdatedListeners.add(listener);
    return () => {
      this.approvalUpdatedListeners.delete(listener);
    };
  }

  notifyOffline(): void {
    if (this.disposed) {
      return;
    }
    this.clearReconnectTimer();
    this.clearHeartbeatTimers();
    this.closeCurrentSocket();
    this.clearChannels();
    this.store.setState({
      state: "offline",
      subscribedChannels: [],
    });
  }

  notifyOnline(): void {
    if (this.disposed || this.autoReconnectDisabled) {
      return;
    }
    if (this.store.getState().state === "offline") {
      this.store.setState({ reconnectAttempt: 0 });
      this.connect();
    }
  }

  /**
   * Suspends heartbeat timers while the window is hidden/occluded so browser
   * background timer throttling cannot trigger false `degraded` flips, while
   * keeping the WebSocket open for incoming events.
   */
  notifyHidden(): void {
    if (this.disposed || this.isPageHidden) {
      return;
    }
    this.isPageHidden = true;
    this.clearHeartbeatTimers();
  }

  /**
   * Resumes health monitoring on foreground restore: probes live sockets
   * immediately to detect dead-after-sleep connections, and flushes pending
   * reconnect backoff timers without reviving offline or terminal states.
   */
  notifyVisible(): void {
    if (this.disposed || !this.isPageHidden) {
      return;
    }
    this.isPageHidden = false;

    const { state } = this.store.getState();
    if (
      this.authenticated &&
      this.socket !== null &&
      this.socket.readyState === WS_OPEN_READY_STATE
    ) {
      this.startHeartbeat();
      if (
        this.heartbeatIntervalMs > 0 &&
        (state === "connected" || state === "degraded")
      ) {
        this.sendHeartbeatPing();
      }
      return;
    }

    if (
      state === "reconnecting" &&
      !this.autoReconnectDisabled &&
      this.cancelReconnectTimer !== null
    ) {
      this.connect();
    }
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.clearReconnectTimer();
    this.clearHeartbeatTimers();
    this.closeCurrentSocket();
    this.clearChannels();
    this.ptyListeners.clear();
    this.threadEventListeners.clear();
    this.approvalUpdatedListeners.clear();
  }

  private sendFrame(frame: WsClientFrame): void {
    if (
      this.socket === null ||
      this.socket.readyState !== WS_OPEN_READY_STATE
    ) {
      return;
    }
    this.socket.send(JSON.stringify(frame));
  }

  private sendSubscribe(channel: WsChannel, includeCursor: boolean): void {
    const snapshot = this.store.getState();
    const lastSeq = includeCursor
      ? snapshot.lastSeqByChannel[channel]
      : undefined;
    const daemonInstanceId = snapshot.daemonInstanceId ?? undefined;

    this.pendingSubscribes.add(channel);
    this.sendFrame({
      type: "subscribe",
      channel,
      ...(lastSeq === undefined ? {} : { lastSeq }),
      ...(daemonInstanceId === undefined ? {} : { daemonInstanceId }),
    });
  }

  private subscribeDesiredChannels(includeCursor: boolean): void {
    this.sendSubscribe("host.status", includeCursor);
    if (this.isFocused) {
      this.sendSubscribe("pty.output", includeCursor);
    }
  }

  private handleRawMessage(rawData: unknown): void {
    if (typeof rawData !== "string") {
      return;
    }
    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(rawData);
    } catch {
      return;
    }

    const parsed = WsServerControlFrameSchema.safeParse(parsedJson);
    if (!parsed.success) {
      return;
    }
    this.handleServerFrame(parsed.data);
  }

  private handleServerFrame(frame: WsServerControlFrame): void {
    switch (frame.type) {
      case "auth_ok": {
        this.handleAuthOk(frame.daemonInstanceId);
        break;
      }
      case "auth_error": {
        this.autoReconnectDisabled = true;
        this.clearReconnectTimer();
        this.clearHeartbeatTimers();
        this.clearChannels();
        this.store.setState({
          state: "auth-expired",
          lastError: frame.error,
          subscribedChannels: [],
        });
        this.closeCurrentSocket();
        break;
      }
      case "event": {
        this.handleEventFrame(frame);
        break;
      }
      case "replay_complete": {
        this.pendingSubscribes.delete(frame.channel);
        const snapshot = this.store.getState();
        const currentSeq = snapshot.lastSeqByChannel[frame.channel] ?? 0;
        const nextLastSeqByChannel = {
          ...snapshot.lastSeqByChannel,
          [frame.channel]: Math.max(currentSeq, frame.latestSeq),
        };
        if (this.unsubscribeUnfocusedPty(frame.channel, nextLastSeqByChannel)) {
          break;
        }
        this.activeChannels.add(frame.channel);
        this.store.setState({
          state: "connected",
          lastSeqByChannel: nextLastSeqByChannel,
          subscribedChannels: [...this.activeChannels],
        });
        break;
      }
      case "replay_too_old": {
        this.pendingSubscribes.delete(frame.channel);
        const snapshot = this.store.getState();
        const nextLastSeqByChannel = omitChannelCursor(
          snapshot.lastSeqByChannel,
          frame.channel
        );
        if (this.unsubscribeUnfocusedPty(frame.channel, nextLastSeqByChannel)) {
          break;
        }
        this.store.setState({
          state: "replay-too-old",
          lastResyncReason: "replay_too_old",
          lastSeqByChannel: nextLastSeqByChannel,
        });
        this.onRequireFullResync?.(this.hostId, "replay_too_old");
        this.sendSubscribe(frame.channel, false);
        break;
      }
      case "instance_mismatch": {
        this.clearChannels();
        this.store.setState({
          daemonInstanceId: frame.actualDaemonInstanceId,
          lastSeqByChannel: {},
          subscribedChannels: [],
          lastResyncReason: "instance_mismatch",
        });
        this.onRequireFullResync?.(this.hostId, "instance_mismatch");
        this.subscribeDesiredChannels(false);
        break;
      }
      case "pong": {
        this.clearPongTimeout();
        if (this.store.getState().state === "degraded") {
          this.store.setState({ state: "connected" });
        }
        break;
      }
      default: {
        break;
      }
    }
  }

  private handleAuthOk(daemonInstanceId: DaemonInstanceId): void {
    const previousInstanceId = this.store.getState().daemonInstanceId;
    const instanceChanged =
      previousInstanceId !== null && previousInstanceId !== daemonInstanceId;

    this.authenticated = true;
    this.store.setState({
      daemonInstanceId,
      reconnectAttempt: 0,
      lastError: null,
      ...(instanceChanged
        ? {
            lastSeqByChannel: {},
            lastResyncReason: "instance_mismatch" as const,
          }
        : {}),
    });

    if (instanceChanged) {
      this.onRequireFullResync?.(this.hostId, "instance_mismatch");
    }
    this.startHeartbeat();
    this.subscribeDesiredChannels(!instanceChanged);
  }

  private handleEventFrame(
    frame: Extract<WsServerControlFrame, { type: "event" }>
  ): void {
    const { event } = frame;
    const snapshot = this.store.getState();
    const prevSeq = snapshot.lastSeqByChannel[event.stream] ?? 0;
    const nextSeq = Math.max(prevSeq, event.seq);

    if (event.stream === "pty.output") {
      // Advance cursor only; NEVER store PTY output chunks in Zustand or React state.
      if (nextSeq !== prevSeq) {
        this.store.setState({
          lastSeqByChannel: {
            ...snapshot.lastSeqByChannel,
            [event.stream]: nextSeq,
          },
        });
      }
      const parsedPty = PtyOutputPayloadSchema.safeParse(event.payload);
      if (parsedPty.success) {
        for (const listener of this.ptyListeners) {
          listener(parsedPty.data);
        }
      }
      return;
    }

    if (nextSeq !== prevSeq) {
      this.store.setState({
        lastSeqByChannel: {
          ...snapshot.lastSeqByChannel,
          [event.stream]: nextSeq,
        },
      });
    }

    if (event.type === "approval.updated") {
      const parsedApproval = WsApprovalUpdatedPayloadSchema.safeParse(
        event.payload
      );
      if (parsedApproval.success) {
        for (const listener of this.approvalUpdatedListeners) {
          listener(parsedApproval.data);
        }
      }
      return;
    }

    if (
      event.type === "thread.event" ||
      THREAD_EVENT_TYPE_SET.has(event.type)
    ) {
      const parsedThreadEvent = ThreadEventSchema.safeParse(event.payload);
      if (parsedThreadEvent.success) {
        const domainEvent = parsedThreadEvent.data;
        for (const listener of this.threadEventListeners) {
          listener(domainEvent);
        }
        if (
          domainEvent.type === "approval.requested" ||
          domainEvent.type === "approval.resolved"
        ) {
          const approvalPayload = { approval: domainEvent.payload.approval };
          for (const listener of this.approvalUpdatedListeners) {
            listener(approvalPayload);
          }
        }
      }
      return;
    }

    const parsedStatus = HostStatusPayloadSchema.safeParse(event.payload);
    if (parsedStatus.success) {
      const current = this.store.getState();
      this.store.setState({
        heartbeatCount: current.heartbeatCount + 1,
        lastHeartbeat: parsedStatus.data,
        lastHeartbeatAt: event.occurredAt,
      });
    }
  }

  private handleUnexpectedClose(): void {
    if (!this.isOnline()) {
      this.store.setState({ state: "offline" });
      return;
    }

    const nextAttempt = this.store.getState().reconnectAttempt + 1;

    if (nextAttempt >= this.maxReconnectAttemptsBeforeUnavailable) {
      this.store.setState({
        reconnectAttempt: nextAttempt,
        state: "host-unavailable",
      });
      return;
    }

    this.store.setState({
      reconnectAttempt: nextAttempt,
      state: "reconnecting",
    });

    const delayMs = Math.min(
      this.reconnectBaseDelayMs * 2 ** (nextAttempt - 1),
      this.reconnectMaxDelayMs
    );

    this.clearReconnectTimer();
    this.cancelReconnectTimer = this.clock.setTimeout(() => {
      this.cancelReconnectTimer = null;
      this.connect();
    }, delayMs);
  }

  private startHeartbeat(): void {
    this.clearHeartbeatTimers();
    if (this.isPageHidden || this.heartbeatIntervalMs <= 0) {
      return;
    }
    this.cancelHeartbeatInterval = this.clock.setInterval(() => {
      this.sendHeartbeatPing();
    }, this.heartbeatIntervalMs);
  }

  private sendHeartbeatPing(): void {
    if (
      !this.authenticated ||
      this.socket === null ||
      this.socket.readyState !== WS_OPEN_READY_STATE ||
      this.isPageHidden
    ) {
      return;
    }
    this.sendFrame({
      type: "ping",
      timestamp: new Date(this.clock.now()).toISOString(),
    });
    this.clearPongTimeout();
    this.cancelPongTimeout = this.clock.setTimeout(() => {
      this.cancelPongTimeout = null;
      if (
        this.authenticated &&
        !this.isPageHidden &&
        this.store.getState().state === "connected"
      ) {
        this.store.setState({ state: "degraded" });
      }
    }, this.pongTimeoutMs);
  }

  private clearChannels(): void {
    this.activeChannels.clear();
    this.pendingSubscribes.clear();
  }

  private unsubscribeUnfocusedPty(
    channel: WsChannel,
    nextLastSeqByChannel: Partial<Record<WsChannel, number>>
  ): boolean {
    if (channel !== "pty.output" || this.isFocused) {
      return false;
    }
    this.activeChannels.delete("pty.output");
    this.store.setState({
      lastSeqByChannel: nextLastSeqByChannel,
      subscribedChannels: [...this.activeChannels],
    });
    this.sendFrame({
      type: "unsubscribe",
      channel: "pty.output",
    });
    return true;
  }

  private syncSubscribedChannels(): void {
    this.store.setState({
      subscribedChannels: [...this.activeChannels],
    });
  }

  private closeCurrentSocket(): void {
    const activeSocket = this.socket;
    if (activeSocket === null) {
      return;
    }
    this.detachSocketListeners?.();
    this.detachSocketListeners = null;
    this.socket = null;
    this.authenticated = false;
    this.pendingSubscribes.clear();
    try {
      activeSocket.close();
    } catch {
      // Ignore already closed sockets.
    }
  }

  private clearReconnectTimer(): void {
    this.cancelReconnectTimer?.();
    this.cancelReconnectTimer = null;
  }

  private clearPongTimeout(): void {
    this.cancelPongTimeout?.();
    this.cancelPongTimeout = null;
  }

  private clearHeartbeatTimers(): void {
    this.cancelHeartbeatInterval?.();
    this.cancelHeartbeatInterval = null;
    this.clearPongTimeout();
  }
}
