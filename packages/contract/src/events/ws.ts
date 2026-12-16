import { z } from "zod";

import { DomainErrorEnvelopeSchema } from "../errors";
import { DaemonInstanceIdSchema, EventIdSchema } from "../ids";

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

export const WsClientFrameSchema = z.discriminatedUnion("type", [
  WsClientAuthFrameSchema,
  WsClientSubscribeFrameSchema,
  WsClientUnsubscribeFrameSchema,
  WsClientPingFrameSchema,
]);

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
