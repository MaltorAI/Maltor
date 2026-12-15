import type { HostId } from "@maltor/contract";
import { HostIdSchema, LocalDaemonCredentialsSchema } from "@maltor/contract";
import type { QueryClient } from "@tanstack/react-query";
import type { StoreApi } from "zustand/vanilla";

import type { HostConnectionOptions } from "./host-connection";
import { HostConnection } from "./host-connection";
import type { HostRpcClient } from "./host-rpc";
import { createHostRpcClient } from "./host-rpc";
import { HostStoreRegistry } from "./host-store";
import { hostQueryKeys } from "./query-keys";
import type {
  ConnectionClock,
  HostLiveState,
  HostProfile,
  PtyOutputListener,
  ResyncReason,
  WebSocketFactory,
} from "./types";

export interface HostPoolSnapshot {
  hostIds: readonly HostId[];
  activeHostId: HostId | null;
  profiles: readonly HostProfile[];
}

export interface HostConnectionPoolOptions {
  queryClient?: QueryClient;
  webSocketFactory?: WebSocketFactory;
  clock?: ConnectionClock;
  fetch?: typeof globalThis.fetch;
  isOnline?: () => boolean;
  autoBindNetworkEvents?: boolean;
  heartbeatIntervalMs?: number;
  pongTimeoutMs?: number;
  reconnectBaseDelayMs?: number;
  reconnectMaxDelayMs?: number;
  maxReconnectAttemptsBeforeUnavailable?: number;
  onInvalidateHostCache?: (hostId: HostId, reason: ResyncReason) => void;
  onRemoveHostCache?: (hostId: HostId) => void;
}

export interface AddHostOptions {
  activate?: boolean;
}

const buildConnectionOptions = (
  profile: HostProfile,
  store: StoreApi<HostLiveState>,
  poolOptions: HostConnectionPoolOptions,
  onRequireFullResync: (hostId: HostId, reason: ResyncReason) => void
): HostConnectionOptions => {
  const options: HostConnectionOptions = {
    profile,
    store,
    onRequireFullResync,
  };
  if (poolOptions.webSocketFactory !== undefined) {
    options.webSocketFactory = poolOptions.webSocketFactory;
  }
  if (poolOptions.clock !== undefined) {
    options.clock = poolOptions.clock;
  }
  if (poolOptions.isOnline !== undefined) {
    options.isOnline = poolOptions.isOnline;
  }
  if (poolOptions.heartbeatIntervalMs !== undefined) {
    options.heartbeatIntervalMs = poolOptions.heartbeatIntervalMs;
  }
  if (poolOptions.pongTimeoutMs !== undefined) {
    options.pongTimeoutMs = poolOptions.pongTimeoutMs;
  }
  if (poolOptions.reconnectBaseDelayMs !== undefined) {
    options.reconnectBaseDelayMs = poolOptions.reconnectBaseDelayMs;
  }
  if (poolOptions.reconnectMaxDelayMs !== undefined) {
    options.reconnectMaxDelayMs = poolOptions.reconnectMaxDelayMs;
  }
  if (poolOptions.maxReconnectAttemptsBeforeUnavailable !== undefined) {
    options.maxReconnectAttemptsBeforeUnavailable =
      poolOptions.maxReconnectAttemptsBeforeUnavailable;
  }
  return options;
};

export class HostConnectionPool {
  readonly stores = new HostStoreRegistry();

  private readonly connections = new Map<HostId, HostConnection>();
  private readonly profiles = new Map<HostId, HostProfile>();
  private readonly rpcClients = new Map<HostId, HostRpcClient>();
  private readonly listeners = new Set<() => void>();
  private readonly options: HostConnectionPoolOptions;

  private activeHostId: HostId | null = null;
  private snapshot: HostPoolSnapshot = {
    hostIds: [],
    activeHostId: null,
    profiles: [],
  };
  private unbindNetworkEvents: (() => void) | null = null;

