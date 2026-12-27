import type { HostId } from "@maltor/contract";
import { HostIdSchema, LocalDaemonCredentialsSchema } from "@maltor/contract";
import type {
  ConnectionClock,
  FetchFn,
  HostApiClient,
  HostConnection,
  HostConnectionPoolOptions as CoreHostConnectionPoolOptions,
  HostPoolSnapshot as CoreHostPoolSnapshot,
  WebSocketFactory,
} from "@maltor/contract/hosts";
import { HostConnectionPool as CoreHostConnectionPool } from "@maltor/contract/hosts";
import type { QueryClient } from "@tanstack/react-query";
import type { StoreApi } from "zustand/vanilla";

import { getDesktopBridge } from "@/lib/platform";

import { hostQueryKeys } from "./query-keys";
import { HostStoreRegistry } from "./store";
import type {
  ApprovalUpdatedListener,
  HostLiveState,
  HostProfile,
  PtyOutputListener,
  ResyncReason,
  ThreadEventListener,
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
  fetch?: FetchFn;
  isOnline?: () => boolean;
  autoBindNetworkEvents?: boolean;
  authTimeoutMs?: number;
  pingIntervalMs?: number;
  pongTimeoutMs?: number;
  reconnectBaseDelayMs?: number;
  reconnectMaxDelayMs?: number;
  maxReconnectAttempts?: number;
  onInvalidateHostCache?: (hostId: HostId, reason: ResyncReason) => void;
  onRemoveHostCache?: (hostId: HostId) => void;
}

export interface AddHostOptions {
  activate?: boolean;
}

const buildCorePoolOptions = (
  options: HostConnectionPoolOptions,
  flags: { initialVisible: boolean; initialOnline: boolean }
): CoreHostConnectionPoolOptions => {
  const {
    queryClient: _queryClient,
    isOnline: _isOnline,
    autoBindNetworkEvents: _autoBindNetworkEvents,
    onInvalidateHostCache: _onInvalidateHostCache,
    onRemoveHostCache: _onRemoveHostCache,
    ...shared
  } = options;
  const coreOptions: CoreHostConnectionPoolOptions = { ...flags };
  for (const [key, value] of Object.entries(shared)) {
    if (value !== undefined) {
      Object.assign(coreOptions, { [key]: value });
    }
  }
  return coreOptions;
};

const filterByHost =
  <TPayload>(
    hostId: HostId,
    listener: (payload: TPayload) => void
  ): ((eventHostId: HostId, payload: TPayload) => void) =>
  (eventHostId, payload) => {
    if (eventHostId === hostId) {
      listener(payload);
    }
  };

/**
 * Thin React/Zustand/TanStack-Query adapter around `@maltor/contract/hosts`'s
 * `HostConnectionPool` that binds browser/desktop lifecycle events and syncs
 * per-host live slices into `HostStoreRegistry`.
 */
export class HostConnectionPool {
  readonly stores = new HostStoreRegistry();

  private readonly corePool: CoreHostConnectionPool;
  private readonly profiles = new Map<HostId, HostProfile>();
  private readonly listeners = new Set<() => void>();
  private readonly options: HostConnectionPoolOptions;

  private snapshot: HostPoolSnapshot = {
    hostIds: [],
    activeHostId: null,
    profiles: [],
  };
  private unbindNetworkEvents: (() => void) | null = null;
  private readonly unsubscribeCoreSnapshot: () => void;
  private readonly unsubscribeCoreResync: () => void;

  constructor(options: HostConnectionPoolOptions = {}) {
    this.options = options;
    const initialOnline =
      options.isOnline?.() ??
      (typeof globalThis.navigator?.onLine === "boolean"
        ? globalThis.navigator.onLine
        : true);

    this.corePool = new CoreHostConnectionPool(
      buildCorePoolOptions(options, {
        initialVisible: !this.isDocumentHidden(),
        initialOnline,
      })
    );

    this.unsubscribeCoreSnapshot = this.corePool.subscribe((coreSnapshot) => {
      this.syncStores(coreSnapshot);
      this.emit();
    });

    this.unsubscribeCoreResync = this.corePool.onResync((hostId, reason) => {
      this.options.onInvalidateHostCache?.(hostId, reason);
      if (this.options.queryClient !== undefined) {
        // oxlint-disable-next-line typescript/no-floating-promises -- Background TanStack Query invalidation.
        this.options.queryClient.invalidateQueries({
          queryKey: hostQueryKeys.all(hostId),
        });
      }
    });

    if (options.autoBindNetworkEvents !== false) {
      this.bindBrowserNetworkEvents();
    }
  }

