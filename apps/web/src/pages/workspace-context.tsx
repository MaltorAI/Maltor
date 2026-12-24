import { createContext, use } from "react";

import type {
  WorkspaceController,
  WorkspaceHostTransport,
} from "@/features/workspace";

export interface WorkspaceRouteContextValue {
  readonly transport: WorkspaceHostTransport | null;
  readonly controller: WorkspaceController;
  readonly isCompact: boolean;
}

export const WorkspaceRouteContext =
  createContext<WorkspaceRouteContextValue | null>(null);

export const useWorkspaceRouteContext = (): WorkspaceRouteContextValue => {
  const ctx = use(WorkspaceRouteContext);
  if (ctx === null) {
    throw new Error(
      "useWorkspaceRouteContext must be used inside AppLayout WorkspaceRouteContext"
    );
  }
  return ctx;
};
