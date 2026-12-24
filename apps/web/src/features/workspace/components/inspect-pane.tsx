import { File01Icon, Shield01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import type {
  ApprovalDecision,
  ApprovalRequest,
  Project,
  Thread,
} from "@maltor/contract";
import { ApprovalCard } from "@maltor/ui/blocks/chat/approval-card";
import { DiffView } from "@maltor/ui/blocks/code/diff-view";
import { Badge } from "@maltor/ui/components/ui/badge";
import { Button } from "@maltor/ui/components/ui/button";
import { ScrollArea } from "@maltor/ui/components/ui/scroll-area";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@maltor/ui/components/ui/tabs";
import type { CodeThemeId } from "@maltor/ui/theme";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import type { SubmittingApprovalState } from "../hooks";
import { toChatApprovalItem } from "../turn-projector";
import type { ProjectedDiffFile } from "../types";

export type InspectPaneTab = "diff" | "context";

export interface WorkspaceInspectTabsProps {
  readonly activeTab: InspectPaneTab;
  readonly diffCount: number;
  readonly pendingApprovalsCount: number;
  readonly onTabChange: (tab: InspectPaneTab) => void;
  readonly compact?: boolean;
}

/** Tab trigger strip for switching between Inspect `Diff` and `Context` views. */
export const WorkspaceInspectTabs = ({
  activeTab,
  diffCount,
  pendingApprovalsCount,
  onTabChange,
  compact = false,
}: WorkspaceInspectTabsProps) => {
  const { t } = useTranslation();

  return (
    <Tabs
      className="gap-0"
      onValueChange={(value: unknown) => {
        if (value === "diff" || value === "context") {
          onTabChange(value);
        }
      }}
      value={activeTab}
    >
      <TabsList
        className={compact ? "group-data-horizontal/tabs:h-7" : "w-full"}
      >
        <TabsTrigger
          className={compact ? "px-2 text-xs" : undefined}
          data-testid="inspect-tab-diff"
          value="diff"
        >
          {t("workspace.inspectDiffTab")} ({diffCount})
        </TabsTrigger>
        <TabsTrigger
          className={compact ? "px-2 text-xs" : undefined}
          data-testid="inspect-tab-context"
          value="context"
        >
          {t("workspace.inspectContextTab")}
          {pendingApprovalsCount > 0 ? ` (${pendingApprovalsCount})` : ""}
        </TabsTrigger>
      </TabsList>
    </Tabs>
  );
};

export interface WorkspaceInspectPaneProps {
  readonly hostLabel: string;
  readonly thread: Thread | null;
  readonly project: Project | null;
  readonly diffs: readonly ProjectedDiffFile[];
  readonly approvals: readonly ApprovalRequest[];
  readonly appearance: "light" | "dark";
  readonly codeThemeId: CodeThemeId;
  readonly submittingApproval: SubmittingApprovalState | null;
  readonly onResolveApproval: (
    decision: ApprovalDecision,
    approvalId: string
  ) => void;
  /** Controlled active tab when desktop `inspectHeader` hosts the tab strip. */
  readonly activeTab?: InspectPaneTab;
  readonly onTabChange?: (tab: InspectPaneTab) => void;
  /** Omits the internal tab header row when desktop `DesktopPanes` `inspectHeader` renders it. */
  readonly hideTabHeader?: boolean;
}

/**
 * Right-hand workspace inspector (desktop) and full-height sheet content (mobile)
 * hosting the lazy-loaded `@pierre/diffs` `DiffView` plus thread context & approvals.
 */
export const WorkspaceInspectPane = ({
  hostLabel,
  thread,
  project,
  diffs,
  approvals,
  appearance,
  codeThemeId,
  submittingApproval,
  onResolveApproval,
  activeTab: controlledTab,
  onTabChange,
  hideTabHeader = false,
}: WorkspaceInspectPaneProps) => {
  const { t } = useTranslation();
  const [uncontrolledTab, setUncontrolledTab] =
    useState<InspectPaneTab>("diff");
  const [selectedDiffId, setSelectedDiffId] = useState<string | null>(null);

  const activeTab = controlledTab ?? uncontrolledTab;
  const handleTabChange = (nextTab: InspectPaneTab): void => {
    if (controlledTab === undefined) {
      setUncontrolledTab(nextTab);
    }
    onTabChange?.(nextTab);
  };

  const selectedDiff =
    diffs.find((item) => item.id === selectedDiffId) ?? diffs[0] ?? null;
  const pendingCount = approvals.filter(
    (item) => item.status === "pending"
  ).length;

  const diffPanel = (
    <ScrollArea className="min-h-0 flex-1">
      <div className="flex flex-col gap-3 p-3">
        {selectedDiff === null ? (
          <div className="border-border bg-card flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed p-6 text-center">
            <HugeiconsIcon
              aria-hidden="true"
              className="text-muted-foreground size-5"
              icon={File01Icon}
              strokeWidth={1.75}
            />
            <p className="text-foreground text-xs font-medium">
              {t("workspace.noDiffsTitle")}
            </p>
            <p className="text-muted-foreground text-xs">
              {t("workspace.noDiffsHint")}
            </p>
          </div>
        ) : (
          <>
            {diffs.length > 1 ? (
              <div className="flex flex-wrap gap-1.5">
                {diffs.map((item) => (
                  <Button
                    key={item.id}
                    onClick={() => {
                      setSelectedDiffId(item.id);
                    }}
                    size="xs"
                    type="button"
                    variant={
                      item.id === selectedDiff.id ? "secondary" : "outline"
                    }
                  >
                    {item.name.split("/").at(-1) ?? item.name}
                  </Button>
                ))}
              </div>
            ) : null}
            <DiffView
              appearance={appearance}
              className="border-border rounded-xl border"
              codeThemeId={codeThemeId}
              newFile={{
                name: selectedDiff.name,
                contents: selectedDiff.newContents,
              }}
              oldFile={{
                name: selectedDiff.name,
                contents: selectedDiff.oldContents,
              }}
            />
          </>
        )}
      </div>
    </ScrollArea>
  );

  const contextPanel = (
    <ScrollArea className="min-h-0 flex-1">
      <div className="flex flex-col gap-4 p-3">
        <section className="border-border bg-card flex flex-col gap-2 rounded-xl border p-3">
          <span className="text-foreground text-xs font-medium">
            {t("workspace.threadContextHeading")}
          </span>
          <dl className="grid grid-cols-1 gap-2 text-xs">
            <div className="flex justify-between gap-2">
              <dt className="text-muted-foreground">
                {t("workspace.contextHost")}
              </dt>
              <dd className="text-foreground truncate font-mono">
                {hostLabel}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-muted-foreground">
                {t("workspace.contextDriver")}
              </dt>
              <dd className="text-foreground font-mono">
                {thread?.agentDriver ?? "—"}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-muted-foreground">
                {t("workspace.contextModel")}
              </dt>
              <dd className="text-foreground truncate font-mono">
                {thread?.model ?? "default"}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-muted-foreground">
                {t("workspace.contextStatus")}
              </dt>
              <dd>
                <Badge variant="outline">{thread?.status ?? "—"}</Badge>
              </dd>
            </div>
            {project === null || project.directories.length === 0 ? null : (
              <div className="flex flex-col gap-1">
                <dt className="text-muted-foreground">
                  {t("workspace.contextDirectories")}
                </dt>
                {project.directories.map((dir) => (
                  <dd
                    className="text-foreground truncate font-mono text-xs"
                    key={dir}
                  >
                    {dir}
                  </dd>
                ))}
              </div>
            )}
          </dl>
        </section>

        <section className="flex flex-col gap-2">
          <div className="flex items-center gap-1.5">
            <HugeiconsIcon
              aria-hidden="true"
              className="text-muted-foreground size-3.5"
              icon={Shield01Icon}
              strokeWidth={1.75}
            />
            <span className="text-foreground text-xs font-medium">
              {t("workspace.approvalsHeading")} ({approvals.length})
            </span>
          </div>
          {approvals.length === 0 ? (
            <p className="text-muted-foreground text-xs">
              {t("workspace.noApprovalsHint")}
            </p>
          ) : (
            <div className="flex flex-col gap-2">
              {approvals.map((approval) => (
                <ApprovalCard
                  appearance={appearance}
                  codeThemeId={codeThemeId}
                  isSubmitting={submittingApproval?.approvalId === approval.id}
                  item={toChatApprovalItem(approval)}
                  key={approval.id}
                  onDecision={onResolveApproval}
                  submittingDecision={
                    submittingApproval?.approvalId === approval.id
                      ? submittingApproval.decision
                      : undefined
                  }
                />
              ))}
            </div>
          )}
        </section>
      </div>
    </ScrollArea>
  );

  if (hideTabHeader) {
    return (
      <div
        className="bg-background flex h-full min-h-0 flex-col overflow-hidden"
        data-testid="workspace-inspect-pane"
      >
        {activeTab === "diff" ? diffPanel : contextPanel}
      </div>
    );
  }

  return (
    <div
      className="bg-background flex h-full min-h-0 flex-col overflow-hidden"
      data-testid="workspace-inspect-pane"
    >
      <Tabs
        className="flex min-h-0 flex-1 flex-col gap-0"
        onValueChange={(value: unknown) => {
          if (value === "diff" || value === "context") {
            handleTabChange(value);
          }
        }}
        value={activeTab}
      >
        <div className="border-border flex shrink-0 items-center justify-between gap-2 border-b px-3 py-2">
          <TabsList className="w-full">
            <TabsTrigger data-testid="inspect-tab-diff" value="diff">
              {t("workspace.inspectDiffTab")} ({diffs.length})
            </TabsTrigger>
            <TabsTrigger data-testid="inspect-tab-context" value="context">
              {t("workspace.inspectContextTab")}
              {pendingCount > 0 ? ` (${pendingCount})` : ""}
            </TabsTrigger>
          </TabsList>
        </div>

        <TabsContent
          className="flex min-h-0 flex-1 flex-col overflow-hidden"
          value="diff"
        >
          {diffPanel}
        </TabsContent>

        <TabsContent
          className="flex min-h-0 flex-1 flex-col overflow-hidden"
          value="context"
        >
          {contextPanel}
        </TabsContent>
      </Tabs>
    </div>
  );
};