  private bindBrowserNetworkEvents(): void {
    const cleanups: (() => void)[] = [];
    const win = globalThis.window;
    const doc = globalThis.document;

    if (win !== undefined) {
      const handleOffline = () => {
        this.corePool.notifyOnlineChange(false);
      };
      const handleOnline = () => {
        this.corePool.notifyOnlineChange(true);
      };
      const handlePageShow = () => {
        if (doc === undefined || doc.visibilityState !== "hidden") {
          this.corePool.notifyForegroundWake();
        } else {
          this.corePool.notifyVisibilityChange(false);
        }
      };
      win.addEventListener("offline", handleOffline);
      win.addEventListener("online", handleOnline);
      win.addEventListener("pageshow", handlePageShow);
      cleanups.push(() => {
        win.removeEventListener("offline", handleOffline);
        win.removeEventListener("online", handleOnline);
        win.removeEventListener("pageshow", handlePageShow);
      });

      const desktopBridge = getDesktopBridge();
      if (typeof desktopBridge?.onWindowFocusChange === "function") {
        // WKWebView can regain focus without emitting a timely visibilitychange event.
        cleanups.push(
          desktopBridge.onWindowFocusChange((focused) => {
            if (focused) {
              this.corePool.notifyForegroundWake();
            }
          })
        );
      }
    }

    if (doc !== undefined) {
      const handleVisibilityChange = () => {
        if (doc.visibilityState === "hidden") {
          this.corePool.notifyVisibilityChange(false);
        } else {
          this.corePool.notifyForegroundWake();
        }
      };
      doc.addEventListener("visibilitychange", handleVisibilityChange);
      cleanups.push(() => {
        doc.removeEventListener("visibilitychange", handleVisibilityChange);
      });
    }

    if (cleanups.length > 0) {
      this.unbindNetworkEvents = () => {
        for (const cleanup of cleanups) {
          cleanup();
        }
      };
    }
  }

  private isDocumentHidden(): boolean {
    return (
      this.options.autoBindNetworkEvents !== false &&
      globalThis.document !== undefined &&
      globalThis.document.visibilityState === "hidden"
    );
  }

  private syncStores(coreSnapshot: CoreHostPoolSnapshot): void {
    for (const hostState of coreSnapshot.hosts) {
      const store = this.stores.get(hostState.hostId);
      // Replace by reference so unchanged background hosts do not trigger React re-renders.
      if (store !== undefined && store.getState() !== hostState) {
        store.setState(hostState, true);
      }
    }
  }

  private emit(): void {
    this.snapshot = {
      hostIds: [...this.profiles.keys()],
      activeHostId: this.corePool.getActiveHostId(),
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
    return this.corePool.getActiveHostId();
  }

  getHostStore(hostId: HostId): StoreApi<HostLiveState> | undefined {
    return this.stores.get(hostId);
  }

  getConnection(hostId: HostId): HostConnection | undefined {
    return this.corePool.getConnection(hostId);
  }

  getClient(hostId: HostId): HostApiClient | undefined {
    return this.corePool.getClient(hostId);
  }

  getProfile(hostId: HostId): HostProfile | undefined {
    return this.profiles.get(hostId);
  }

  addHost(profile: HostProfile, addOptions: AddHostOptions = {}): void {
    if (this.profiles.has(profile.hostId)) {
      if (addOptions.activate === true) {
        this.setActiveHost(profile.hostId);
      }
      return;
    }

    this.stores.getOrCreate(profile);
    this.profiles.set(profile.hostId, profile);

    const shouldFocus =
      this.corePool.getActiveHostId() === null || addOptions.activate === true;
    this.corePool.addHost(profile, { focus: shouldFocus });
  }

  setActiveHost(hostId: HostId): void {
    if (
      !this.profiles.has(hostId) ||
      this.corePool.getActiveHostId() === hostId
    ) {
      return;
    }
    this.corePool.setActiveHost(hostId);
  }

  removeHost(hostId: HostId): void {
    if (!this.profiles.has(hostId)) {
      return;
    }

    this.profiles.delete(hostId);
    this.stores.delete(hostId);
    this.corePool.removeHost(hostId);

    this.options.onRemoveHostCache?.(hostId);
    if (this.options.queryClient !== undefined) {
      this.options.queryClient.removeQueries({
        queryKey: hostQueryKeys.all(hostId),
      });
    }
  }

  reconnectHost(hostId: HostId): void {
    this.corePool.reconnectHost(hostId);
  }

  onPtyOutput(hostId: HostId, listener: PtyOutputListener): () => void {
    return this.corePool.onPtyOutput(filterByHost(hostId, listener));
  }

  onThreadEvent(hostId: HostId, listener: ThreadEventListener): () => void {
    return this.corePool.onThreadEvent(filterByHost(hostId, listener));
  }

  onApprovalUpdated(
    hostId: HostId,
    listener: ApprovalUpdatedListener
  ): () => void {
    return this.corePool.onApprovalUpdated(filterByHost(hostId, listener));
  }

  disposeAll(): void {
    this.unbindNetworkEvents?.();
    this.unbindNetworkEvents = null;
    this.unsubscribeCoreSnapshot();
    this.unsubscribeCoreResync();
    this.corePool.dispose();
    this.profiles.clear();
    this.stores.clear();
    this.emit();
  }
}

export const bootstrapInitialHosts = async (
  pool: HostConnectionPool
): Promise<void> => {
  if (globalThis.window === undefined) {
    return;
  }

  const desktopBridge = getDesktopBridge();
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

  if (
    import.meta.env.DEV &&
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
