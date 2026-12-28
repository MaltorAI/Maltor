import type { z } from "zod";

import type {
  zApprovalRequest,
  zApprovalRequestedEventPayload,
  zApprovalResolvedEventPayload,
  zHostStatusPayload,
  zPtyOutputPayload,
  zTextDeltaEventPayload,
  zThinkingDeltaEventPayload,
  zThreadEvent,
  zToolCallEventPayload,
  zToolResultEventPayload,
  zTurnCompletedEventPayload,
  zTurnFailedEventPayload,
  zTurnStartedEventPayload,
  zWsApprovalUpdatedEnvelope,
  zWsApprovalUpdatedPayload,
  zWsClientFrame,
  zWsServerControlFrame,
  zWsServerEventEnvelope,
  zWsThreadEventEnvelope,
} from "../generated/zod.gen";
import {
  zApprovalDecision,
  zApprovalRisk,
  zApprovalStatus,
  zHostConnectionState,
  zThreadEventType,
  zThreadStatus,
  zTurnRole,
  zTurnStatus,
  zWsChannel,
} from "../generated/zod.gen";

export const HOST_CONNECTION_STATES = zHostConnectionState.options;
export const WS_CHANNELS = zWsChannel.options;
export const THREAD_STATUSES = zThreadStatus.options;
export const TURN_ROLES = zTurnRole.options;
export const TURN_STATUSES = zTurnStatus.options;
export const APPROVAL_RISKS = zApprovalRisk.options;
export const APPROVAL_DECISIONS = zApprovalDecision.options;
export const APPROVAL_STATUSES = zApprovalStatus.options;
export const THREAD_EVENT_TYPES = zThreadEventType.options;

export {
  zApprovalDecision as ApprovalDecisionSchema,
  zApprovalRequest as ApprovalRequestSchema,
  zApprovalRequestedEventPayload as ApprovalRequestedEventPayloadSchema,
  zApprovalResolvedEventPayload as ApprovalResolvedEventPayloadSchema,
  zApprovalRisk as ApprovalRiskSchema,
  zApprovalStatus as ApprovalStatusSchema,
  zHostConnectionState as HostConnectionStateSchema,
  zHostStatusPayload as HostStatusPayloadSchema,
  zPtyOutputPayload as PtyOutputPayloadSchema,
  zTextDeltaEventPayload as TextDeltaEventPayloadSchema,
  zThinkingDeltaEventPayload as ThinkingDeltaEventPayloadSchema,
  zThreadEvent as ThreadEventSchema,
  zThreadEventType as ThreadEventTypeSchema,
  zThreadStatus as ThreadStatusSchema,
  zToolCallEventPayload as ToolCallEventPayloadSchema,
  zToolResultEventPayload as ToolResultEventPayloadSchema,
  zTurnCompletedEventPayload as TurnCompletedEventPayloadSchema,
  zTurnFailedEventPayload as TurnFailedEventPayloadSchema,
  zTurnRole as TurnRoleSchema,
  zTurnStartedEventPayload as TurnStartedEventPayloadSchema,
  zTurnStatus as TurnStatusSchema,
  zWsApprovalUpdatedEnvelope as WsApprovalUpdatedEnvelopeSchema,
  zWsApprovalUpdatedPayload as WsApprovalUpdatedPayloadSchema,
  zWsChannel as WsChannelSchema,
  zWsClientFrame as WsClientFrameSchema,
  zWsServerControlFrame as WsServerControlFrameSchema,
  zWsServerEventEnvelope as WsServerEventEnvelopeSchema,
  zWsThreadEventEnvelope as WsThreadEventEnvelopeSchema,
} from "../generated/zod.gen";

// Infer types from the generated Zod schemas so optional/nullish fields align under exactOptionalPropertyTypes.
export type ApprovalDecision = z.infer<typeof zApprovalDecision>;
export type ApprovalRequest = z.infer<typeof zApprovalRequest>;
export type ApprovalRequestedEventPayload = z.infer<
  typeof zApprovalRequestedEventPayload
>;
export type ApprovalResolvedEventPayload = z.infer<
  typeof zApprovalResolvedEventPayload
>;
export type ApprovalRisk = z.infer<typeof zApprovalRisk>;
export type ApprovalStatus = z.infer<typeof zApprovalStatus>;
export type HostConnectionState = z.infer<typeof zHostConnectionState>;
export type HostStatusPayload = z.infer<typeof zHostStatusPayload>;
export type PtyOutputPayload = z.infer<typeof zPtyOutputPayload>;
export type TextDeltaEventPayload = z.infer<typeof zTextDeltaEventPayload>;
export type ThinkingDeltaEventPayload = z.infer<
  typeof zThinkingDeltaEventPayload
>;
export type ThreadEvent = z.infer<typeof zThreadEvent>;
export type ThreadEventType = z.infer<typeof zThreadEventType>;
export type ThreadStatus = z.infer<typeof zThreadStatus>;
export type ToolCallEventPayload = z.infer<typeof zToolCallEventPayload>;
export type ToolResultEventPayload = z.infer<typeof zToolResultEventPayload>;
export type TurnCompletedEventPayload = z.infer<
  typeof zTurnCompletedEventPayload
>;
export type TurnFailedEventPayload = z.infer<typeof zTurnFailedEventPayload>;
export type TurnRole = z.infer<typeof zTurnRole>;
export type TurnStartedEventPayload = z.infer<typeof zTurnStartedEventPayload>;
export type TurnStatus = z.infer<typeof zTurnStatus>;
export type WsApprovalUpdatedEnvelope = z.infer<
  typeof zWsApprovalUpdatedEnvelope
>;
export type WsApprovalUpdatedPayload = z.infer<
  typeof zWsApprovalUpdatedPayload
>;
export type WsChannel = z.infer<typeof zWsChannel>;
export type WsClientFrame = z.infer<typeof zWsClientFrame>;
export type WsServerControlFrame = z.infer<typeof zWsServerControlFrame>;
export type WsServerEventEnvelope = z.infer<typeof zWsServerEventEnvelope>;
export type WsThreadEventEnvelope = z.infer<typeof zWsThreadEventEnvelope>;
