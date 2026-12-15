import type { HostId } from "@maltor/contract";
import type { ReactNode } from "react";
import { createContext, useContext, useSyncExternalStore } from "react";

import type {
  HostConnectionPool,
  HostPoolSnapshot,
} from "./host-connection-pool";
import type { HostLiveState } from "./types";

const HostPoolContext = createContext<HostConnectionPool | null>(null);

const NOOP_SUBSCRIBE = () => () => {
  // No active host store to subscribe to.
};

const NULL_SNAPSHOT = (): HostLiveState | null => null;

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
  const store = hostId === null ? undefined : pool.getHostStore(hostId);

  return useSyncExternalStore(
    store === undefined ? NOOP_SUBSCRIBE : store.subscribe,
    store === undefined ? NULL_SNAPSHOT : store.getState
  );
};
