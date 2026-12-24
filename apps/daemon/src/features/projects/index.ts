import type { ProjectService } from "./ports";
import type { CreateProjectServiceOptions } from "./service";
import { createProjectService } from "./service";

export type { ProjectService } from "./ports";

export const createProjectsFeature = (
  options: CreateProjectServiceOptions
): ProjectService => createProjectService(options);
