import type { HostConnectionState, HostId } from "@maltor/contract";
import type { ReactNode } from "react";
import { createContext, useContext, useRef, useSyncExternalStore } from "react";

import type { HostConnectionPool, HostPoolSnapshot } from "./connection-pool";
import type { HostLiveState } from "./types";

const HostPoolContext = createContext<HostConnectionPool | null>(null);

export interface HostPoolProviderProps {
  pool: HostConnectionPool;
  children: ReactNode;
}

export const HostPoolProvider = ({ pool, children }: HostPoolProviderProps) => (
  <HostPoolContext.Provider value={pool}>{children}</HostPoolContext.Provider>
);

export const useHostPool = (): HostConnectionPool => {
  const pool = useContext(HostPoolContext);
  if (pool === null) {
    throw new Error("useHostPool must be used inside HostPoolProvider");
  }
  return pool;
};

export const useHostPoolSnapshot = (): HostPoolSnapshot => {
  const pool = useHostPool();
  return useSyncExternalStore(pool.subscribe, pool.getSnapshot);
};

export const useActiveHostId = (): HostId | null => {
  const pool = useHostPool();
  return useSyncExternalStore(
    pool.subscribe,
    () => pool.getSnapshot().activeHostId
  );
};

export const useHostIds = (): readonly HostId[] => {
  const pool = useHostPool();
  const cachedRef = useRef<readonly HostId[]>([]);
  return useSyncExternalStore(pool.subscribe, () => {
    const nextHosts = pool.getSnapshot().hosts;
    const prev = cachedRef.current;
    if (
      prev.length === nextHosts.length &&
      prev.every((id, index) => nextHosts[index]?.hostId === id)
    ) {
      return prev;
    }
    const nextIds = nextHosts.map((entry) => entry.hostId);
    cachedRef.current = nextIds;
    return nextIds;
  });
};

export const useHostLabel = (hostId: HostId | null): string | null => {
  const pool = useHostPool();
  return useSyncExternalStore(pool.subscribe, () =>
    hostId === null ? null : (pool.getHostState(hostId)?.label ?? null)
  );
};

export const useHostConnectionState = (
  hostId: HostId | null
): HostConnectionState => {
  const pool = useHostPool();
  return useSyncExternalStore(pool.subscribe, () =>
    hostId === null
      ? "offline"
      : (pool.getHostState(hostId)?.state ?? "offline")
  );
};

export const useHostLiveState = (
  hostId: HostId | null
): HostLiveState | null => {
  const pool = useHostPool();
  return useSyncExternalStore(pool.subscribe, () =>
    hostId === null ? null : (pool.getHostState(hostId) ?? null)
  );
};
