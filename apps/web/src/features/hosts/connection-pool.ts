import type { HostId } from "@maltor/contract";
import { HostIdSchema, LocalDaemonCredentialsSchema } from "@maltor/contract";
import type {
  ConnectionClock,
  FetchFn,
  HostApiClient,
  HostConnection,
  HostPoolSnapshot,
  WebSocketFactory,
} from "@maltor/contract/hosts";
import { HostConnectionPool as CoreHostConnectionPool } from "@maltor/contract/hosts";
import type { QueryClient } from "@tanstack/react-query";

import { webLogger } from "@/lib/logger";
import { getDesktopBridge } from "@/lib/platform";

import { hostQueryKeys } from "./query-keys";
import type {
  ApprovalUpdatedListener,
  HostLiveState,
  HostProfile,
  PtyOutputListener,
  ResyncReason,
  ThreadEventListener,
} from "./types";

export type { HostPoolSnapshot } from "@maltor/contract/hosts";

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
 * Thin React/TanStack-Query adapter around `@maltor/contract/hosts`'s
 * `HostConnectionPool` that binds browser/desktop lifecycle events and
 * invalidates host-scoped Query caches on resync/removal.
 */
export class HostConnectionPool {
  private readonly corePool: CoreHostConnectionPool;
  private readonly options: HostConnectionPoolOptions;
  private unbindNetworkEvents: (() => void) | null = null;
  private readonly unsubscribeCoreResync: () => void;

  constructor(options: HostConnectionPoolOptions = {}) {
    this.options = options;
    const {
      queryClient: _queryClient,
      isOnline,
      autoBindNetworkEvents,
      onInvalidateHostCache,
      onRemoveHostCache: _onRemoveHostCache,
      ...coreOptions
    } = options;

    const initialOnline =
      isOnline?.() ??
      (typeof globalThis.navigator?.onLine === "boolean"
        ? globalThis.navigator.onLine
        : true);

    this.corePool = new CoreHostConnectionPool({
      ...coreOptions,
      refreshCredentials: async (hostId) => {
        const current = this.corePool.getHostState(hostId);
        if (current?.isLocal !== true) {
          return null;
        }
        const desktopBridge = getDesktopBridge();
        if (desktopBridge === undefined) {
          return null;
        }
        try {
          const rawCredentials =
            await desktopBridge.getLocalDaemonCredentials();
          const parsed = LocalDaemonCredentialsSchema.safeParse(rawCredentials);
          if (!parsed.success) {
            return null;
          }
          return {
            baseUrl: parsed.data.baseUrl,
            token: parsed.data.token,
          };
        } catch {
          return null;
        }
      },
      initialVisible: !this.isDocumentHidden(),
      initialOnline,
    });

    this.unsubscribeCoreResync = this.corePool.onResync((hostId, reason) => {
      onInvalidateHostCache?.(hostId, reason);
      if (this.options.queryClient !== undefined) {
        // oxlint-disable-next-line typescript/no-floating-promises -- Background TanStack Query invalidation.
        this.options.queryClient.invalidateQueries({
          queryKey: hostQueryKeys.all(hostId),
        });
      }
    });

    if (autoBindNetworkEvents !== false) {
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

  getSnapshot = (): HostPoolSnapshot => this.corePool.getSnapshot();

  subscribe = (listener: () => void): (() => void) =>
    this.corePool.subscribe(listener);

  getActiveHostId(): HostId | null {
    return this.corePool.getActiveHostId();
  }

  getHostState(hostId: HostId): HostLiveState | undefined {
    return this.corePool.getHostState(hostId);
  }

  getConnection(hostId: HostId): HostConnection | undefined {
    return this.corePool.getConnection(hostId);
  }

  getClient(hostId: HostId): HostApiClient | undefined {
    return this.corePool.getClient(hostId);
  }

  addHost(profile: HostProfile, addOptions: AddHostOptions = {}): void {
    if (this.corePool.getConnection(profile.hostId) !== undefined) {
      if (addOptions.activate === true) {
        this.setActiveHost(profile.hostId);
      }
      return;
    }

    const shouldFocus =
      this.corePool.getActiveHostId() === null || addOptions.activate === true;
    this.corePool.addHost(profile, { focus: shouldFocus });
  }

  setActiveHost(hostId: HostId): void {
    if (
      this.corePool.getConnection(hostId) === undefined ||
      this.corePool.getActiveHostId() === hostId
    ) {
      return;
    }
    this.corePool.setActiveHost(hostId);
  }

  removeHost(hostId: HostId): void {
    if (!this.corePool.removeHost(hostId)) {
      return;
    }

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

  onResync(
    hostId: HostId,
    listener: (reason: ResyncReason) => void
  ): () => void {
    return this.corePool.onResync(filterByHost(hostId, listener));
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
    this.unsubscribeCoreResync();
    this.corePool.dispose();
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
    } catch (error: unknown) {
      webLogger.warn("Local desktop daemon credentials unavailable at boot", {
        error,
      });
    }
  }
};
