import type {
  ApprovalDecision,
  ApprovalId,
  ApprovalRequest,
  Project,
  ProjectId,
  Thread,
  ThreadId,
} from "@maltor/contract";
import { ApprovalIdSchema, IdempotencyKeySchema } from "@maltor/contract";
import type { ChatDetailLevel } from "@maltor/ui/blocks/chat/assistant-turn";
import type { ChatQuestionAnswer } from "@maltor/ui/blocks/chat/question-card";
import { toast } from "@maltor/ui/components/ui/toast";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import type { StoreApi } from "zustand/vanilla";

import { workspaceQueryKeys } from "./query-keys";
import type { WorkspaceHostState } from "./store";
import {
  chatDetailLevelStore,
  mergeWorkspaceApprovals,
  mergeWorkspaceThreadEvents,
  workspaceStoreRegistry,
} from "./store";
import { projectThreadConversation } from "./turn-projector";
import type { WorkspaceHostTransport } from "./types";

const createIdempotencyKey = () =>
  IdempotencyKeySchema.parse(
    globalThis.crypto !== undefined &&
      typeof globalThis.crypto.randomUUID === "function"
      ? globalThis.crypto.randomUUID()
      : `msg-${Date.now()}-${Math.random().toString(16).slice(2)}`
  );

const updateDetailLevel = (level: ChatDetailLevel): void => {
  chatDetailLevelStore.setLevel(level);
};

const EMPTY_HOST_STATE: WorkspaceHostState = {
  activeThreadId: null,
  eventsByThreadId: {},
  approvalsById: {},
  draftByThreadId: {},
  answeredQuestionsById: {},
  swapped: false,
  inspectOpen: false,
  terminalOpen: false,
  mobileInspectOpen: false,
};

const EMPTY_PROJECTS: readonly Project[] = [];
const EMPTY_THREADS: readonly Thread[] = [];
const EMPTY_APPROVALS: readonly ApprovalRequest[] = [];

const subscribeNoop = (): (() => void) => () => {
  // No active host store.
};

const getEmptyHostState = (): WorkspaceHostState => EMPTY_HOST_STATE;

export interface SubmittingApprovalState {
  readonly approvalId: ApprovalId;
  readonly decision: ApprovalDecision;
}

const useWorkspaceLiveSubscriptions = (
  transport: WorkspaceHostTransport | null,
  hostStore: StoreApi<WorkspaceHostState> | null
): void => {
  const queryClient = useQueryClient();

  useEffect(() => {
    if (transport === null || hostStore === null) {
      return () => {
        // No active host transport.
      };
    }

    const unsubThread = transport.onThreadEvent((event) => {
      mergeWorkspaceThreadEvents(hostStore, event.threadId, [event]);

      if (
        event.type === "approval.requested" ||
        event.type === "approval.resolved"
      ) {
        mergeWorkspaceApprovals(hostStore, [event.payload.approval]);
        // oxlint-disable-next-line typescript/no-floating-promises -- Background TanStack Query refresh.
        queryClient.invalidateQueries({
          queryKey: workspaceQueryKeys.pendingApprovals(transport.hostId),
        });
      }

      if (
        event.type === "turn.started" ||
        event.type === "turn.completed" ||
        event.type === "turn.failed" ||
        event.type === "approval.requested" ||
        event.type === "approval.resolved"
      ) {
        // oxlint-disable-next-line typescript/no-floating-promises -- Background TanStack Query refresh.
        queryClient.invalidateQueries({
          queryKey: workspaceQueryKeys.threads(transport.hostId),
        });
        // oxlint-disable-next-line typescript/no-floating-promises -- Background TanStack Query refresh.
        queryClient.invalidateQueries({
          queryKey: workspaceQueryKeys.thread(transport.hostId, event.threadId),
        });
      }
    });

    const unsubApproval = transport.onApprovalUpdated(({ approval }) => {
      mergeWorkspaceApprovals(hostStore, [approval]);
      // oxlint-disable-next-line typescript/no-floating-promises -- Background TanStack Query refresh.
      queryClient.invalidateQueries({
        queryKey: workspaceQueryKeys.pendingApprovals(transport.hostId),
      });
      // oxlint-disable-next-line typescript/no-floating-promises -- Background TanStack Query refresh.
      queryClient.invalidateQueries({
        queryKey: workspaceQueryKeys.thread(
          transport.hostId,
          approval.threadId
        ),
      });
    });

    return () => {
      unsubThread();
      unsubApproval();
    };
  }, [hostStore, queryClient, transport]);
};

