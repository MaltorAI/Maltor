import type {
  ApprovalRequest,
  IdempotencyKey,
  Project,
  ProjectId,
  RunId,
  Thread,
  ThreadCreateInput,
  ThreadEvent,
  ThreadGetOutput,
  ThreadId,
  ThreadInterruptOutput,
  ThreadListEventsInput,
  ThreadListEventsOutput,
  ThreadListInput,
  ThreadListOutput,
  ThreadSendMessageInput,
  ThreadSendMessageOutput,
  ThreadStatus,
  Turn,
} from "@maltor/contract";

export interface ThreadRepository {
  list: (projectId?: ProjectId) => Thread[];
  getById: (id: ThreadId) => Thread | undefined;
  create: (thread: Thread) => Thread;
  updateStatus: (
    id: ThreadId,
    status: ThreadStatus,
    updatedAt: string
  ) => Thread | undefined;
}

export interface TurnRepository {
  createPair: (input: {
    userTurn: Turn;
    assistantTurn: Turn;
    runId: RunId;
    idempotencyKey: IdempotencyKey;
  }) => void;
  findPairByIdempotencyKey: (
    threadId: ThreadId,
    idempotencyKey: IdempotencyKey
  ) =>
    | {
        userTurn: Turn;
        assistantTurn: Turn;
        runId: RunId;
        idempotencyKey: IdempotencyKey;
      }
    | undefined;
  listByThreadId: (threadId: ThreadId) => Turn[];
}

export interface ThreadEventReadRepository {
  listAfterSeq: (
    threadId: ThreadId,
    afterSeq?: number,
    limit?: number
  ) => ThreadEvent[];
  getLatestSeq: (threadId: ThreadId) => number;
}

export interface ThreadProjectLookup {
  getById: (projectId: ProjectId) => Project | undefined;
}

export interface ThreadApprovalLookup {
  listPending: (threadId?: ThreadId) => ApprovalRequest[];
}

export interface ThreadRunLauncher {
  isThreadRunning: (threadId: ThreadId) => boolean;
  startRun: (input: {
    thread: Thread;
    userTurn: Turn;
    assistantTurn: Turn;
    runId: RunId;
    prompt: string;
    projectDirectories: readonly string[];
  }) => void;
  interruptThread: (
    threadId: ThreadId,
    currentStatus: ThreadStatus
  ) => Promise<{ interrupted: boolean; status: ThreadStatus }>;
}

export interface ThreadService {
  list: (input?: ThreadListInput) => ThreadListOutput;
  create: (input: ThreadCreateInput) => Thread;
  get: (threadId: ThreadId) => ThreadGetOutput;
  sendMessage: (input: ThreadSendMessageInput) => ThreadSendMessageOutput;
  interrupt: (threadId: ThreadId) => Promise<ThreadInterruptOutput>;
  listEvents: (input: ThreadListEventsInput) => ThreadListEventsOutput;
}
