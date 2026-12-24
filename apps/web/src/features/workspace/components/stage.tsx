import {
  BubbleChatIcon,
  MessageAdd01Icon,
  Shield01Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import type { ApprovalDecision, ApprovalRequest } from "@maltor/contract";
import { AssistantTurn } from "@maltor/ui/blocks/chat/assistant-turn";
import type { ComposerScenarioState } from "@maltor/ui/blocks/composer/tray-well";
import { TrayWellComposer } from "@maltor/ui/blocks/composer/tray-well";
import { Bubble, BubbleContent } from "@maltor/ui/components/ui/bubble";
import { Button } from "@maltor/ui/components/ui/button";
import { Message, MessageContent } from "@maltor/ui/components/ui/message";
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from "@maltor/ui/components/ui/message-scroller";
import { DesktopPanes } from "@maltor/ui/layouts/desktop-panes";
import type { CodeThemeId } from "@maltor/ui/theme";
import { themeStore } from "@maltor/ui/theme";
import type { ReactNode } from "react";
import { lazy, Suspense, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";

import type { WorkspaceController } from "../hooks";
import type {
  ProjectedConversationItem,
  WorkspaceHostTransport,
} from "../types";
import { WorkspaceInspectPane } from "./inspect-pane";

const LazyDockedTerminal = lazy(async () => {
  const module = await import("./docked-terminal");
  return { default: module.DockedWorkspaceTerminal };
});

const openExternalUrlSafely = (url: string): void => {
  const bridge = globalThis.window?.__MALTOR_DESKTOP__;
  if (bridge !== undefined) {
    // oxlint-disable-next-line typescript/no-floating-promises -- Best-effort desktop shell open.
    bridge.openExternal(url);
    return;
  }
  globalThis.window?.open(url, "_blank", "noopener,noreferrer");
};

const findLastUserMessage = (
  items: readonly ProjectedConversationItem[]
): string | null => {
  for (let idx = items.length - 1; idx >= 0; idx -= 1) {
    const entry = items[idx];
    if (entry?.kind === "user") {
      return entry.content;
    }
  }
  return null;
};

interface PendingApprovalDockProps {
  readonly approval: ApprovalRequest;
  readonly disabled: boolean;
  readonly onDecision: (decision: ApprovalDecision, approvalId: string) => void;
}

const PendingApprovalDock = ({
  approval,
  disabled,
  onDecision,
}: PendingApprovalDockProps) => {
  const { t } = useTranslation();
  return (
    <div
      className="border-warning/30 bg-muted mb-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs"
      data-testid="workspace-approval-dock"
    >
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <HugeiconsIcon
          aria-hidden="true"
          className="text-warning size-4 shrink-0"
          icon={Shield01Icon}
          strokeWidth={1.75}
        />
        <span className="text-foreground truncate font-medium">
          {t("workspace.approvalDockLabel", { tool: approval.toolName })}
        </span>
        <span className="text-muted-foreground hidden truncate sm:inline">
          {approval.summary}
        </span>
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        <Button
          disabled={disabled}
          onClick={() => {
            onDecision("approved_once", approval.id);
          }}
          size="xs"
          type="button"
          variant="default"
        >
          {t("workspace.approveOnce")}
        </Button>
        <Button
          disabled={disabled}
          onClick={() => {
            onDecision("denied", approval.id);
          }}
          size="xs"
          type="button"
          variant="destructive"
        >
          {t("workspace.denyApproval")}
        </Button>
      </div>
    </div>
  );
};

const resolveComposerState = (
  hasPendingApproval: boolean,
  isRunning: boolean,
  threadStatus: string | undefined
): ComposerScenarioState => {
  if (hasPendingApproval) {
    return "approval";
  }
  if (isRunning) {
    return "streaming";
  }
  if (threadStatus === "error") {
    return "error";
  }
  return "ready";
};

interface EmptyThreadStateProps {
  readonly title: string | null;
  readonly canCreate: boolean;
  readonly onCreateDefaultThread: () => void;
}

const EmptyThreadState = ({
  title,
  canCreate,
  onCreateDefaultThread,
}: EmptyThreadStateProps) => {
  const { t } = useTranslation();
  return (
    <div
      className="flex flex-1 flex-col items-center justify-center gap-3 py-12 text-center"
      data-testid="workspace-empty-thread"
    >
      <span
        aria-hidden="true"
        className="bg-muted text-muted-foreground flex size-10 items-center justify-center rounded-xl"
      >
        <HugeiconsIcon
          aria-hidden="true"
          className="size-5"
          icon={BubbleChatIcon}
          strokeWidth={1.75}
        />
      </span>
      <div className="flex flex-col gap-1">
        <h2 className="text-foreground text-sm font-semibold">
          {title ?? t("workspace.emptyTitle")}
        </h2>
        <p className="text-muted-foreground max-w-md text-xs">
          {title === null
            ? t("workspace.emptyHint")
            : t("workspace.emptyThreadHint")}
        </p>
      </div>
      {title === null ? (
        <Button
          disabled={!canCreate}
          onClick={onCreateDefaultThread}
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
          {t("workspace.newThread")}
        </Button>
      ) : null}
    </div>
  );
};

interface WorkspacePrimaryColumnProps {
  readonly transport: WorkspaceHostTransport;
  readonly controller: WorkspaceController;
  readonly appearance: "light" | "dark";
  readonly codeThemeId: CodeThemeId;
}

const WorkspacePrimaryColumn = ({
  transport,
  controller,
  appearance,
  codeThemeId,
}: WorkspacePrimaryColumnProps) => {
  const { t } = useTranslation();
  const {
    activeThread,
    activeProject,
    detailLevel,
    projected,
    draft,
    submittingApproval,
    isSending,
  } = controller;

  const firstPendingApproval = projected.pendingApprovals[0] ?? null;
  const composerState = resolveComposerState(
    firstPendingApproval !== null,
    activeThread?.status === "running" || isSending,
    activeThread?.status
  );

  const directory = activeProject?.directories[0] ?? "~";
  const modelLabel =
    activeThread?.model ?? activeThread?.agentDriver ?? "acp-v1";

  const handleRetryLastTurn = () => {
    const lastContent = findLastUserMessage(projected.items);
    if (lastContent !== null) {
      controller.sendMessage(lastContent);
    }
  };

  return (
    <div
      className="bg-background flex min-h-0 flex-1 flex-col overflow-hidden"
      data-testid="workspace-primary-column"
    >
      <div className="min-h-0 flex-1 overflow-hidden">
        <MessageScrollerProvider>
          <MessageScroller className="h-full">
            <MessageScrollerViewport>
              <MessageScrollerContent className="mx-auto w-full max-w-3xl px-4 py-6">
                {activeThread === null || projected.items.length === 0 ? (
                  <EmptyThreadState
                    canCreate={
                      transport.isConnected && !controller.isCreatingThread
                    }
                    onCreateDefaultThread={() => {
                      // oxlint-disable-next-line typescript/no-floating-promises -- Handled inside mutation.
                      controller.createThread({
                        title: t("workspace.defaultNewThreadTitle"),
                        projectId: controller.projects[0]?.id ?? null,
                      });
                    }}
                    title={activeThread?.title ?? null}
                  />
                ) : (
                  projected.items.map((item, idx) => (
                    <MessageScrollerItem
                      key={item.id}
                      scrollAnchor={idx === projected.items.length - 1}
                    >
                      {item.kind === "user" ? (
                        <Message align="end" data-testid="user-message">
                          <MessageContent>
                            <Bubble align="end" variant="muted">
                              <BubbleContent className="whitespace-pre-wrap">
                                {item.content}
                              </BubbleContent>
                            </Bubble>
                          </MessageContent>
                        </Message>
                      ) : (
                        <AssistantTurn
                          appearance={appearance}
                          codeThemeId={codeThemeId}
                          detailLevel={detailLevel}
                          onApprovalDecision={(decision, id) => {
                            controller.resolveApproval(decision, id);
                          }}
                          onLinkOpen={openExternalUrlSafely}
                          onQuestionSubmit={(answer, id) => {
                            controller.answerQuestion(answer, id);
                          }}
                          onTimelineRetry={handleRetryLastTurn}
                          submittingApprovalDecision={
                            submittingApproval?.decision
                          }
                          submittingApprovalId={submittingApproval?.approvalId}
                          turn={item.turn}
                        />
                      )}
                    </MessageScrollerItem>
                  ))
                )}
              </MessageScrollerContent>
            </MessageScrollerViewport>
            <MessageScrollerButton />
          </MessageScroller>
        </MessageScrollerProvider>
      </div>

      <div className="mx-auto w-full max-w-3xl shrink-0 px-3 pb-3">
        {firstPendingApproval === null ? null : (
          <PendingApprovalDock
            approval={firstPendingApproval}
            disabled={submittingApproval !== null}
            onDecision={(decision, id) => {
              controller.resolveApproval(decision, id);
            }}
          />
        )}

        <TrayWellComposer
          branch="main"
          contextPercent={24}
          directory={directory}
          labels={{
            textareaAriaLabel: t("composer.textareaAriaLabel"),
            attachLabel: t("composer.attachLabel"),
            modeLabel: t("composer.modeLabel"),
            modelLabel,
            sendLabel: t("composer.sendLabel"),
            stopLabel: t("composer.stopLabel"),
            hostBadgeLabel: transport.hostLabel,
            contextLabel: t("composer.contextLabel"),
            approvalBanner: t("composer.approvalBanner"),
            errorBanner: t("composer.errorBanner"),
            streamingBanner: t("composer.streamingBanner"),
          }}
          onChange={(nextValue) => {
            controller.setDraft(nextValue);
          }}
          onStop={() => {
            controller.interruptThread();
          }}
          onSubmit={() => {
            controller.sendMessage(draft);
          }}
          placeholder={
            firstPendingApproval === null
              ? t("composer.placeholder")
              : t("composer.placeholderApproval")
          }
          state={composerState}
          value={draft}
        />
      </div>
    </div>
  );
};

export interface WorkspaceStageProps {
  readonly transport: WorkspaceHostTransport | null;
  readonly controller: WorkspaceController;
  readonly isCompact: boolean;
  readonly addHostSlot: ReactNode;
}

/**
 * Slice 1 Maltor Workspace conversation stage:
 * `MessageScroller` + user bubbles + `AssistantTurn` + pending approval dock + `TrayWellComposer`,
 * composed inside `DesktopPanes` (with lazy `DiffView` inspect pane and lazy docked Terminal A).
 */
export const WorkspaceStage = ({
  transport,
  controller,
  isCompact,
  addHostSlot,
}: WorkspaceStageProps) => {
  const { t } = useTranslation();
  const theme = useSyncExternalStore(
    themeStore.subscribe,
    themeStore.getSnapshot
  );

  if (transport === null) {
    return (
      <div
        className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 p-6 text-center"
        data-testid="workspace-no-host"
      >
        <p className="text-foreground text-sm font-medium">
          {t("app.noActiveHost")}
        </p>
        <p className="text-muted-foreground max-w-sm text-xs">
          {t("app.noActiveHostHint")}
        </p>
        {addHostSlot}
      </div>
    );
  }

  const primaryColumn = (
    <WorkspacePrimaryColumn
      appearance={theme.resolvedTheme}
      codeThemeId={theme.codeThemeId}
      controller={controller}
      transport={transport}
    />
  );

  if (isCompact) {
    return primaryColumn;
  }

  return (
    <DesktopPanes
      inspect={
        controller.inspectOpen ? (
          <WorkspaceInspectPane
            appearance={theme.resolvedTheme}
            approvals={controller.projected.allApprovals}
            codeThemeId={theme.codeThemeId}
            diffs={controller.projected.diffs}
            hostLabel={transport.hostLabel}
            onResolveApproval={(decision, id) => {
              controller.resolveApproval(decision, id);
            }}
            project={controller.activeProject}
            submittingApproval={controller.submittingApproval}
            thread={controller.activeThread}
          />
        ) : (
          <div />
        )
      }
      inspectOpen={controller.inspectOpen}
      main={primaryColumn}
      swapped={controller.swapped}
      terminal={
        controller.terminalOpen ? (
          <Suspense
            fallback={
              <div
                aria-busy="true"
                className="bg-background text-muted-foreground flex h-full items-center justify-center text-xs"
              >
                {t("workspace.terminalLoading")}
              </div>
            }
          >
            <LazyDockedTerminal
              hostId={transport.hostId}
              onClose={() => {
                controller.toggleTerminal();
              }}
              subscribePtyOutput={transport.onPtyOutput}
            />
          </Suspense>
        ) : (
          <div />
        )
      }
      terminalOpen={controller.terminalOpen}
    />
  );
};
