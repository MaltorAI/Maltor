import type {
  Project,
  ProjectCreateInput,
  ProjectDeleteOutput,
  ProjectId,
  ProjectListOutput,
  ProjectUpdateInput,
} from "@maltor/contract";

export interface ProjectRepository {
  list: () => Project[];
  getById: (id: ProjectId) => Project | undefined;
  create: (project: Project) => Project;
  update: (
    id: ProjectId,
    patch: { name?: string; directories?: readonly string[]; updatedAt: string }
  ) => Project | undefined;
  delete: (id: ProjectId) => boolean;
}

export interface ProjectService {
  list: () => ProjectListOutput;
  create: (input: ProjectCreateInput) => Project;
  get: (projectId: ProjectId) => Project;
  update: (input: ProjectUpdateInput) => Project;
  delete: (projectId: ProjectId) => ProjectDeleteOutput;
}
