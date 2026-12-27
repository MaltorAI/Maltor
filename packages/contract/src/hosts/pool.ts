import type { HostId } from "../ids";
import type { HostApiClient } from "./client";
import type { HostConnectionOptions } from "./connection";
import { HostConnection } from "./connection";
import type {
  ApprovalUpdatedListener,
  ConnectionClock,
  FetchFn,
  HostLiveState,
  HostPoolSnapshot,
  HostProfile,
  HostResyncListener,
  PoolSnapshotListener,
  PtyOutputListener,
  ThreadEventListener,
  WebSocketFactory,
} from "./types";

export interface HostConnectionPoolOptions {
  webSocketFactory?: WebSocketFactory;
  fetch?: FetchFn;
  clock?: ConnectionClock;
  authTimeoutMs?: number;
  pingIntervalMs?: number;
  pongTimeoutMs?: number;
  reconnectBaseDelayMs?: number;
  reconnectMaxDelayMs?: number;
  maxReconnectAttempts?: number;
  initialVisible?: boolean;
  initialOnline?: boolean;
}

export interface AddHostOptions {
  focus?: boolean;
  autoConnect?: boolean;
}

interface ManagedHostEntry {
  connection: HostConnection;
  cleanups: (() => void)[];
}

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

const buildConnectionOptions = (
  poolOptions: HostConnectionPoolOptions,
  profile: HostProfile,
  flags: { isFocused: boolean; isVisible: boolean; isOnline: boolean }
): HostConnectionOptions => {
  const {
    initialVisible: _initialVisible,
    initialOnline: _initialOnline,
    ...shared
  } = poolOptions;
  const result: HostConnectionOptions = { profile, ...flags };
  for (const [key, value] of Object.entries(shared)) {
    if (value !== undefined) {
      Object.assign(result, { [key]: value });
    }
  }
  return result;
};

/**
 * Manages concurrent `HostConnection` instances across local and remote `maltord` hosts.
 * Switching the active host toggles focus-only streams (`pty.output`) without disconnecting
 * background hosts or interrupting their lightweight status/domain channels.
 */
export class HostConnectionPool {
  private readonly options: HostConnectionPoolOptions;
  private readonly entries = new Map<HostId, ManagedHostEntry>();
  private activeHostId: HostId | null = null;
  private isVisible: boolean;
  private isOnline: boolean;
  private disposed = false;

  private readonly snapshotListeners = new Set<PoolSnapshotListener>();
  private readonly resyncListeners = new Set<HostResyncListener>();
  private readonly ptyOutputListeners = new Set<PtyOutputListener>();
  private readonly threadEventListeners = new Set<ThreadEventListener>();
  private readonly approvalUpdatedListeners =
    new Set<ApprovalUpdatedListener>();

  private snapshot: HostPoolSnapshot = {
    activeHostId: null,
    hosts: [],
    byHostId: {},
  };

  constructor(options: HostConnectionPoolOptions = {}) {
    this.options = options;
    this.isVisible = options.initialVisible ?? true;
    this.isOnline = options.initialOnline ?? true;
  }

  addHost(profile: HostProfile, options?: AddHostOptions): HostConnection {
    if (this.disposed) {
      throw new Error("Cannot add host to a disposed HostConnectionPool.");
    }

    if (this.entries.has(profile.hostId)) {
      this.removeHost(profile.hostId);
    }

    const shouldFocus = options?.focus ?? this.activeHostId === null;
    if (shouldFocus && this.activeHostId !== null) {
      this.entries.get(this.activeHostId)?.connection.setFocused(false);
    }

    const connection = new HostConnection(
      buildConnectionOptions(this.options, profile, {
        isFocused: shouldFocus,
        isVisible: this.isVisible,
        isOnline: this.isOnline,
      })
    );

    const cleanups = this.attachConnectionListeners(connection);
    this.entries.set(profile.hostId, { connection, cleanups });
    if (shouldFocus) {
      this.activeHostId = profile.hostId;
    }

    if (options?.autoConnect !== false) {
      connection.connect();
    }
    this.publishSnapshot();
    return connection;
  }

