import type { AgentPermissionOption, PermissionDecision } from "@maltor/agents";
import type {
  ApprovalDecision,
  ApprovalId,
  ApprovalRequest,
  ApprovalResolveInput,
  ApprovalRisk,
  RunId,
  ThreadId,
  TurnId,
} from "@maltor/contract";

export interface ApprovalRepository {
  create: (approval: ApprovalRequest) => ApprovalRequest;
  getById: (id: ApprovalId) => ApprovalRequest | undefined;
  listPending: (threadId?: ThreadId) => ApprovalRequest[];
  resolve: (input: {
    id: ApprovalId;
    decision: ApprovalDecision;
    resolvedAt: string;
    reason?: string;
  }) => ApprovalRequest | undefined;
  countPending: () => number;
}

export type ApprovalEventRecord =
  | {
      threadId: ThreadId;
      turnId: TurnId;
      runId: RunId | null;
      type: "approval.requested";
      payload: { approval: ApprovalRequest };
      occurredAt: string;
    }
  | {
      threadId: ThreadId;
      turnId: TurnId;
      runId: RunId | null;
      type: "approval.resolved";
      payload: {
        approval: ApprovalRequest;
        decision: ApprovalDecision;
        reason?: string;
      };
      occurredAt: string;
    };

export interface RequestApprovalInput {
  threadId: ThreadId;
  turnId: TurnId;
  runId: RunId | null;
  toolName: string;
  summary: string;
  risk: ApprovalRisk;
  payload: unknown;
  options: readonly AgentPermissionOption[];
}

export interface ApprovalGate {
  requestApproval: (input: RequestApprovalInput) => Promise<PermissionDecision>;
  listPending: (threadId?: ThreadId) => ApprovalRequest[];
  resolve: (input: ApprovalResolveInput) => ApprovalRequest;
  cancelPendingForThread: (threadId: ThreadId, reason: string) => number;
  cancelAllPending: (reason: string) => number;
  countPending: () => number;
}