  constructor(options: HostConnectionPoolOptions = {}) {
    this.options = options;
    if (options.autoBindNetworkEvents !== false) {
      this.bindBrowserNetworkEvents();
    }
  }

  private bindBrowserNetworkEvents(): void {
    if (globalThis.window === undefined) {
      return;
    }
    const handleOffline = () => {
      for (const connection of this.connections.values()) {
        connection.notifyOffline();
      }
    };
    const handleOnline = () => {
      for (const connection of this.connections.values()) {
        connection.notifyOnline();
      }
    };
    globalThis.window.addEventListener("offline", handleOffline);
    globalThis.window.addEventListener("online", handleOnline);
    this.unbindNetworkEvents = () => {
      globalThis.window.removeEventListener("offline", handleOffline);
      globalThis.window.removeEventListener("online", handleOnline);
    };
  }

  private emit(): void {
    this.snapshot = {
      hostIds: [...this.profiles.keys()],
      activeHostId: this.activeHostId,
      profiles: [...this.profiles.values()],
    };
    for (const listener of this.listeners) {
      listener();
    }
  }

  getSnapshot = (): HostPoolSnapshot => this.snapshot;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getActiveHostId(): HostId | null {
    return this.activeHostId;
  }

  getHostStore(hostId: HostId): StoreApi<HostLiveState> | undefined {
    return this.stores.get(hostId);
  }

  getConnection(hostId: HostId): HostConnection | undefined {
    return this.connections.get(hostId);
  }

  getRpcClient(hostId: HostId): HostRpcClient | undefined {
    return this.rpcClients.get(hostId);
  }

  getProfile(hostId: HostId): HostProfile | undefined {
    return this.profiles.get(hostId);
  }

  addHost(profile: HostProfile, addOptions: AddHostOptions = {}): void {
    if (this.connections.has(profile.hostId)) {
      if (addOptions.activate === true) {
        this.setActiveHost(profile.hostId);
      }
      return;
    }

    const store = this.stores.getOrCreate(profile);
    this.profiles.set(profile.hostId, profile);

    const connection = new HostConnection(
      buildConnectionOptions(profile, store, this.options, (hostId, reason) => {
        this.options.onInvalidateHostCache?.(hostId, reason);
        if (this.options.queryClient !== undefined) {
          // oxlint-disable-next-line typescript/no-floating-promises -- Background TanStack Query invalidation.
          this.options.queryClient.invalidateQueries({
            queryKey: hostQueryKeys.all(hostId),
          });
        }
      })
    );

    this.connections.set(profile.hostId, connection);
    this.rpcClients.set(
      profile.hostId,
      createHostRpcClient({
        baseUrl: profile.baseUrl,
        getToken: () => connection.getToken(),
        ...(this.options.fetch === undefined
          ? {}
          : { fetch: this.options.fetch }),
      })
    );

    const shouldActivate =
      this.activeHostId === null || addOptions.activate === true;
    if (shouldActivate) {
      if (this.activeHostId !== null && this.activeHostId !== profile.hostId) {
        this.connections.get(this.activeHostId)?.setFocusMode(false);
      }
      this.activeHostId = profile.hostId;
      connection.setFocusMode(true);
    } else {
      connection.setFocusMode(false);
    }

    connection.connect();
    this.emit();
  }

  setActiveHost(hostId: HostId): void {
    if (!this.connections.has(hostId) || this.activeHostId === hostId) {
      return;
    }

    if (this.activeHostId !== null) {
      // Switch focus tier ONLY — NEVER disconnect the previous host!
      this.connections.get(this.activeHostId)?.setFocusMode(false);
    }

    this.activeHostId = hostId;
    this.connections.get(hostId)?.setFocusMode(true);
    this.emit();
  }

