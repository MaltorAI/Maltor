import crypto from "node:crypto";

import type { AgentPermissionOption, PermissionDecision } from "@maltor/agents";
import type {
  ApprovalDecision,
  ApprovalId,
  ApprovalRequest,
  ApprovalResolveInput,
  RunId,
  ThreadId,
} from "@maltor/contract";
import { ApprovalIdSchema, DomainError } from "@maltor/contract";

import type {
  ApprovalEventRecord,
  ApprovalGate,
  ApprovalRepository,
  RequestApprovalInput,
} from "./ports";

export interface CreateApprovalGateOptions {
  repository: ApprovalRepository;
  onEvent: (event: ApprovalEventRecord) => void;
  now?: () => string;
}

interface PendingApprovalHandle {
  approval: ApprovalRequest;
  runId: RunId | null;
  options: readonly AgentPermissionOption[];
  resolveDecision: (decision: PermissionDecision) => void;
}

/**
 * Maps a Maltor approval resolution decision onto the best-matching ACP v1
 * permission option, failing closed (`cancelled`) when no compatible option exists.
 */
export const selectPermissionDecision = (
  decision: ApprovalDecision,
  options: readonly AgentPermissionOption[]
): PermissionDecision => {
  if (decision === "approved_session") {
    const match =
      options.find((opt) => opt.kind === "allow_always") ??
      options.find((opt) => opt.kind === "allow_once") ??
      options.find((opt) => opt.kind.startsWith("allow")) ??
      options[0];
    return match === undefined
      ? { outcome: "cancelled" }
      : { outcome: "selected", optionId: match.optionId };
  }

  if (decision === "approved_once") {
    const match =
      options.find((opt) => opt.kind === "allow_once") ??
      options.find((opt) => opt.kind.startsWith("allow")) ??
      options[0];
    return match === undefined
      ? { outcome: "cancelled" }
      : { outcome: "selected", optionId: match.optionId };
  }

  const rejectMatch =
    options.find((opt) => opt.kind === "reject_once") ??
    options.find((opt) => opt.kind.startsWith("reject"));
  return rejectMatch === undefined
    ? { outcome: "cancelled" }
    : { outcome: "selected", optionId: rejectMatch.optionId };
};

/**
 * Coordinates durable approval persistence with in-flight suspended agent promises.
 * Guarantees fail-closed cancellation on interrupt/shutdown and conflict rejection on double-resolve.
 */
export const createApprovalGate = (
  options: CreateApprovalGateOptions
): ApprovalGate => {
  const now = options.now ?? (() => new Date().toISOString());
  const pendingById = new Map<ApprovalId, PendingApprovalHandle>();
  const sessionApprovedTools = new Map<ThreadId, Set<string>>();

  const hasSessionApproval = (threadId: ThreadId, toolName: string): boolean =>
    sessionApprovedTools.get(threadId)?.has(toolName) === true;

  const grantSessionApproval = (threadId: ThreadId, toolName: string): void => {
    let allowed = sessionApprovedTools.get(threadId);
    if (allowed === undefined) {
      allowed = new Set();
      sessionApprovedTools.set(threadId, allowed);
    }
    allowed.add(toolName);
  };

  const requestApproval = async (
    input: RequestApprovalInput
  ): Promise<PermissionDecision> => {
    if (hasSessionApproval(input.threadId, input.toolName)) {
      return selectPermissionDecision("approved_session", input.options);
    }

    const timestamp = now();
    const approval: ApprovalRequest = {
      id: ApprovalIdSchema.parse(`appr-${crypto.randomUUID()}`),
      threadId: input.threadId,
      turnId: input.turnId,
      toolName: input.toolName,
      summary: input.summary,
      risk: input.risk,
      payload: input.payload,
      status: "pending",
      createdAt: timestamp,
      resolvedAt: null,
    };

    const persisted = options.repository.create(approval);
    const deferred = Promise.withResolvers<PermissionDecision>();

    pendingById.set(persisted.id, {
      approval: persisted,
      runId: input.runId,
      options: input.options,
      resolveDecision: deferred.resolve,
    });

    options.onEvent({
      threadId: persisted.threadId,
      turnId: persisted.turnId,
      runId: input.runId,
      type: "approval.requested",
      payload: { approval: persisted },
      occurredAt: timestamp,
    });

    return await deferred.promise;
  };

  const resolve = (input: ApprovalResolveInput): ApprovalRequest => {
    const existing = options.repository.getById(input.approvalId);
    if (existing === undefined) {
      throw new DomainError({
        code: "NOT_FOUND",
        message: `Approval "${input.approvalId}" not found`,
        retryable: false,
      });
    }

    if (existing.status !== "pending") {
      throw new DomainError({
        code: "CONFLICT",
        message: `Approval "${input.approvalId}" is already resolved (${existing.status})`,
        retryable: false,
      });
    }

    const resolvedAt = now();
    const updated = options.repository.resolve({
      id: input.approvalId,
      decision: input.decision,
      resolvedAt,
      ...(input.reason === undefined ? {} : { reason: input.reason }),
    });

    if (updated === undefined) {
      throw new DomainError({
        code: "CONFLICT",
        message: `Approval "${input.approvalId}" was concurrently resolved`,
        retryable: false,
      });
    }

    if (input.decision === "approved_session") {
      grantSessionApproval(updated.threadId, updated.toolName);
    }

    const handle = pendingById.get(input.approvalId);
    pendingById.delete(input.approvalId);

    options.onEvent({
      threadId: updated.threadId,
      turnId: updated.turnId,
      runId: handle?.runId ?? null,
      type: "approval.resolved",
      payload: {
        approval: updated,
        decision: input.decision,
        ...(input.reason === undefined ? {} : { reason: input.reason }),
      },
      occurredAt: resolvedAt,
    });

    if (handle !== undefined) {
      handle.resolveDecision(
        selectPermissionDecision(input.decision, handle.options)
      );
    }

    return updated;
  };

  const cancelHandles = (
    handles: readonly PendingApprovalHandle[],
    reason: string
  ): number => {
    let cancelledCount = 0;
    for (const handle of handles) {
      pendingById.delete(handle.approval.id);
      const resolvedAt = now();
      const updated = options.repository.resolve({
        id: handle.approval.id,
        decision: "denied",
        resolvedAt,
        reason,
      });

      if (updated !== undefined) {
        options.onEvent({
          threadId: updated.threadId,
          turnId: updated.turnId,
          runId: handle.runId,
          type: "approval.resolved",
          payload: {
            approval: updated,
            decision: "denied",
            reason,
          },
          occurredAt: resolvedAt,
        });
      }

      handle.resolveDecision({ outcome: "cancelled" });
      cancelledCount += 1;
    }
    return cancelledCount;
  };

  const cancelPendingForThread = (
    threadId: ThreadId,
    reason: string
  ): number => {
    const matching = [...pendingById.values()].filter(
      (handle) => handle.approval.threadId === threadId
    );
    return cancelHandles(matching, reason);
  };

  const cancelAllPending = (reason: string): number =>
    cancelHandles([...pendingById.values()], reason);

  return {
    requestApproval,
    listPending: (threadId?: ThreadId) =>
      options.repository.listPending(threadId),
    resolve,
    cancelPendingForThread,
    cancelAllPending,
    countPending: () => options.repository.countPending(),
  };
};
