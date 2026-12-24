import type { CreateRunCoordinatorOptions } from "./coordinator";
import { createRunCoordinator } from "./coordinator";
import type { RunCoordinator } from "./ports";

export { toContractAgentEvent } from "./event-mapper";
export type {
  AgentSessionLease,
  AgentSessionProvider,
  AgentSessionProviderContext,
  NewThreadEvent,
  RunCoordinator,
} from "./ports";

export const createRunsFeature = (
  options: CreateRunCoordinatorOptions
): RunCoordinator => createRunCoordinator(options);