  removeHost(hostId: HostId): void {
    const connection = this.connections.get(hostId);
    if (connection === undefined) {
      return;
    }

    connection.dispose();
    this.connections.delete(hostId);
    this.profiles.delete(hostId);
    this.rpcClients.delete(hostId);
    this.stores.delete(hostId);

    this.options.onRemoveHostCache?.(hostId);
    if (this.options.queryClient !== undefined) {
      this.options.queryClient.removeQueries({
        queryKey: hostQueryKeys.all(hostId),
      });
    }

    if (this.activeHostId === hostId) {
      const nextHostId = this.profiles.keys().next().value ?? null;
      this.activeHostId = nextHostId;
      if (nextHostId !== null) {
        this.connections.get(nextHostId)?.setFocusMode(true);
      }
    }

    this.emit();
  }

  reconnectHost(hostId: HostId): void {
    this.connections.get(hostId)?.reconnect();
  }

  onPtyOutput(hostId: HostId, listener: PtyOutputListener): () => void {
    const connection = this.connections.get(hostId);
    if (connection === undefined) {
      return () => {
        // Host not found.
      };
    }
    return connection.onPtyOutput(listener);
  }

  disposeAll(): void {
    this.unbindNetworkEvents?.();
    this.unbindNetworkEvents = null;

    for (const connection of this.connections.values()) {
      connection.dispose();
    }
    this.connections.clear();
    this.profiles.clear();
    this.rpcClients.clear();
    this.stores.clear();
    this.activeHostId = null;
    this.emit();
  }
}

export const bootstrapInitialHosts = async (
  pool: HostConnectionPool
): Promise<void> => {
  if (globalThis.window === undefined) {
    return;
  }

  const desktopBridge = globalThis.window.__MALTOR_DESKTOP__;
  if (desktopBridge !== undefined) {
    try {
      const rawCredentials = await desktopBridge.getLocalDaemonCredentials();
      const parsed = LocalDaemonCredentialsSchema.safeParse(rawCredentials);
      if (parsed.success) {
        pool.addHost(
          {
            hostId: HostIdSchema.parse("local"),
            label: "Local Desktop Daemon",
            baseUrl: parsed.data.baseUrl,
            token: parsed.data.token,
            isLocal: true,
          },
          { activate: true }
        );
      }
    } catch {
      // Desktop credentials may not be ready yet; user can add manually.
    }
  }

  try {
    const params = new URLSearchParams(globalThis.window.location.search);
    const hostUrl = params.get("hostUrl");
    const token = params.get("token");
    if (hostUrl !== null && token !== null && token.trim().length > 0) {
      const parsedUrl = new URL(hostUrl);
      if (parsedUrl.protocol === "http:" || parsedUrl.protocol === "https:") {
        const rawLabel = params.get("label")?.trim() ?? "";
        const label = rawLabel.length > 0 ? rawLabel : parsedUrl.host;
        pool.addHost(
          {
            hostId: HostIdSchema.parse(`url-${parsedUrl.host}`),
            label,
            baseUrl: parsedUrl.origin,
            token: token.trim(),
            isLocal:
              parsedUrl.hostname === "127.0.0.1" ||
              parsedUrl.hostname === "localhost",
          },
          { activate: pool.getActiveHostId() === null }
        );
      }
    }
  } catch {
    // Ignore malformed query parameters.
  }

  if (
    import.meta.env.VITE_MSW === "true" &&
    pool.getSnapshot().hostIds.length === 0
  ) {
    pool.addHost(
      {
        hostId: HostIdSchema.parse("mock-local"),
        label: "Mock Local (127.0.0.1)",
        baseUrl: "http://127.0.0.1:14310",
        token: "mock-local-token",
        isLocal: true,
      },
      { activate: true }
    );
    pool.addHost(
      {
        hostId: HostIdSchema.parse("mock-remote"),
        label: "Mock Remote (Tailscale)",
        baseUrl: "https://remote-host.ts.net:4310",
        token: "mock-remote-token",
        isLocal: false,
      },
      { activate: false }
    );
  }
};
