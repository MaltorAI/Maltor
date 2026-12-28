import type { DaemonInstanceId, HostId } from "@maltor/contract";
import { DaemonInstanceIdSchema, HostIdSchema } from "@maltor/contract";
import type { HostProfile } from "@maltor/contract/hosts";

import type { HostConnectionPool } from "@/features/hosts";

export interface MockHostConfig {
  id: HostId;
  label: string;
  baseUrl: string;
  wsUrl: string;
  token: string;
  isLocal: boolean;
  daemonInstanceId: DaemonInstanceId;
  platform: string;
  arch: string;
}

export const MOCK_HOST_CONFIGS: readonly MockHostConfig[] = [
  {
    id: HostIdSchema.parse("mock-local"),
    label: "Mock Local (127.0.0.1)",
    baseUrl: "http://127.0.0.1:14310",
    wsUrl: "ws://127.0.0.1:14310/ws",
    token: "mock-local-token",
    isLocal: true,
    daemonInstanceId: DaemonInstanceIdSchema.parse(
      "00000000-0000-4000-8000-0000000000a1"
    ),
    platform: "darwin",
    arch: "arm64",
  },
  {
    id: HostIdSchema.parse("mock-remote"),
    label: "Mock Remote (Tailscale)",
    baseUrl: "https://remote-host.ts.net:4310",
    wsUrl: "wss://remote-host.ts.net:4310/ws",
    token: "mock-remote-token",
    isLocal: false,
    daemonInstanceId: DaemonInstanceIdSchema.parse(
      "00000000-0000-4000-8000-0000000000b2"
    ),
    platform: "linux",
    arch: "x64",
  },
];

export const MOCK_HOST_PROFILES: readonly HostProfile[] = MOCK_HOST_CONFIGS.map(
  (host) => ({
    hostId: host.id,
    label: host.label,
    baseUrl: host.baseUrl,
    token: host.token,
    isLocal: host.isLocal,
  })
);

export const bootstrapMockMode = (pool: HostConnectionPool): void => {
  if (pool.getSnapshot().hosts.length > 0) {
    return;
  }
  for (const [index, profile] of MOCK_HOST_PROFILES.entries()) {
    pool.addHost(profile, { activate: index === 0 });
  }
};
