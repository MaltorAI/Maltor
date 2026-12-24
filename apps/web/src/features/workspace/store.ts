import type {
  ApprovalRequest,
  HostId,
  ThreadEvent,
  ThreadId,
} from "@maltor/contract";
import type { ChatDetailLevel } from "@maltor/ui/blocks/chat/assistant-turn";
import type { ChatQuestionAnswer } from "@maltor/ui/blocks/chat/question-card";
import type { StoreApi } from "zustand/vanilla";
import { createStore } from "zustand/vanilla";

const DETAIL_LEVEL_STORAGE_KEY = "maltor.web.chat.detailLevel";

const isChatDetailLevel = (value: string): value is ChatDetailLevel =>
  value === "compact" || value === "balanced" || value === "verbose";

const readStoredDetailLevel = (): ChatDetailLevel => {
  if (globalThis.localStorage === undefined) {
    return "balanced";
  }
  try {
    const raw = globalThis.localStorage.getItem(DETAIL_LEVEL_STORAGE_KEY);
    if (raw !== null && isChatDetailLevel(raw)) {
      return raw;
    }
  } catch {
    // Ignore storage access errors.
  }
  return "balanced";
};

const writeStoredDetailLevel = (level: ChatDetailLevel): void => {
  if (globalThis.localStorage === undefined) {
    return;
  }
  try {
    globalThis.localStorage.setItem(DETAIL_LEVEL_STORAGE_KEY, level);
  } catch {
    // Ignore storage quota or private-mode errors.
  }
};

const detailListeners = new Set<() => void>();
let currentDetailLevel: ChatDetailLevel = readStoredDetailLevel();

/** Persisted global 3-level detail density store (`compact` / `balanced` / `verbose`). */
export const chatDetailLevelStore = {
  getSnapshot: (): ChatDetailLevel => currentDetailLevel,
  subscribe: (listener: () => void): (() => void) => {
    detailListeners.add(listener);
    return () => {
      detailListeners.delete(listener);
    };
  },
  setLevel: (next: ChatDetailLevel): void => {
    if (next === currentDetailLevel) {
      return;
    }
    currentDetailLevel = next;
    writeStoredDetailLevel(next);
    for (const listener of detailListeners) {
      listener();
    }
  },
};

export interface WorkspaceHostState {
  activeThreadId: ThreadId | null;
  eventsByThreadId: Record<string, readonly ThreadEvent[]>;
  approvalsById: Record<string, ApprovalRequest>;
  draftByThreadId: Record<string, string>;
  answeredQuestionsById: Record<string, ChatQuestionAnswer>;
  swapped: boolean;
  inspectOpen: boolean;
  terminalOpen: boolean;
  mobileInspectOpen: boolean;
}

const createInitialWorkspaceHostState = (): WorkspaceHostState => ({
  activeThreadId: null,
  eventsByThreadId: {},
  approvalsById: {},
  draftByThreadId: {},
  answeredQuestionsById: {},
  swapped: false,
  inspectOpen: false,
  terminalOpen: false,
  mobileInspectOpen: false,
});

const mergeOrderedEvents = (
  existing: readonly ThreadEvent[],
  incoming: readonly ThreadEvent[]
): readonly ThreadEvent[] => {
  if (incoming.length === 0) {
    return existing;
  }
  const byId = new Map<string, ThreadEvent>();
  for (const evt of existing) {
    byId.set(evt.id, evt);
  }
  let changed = false;
  for (const evt of incoming) {
    if (!byId.has(evt.id)) {
      changed = true;
    }
    byId.set(evt.id, evt);
  }
  if (!changed) {
    return existing;
  }
  return [...byId.values()].toSorted((a, b) => a.seq - b.seq);
};

class WorkspaceStoreRegistry {
  private readonly storesByHost = new Map<
    HostId,
    StoreApi<WorkspaceHostState>
  >();

  getOrCreate(hostId: HostId): StoreApi<WorkspaceHostState> {
    const existing = this.storesByHost.get(hostId);
    if (existing !== undefined) {
      return existing;
    }
    const store = createStore<WorkspaceHostState>(() =>
      createInitialWorkspaceHostState()
    );
    this.storesByHost.set(hostId, store);
    return store;
  }

  delete(hostId: HostId): void {
    this.storesByHost.delete(hostId);
  }
}

export const workspaceStoreRegistry = new WorkspaceStoreRegistry();

export const mergeWorkspaceThreadEvents = (
  store: StoreApi<WorkspaceHostState>,
  threadId: ThreadId,
  incoming: readonly ThreadEvent[]
): void => {
  if (incoming.length === 0) {
    return;
  }
  store.setState((prev) => {
    const existing = prev.eventsByThreadId[threadId] ?? [];
    const merged = mergeOrderedEvents(existing, incoming);
    if (merged === existing) {
      return prev;
    }
    return {
      eventsByThreadId: {
        ...prev.eventsByThreadId,
        [threadId]: merged,
      },
    };
  });
};

export const mergeWorkspaceApprovals = (
  store: StoreApi<WorkspaceHostState>,
  approvals: readonly ApprovalRequest[]
): void => {
  if (approvals.length === 0) {
    return;
  }
  store.setState((prev) => {
    const next = { ...prev.approvalsById };
    let changed = false;
    for (const approval of approvals) {
      const current = next[approval.id];
      if (
        current === undefined ||
        current.status !== approval.status ||
        current.resolvedAt !== approval.resolvedAt
      ) {
        next[approval.id] = approval;
        changed = true;
      }
    }
    return changed ? { approvalsById: next } : prev;
  });
};
