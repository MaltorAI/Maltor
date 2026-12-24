import { oc } from "@orpc/contract";
import { z } from "zod";

import {
  ApprovalDecisionSchema,
  ApprovalRequestSchema,
} from "../events/thread";
import { ApprovalIdSchema, ThreadIdSchema } from "../ids";

export const ApprovalListPendingInputSchema = z
  .object({
    threadId: ThreadIdSchema.optional(),
  })
  .optional();

export type ApprovalListPendingInput = z.infer<
  typeof ApprovalListPendingInputSchema
>;

export const ApprovalListPendingOutputSchema = z.object({
  approvals: z.array(ApprovalRequestSchema),
});

export type ApprovalListPendingOutput = z.infer<
  typeof ApprovalListPendingOutputSchema
>;

export const ApprovalResolveInputSchema = z.object({
  approvalId: ApprovalIdSchema,
  decision: ApprovalDecisionSchema,
  reason: z.string().trim().min(1).max(1024).optional(),
});

export type ApprovalResolveInput = z.infer<typeof ApprovalResolveInputSchema>;

export const approvalsContract = {
  listPending: oc
    .input(ApprovalListPendingInputSchema)
    .output(ApprovalListPendingOutputSchema),
  resolve: oc.input(ApprovalResolveInputSchema).output(ApprovalRequestSchema),
};
