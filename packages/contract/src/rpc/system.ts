import type {
  InferContractRouterInputs,
  InferContractRouterOutputs,
} from "@orpc/contract";
import { oc } from "@orpc/contract";
import { z } from "zod";

import { DaemonInstanceIdSchema, IdempotencyKeySchema } from "../ids";
import { approvalsContract } from "./approvals";
import { projectsContract } from "./projects";
import { threadsContract } from "./threads";

export const SystemCapabilitiesSchema = z.object({
  acpV1: z.boolean(),
  mcpStreamableHttp: z.boolean(),
  pty: z.boolean(),
  webStatic: z.boolean(),
});

export type SystemCapabilities = z.infer<typeof SystemCapabilitiesSchema>;

export const SystemHealthOutputSchema = z.object({
  ok: z.literal(true),
  timestamp: z.iso.datetime(),
});

export type SystemHealthOutput = z.infer<typeof SystemHealthOutputSchema>;

export const SystemInfoOutputSchema = z.object({
  daemonInstanceId: DaemonInstanceIdSchema,
  protocolVersion: z.string().min(1),
  version: z.string().min(1),
  platform: z.string().min(1),
  arch: z.string().min(1),
  nodeVersion: z.string().min(1),
  capabilities: SystemCapabilitiesSchema,
});

export type SystemInfoOutput = z.infer<typeof SystemInfoOutputSchema>;

export const SystemEchoInputSchema = z.object({
  idempotencyKey: IdempotencyKeySchema,
  message: z.string().min(1).max(4096),
});

export type SystemEchoInput = z.infer<typeof SystemEchoInputSchema>;

export const SystemEchoOutputSchema = z.object({
  idempotencyKey: IdempotencyKeySchema,
  message: z.string().min(1),
  echoedAt: z.iso.datetime(),
  daemonInstanceId: DaemonInstanceIdSchema,
});

export type SystemEchoOutput = z.infer<typeof SystemEchoOutputSchema>;

export const systemContract = {
  health: oc.output(SystemHealthOutputSchema),
  info: oc.output(SystemInfoOutputSchema),
  echo: oc.input(SystemEchoInputSchema).output(SystemEchoOutputSchema),
};

/**
 * System-only base contract implemented by the core HTTP transport host.
 * Kept separate from `domainContract` so daemon composition wires domain RPC
 * vertical slices independently of the low-level HTTP transport host.
 */
export const contract = {
  system: systemContract,
};

/**
 * Domain RPC contract slices wired by `apps/daemon/src/compose/http.ts`.
 */
export const domainContract = {
  projects: projectsContract,
  threads: threadsContract,
  approvals: approvalsContract,
};

/**
 * Complete daemon oRPC contract surface exposed at `/rpc/*`.
 */
export const daemonContract = {
  system: systemContract,
  projects: projectsContract,
  threads: threadsContract,
  approvals: approvalsContract,
};

export type DaemonContract = typeof daemonContract;
export type DomainContract = typeof domainContract;
export type Contract = DaemonContract;
export type ContractInputs = InferContractRouterInputs<Contract>;
export type ContractOutputs = InferContractRouterOutputs<Contract>;
