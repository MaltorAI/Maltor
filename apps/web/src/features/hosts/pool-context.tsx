import type { HostId } from "@maltor/contract";
import type { ReactNode } from "react";
import { createContext, useContext, useSyncExternalStore } from "react";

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

export const useHostLiveState = (
  hostId: HostId | null
): HostLiveState | null => {
  const pool = useHostPool();
  return useSyncExternalStore(pool.subscribe, () =>
    hostId === null ? null : (pool.getHostState(hostId) ?? null)
  );
};
