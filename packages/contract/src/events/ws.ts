import { z } from "zod";

import { DomainErrorEnvelopeSchema } from "../errors";
import { DaemonInstanceIdSchema, EventIdSchema } from "../ids";
import {
  ApprovalRequestSchema,
  THREAD_EVENT_TYPES,
  ThreadEventSchema,
} from "./thread";

export const HOST_CONNECTION_STATES = [
  "connecting",
  "connected",
  "degraded",
  "reconnecting",
  "offline",
  "auth-expired",
  "host-unavailable",
  "replay-too-old",
] as const;

export const HostConnectionStateSchema = z.enum(HOST_CONNECTION_STATES);
export type HostConnectionState = z.infer<typeof HostConnectionStateSchema>;

export const WS_CHANNELS = ["host.status", "pty.output"] as const;

export const WsChannelSchema = z.enum(WS_CHANNELS);
export type WsChannel = z.infer<typeof WsChannelSchema>;

export const WsClientAuthFrameSchema = z.object({
  type: z.literal("auth"),
  token: z.string().min(1),
});

export const WsClientSubscribeFrameSchema = z.object({
  type: z.literal("subscribe"),
  channel: WsChannelSchema,
  lastSeq: z.number().int().nonnegative().optional(),
  afterSeq: z.number().int().nonnegative().optional(),
  daemonInstanceId: DaemonInstanceIdSchema.optional(),
});

export const WsClientUnsubscribeFrameSchema = z.object({
  type: z.literal("unsubscribe"),
  channel: WsChannelSchema,
});

export const WsClientPingFrameSchema = z.object({
  type: z.literal("ping"),
  timestamp: z.iso.datetime().optional(),
});

const RawWsClientFrameSchema = z.discriminatedUnion("type", [
  WsClientAuthFrameSchema,
  WsClientSubscribeFrameSchema,
  WsClientUnsubscribeFrameSchema,
  WsClientPingFrameSchema,
]);

/**
 * Validated WebSocket client frame. Accepts both `lastSeq` and `afterSeq` on
 * `subscribe` frames and normalizes `afterSeq` into `lastSeq` for cursor replay.
 */
export const WsClientFrameSchema = RawWsClientFrameSchema.refine(
  (frame) =>
    frame.type !== "subscribe" ||
    frame.lastSeq === undefined ||
    frame.afterSeq === undefined ||
    frame.lastSeq === frame.afterSeq,
  {
    message:
      "subscribe frame lastSeq and afterSeq must match when both are set",
  }
).transform((frame) => {
  if (
    frame.type === "subscribe" &&
    frame.lastSeq === undefined &&
    frame.afterSeq !== undefined
  ) {
    return {
      ...frame,
      lastSeq: frame.afterSeq,
    };
  }
  return frame;
});

export type WsClientFrame = z.infer<typeof WsClientFrameSchema>;

export const HostStatusPayloadSchema = z.object({
  activeRuns: z.number().int().nonnegative(),
  pendingApprovals: z.number().int().nonnegative(),
  uptimeMs: z.number().int().nonnegative(),
});

export type HostStatusPayload = z.infer<typeof HostStatusPayloadSchema>;

export const PtyOutputPayloadSchema = z.object({
  ptyId: z.string().min(1),
  chunk: z.string(),
});

export type PtyOutputPayload = z.infer<typeof PtyOutputPayloadSchema>;

export const WsApprovalUpdatedPayloadSchema = z.object({
  approval: ApprovalRequestSchema,
});

export type WsApprovalUpdatedPayload = z.infer<
  typeof WsApprovalUpdatedPayloadSchema
>;

export { THREAD_EVENT_TYPES as WS_THREAD_EVENT_TYPES } from "./thread";

export const WsThreadEventEnvelopeSchema = z.object({
  daemonInstanceId: DaemonInstanceIdSchema,
  stream: WsChannelSchema,
  seq: z.number().int().nonnegative(),
  eventId: EventIdSchema,
  occurredAt: z.iso.datetime(),
  type: z.enum(THREAD_EVENT_TYPES),
  payload: ThreadEventSchema,
});

export type WsThreadEventEnvelope = z.infer<typeof WsThreadEventEnvelopeSchema>;

export const WsApprovalUpdatedEnvelopeSchema = z.object({
  daemonInstanceId: DaemonInstanceIdSchema,
  stream: WsChannelSchema,
  seq: z.number().int().nonnegative(),
  eventId: EventIdSchema,
  occurredAt: z.iso.datetime(),
  type: z.literal("approval.updated"),
  payload: WsApprovalUpdatedPayloadSchema,
});

export type WsApprovalUpdatedEnvelope = z.infer<
  typeof WsApprovalUpdatedEnvelopeSchema
>;

export const WsServerEventEnvelopeSchema = z.object({
  daemonInstanceId: DaemonInstanceIdSchema,
  stream: WsChannelSchema,
  seq: z.number().int().nonnegative(),
  eventId: EventIdSchema,
  occurredAt: z.iso.datetime(),
  type: z.string().min(1),
  payload: z.unknown(),
});

export type WsServerEventEnvelope = z.infer<typeof WsServerEventEnvelopeSchema>;

export const WsServerAuthOkFrameSchema = z.object({
  type: z.literal("auth_ok"),
  daemonInstanceId: DaemonInstanceIdSchema,
});

export const WsServerAuthErrorFrameSchema = z.object({
  type: z.literal("auth_error"),
  error: DomainErrorEnvelopeSchema,
});

export const WsServerReplayCompleteFrameSchema = z.object({
  type: z.literal("replay_complete"),
  channel: WsChannelSchema,
  latestSeq: z.number().int().nonnegative(),
});

export const WsServerReplayTooOldFrameSchema = z.object({
  type: z.literal("replay_too_old"),
  channel: WsChannelSchema,
  oldestAvailableSeq: z.number().int().nonnegative(),
  latestSeq: z.number().int().nonnegative(),
});

export const WsServerInstanceMismatchFrameSchema = z.object({
  type: z.literal("instance_mismatch"),
  expectedDaemonInstanceId: DaemonInstanceIdSchema,
  actualDaemonInstanceId: DaemonInstanceIdSchema,
});

export const WsServerPongFrameSchema = z.object({
  type: z.literal("pong"),
  timestamp: z.iso.datetime(),
});

export const WsServerEventFrameSchema = z.object({
  type: z.literal("event"),
  event: WsServerEventEnvelopeSchema,
});

export const WsServerControlFrameSchema = z.discriminatedUnion("type", [
  WsServerAuthOkFrameSchema,
  WsServerAuthErrorFrameSchema,
  WsServerReplayCompleteFrameSchema,
  WsServerReplayTooOldFrameSchema,
  WsServerInstanceMismatchFrameSchema,
  WsServerPongFrameSchema,
  WsServerEventFrameSchema,
]);

export type WsServerControlFrame = z.infer<typeof WsServerControlFrameSchema>;
