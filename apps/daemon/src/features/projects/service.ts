import crypto from "node:crypto";

import type {
  Project,
  ProjectCreateInput,
  ProjectDeleteOutput,
  ProjectId,
  ProjectUpdateInput,
} from "@maltor/contract";
import { DomainError, ProjectIdSchema } from "@maltor/contract";

import type { ProjectRepository, ProjectService } from "./ports";

export interface CreateProjectServiceOptions {
  repository: ProjectRepository;
  now?: () => string;
}

const normalizeDirectories = (
  directories: readonly string[] | undefined
): string[] => {
  if (directories === undefined) {
    return [];
  }
  const unique = new Set<string>();
  for (const dir of directories) {
    const trimmed = dir.trim();
    if (trimmed.length > 0) {
      unique.add(trimmed);
    }
  }
  return [...unique];
};

export const createProjectService = (
  options: CreateProjectServiceOptions
): ProjectService => {
  const now = options.now ?? (() => new Date().toISOString());

  return {
    list: () => ({
      projects: options.repository.list(),
    }),

    create: (input: ProjectCreateInput): Project => {
      const timestamp = now();
      const project: Project = {
        id: ProjectIdSchema.parse(`proj-${crypto.randomUUID()}`),
        name: input.name.trim(),
        directories: normalizeDirectories(input.directories),
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      return options.repository.create(project);
    },

    get: (projectId: ProjectId): Project => {
      const existing = options.repository.getById(projectId);
      if (existing === undefined) {
        throw new DomainError({
          code: "NOT_FOUND",
          message: `Project "${projectId}" not found`,
          retryable: false,
        });
      }
      return existing;
    },

    update: (input: ProjectUpdateInput): Project => {
      const patch: {
        name?: string;
        directories?: readonly string[];
        updatedAt: string;
      } = {
        updatedAt: now(),
        ...(input.name === undefined ? {} : { name: input.name.trim() }),
        ...(input.directories === undefined
          ? {}
          : { directories: normalizeDirectories(input.directories) }),
      };

      const updated = options.repository.update(input.projectId, patch);
      if (updated === undefined) {
        throw new DomainError({
          code: "NOT_FOUND",
          message: `Project "${input.projectId}" not found`,
          retryable: false,
        });
      }
      return updated;
    },

    delete: (projectId: ProjectId): ProjectDeleteOutput => {
      const deleted = options.repository.delete(projectId);
      if (!deleted) {
        throw new DomainError({
          code: "NOT_FOUND",
          message: `Project "${projectId}" not found`,
          retryable: false,
        });
      }
      return {
        projectId,
        deleted: true,
      };
    },
  };
};
