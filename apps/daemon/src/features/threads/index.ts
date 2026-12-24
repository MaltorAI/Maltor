import type { ThreadService } from "./ports";
import type { CreateThreadServiceOptions } from "./service";
import { createThreadService } from "./service";

export type { ThreadService } from "./ports";

export const createThreadsFeature = (
  options: CreateThreadServiceOptions
): ThreadService => createThreadService(options);
