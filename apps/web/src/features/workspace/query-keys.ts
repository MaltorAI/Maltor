import type { HostId, ThreadId } from "@maltor/contract";

export const workspaceQueryKeys = {
  projects: (hostId: HostId) => ["host", hostId, "projects"] as const,
  threads: (hostId: HostId) => ["host", hostId, "threads"] as const,
  thread: (hostId: HostId, threadId: ThreadId) =>
    ["host", hostId, "threads", threadId] as const,
  threadEvents: (hostId: HostId, threadId: ThreadId) =>
    ["host", hostId, "threads", threadId, "events"] as const,
  pendingApprovals: (hostId: HostId) =>
    ["host", hostId, "approvals", "pending"] as const,
};
