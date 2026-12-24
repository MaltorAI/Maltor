import type { CreateApprovalGateOptions } from "./gate";
import { createApprovalGate } from "./gate";
import type { ApprovalGate } from "./ports";

export type { ApprovalGate } from "./ports";

export const createApprovalsFeature = (
  options: CreateApprovalGateOptions
): ApprovalGate => createApprovalGate(options);
