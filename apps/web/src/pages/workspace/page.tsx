import { ChatDetailLevelControl } from "@maltor/ui/blocks/chat/assistant-turn";
import { useTranslation } from "react-i18next";

import { AddHostDialog } from "@/features/hosts";
import { WorkspaceStage } from "@/features/workspace";
import { useWorkspaceRouteContext } from "@/pages/workspace-context";

/** Primary Maltor Workspace route (`/`). */
export const WorkspacePage = () => {
  const { t } = useTranslation();
  const { transport, controller, isCompact } = useWorkspaceRouteContext();

  return (
    <div
      className="bg-background flex min-h-0 flex-1 flex-col overflow-hidden"
      data-testid="workspace-page"
    >
      {isCompact && transport !== null ? (
        <div className="border-border bg-background flex shrink-0 items-center justify-between gap-2 border-b px-3 py-1.5">
          <span className="text-muted-foreground truncate text-xs font-medium">
            {t("workspace.detailAriaLabel")}
          </span>
          <ChatDetailLevelControl
            labels={{
              ariaLabel: t("workspace.detailAriaLabel"),
              balanced: t("workspace.detailBalanced"),
              compact: t("workspace.detailCompact"),
              verbose: t("workspace.detailVerbose"),
            }}
            layoutId="mobile-workspace-detail-level"
            onValueChange={(nextLevel) => {
              controller.setDetailLevel(nextLevel);
            }}
            size="sm"
            testId="workspace-detail-level"
            value={controller.detailLevel}
          />
        </div>
      ) : null}

      <WorkspaceStage
        addHostSlot={<AddHostDialog />}
        controller={controller}
        isCompact={isCompact}
        transport={transport}
      />
    </div>
  );
};
