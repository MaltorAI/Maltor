import type { HostId } from "@maltor/contract";

export const hostQueryKeys = {
  all: (hostId: HostId) => ["host", hostId] as const,
  health: (hostId: HostId) => ["host", hostId, "system", "health"] as const,
  info: (hostId: HostId) => ["host", hostId, "system", "info"] as const,
  echo: (hostId: HostId) => ["host", hostId, "system", "echo"] as const,
};
