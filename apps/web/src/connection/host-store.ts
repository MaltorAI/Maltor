import type { HostId } from "@maltor/contract";
import type { StoreApi } from "zustand/vanilla";
import { createStore } from "zustand/vanilla";

import type { HostLiveState, HostProfile } from "./types";

export const createInitialHostLiveState = (
  profile: HostProfile
): HostLiveState => ({
  hostId: profile.hostId,
  label: profile.label,
  baseUrl: profile.baseUrl,
  isLocal: profile.isLocal ?? false,
  state: "connecting",
  isFocused: false,
  daemonInstanceId: null,
  systemInfo: null,
  lastSeqByChannel: {},
  subscribedChannels: [],
  heartbeatCount: 0,
  lastHeartbeat: null,
  lastHeartbeatAt: null,
  lastError: null,
  lastResyncReason: null,
  lastEcho: null,
  reconnectAttempt: 0,
});

export class HostStoreRegistry {
  private readonly storesByHost = new Map<HostId, StoreApi<HostLiveState>>();

  getOrCreate(profile: HostProfile): StoreApi<HostLiveState> {
    const existing = this.storesByHost.get(profile.hostId);
    if (existing !== undefined) {
      return existing;
    }
    const store = createStore<HostLiveState>(() =>
      createInitialHostLiveState(profile)
    );
    this.storesByHost.set(profile.hostId, store);
    return store;
  }

  get(hostId: HostId): StoreApi<HostLiveState> | undefined {
    return this.storesByHost.get(hostId);
  }

  has(hostId: HostId): boolean {
    return this.storesByHost.has(hostId);
  }

  delete(hostId: HostId): boolean {
    return this.storesByHost.delete(hostId);
  }

  size(): number {
    return this.storesByHost.size;
  }

  clear(): void {
    this.storesByHost.clear();
  }
}
