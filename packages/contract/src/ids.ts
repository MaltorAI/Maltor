import { z } from "zod";

const createIdSchema = <TBrand extends string>(
  label: TBrand,
  maxLength = 128
) =>
  z
    .string()
    .trim()
    .min(1, `${label} must be a non-empty string`)
    .max(maxLength, `${label} must be at most ${maxLength} characters`)
    .brand<TBrand>();

export const HostIdSchema = createIdSchema<"HostId">("HostId");
export type HostId = z.infer<typeof HostIdSchema>;

export const DaemonInstanceIdSchema =
  createIdSchema<"DaemonInstanceId">("DaemonInstanceId");
export type DaemonInstanceId = z.infer<typeof DaemonInstanceIdSchema>;

export const SessionIdSchema = createIdSchema<"SessionId">("SessionId");
export type SessionId = z.infer<typeof SessionIdSchema>;

export const RunIdSchema = createIdSchema<"RunId">("RunId");
export type RunId = z.infer<typeof RunIdSchema>;

export const EventIdSchema = createIdSchema<"EventId">("EventId");
export type EventId = z.infer<typeof EventIdSchema>;

export const IdempotencyKeySchema =
  createIdSchema<"IdempotencyKey">("IdempotencyKey");
export type IdempotencyKey = z.infer<typeof IdempotencyKeySchema>;

export const ProjectIdSchema = createIdSchema<"ProjectId">("ProjectId");
export type ProjectId = z.infer<typeof ProjectIdSchema>;

export const ThreadIdSchema = createIdSchema<"ThreadId">("ThreadId");
export type ThreadId = z.infer<typeof ThreadIdSchema>;

export const TurnIdSchema = createIdSchema<"TurnId">("TurnId");
export type TurnId = z.infer<typeof TurnIdSchema>;

export const ApprovalIdSchema = createIdSchema<"ApprovalId">("ApprovalId");
export type ApprovalId = z.infer<typeof ApprovalIdSchema>;