  removeHost(hostId: HostId): boolean {
    const entry = this.entries.get(hostId);
    if (entry === undefined) {
      return false;
    }
    for (const cleanup of entry.cleanups) {
      cleanup();
    }
    entry.connection.dispose();
    this.entries.delete(hostId);

    if (this.activeHostId === hostId) {
      const nextHostId = this.entries.keys().next().value ?? null;
      this.activeHostId = nextHostId;
      if (nextHostId !== null) {
        this.entries.get(nextHostId)?.connection.setFocused(true);
      }
    }

    this.publishSnapshot();
    return true;
  }

  setActiveHost(hostId: HostId | null): void {
    if (this.disposed || hostId === this.activeHostId) {
      return;
    }
    if (hostId !== null && !this.entries.has(hostId)) {
      return;
    }

    const previousId = this.activeHostId;
    this.activeHostId = hostId;
    if (previousId !== null) {
      this.entries.get(previousId)?.connection.setFocused(false);
    }
    if (hostId !== null) {
      this.entries.get(hostId)?.connection.setFocused(true);
    }
    this.publishSnapshot();
  }

  reconnectHost(hostId: HostId): void {
    this.entries.get(hostId)?.connection.reconnect();
  }

  updateHostToken(hostId: HostId, token: string): void {
    this.entries.get(hostId)?.connection.updateToken(token);
  }

  getClient(hostId: HostId): HostApiClient | undefined {
    return this.entries.get(hostId)?.connection.getClient();
  }

  getConnection(hostId: HostId): HostConnection | undefined {
    return this.entries.get(hostId)?.connection;
  }

  getHostState(hostId: HostId): HostLiveState | undefined {
    return this.entries.get(hostId)?.connection.getState();
  }

  getActiveHostId(): HostId | null {
    return this.activeHostId;
  }

  getSnapshot(): HostPoolSnapshot {
    return this.snapshot;
  }

  subscribe(listener: PoolSnapshotListener): () => void {
    return addListener(this.snapshotListeners, listener);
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

  notifyForegroundWake(): void {
    if (this.disposed) {
      return;
    }
    this.isVisible = true;
    const entries = [...this.entries.values()];
    for (const entry of entries) {
      entry.connection.wakeOrProbe();
    }
  }

  notifyVisibilityChange(visible: boolean): void {
    if (this.disposed) {
      return;
    }
    if (!visible) {
      if (!this.isVisible) {
        return;
      }
      this.isVisible = false;
      const entries = [...this.entries.values()];
      for (const entry of entries) {
        entry.connection.setVisible(false);
      }
      return;
    }
    this.notifyForegroundWake();
  }

  notifyOnlineChange(online: boolean): void {
    if (this.disposed || this.isOnline === online) {
      return;
    }
    this.isOnline = online;
    const entries = [...this.entries.values()];
    for (const entry of entries) {
      entry.connection.setOnline(online);
    }
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    for (const entry of this.entries.values()) {
      for (const cleanup of entry.cleanups) {
        cleanup();
      }
      entry.connection.dispose();
    }
    this.entries.clear();
    this.activeHostId = null;
    this.snapshotListeners.clear();
    this.resyncListeners.clear();
    this.ptyOutputListeners.clear();
    this.threadEventListeners.clear();
    this.approvalUpdatedListeners.clear();
    this.snapshot = {
      activeHostId: null,
      hosts: [],
      byHostId: {},
    };
  }

  private attachConnectionListeners(
    connection: HostConnection
  ): (() => void)[] {
    return [
      connection.subscribe(() => {
        this.publishSnapshot();
      }),
      connection.onResync((...args) => {
        dispatchListeners(this.resyncListeners, ...args);
      }),
      connection.onPtyOutput((...args) => {
        dispatchListeners(this.ptyOutputListeners, ...args);
      }),
      connection.onThreadEvent((...args) => {
        dispatchListeners(this.threadEventListeners, ...args);
      }),
      connection.onApprovalUpdated((...args) => {
        dispatchListeners(this.approvalUpdatedListeners, ...args);
      }),
    ];
  }

  private publishSnapshot(): void {
    const hosts: HostLiveState[] = [];
    const byHostId: Record<string, HostLiveState> = {};
    for (const [hostId, entry] of this.entries) {
      const hostState = entry.connection.getState();
      hosts.push(hostState);
      byHostId[hostId] = hostState;
    }
    this.snapshot = {
      activeHostId: this.activeHostId,
      hosts,
      byHostId,
    };
    dispatchListeners(this.snapshotListeners, this.snapshot);
  }
}
