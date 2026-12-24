import crypto from "node:crypto";

import type {
  AgentPermissionRequest,
  PermissionDecision,
} from "@maltor/agents";
import type {
  ApprovalRisk,
  RunId,
  ThreadId,
  ThreadStatus,
  TurnId,
} from "@maltor/contract";
import { DomainError, EventIdSchema } from "@maltor/contract";

import { toContractAgentEvent } from "./event-mapper";
import type {
  AgentSessionLease,
  AgentSessionProvider,
  RunApprovalPort,
  RunCoordinator,
  RunPersistencePort,
  StartRunInput,
} from "./ports";

export interface RunCoordinatorLogger {
  warn: (context: Record<string, unknown>, message: string) => void;
  debug: (context: Record<string, unknown>, message: string) => void;
}

export interface CreateRunCoordinatorOptions {
  sessionProvider: AgentSessionProvider;
  approvals: RunApprovalPort;
  persistence: RunPersistencePort;
  logger: RunCoordinatorLogger;
  now?: () => string;
}

interface ActiveRun {
  threadId: ThreadId;
  turnId: TurnId;
  runId: RunId;
  interrupted: boolean;
  lease: AgentSessionLease | null;
  done: Promise<void>;
}

const HIGH_RISK_PATTERN =
  /\b(?:rm|delete|drop|push|deploy|sudo|chmod|chown|kill|write|exec|shell|command)\b/iu;
const LOW_RISK_PATTERN = /\b(?:read|list|inspect|search|grep|stat|status)\b/iu;

const classifyPermissionRisk = (
  request: AgentPermissionRequest
): ApprovalRisk => {
  const label = `${request.title ?? ""} ${request.toolCallId}`;
  if (HIGH_RISK_PATTERN.test(label)) {
    return "high";
  }
  if (LOW_RISK_PATTERN.test(label)) {
    return "low";
  }
  return "medium";
};

/**
 * Orchestrates live agent turns per thread: bridges `@maltor/agents` sessions to
 * SQLite persistence, WS broadcasts, and the suspended `ApprovalGate`.
 */
