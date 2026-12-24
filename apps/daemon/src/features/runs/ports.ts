import type {
  AgentPermissionOption,
  AgentSession,
  PermissionDecision,
  PermissionRequestHandler,
} from "@maltor/agents";
import type {
  ApprovalRisk,
  RunId,
  Thread,
  ThreadEvent,
  ThreadId,
  ThreadStatus,
  Turn,
  TurnId,
  TurnStatus,
} from "@maltor/contract";

export type NewThreadEvent = Omit<ThreadEvent, "seq">;

export interface AgentSessionLease {
  readonly session: AgentSession;
  close: () => Promise<void>;
}

export interface AgentSessionProviderContext {
  thread: Thread;
  projectDirectories: readonly string[];
  onPermissionRequest: PermissionRequestHandler;
}

/**
 * Injectable factory supplying an `AgentSession` for a thread run.
 * Allows daemon composition to wire real ACP v1 agents and deterministic test fixtures identically.
 */
export type AgentSessionProvider = (
  context: AgentSessionProviderContext
) => Promise<AgentSessionLease>;

export interface RunApprovalPort {
  requestApproval: (input: {
    threadId: ThreadId;
    turnId: TurnId;
    runId: RunId | null;
    toolName: string;
    summary: string;
    risk: ApprovalRisk;
    payload: unknown;
    options: readonly AgentPermissionOption[];
  }) => Promise<PermissionDecision>;
  cancelPendingForThread: (threadId: ThreadId, reason: string) => number;
  cancelAllPending: (reason: string) => number;
}

export interface RunPersistencePort {
  updateThreadStatus: (
    threadId: ThreadId,
    status: ThreadStatus,
    updatedAt: string
  ) => Thread | undefined;
  updateAssistantTurn: (
    turnId: TurnId,
    patch: {
      content?: string;
      status?: TurnStatus;
      completedAt?: string | null;
    }
  ) => Turn | undefined;
  emitThreadEvent: (event: NewThreadEvent) => ThreadEvent;
}

export interface StartRunInput {
  thread: Thread;
  userTurn: Turn;
  assistantTurn: Turn;
  runId: RunId;
  prompt: string;
  projectDirectories: readonly string[];
}

export interface RunCoordinator {
  isThreadRunning: (threadId: ThreadId) => boolean;
  activeRunCount: () => number;
  startRun: (input: StartRunInput) => void;
  interruptThread: (
    threadId: ThreadId,
    currentStatus: ThreadStatus
  ) => Promise<{ interrupted: boolean; status: ThreadStatus }>;
  shutdown: () => Promise<void>;
}
