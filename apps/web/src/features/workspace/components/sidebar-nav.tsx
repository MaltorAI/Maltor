import {
  Activity01Icon,
  Add01Icon,
  Alert02Icon,
  BubbleChatIcon,
  FolderAddIcon,
  Loading03Icon,
  MessageAdd01Icon,
  Settings01Icon,
  Shield01Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import type { Project, ProjectId, Thread, ThreadId } from "@maltor/contract";
import { Badge } from "@maltor/ui/components/ui/badge";
import { Button } from "@maltor/ui/components/ui/button";
import {
  SidebarGroup,
  SidebarItem,
  SidebarRail,
} from "@maltor/ui/layouts/sidebar-rail";
import type { ReactNode } from "react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { NewProjectDialog, NewThreadDialog } from "./dialogs";

const MAX_VISIBLE_THREADS_PER_GROUP = 5;

const renderThreadIcon = (status: Thread["status"]) => {
  if (status === "running") {
    return (
      <HugeiconsIcon
        aria-hidden="true"
        className="text-info size-4"
        icon={Loading03Icon}
        strokeWidth={1.75}
      />
    );
  }
  if (status === "waiting_approval") {
    return (
      <HugeiconsIcon
        aria-hidden="true"
        className="text-warning size-4"
        icon={Shield01Icon}
        strokeWidth={1.75}
      />
    );
  }
  if (status === "error") {
    return (
      <HugeiconsIcon
        aria-hidden="true"
        className="text-destructive size-4"
        icon={Alert02Icon}
        strokeWidth={1.75}
      />
    );
  }
  return (
    <HugeiconsIcon
      aria-hidden="true"
      className="text-muted-foreground size-4"
      icon={BubbleChatIcon}
      strokeWidth={1.75}
    />
  );
};

export interface WorkspaceSidebarNavProps {
  readonly hostHeaderSlot: ReactNode;
  readonly isConnected: boolean;
  readonly isDiagnosticsRoute: boolean;
  readonly projects: readonly Project[];
  readonly threads: readonly Thread[];
  readonly activeThreadId: ThreadId | null;
  readonly pendingApprovalsCountByThreadId: ReadonlyMap<string, number>;
  readonly isCreatingProject: boolean;
  readonly isCreatingThread: boolean;
  readonly onSelectThread: (threadId: ThreadId) => void;
  readonly onCreateProject: (input: {
    name: string;
    directories: string[];
  }) => Promise<unknown>;
  readonly onCreateThread: (input: {
    title: string;
    projectId: ProjectId | null;
  }) => Promise<unknown>;
  readonly onOpenSettings: () => void;
  readonly onToggleDiagnostics: () => void;
}

/**
 * Three-zone `SidebarRail` housing the host selector strip, `+ New Thread` / `+ New Project`
 * actions, 5-row truncated project-grouped threads, and the borderless 48px Settings/Diagnostics footer.
 */
export const WorkspaceSidebarNav = ({
  hostHeaderSlot,
  isConnected,
  isDiagnosticsRoute,
  projects,
  threads,
  activeThreadId,
  pendingApprovalsCountByThreadId,
  isCreatingProject,
  isCreatingThread,
  onSelectThread,
  onCreateProject,
  onCreateThread,
  onOpenSettings,
  onToggleDiagnostics,
}: WorkspaceSidebarNavProps) => {
  const { t } = useTranslation();
  const [newProjectOpen, setNewProjectOpen] = useState(false);
  const [newThreadOpen, setNewThreadOpen] = useState(false);
  const [threadTargetProjectId, setThreadTargetProjectId] =
    useState<ProjectId | null>(null);

  const openNewThreadForProject = (projectId: ProjectId | null) => {
    setThreadTargetProjectId(projectId);
    setNewThreadOpen(true);
  };

  const unassignedThreads = threads.filter((item) => item.projectId === null);

  return (
    <>
      <SidebarRail
        bottom={
          <div className="flex w-full items-center justify-between gap-1.5">
            <Button
              className="min-w-0 flex-1 justify-start"
              data-testid="settings-trigger"
              onClick={onOpenSettings}
              size="sm"
              type="button"
              variant="ghost"
            >
              <HugeiconsIcon
                aria-hidden="true"
                data-icon="inline-start"
                icon={Settings01Icon}
                strokeWidth={1.75}
              />
              <span className="truncate">{t("settings.title")}</span>
            </Button>
            <Button
              aria-current={isDiagnosticsRoute ? "page" : undefined}
              data-testid="diagnostics-nav-trigger"
              onClick={onToggleDiagnostics}
              size="sm"
              type="button"
              variant={isDiagnosticsRoute ? "secondary" : "ghost"}
            >
              <HugeiconsIcon
                aria-hidden="true"
                data-icon="inline-start"
                icon={Activity01Icon}
                strokeWidth={1.75}
              />
              <span>{t("workspace.diagnosticsNav")}</span>
            </Button>
          </div>
        }
        top={
          <div className="flex flex-col gap-2 px-3">
            {hostHeaderSlot}
            <div className="grid grid-cols-2 gap-1.5">
              <Button
                data-testid="new-thread-trigger"
                disabled={!isConnected}
                onClick={() => {
                  openNewThreadForProject(projects[0]?.id ?? null);
                }}
                size="sm"
                type="button"
                variant="outline"
              >
                <HugeiconsIcon
                  aria-hidden="true"
                  data-icon="inline-start"
                  icon={MessageAdd01Icon}
                  strokeWidth={1.75}
                />
                <span className="truncate">{t("workspace.newThread")}</span>
              </Button>
              <Button
                data-testid="new-project-trigger"
                disabled={!isConnected}
                onClick={() => {
                  setNewProjectOpen(true);
                }}
                size="sm"
                type="button"
                variant="ghost"
              >
                <HugeiconsIcon
                  aria-hidden="true"
                  data-icon="inline-start"
                  icon={FolderAddIcon}
                  strokeWidth={1.75}
                />
                <span className="truncate">{t("workspace.newProject")}</span>
              </Button>
            </div>
          </div>
        }
      >
        {isConnected ? (
          <>
            {projects.map((project) => {
              const projectThreads = threads.filter(
                (item) => item.projectId === project.id
              );
              const pendingCount = projectThreads.reduce(
                (sum, item) =>
                  sum + (pendingApprovalsCountByThreadId.get(item.id) ?? 0),
                0
              );
              return (
                <SidebarGroup
                  key={project.id}
                  label={project.name}
                  maxVisible={MAX_VISIBLE_THREADS_PER_GROUP}
                  showLessLabel={t("workspace.showLess")}
                  showMoreLabel={(hiddenCount) =>
                    t("workspace.showMore", { count: hiddenCount })
                  }
                  trailing={
                    <div className="flex items-center gap-1">
                      {pendingCount > 0 ? (
                        <Badge variant="outline">{pendingCount}</Badge>
                      ) : null}
                      <Button
                        aria-label={`${t("workspace.newThread")}: ${project.name}`}
                        onClick={() => {
                          openNewThreadForProject(project.id);
                        }}
                        size="icon-xs"
                        type="button"
                        variant="ghost"
                      >
                        <HugeiconsIcon
                          aria-hidden="true"
                          icon={Add01Icon}
                          strokeWidth={2}
                        />
                      </Button>
                    </div>
                  }
                >
                  {projectThreads.length === 0 ? (
                    <SidebarItem disabled>
                      <span className="text-muted-foreground text-xs">
                        {t("workspace.emptyProjectThreads")}
                      </span>
                    </SidebarItem>
                  ) : (
                    projectThreads.map((thread) => {
                      const threadPending =
                        pendingApprovalsCountByThreadId.get(thread.id) ?? 0;
                      return (
                        <SidebarItem
                          active={
                            !isDiagnosticsRoute && thread.id === activeThreadId
                          }
                          badge={
                            threadPending > 0 ? (
                              <Badge variant="outline">{threadPending}</Badge>
                            ) : undefined
                          }
                          icon={renderThreadIcon(thread.status)}
                          key={thread.id}
                          onClick={() => {
                            onSelectThread(thread.id);
                          }}
                        >
                          {thread.title}
                        </SidebarItem>
                      );
                    })
                  )}
                </SidebarGroup>
              );
            })}

            {unassignedThreads.length > 0 || projects.length === 0 ? (
              <SidebarGroup
                label={t("workspace.unassignedThreads")}
                maxVisible={MAX_VISIBLE_THREADS_PER_GROUP}
                showLessLabel={t("workspace.showLess")}
                showMoreLabel={(hiddenCount) =>
                  t("workspace.showMore", { count: hiddenCount })
                }
              >
                {unassignedThreads.length === 0 ? (
                  <SidebarItem disabled>
                    <span className="text-muted-foreground text-xs">
                      {t("workspace.noThreadsYet")}
                    </span>
                  </SidebarItem>
                ) : (
                  unassignedThreads.map((thread) => {
                    const threadPending =
                      pendingApprovalsCountByThreadId.get(thread.id) ?? 0;
                    return (
                      <SidebarItem
                        active={
                          !isDiagnosticsRoute && thread.id === activeThreadId
                        }
                        badge={
                          threadPending > 0 ? (
                            <Badge variant="outline">{threadPending}</Badge>
                          ) : undefined
                        }
                        icon={renderThreadIcon(thread.status)}
                        key={thread.id}
                        onClick={() => {
                          onSelectThread(thread.id);
                        }}
                      >
                        {thread.title}
                      </SidebarItem>
                    );
                  })
                )}
              </SidebarGroup>
            ) : null}
          </>
        ) : (
          <div className="px-4 py-3 text-xs">
            <p className="text-muted-foreground leading-relaxed">
              {t("workspace.sidebarDisconnectedHint")}
            </p>
          </div>
        )}
      </SidebarRail>

      <NewProjectDialog
        isSubmitting={isCreatingProject}
        onCreateProject={onCreateProject}
        onOpenChange={setNewProjectOpen}
        open={newProjectOpen}
      />
      <NewThreadDialog
        defaultProjectId={threadTargetProjectId}
        isSubmitting={isCreatingThread}
        onCreateThread={onCreateThread}
        onOpenChange={setNewThreadOpen}
        open={newThreadOpen}
        projects={projects}
      />
    </>
  );
};
