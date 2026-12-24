import { oc } from "@orpc/contract";
import { z } from "zod";

import {
  ApprovalRequestSchema,
  ThreadEventSchema,
  ThreadStatusSchema,
  TurnRoleSchema,
  TurnStatusSchema,
} from "../events/thread";
import {
  IdempotencyKeySchema,
  ProjectIdSchema,
  RunIdSchema,
  ThreadIdSchema,
  TurnIdSchema,
} from "../ids";

export const ThreadSchema = z.object({
  id: ThreadIdSchema,
  projectId: ProjectIdSchema.nullable(),
  title: z.string().trim().min(1).max(200),
  agentDriver: z.string().trim().min(1).max(64),
  model: z.string().trim().min(1).max(128).nullable(),
  status: ThreadStatusSchema,
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

export type Thread = z.infer<typeof ThreadSchema>;

export const TurnSchema = z.object({
  id: TurnIdSchema,
  threadId: ThreadIdSchema,
  role: TurnRoleSchema,
  content: z.string(),
  status: TurnStatusSchema,
  createdAt: z.iso.datetime(),
  completedAt: z.iso.datetime().nullable(),
});

export type Turn = z.infer<typeof TurnSchema>;

export const ThreadListInputSchema = z
  .object({
    projectId: ProjectIdSchema.optional(),
  })
  .optional();

export type ThreadListInput = z.infer<typeof ThreadListInputSchema>;

export const ThreadListOutputSchema = z.object({
  threads: z.array(ThreadSchema),
});

export type ThreadListOutput = z.infer<typeof ThreadListOutputSchema>;

export const ThreadCreateInputSchema = z.object({
  projectId: ProjectIdSchema.nullable().optional(),
  title: z.string().trim().min(1).max(200),
  agentDriver: z.string().trim().min(1).max(64).optional(),
  model: z.string().trim().min(1).max(128).nullable().optional(),
});

export type ThreadCreateInput = z.infer<typeof ThreadCreateInputSchema>;

export const ThreadGetInputSchema = z.object({
  threadId: ThreadIdSchema,
});

export type ThreadGetInput = z.infer<typeof ThreadGetInputSchema>;

export const ThreadGetOutputSchema = z.object({
  thread: ThreadSchema,
  turns: z.array(TurnSchema),
  pendingApprovals: z.array(ApprovalRequestSchema),
});

export type ThreadGetOutput = z.infer<typeof ThreadGetOutputSchema>;

export const ThreadSendMessageInputSchema = z.object({
  threadId: ThreadIdSchema,
  idempotencyKey: IdempotencyKeySchema,
  content: z.string().min(1).max(100_000),
});

export type ThreadSendMessageInput = z.infer<
  typeof ThreadSendMessageInputSchema
>;

export const ThreadSendMessageOutputSchema = z.object({
  threadId: ThreadIdSchema,
  userTurn: TurnSchema,
  assistantTurn: TurnSchema,
  runId: RunIdSchema,
  idempotencyKey: IdempotencyKeySchema,
});

export type ThreadSendMessageOutput = z.infer<
  typeof ThreadSendMessageOutputSchema
>;

export const ThreadInterruptInputSchema = z.object({
  threadId: ThreadIdSchema,
});

export type ThreadInterruptInput = z.infer<typeof ThreadInterruptInputSchema>;

export const ThreadInterruptOutputSchema = z.object({
  threadId: ThreadIdSchema,
  interrupted: z.boolean(),
  status: ThreadStatusSchema,
});

export type ThreadInterruptOutput = z.infer<typeof ThreadInterruptOutputSchema>;

export const ThreadListEventsInputSchema = z.object({
  threadId: ThreadIdSchema,
  afterSeq: z.number().int().nonnegative().optional(),
  limit: z.number().int().positive().max(1000).optional(),
});

export type ThreadListEventsInput = z.infer<typeof ThreadListEventsInputSchema>;

export const ThreadListEventsOutputSchema = z.object({
  threadId: ThreadIdSchema,
  events: z.array(ThreadEventSchema),
  latestSeq: z.number().int().nonnegative(),
});

export type ThreadListEventsOutput = z.infer<
  typeof ThreadListEventsOutputSchema
>;

export const threadsContract = {
  list: oc.input(ThreadListInputSchema).output(ThreadListOutputSchema),
  create: oc.input(ThreadCreateInputSchema).output(ThreadSchema),
  get: oc.input(ThreadGetInputSchema).output(ThreadGetOutputSchema),
  sendMessage: oc
    .input(ThreadSendMessageInputSchema)
    .output(ThreadSendMessageOutputSchema),
  interrupt: oc
    .input(ThreadInterruptInputSchema)
    .output(ThreadInterruptOutputSchema),
  listEvents: oc
    .input(ThreadListEventsInputSchema)
    .output(ThreadListEventsOutputSchema),
};
