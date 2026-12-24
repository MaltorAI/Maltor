import { z } from "zod";

import {
  ApprovalIdSchema,
  EventIdSchema,
  RunIdSchema,
  ThreadIdSchema,
  TurnIdSchema,
} from "../ids";

export const THREAD_STATUSES = [
  "idle",
  "running",
  "waiting_approval",
  "error",
  "interrupted",
] as const;

export const ThreadStatusSchema = z.enum(THREAD_STATUSES);
export type ThreadStatus = z.infer<typeof ThreadStatusSchema>;

export const TURN_ROLES = ["user", "assistant"] as const;
export const TurnRoleSchema = z.enum(TURN_ROLES);
export type TurnRole = z.infer<typeof TurnRoleSchema>;

export const TURN_STATUSES = [
  "pending",
  "streaming",
  "waiting_approval",
  "completed",
  "interrupted",
  "failed",
] as const;

export const TurnStatusSchema = z.enum(TURN_STATUSES);
export type TurnStatus = z.infer<typeof TurnStatusSchema>;

export const APPROVAL_RISKS = ["low", "medium", "high"] as const;
export const ApprovalRiskSchema = z.enum(APPROVAL_RISKS);
export type ApprovalRisk = z.infer<typeof ApprovalRiskSchema>;

export const APPROVAL_DECISIONS = [
  "approved_once",
  "approved_session",
  "denied",
] as const;

export const ApprovalDecisionSchema = z.enum(APPROVAL_DECISIONS);
export type ApprovalDecision = z.infer<typeof ApprovalDecisionSchema>;

export const APPROVAL_STATUSES = ["pending", ...APPROVAL_DECISIONS] as const;

export const ApprovalStatusSchema = z.enum(APPROVAL_STATUSES);
export type ApprovalStatus = z.infer<typeof ApprovalStatusSchema>;

/**
 * Persisted permission gate record emitted when an agent requests host approval.
 */
export const ApprovalRequestSchema = z.object({
  id: ApprovalIdSchema,
  threadId: ThreadIdSchema,
  turnId: TurnIdSchema,
  toolName: z.string().min(1).max(256),
  summary: z.string().min(1).max(2048),
  risk: ApprovalRiskSchema,
  payload: z.unknown(),
  status: ApprovalStatusSchema,
  decisionReason: z.string().max(1024).nullable().optional(),
  createdAt: z.iso.datetime(),
  resolvedAt: z.iso.datetime().nullable(),
});

export type ApprovalRequest = z.infer<typeof ApprovalRequestSchema>;

export const THREAD_EVENT_TYPES = [
  "turn.started",
  "text.delta",
  "thinking.delta",
  "tool.call",
  "tool.result",
  "approval.requested",
  "approval.resolved",
  "turn.completed",
  "turn.failed",
] as const;

export const ThreadEventTypeSchema = z.enum(THREAD_EVENT_TYPES);
export type ThreadEventType = z.infer<typeof ThreadEventTypeSchema>;

const ThreadEventBaseFields = {
  id: EventIdSchema,
  seq: z.number().int().positive(),
  threadId: ThreadIdSchema,
  turnId: TurnIdSchema,
  runId: RunIdSchema.nullable(),
  occurredAt: z.iso.datetime(),
};

export const TurnStartedEventPayloadSchema = z.object({
  role: TurnRoleSchema,
  content: z.string().optional(),
});

export const TextDeltaEventPayloadSchema = z.object({
  delta: z.string(),
  messageId: z.string().min(1).optional(),
});

export const ThinkingDeltaEventPayloadSchema = z.object({
  delta: z.string(),
  messageId: z.string().min(1).optional(),
});

export const ToolCallEventPayloadSchema = z.object({
  toolCallId: z.string().min(1),
  toolName: z.string().min(1),
  status: z.string().min(1),
  input: z.unknown().optional(),
});

export const ToolResultEventPayloadSchema = z.object({
  toolCallId: z.string().min(1),
  toolName: z.string().min(1).optional(),
  status: z.string().min(1),
  output: z.unknown().optional(),
  isError: z.boolean().optional(),
});

export const ApprovalRequestedEventPayloadSchema = z.object({
  approval: ApprovalRequestSchema,
});

export const ApprovalResolvedEventPayloadSchema = z.object({
  approval: ApprovalRequestSchema,
  decision: ApprovalDecisionSchema,
  reason: z.string().max(1024).optional(),
});

export const TurnCompletedEventPayloadSchema = z.object({
  stopReason: z.string().min(1),
  content: z.string(),
});

export const TurnFailedEventPayloadSchema = z.object({
  message: z.string().min(1),
  code: z.string().min(1).optional(),
});

/**
 * Monotonically sequenced domain event emitted during a thread's agent turns.
 * Persisted in SQLite and broadcast over the cursor-replayed WebSocket stream.
 */
export const ThreadEventSchema = z.discriminatedUnion("type", [
  z.object({
    ...ThreadEventBaseFields,
    type: z.literal("turn.started"),
    payload: TurnStartedEventPayloadSchema,
  }),
  z.object({
    ...ThreadEventBaseFields,
    type: z.literal("text.delta"),
    payload: TextDeltaEventPayloadSchema,
  }),
  z.object({
    ...ThreadEventBaseFields,
    type: z.literal("thinking.delta"),
    payload: ThinkingDeltaEventPayloadSchema,
  }),
  z.object({
    ...ThreadEventBaseFields,
    type: z.literal("tool.call"),
    payload: ToolCallEventPayloadSchema,
  }),
  z.object({
    ...ThreadEventBaseFields,
    type: z.literal("tool.result"),
    payload: ToolResultEventPayloadSchema,
  }),
  z.object({
    ...ThreadEventBaseFields,
    type: z.literal("approval.requested"),
    payload: ApprovalRequestedEventPayloadSchema,
  }),
  z.object({
    ...ThreadEventBaseFields,
    type: z.literal("approval.resolved"),
    payload: ApprovalResolvedEventPayloadSchema,
  }),
  z.object({
    ...ThreadEventBaseFields,
    type: z.literal("turn.completed"),
    payload: TurnCompletedEventPayloadSchema,
  }),
  z.object({
    ...ThreadEventBaseFields,
    type: z.literal("turn.failed"),
    payload: TurnFailedEventPayloadSchema,
  }),
]);

export type ThreadEvent = z.infer<typeof ThreadEventSchema>;