const useWorkspaceMutations = (options: {
  readonly transport: WorkspaceHostTransport | null;
  readonly hostStore: StoreApi<WorkspaceHostState> | null;
  readonly effectiveThreadId: ThreadId | null;
  readonly defaultProjectId: ProjectId | null;
}) => {
  const { transport, hostStore, effectiveThreadId, defaultProjectId } = options;
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [submittingApproval, setSubmittingApproval] =
    useState<SubmittingApprovalState | null>(null);

  const createProjectMutation = useMutation({
    mutationFn: async (input: { name: string; directories: string[] }) => {
      if (transport === null) {
        throw new Error("No active host");
      }
      return await transport.rpc.projects.create({
        name: input.name,
        ...(input.directories.length > 0
          ? { directories: input.directories }
          : {}),
      });
    },
    onSuccess: (created) => {
      if (transport !== null) {
        // oxlint-disable-next-line typescript/no-floating-promises -- Post-mutation cache refresh.
        queryClient.invalidateQueries({
          queryKey: workspaceQueryKeys.projects(transport.hostId),
        });
      }
      toast.add({
        title: t("workspace.toastProjectCreated"),
        description: created.name,
        type: "success",
      });
    },
    onError: (error) => {
      toast.add({
        title: t("workspace.toastActionFailed"),
        description: error instanceof Error ? error.message : String(error),
        type: "error",
      });
    },
  });

  const createThreadMutation = useMutation({
    mutationFn: async (input: {
      title: string;
      projectId: ProjectId | null;
    }) => {
      if (transport === null) {
        throw new Error("No active host");
      }
      return await transport.rpc.threads.create({
        title: input.title,
        projectId: input.projectId,
      });
    },
    onSuccess: (created) => {
      hostStore?.setState({ activeThreadId: created.id });
      if (transport !== null) {
        // oxlint-disable-next-line typescript/no-floating-promises -- Post-mutation cache refresh.
        queryClient.invalidateQueries({
          queryKey: workspaceQueryKeys.threads(transport.hostId),
        });
      }
      toast.add({
        title: t("workspace.toastThreadCreated"),
        description: created.title,
        type: "success",
      });
    },
    onError: (error) => {
      toast.add({
        title: t("workspace.toastActionFailed"),
        description: error instanceof Error ? error.message : String(error),
        type: "error",
      });
    },
  });

  const sendMessageMutation = useMutation({
    mutationFn: async (content: string) => {
      if (transport === null) {
        throw new Error("No active host");
      }
      let targetThreadId = effectiveThreadId;
      if (targetThreadId === null) {
        const autoTitle = content.trim().slice(0, 64) || "New thread";
        const created = await transport.rpc.threads.create({
          title: autoTitle,
          projectId: defaultProjectId,
        });
        targetThreadId = created.id;
        hostStore?.setState({ activeThreadId: created.id });
      }
      return await transport.rpc.threads.sendMessage({
        threadId: targetThreadId,
        idempotencyKey: createIdempotencyKey(),
        content,
      });
    },
    onSuccess: (output) => {
      hostStore?.setState((prev) => ({
        draftByThreadId: {
          ...prev.draftByThreadId,
          [output.threadId]: "",
          __new__: "",
        },
      }));
      if (transport !== null) {
        // oxlint-disable-next-line typescript/no-floating-promises -- Post-mutation cache refresh.
        queryClient.invalidateQueries({
          queryKey: workspaceQueryKeys.threads(transport.hostId),
        });
        // oxlint-disable-next-line typescript/no-floating-promises -- Post-mutation cache refresh.
        queryClient.invalidateQueries({
          queryKey: workspaceQueryKeys.thread(
            transport.hostId,
            output.threadId
          ),
        });
      }
    },
    onError: (error) => {
      toast.add({
        title: t("workspace.toastSendFailed"),
        description: error instanceof Error ? error.message : String(error),
        type: "error",
      });
    },
  });

  const interruptMutation = useMutation({
    mutationFn: async () => {
      if (transport === null || effectiveThreadId === null) {
        return null;
      }
      return await transport.rpc.threads.interrupt({
        threadId: effectiveThreadId,
      });
    },
    onSuccess: (result) => {
      if (transport !== null && result !== null) {
        // oxlint-disable-next-line typescript/no-floating-promises -- Post-mutation cache refresh.
        queryClient.invalidateQueries({
          queryKey: workspaceQueryKeys.threads(transport.hostId),
        });
        // oxlint-disable-next-line typescript/no-floating-promises -- Post-mutation cache refresh.
        queryClient.invalidateQueries({
          queryKey: workspaceQueryKeys.thread(
            transport.hostId,
            result.threadId
          ),
        });
      }
    },
  });

  const resolveApprovalMutation = useMutation({
    mutationFn: async (input: {
      approvalId: ApprovalId;
      decision: ApprovalDecision;
    }) => {
      if (transport === null) {
        throw new Error("No active host");
      }
      setSubmittingApproval(input);
      return await transport.rpc.approvals.resolve({
        approvalId: input.approvalId,
        decision: input.decision,
      });
    },
    onSuccess: (updated) => {
      if (hostStore !== null) {
        mergeWorkspaceApprovals(hostStore, [updated]);
      }
      if (transport !== null) {
        // oxlint-disable-next-line typescript/no-floating-promises -- Post-mutation cache refresh.
        queryClient.invalidateQueries({
          queryKey: workspaceQueryKeys.pendingApprovals(transport.hostId),
        });
        // oxlint-disable-next-line typescript/no-floating-promises -- Post-mutation cache refresh.
        queryClient.invalidateQueries({
          queryKey: workspaceQueryKeys.thread(
            transport.hostId,
            updated.threadId
          ),
        });
        // oxlint-disable-next-line typescript/no-floating-promises -- Post-mutation cache refresh.
        queryClient.invalidateQueries({
          queryKey: workspaceQueryKeys.threads(transport.hostId),
        });
      }
      toast.add({
        title: t("workspace.toastApprovalResolved"),
        description: `${updated.toolName} · ${updated.status}`,
        type: "success",
      });
    },
    onError: (error) => {
      toast.add({
        title: t("workspace.toastActionFailed"),
        description: error instanceof Error ? error.message : String(error),
        type: "error",
      });
    },
    onSettled: () => {
      setSubmittingApproval(null);
    },
  });

  return {
    submittingApproval,
    createProjectMutation,
    createThreadMutation,
    sendMessageMutation,
    interruptMutation,
    resolveApprovalMutation,
  };
};

