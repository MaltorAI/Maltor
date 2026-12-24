import crypto from "node:crypto";

import type {
  Thread,
  ThreadCreateInput,
  ThreadGetOutput,
  ThreadId,
  ThreadInterruptOutput,
  ThreadListEventsInput,
  ThreadListEventsOutput,
  ThreadListInput,
  ThreadListOutput,
  ThreadSendMessageInput,
  ThreadSendMessageOutput,
  Turn,
} from "@maltor/contract";
import {
  DomainError,
  RunIdSchema,
  ThreadIdSchema,
  TurnIdSchema,
} from "@maltor/contract";

import type {
  ThreadApprovalLookup,
  ThreadEventReadRepository,
  ThreadProjectLookup,
  ThreadRepository,
  ThreadRunLauncher,
  ThreadService,
  TurnRepository,
} from "./ports";

export interface CreateThreadServiceOptions {
  threads: ThreadRepository;
  turns: TurnRepository;
  events: ThreadEventReadRepository;
  projects: ThreadProjectLookup;
  approvals: ThreadApprovalLookup;
  runs: ThreadRunLauncher;
  defaultAgentDriver?: string;
  now?: () => string;
}

const DEFAULT_AGENT_DRIVER = "acp-v1";

const requireThread = (
  threads: ThreadRepository,
  threadId: ThreadId
): Thread => {
  const existing = threads.getById(threadId);
  if (existing === undefined) {
    throw new DomainError({
      code: "NOT_FOUND",
      message: `Thread "${threadId}" not found`,
      retryable: false,
    });
  }
  return existing;
};

export const createThreadService = (
  options: CreateThreadServiceOptions
): ThreadService => {
  const now = options.now ?? (() => new Date().toISOString());
  const defaultAgentDriver = options.defaultAgentDriver ?? DEFAULT_AGENT_DRIVER;

  return {
    list: (input?: ThreadListInput): ThreadListOutput => ({
      threads: options.threads.list(input?.projectId),
    }),

    create: (input: ThreadCreateInput): Thread => {
      const projectId = input.projectId ?? null;
      if (
        projectId !== null &&
        options.projects.getById(projectId) === undefined
      ) {
        throw new DomainError({
          code: "NOT_FOUND",
          message: `Project "${projectId}" not found`,
          retryable: false,
        });
      }

      const timestamp = now();
      const thread: Thread = {
        id: ThreadIdSchema.parse(`thd-${crypto.randomUUID()}`),
        projectId,
        title: input.title.trim(),
        agentDriver: input.agentDriver?.trim() ?? defaultAgentDriver,
        model: input.model ?? null,
        status: "idle",
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      return options.threads.create(thread);
    },

    get: (threadId: ThreadId): ThreadGetOutput => {
      const thread = requireThread(options.threads, threadId);
      return {
        thread,
        turns: options.turns.listByThreadId(threadId),
        pendingApprovals: options.approvals.listPending(threadId),
      };
    },

    sendMessage: (input: ThreadSendMessageInput): ThreadSendMessageOutput => {
      const thread = requireThread(options.threads, input.threadId);

      // Durable idempotency check BEFORE active-run conflict guard so retries
      // of an in-flight or completed sendMessage always replay cleanly.
      const existingPair = options.turns.findPairByIdempotencyKey(
        input.threadId,
        input.idempotencyKey
      );
      if (existingPair !== undefined) {
        if (existingPair.userTurn.content !== input.content) {
          throw new DomainError({
            code: "IDEMPOTENCY_CONFLICT",
            message:
              "Idempotency key already used with different message content",
            retryable: false,
          });
        }
        return {
          threadId: input.threadId,
          userTurn: existingPair.userTurn,
          assistantTurn: existingPair.assistantTurn,
          runId: existingPair.runId,
          idempotencyKey: existingPair.idempotencyKey,
        };
      }

      if (options.runs.isThreadRunning(input.threadId)) {
        throw new DomainError({
          code: "CONFLICT",
          message: `Thread "${input.threadId}" already has an active agent turn`,
          retryable: false,
        });
      }

      const project =
        thread.projectId === null
          ? undefined
          : options.projects.getById(thread.projectId);
      const projectDirectories = project?.directories ?? [];

      const createdAt = now();
      const runId = RunIdSchema.parse(`run-${crypto.randomUUID()}`);
      const userTurn: Turn = {
        id: TurnIdSchema.parse(`turn-${crypto.randomUUID()}`),
        threadId: input.threadId,
        role: "user",
        content: input.content,
        status: "completed",
        createdAt,
        completedAt: createdAt,
      };
      const assistantTurn: Turn = {
        id: TurnIdSchema.parse(`turn-${crypto.randomUUID()}`),
        threadId: input.threadId,
        role: "assistant",
        content: "",
        status: "pending",
        createdAt,
        completedAt: null,
      };

      try {
        options.turns.createPair({
          userTurn,
          assistantTurn,
          runId,
          idempotencyKey: input.idempotencyKey,
        });
      } catch (error) {
        // Recover cleanly from a concurrent duplicate sendMessage race on the unique index.
        const raced = options.turns.findPairByIdempotencyKey(
          input.threadId,
          input.idempotencyKey
        );
        if (raced !== undefined) {
          if (raced.userTurn.content !== input.content) {
            throw new DomainError(
              {
                code: "IDEMPOTENCY_CONFLICT",
                message:
                  "Idempotency key already used with different message content",
                retryable: false,
              },
              error
            );
          }
          return {
            threadId: input.threadId,
            userTurn: raced.userTurn,
            assistantTurn: raced.assistantTurn,
            runId: raced.runId,
            idempotencyKey: raced.idempotencyKey,
          };
        }
        throw error;
      }

      options.runs.startRun({
        thread,
        userTurn,
        assistantTurn,
        runId,
        prompt: input.content,
        projectDirectories,
      });

      return {
        threadId: input.threadId,
        userTurn,
        assistantTurn,
        runId,
        idempotencyKey: input.idempotencyKey,
      };
    },

    interrupt: async (threadId: ThreadId): Promise<ThreadInterruptOutput> => {
      const thread = requireThread(options.threads, threadId);
      const result = await options.runs.interruptThread(
        threadId,
        thread.status
      );
      return {
        threadId,
        interrupted: result.interrupted,
        status: result.status,
      };
    },

    listEvents: (input: ThreadListEventsInput): ThreadListEventsOutput => {
      requireThread(options.threads, input.threadId);
      const items = options.events.listAfterSeq(
        input.threadId,
        input.afterSeq ?? 0,
        input.limit
      );
      const latestSeq = options.events.getLatestSeq(input.threadId);
      return {
        threadId: input.threadId,
        events: items,
        latestSeq,
      };
    },
  };
};
