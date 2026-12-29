import type { HostId } from "@maltor/contract";

export const hostQueryKeys = {
  all: (hostId: HostId) => ["host", hostId] as const,
  info: (hostId: HostId) => ["host", hostId, "system", "info"] as const,
};
