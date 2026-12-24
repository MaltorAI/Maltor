import { oc } from "@orpc/contract";
import { z } from "zod";

import { ProjectIdSchema } from "../ids";

const ProjectDirectorySchema = z.string().trim().min(1).max(4096);

export const ProjectSchema = z.object({
  id: ProjectIdSchema,
  name: z.string().trim().min(1).max(200),
  directories: z.array(ProjectDirectorySchema),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

export type Project = z.infer<typeof ProjectSchema>;

export const ProjectListOutputSchema = z.object({
  projects: z.array(ProjectSchema),
});

export type ProjectListOutput = z.infer<typeof ProjectListOutputSchema>;

export const ProjectCreateInputSchema = z.object({
  name: z.string().trim().min(1).max(200),
  directories: z.array(ProjectDirectorySchema).optional(),
});

export type ProjectCreateInput = z.infer<typeof ProjectCreateInputSchema>;

export const ProjectGetInputSchema = z.object({
  projectId: ProjectIdSchema,
});

export type ProjectGetInput = z.infer<typeof ProjectGetInputSchema>;

export const ProjectUpdateInputSchema = z.object({
  projectId: ProjectIdSchema,
  name: z.string().trim().min(1).max(200).optional(),
  directories: z.array(ProjectDirectorySchema).optional(),
});

export type ProjectUpdateInput = z.infer<typeof ProjectUpdateInputSchema>;

export const ProjectDeleteInputSchema = z.object({
  projectId: ProjectIdSchema,
});

export type ProjectDeleteInput = z.infer<typeof ProjectDeleteInputSchema>;

export const ProjectDeleteOutputSchema = z.object({
  projectId: ProjectIdSchema,
  deleted: z.literal(true),
});

export type ProjectDeleteOutput = z.infer<typeof ProjectDeleteOutputSchema>;

export const projectsContract = {
  list: oc.output(ProjectListOutputSchema),
  create: oc.input(ProjectCreateInputSchema).output(ProjectSchema),
  get: oc.input(ProjectGetInputSchema).output(ProjectSchema),
  update: oc.input(ProjectUpdateInputSchema).output(ProjectSchema),
  delete: oc.input(ProjectDeleteInputSchema).output(ProjectDeleteOutputSchema),
};