const formatQuestionReply = (answer: ChatQuestionAnswer): string => {
  const parts: string[] = [];
  if (answer.selectedOptionIds.length > 0) {
    parts.push(answer.selectedOptionIds.join(", "));
  }
  const trimmed = answer.customText?.trim() ?? "";
  if (trimmed.length > 0) {
    parts.push(trimmed);
  }
  return parts.join(" — ");
};

const useWorkspaceQueries = (options: {
  readonly transport: WorkspaceHostTransport | null;
  readonly hostStore: StoreApi<WorkspaceHostState> | null;
  readonly activeThreadId: ThreadId | null;
}) => {
  const { transport, hostStore, activeThreadId } = options;
  const isEnabled = transport !== null && transport.isConnected;
  const hostId = transport?.hostId ?? null;

  const projectsQuery = useQuery({
    queryKey:
      hostId === null
        ? ["host", "none", "projects"]
        : workspaceQueryKeys.projects(hostId),
    queryFn: async () =>
      transport === null
        ? { projects: [] as Project[] }
        : await transport.rpc.projects.list(),
    enabled: isEnabled,
  });

  const threadsQuery = useQuery({
    queryKey:
      hostId === null
        ? ["host", "none", "threads"]
        : workspaceQueryKeys.threads(hostId),
    queryFn: async () =>
      transport === null
        ? { threads: [] as Thread[] }
        : await transport.rpc.threads.list(),
    enabled: isEnabled,
  });

  const pendingApprovalsQuery = useQuery({
    queryKey:
      hostId === null
        ? ["host", "none", "approvals", "pending"]
        : workspaceQueryKeys.pendingApprovals(hostId),
    queryFn: async () =>
      transport === null
        ? { approvals: [] as ApprovalRequest[] }
        : await transport.rpc.approvals.listPending(),
    enabled: isEnabled,
  });

  const projects = projectsQuery.data?.projects ?? EMPTY_PROJECTS;
  const threads = threadsQuery.data?.threads ?? EMPTY_THREADS;

  const effectiveThreadId: ThreadId | null = useMemo(() => {
    if (
      activeThreadId !== null &&
      threads.some((item) => item.id === activeThreadId)
    ) {
      return activeThreadId;
    }
    return threads[0]?.id ?? null;
  }, [activeThreadId, threads]);

  const activeThreadQuery = useQuery({
    queryKey:
      hostId === null || effectiveThreadId === null
        ? ["host", "none", "threads", "none"]
        : workspaceQueryKeys.thread(hostId, effectiveThreadId),
    queryFn: async () => {
      if (transport === null || effectiveThreadId === null) {
        throw new Error("Missing active thread");
      }
      return await transport.rpc.threads.get({ threadId: effectiveThreadId });
    },
    enabled: isEnabled && effectiveThreadId !== null,
  });

  const activeThreadEventsQuery = useQuery({
    queryKey:
      hostId === null || effectiveThreadId === null
        ? ["host", "none", "threads", "none", "events"]
        : workspaceQueryKeys.threadEvents(hostId, effectiveThreadId),
    queryFn: async () => {
      if (transport === null || effectiveThreadId === null) {
        throw new Error("Missing active thread");
      }
      return await transport.rpc.threads.listEvents({
        threadId: effectiveThreadId,
      });
    },
    enabled: isEnabled && effectiveThreadId !== null,
  });

  useEffect(() => {
    if (
      hostStore === null ||
      effectiveThreadId === null ||
      activeThreadEventsQuery.data === undefined
    ) {
      return;
    }
    mergeWorkspaceThreadEvents(
      hostStore,
      effectiveThreadId,
      activeThreadEventsQuery.data.events
    );
  }, [activeThreadEventsQuery.data, effectiveThreadId, hostStore]);

  useEffect(() => {
    if (hostStore === null) {
      return;
    }
    const fetchedPending =
      pendingApprovalsQuery.data?.approvals ?? EMPTY_APPROVALS;
    const threadPending =
      activeThreadQuery.data?.pendingApprovals ?? EMPTY_APPROVALS;
    mergeWorkspaceApprovals(hostStore, [...fetchedPending, ...threadPending]);
  }, [
    activeThreadQuery.data?.pendingApprovals,
    hostStore,
    pendingApprovalsQuery.data?.approvals,
  ]);

  return {
    isEnabled,
    projects,
    threads,
    effectiveThreadId,
    activeThreadData: activeThreadQuery.data,
  };
};