export const createRunCoordinator = (
  options: CreateRunCoordinatorOptions
): RunCoordinator => {
  const now = options.now ?? (() => new Date().toISOString());
  const activeRuns = new Map<ThreadId, ActiveRun>();
  const closingLeases = new Set<Promise<void>>();

  const releaseActiveSlot = (threadId: ThreadId, active: ActiveRun): void => {
    if (activeRuns.get(threadId) === active) {
      activeRuns.delete(threadId);
    }
  };

  const scheduleLeaseClose = (
    active: ActiveRun,
    threadId: ThreadId,
    runId: RunId
  ): void => {
    const { lease } = active;
    if (lease === null) {
      return;
    }
    active.lease = null;
    const closeTask = lease
      .close()
      .catch((closeError: unknown) => {
        options.logger.debug(
          { err: closeError, threadId, runId },
          "failed to close agent session lease"
        );
      })
      .finally(() => {
        closingLeases.delete(closeTask);
      });
    closingLeases.add(closeTask);
  };

  const startRun = (input: StartRunInput): void => {
    const threadId = input.thread.id;
    if (activeRuns.has(threadId)) {
      throw new DomainError({
        code: "CONFLICT",
        message: `Thread "${threadId}" already has an active run`,
        retryable: false,
      });
    }

    const startedAt = now();
    options.persistence.updateThreadStatus(threadId, "running", startedAt);
    options.persistence.updateAssistantTurn(input.assistantTurn.id, {
      status: "streaming",
    });
    options.persistence.emitThreadEvent({
      id: EventIdSchema.parse(`evt-${crypto.randomUUID()}`),
      threadId,
      turnId: input.assistantTurn.id,
      runId: input.runId,
      type: "turn.started",
      payload: { role: "assistant" },
      occurredAt: startedAt,
    });

    const active: ActiveRun = {
      threadId,
      turnId: input.assistantTurn.id,
      runId: input.runId,
      interrupted: false,
      lease: null,
      done: Promise.resolve(),
    };
    activeRuns.set(threadId, active);

    const executeRun = async (): Promise<void> => {
      let accumulatedContent = "";
      let unsubscribe: (() => void) | null = null;

      try {
        const handlePermissionRequest = async (
          request: AgentPermissionRequest
        ): Promise<PermissionDecision> => {
          if (active.interrupted) {
            return { outcome: "cancelled" };
          }

          const toolName = request.title ?? request.toolCallId;
          const summary =
            request.title === undefined
              ? `Approve tool call ${request.toolCallId}`
              : `Approve ${request.title}`;

          const waitingAt = now();
          options.persistence.updateThreadStatus(
            threadId,
            "waiting_approval",
            waitingAt
          );
          options.persistence.updateAssistantTurn(input.assistantTurn.id, {
            status: "waiting_approval",
          });

          const decision = await options.approvals.requestApproval({
            threadId,
            turnId: input.assistantTurn.id,
            runId: input.runId,
            toolName,
            summary,
            risk: classifyPermissionRisk(request),
            payload: {
              sessionId: request.sessionId,
              toolCallId: request.toolCallId,
              options: request.options,
            },
            options: request.options,
          });

          if (!active.interrupted) {
            const resumedAt = now();
            options.persistence.updateThreadStatus(
              threadId,
              "running",
              resumedAt
            );
            options.persistence.updateAssistantTurn(input.assistantTurn.id, {
              status: "streaming",
            });
          }

          return decision;
        };

        const lease = await options.sessionProvider({
          thread: input.thread,
          projectDirectories: input.projectDirectories,
          onPermissionRequest: handlePermissionRequest,
        });
        active.lease = lease;

        if (active.interrupted) {
          const stoppedAt = now();
          options.persistence.updateAssistantTurn(input.assistantTurn.id, {
            content: accumulatedContent,
            status: "interrupted",
            completedAt: stoppedAt,
          });
          options.persistence.updateThreadStatus(
            threadId,
            "interrupted",
            stoppedAt
          );
          releaseActiveSlot(threadId, active);
          scheduleLeaseClose(active, threadId, input.runId);
          options.persistence.emitThreadEvent({
            id: EventIdSchema.parse(`evt-${crypto.randomUUID()}`),
            threadId,
            turnId: input.assistantTurn.id,
            runId: input.runId,
            type: "turn.completed",
            payload: {
              stopReason: "cancelled",
              content: accumulatedContent,
            },
            occurredAt: stoppedAt,
          });
          return;
        }

        unsubscribe = lease.session.onEvent((canonicalEvent) => {
          // Terminal events are emitted authoritatively once `turnHandle.done` settles
          // so persisted turn/thread status is guaranteed consistent before broadcast.
          if (
            canonicalEvent.kind === "turn_finished" ||
            canonicalEvent.kind === "error"
          ) {
            return;
          }

          if (canonicalEvent.kind === "text_delta") {
            accumulatedContent += canonicalEvent.text;
          }

          const mapped = toContractAgentEvent(canonicalEvent, {
            threadId,
            turnId: input.assistantTurn.id,
            runId: input.runId,
            accumulatedContent,
          });
          if (mapped !== null) {
            options.persistence.emitThreadEvent(mapped);
          }
        });

        const turnHandle = lease.session.startTurn(input.prompt, input.runId);
        const result = await turnHandle.done;

        unsubscribe();
        unsubscribe = null;

        const completedAt = now();
        const wasInterrupted =
          active.interrupted || result.stopReason === "cancelled";
        const finalTurnStatus = wasInterrupted ? "interrupted" : "completed";
        const finalThreadStatus: ThreadStatus = wasInterrupted
          ? "interrupted"
          : "idle";

        options.persistence.updateAssistantTurn(input.assistantTurn.id, {
          content: accumulatedContent,
          status: finalTurnStatus,
          completedAt,
        });
        options.persistence.updateThreadStatus(
          threadId,
          finalThreadStatus,
          completedAt
        );
        // Release active slot BEFORE emitting terminal event so a client reacting
        // immediately to `turn.completed` can start the next turn without a 409 race.
        releaseActiveSlot(threadId, active);
        scheduleLeaseClose(active, threadId, input.runId);
        options.persistence.emitThreadEvent({
          id: EventIdSchema.parse(`evt-${crypto.randomUUID()}`),
          threadId,
          turnId: input.assistantTurn.id,
          runId: input.runId,
          type: "turn.completed",
          payload: {
            stopReason: result.stopReason,
            content: accumulatedContent,
          },
          occurredAt: completedAt,
        });
      } catch (error) {
        unsubscribe?.();
        unsubscribe = null;

        const failedAt = now();
        const message = error instanceof Error ? error.message : String(error);
        options.logger.warn(
          { err: error, threadId, runId: input.runId },
          "agent turn failed"
        );

        options.persistence.updateAssistantTurn(input.assistantTurn.id, {
          content: accumulatedContent,
          status: active.interrupted ? "interrupted" : "failed",
          completedAt: failedAt,
        });
        options.persistence.updateThreadStatus(
          threadId,
          active.interrupted ? "interrupted" : "error",
          failedAt
        );
        releaseActiveSlot(threadId, active);
        scheduleLeaseClose(active, threadId, input.runId);
        options.persistence.emitThreadEvent({
          id: EventIdSchema.parse(`evt-${crypto.randomUUID()}`),
          threadId,
          turnId: input.assistantTurn.id,
          runId: input.runId,
          type: "turn.failed",
          payload: { message },
          occurredAt: failedAt,
        });
      } finally {
        unsubscribe?.();
        releaseActiveSlot(threadId, active);
        scheduleLeaseClose(active, threadId, input.runId);
      }
    };

    active.done = executeRun();
  };

  const interruptThread = async (
    threadId: ThreadId,
    currentStatus: ThreadStatus
  ): Promise<{ interrupted: boolean; status: ThreadStatus }> => {
    const active = activeRuns.get(threadId);
    if (active === undefined) {
      options.approvals.cancelPendingForThread(threadId, "Thread interrupted");
      return { interrupted: false, status: currentStatus };
    }

    active.interrupted = true;
    options.approvals.cancelPendingForThread(threadId, "Thread interrupted");

    if (active.lease !== null) {
      try {
        await active.lease.session.cancelTurn();
      } catch (error) {
        options.logger.debug(
          { err: error, threadId, runId: active.runId },
          "session.cancelTurn failed during interrupt"
        );
      }
    }

    const updatedAt = now();
    options.persistence.updateThreadStatus(threadId, "interrupted", updatedAt);
    return { interrupted: true, status: "interrupted" };
  };

  const shutdown = async (): Promise<void> => {
    options.approvals.cancelAllPending("Daemon shutting down");
    const snapshot = [...activeRuns.values()];
    for (const active of snapshot) {
      active.interrupted = true;
    }
    await Promise.allSettled(
      snapshot.map(async (active) => {
        if (active.lease !== null) {
          try {
            await active.lease.session.cancelTurn();
          } catch {
            // Best-effort cancel before hard lease teardown.
          }
          await active.lease.close();
        }
      })
    );
    await Promise.allSettled(
      snapshot.map(async (active) => {
        await active.done;
      })
    );
    await Promise.allSettled(closingLeases);
    activeRuns.clear();
  };

  return {
    isThreadRunning: (threadId: ThreadId) => activeRuns.has(threadId),
    activeRunCount: () => activeRuns.size,
    startRun,
    interruptThread,
    shutdown,
  };
};