/**
 * Host-scoped controller wiring TanStack Query RPC calls (`/rpc/projects/*`,
 * `/rpc/threads/*`, `/rpc/approvals/*`) and live cursor-replayed WS envelopes
 * (`thread.event` / `approval.updated`) into reactive workspace state.
 */
export const useWorkspaceController = (
  transport: WorkspaceHostTransport | null
) => {
  const detailLevel = useSyncExternalStore(
    chatDetailLevelStore.subscribe,
    chatDetailLevelStore.getSnapshot
  );

  const hostStore = useMemo(
    () =>
      transport === null
        ? null
        : workspaceStoreRegistry.getOrCreate(transport.hostId),
    [transport]
  );

  const hostState = useSyncExternalStore(
    hostStore === null
      ? subscribeNoop
      : (listener) => hostStore.subscribe(listener),
    hostStore === null ? getEmptyHostState : () => hostStore.getState()
  );

  const { isEnabled, projects, threads, effectiveThreadId, activeThreadData } =
    useWorkspaceQueries({
      transport,
      hostStore,
      activeThreadId: hostState.activeThreadId,
    });

  useWorkspaceLiveSubscriptions(transport, hostStore);

  const mutations = useWorkspaceMutations({
    transport,
    hostStore,
    effectiveThreadId,
    defaultProjectId: projects[0]?.id ?? null,
  });

  const activeThread = useMemo(() => {
    if (effectiveThreadId === null) {
      return null;
    }
    return (
      activeThreadData?.thread ??
      threads.find((item) => item.id === effectiveThreadId) ??
      null
    );
  }, [activeThreadData?.thread, effectiveThreadId, threads]);

  const activeProject = useMemo(() => {
    if (activeThread === null || activeThread.projectId === null) {
      return null;
    }
    return projects.find((item) => item.id === activeThread.projectId) ?? null;
  }, [activeThread, projects]);

  const projected = useMemo(() => {
    if (activeThread === null) {
      return {
        items: [],
        diffs: [],
        pendingApprovals: [],
        allApprovals: [],
      };
    }
    return projectThreadConversation({
      thread: activeThread,
      turns: activeThreadData?.turns ?? [],
      events: hostState.eventsByThreadId[activeThread.id] ?? [],
      approvalsById: hostState.approvalsById,
      answeredQuestionsById: hostState.answeredQuestionsById,
    });
  }, [
    activeThread,
    activeThreadData?.turns,
    hostState.answeredQuestionsById,
    hostState.approvalsById,
    hostState.eventsByThreadId,
  ]);

  const pendingApprovalsCountByThreadId = useMemo(() => {
    const counts = new Map<string, number>();
    for (const approval of Object.values(hostState.approvalsById)) {
      if (approval.status === "pending") {
        counts.set(approval.threadId, (counts.get(approval.threadId) ?? 0) + 1);
      }
    }
    return counts;
  }, [hostState.approvalsById]);

  const draftKey = effectiveThreadId ?? "__new__";
  const draft = hostState.draftByThreadId[draftKey] ?? "";

  return {
    detailLevel,
    setDetailLevel: updateDetailLevel,
    projects,
    threads,
    activeThread,
    activeProject,
    effectiveThreadId,
    projected,
    pendingApprovalsCountByThreadId,
    draft,
    setDraft: (nextValue: string): void => {
      hostStore?.setState((prev) => ({
        draftByThreadId: {
          ...prev.draftByThreadId,
          [draftKey]: nextValue,
        },
      }));
    },
    swapped: hostState.swapped,
    inspectOpen: hostState.inspectOpen,
    terminalOpen: hostState.terminalOpen,
    mobileInspectOpen: hostState.mobileInspectOpen,
    selectThread: (threadId: ThreadId): void => {
      hostStore?.setState({ activeThreadId: threadId });
    },
    toggleSwapped: (): void => {
      hostStore?.setState((prev) => ({
        swapped: !prev.swapped,
        inspectOpen: true,
      }));
    },
    toggleInspect: (): void => {
      hostStore?.setState((prev) => ({ inspectOpen: !prev.inspectOpen }));
    },
    setMobileInspectOpen: (open: boolean): void => {
      hostStore?.setState({ mobileInspectOpen: open });
    },
    toggleTerminal: (): void => {
      hostStore?.setState((prev) => ({ terminalOpen: !prev.terminalOpen }));
    },
    submittingApproval: mutations.submittingApproval,
    isSending: mutations.sendMessageMutation.isPending,
    isCreatingProject: mutations.createProjectMutation.isPending,
    isCreatingThread: mutations.createThreadMutation.isPending,
    createProject: async (input: { name: string; directories: string[] }) =>
      await mutations.createProjectMutation.mutateAsync(input),
    createThread: async (input: {
      title: string;
      projectId: ProjectId | null;
    }) => await mutations.createThreadMutation.mutateAsync(input),
    sendMessage: (content: string) => {
      const trimmed = content.trim();
      if (
        trimmed.length === 0 ||
        !isEnabled ||
        mutations.sendMessageMutation.isPending
      ) {
        return;
      }
      mutations.sendMessageMutation.mutate(trimmed);
    },
    interruptThread: () => {
      if (isEnabled) {
        mutations.interruptMutation.mutate();
      }
    },
    resolveApproval: (decision: ApprovalDecision, approvalId: string) => {
      const parsedId = ApprovalIdSchema.safeParse(approvalId);
      if (isEnabled && parsedId.success) {
        mutations.resolveApprovalMutation.mutate({
          approvalId: parsedId.data,
          decision,
        });
      }
    },
    answerQuestion: (answer: ChatQuestionAnswer, questionId: string): void => {
      hostStore?.setState((prev) => ({
        answeredQuestionsById: {
          ...prev.answeredQuestionsById,
          [questionId]: answer,
        },
      }));
      const reply = formatQuestionReply(answer);
      if (reply.length > 0 && isEnabled) {
        mutations.sendMessageMutation.mutate(reply);
      }
    },
  };
};

export type WorkspaceController = ReturnType<typeof useWorkspaceController>;
