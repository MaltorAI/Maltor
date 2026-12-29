import type { PtyOutputPayload } from "@maltor/contract";
import type { ResyncReason } from "@maltor/contract/hosts";
import { useCallback } from "react";
import { useTranslation } from "react-i18next";

import { useActiveHostId, useHostLabel, useHostPool } from "@/features/hosts";
import { WorkspaceStage } from "@/features/workspace";

/** Primary Maltor Workspace route (`/`). */
export const WorkspacePage = () => {
  const { t } = useTranslation();
  const pool = useHostPool();
  const activeHostId = useActiveHostId();
  const activeHostLabel = useHostLabel(activeHostId);

  const subscribePtyOutput = useCallback(
    (listener: (payload: PtyOutputPayload) => void) => {
      if (activeHostId === null) {
        return () => {
          // No active host attached.
        };
      }
      return pool.onPtyOutput(activeHostId, listener);
    },
    [activeHostId, pool]
  );

  const subscribeResync = useCallback(
    (listener: (reason: ResyncReason) => void) => {
      if (activeHostId === null) {
        return () => {
          // No active host attached.
        };
      }
      return pool.onResync(activeHostId, listener);
    },
    [activeHostId, pool]
  );

  return (
    <div
      className="bg-background flex min-h-0 flex-1 flex-col overflow-hidden"
      data-testid="workspace-page"
    >
      <WorkspaceStage
        activeHostId={activeHostId}
        subscribePtyOutput={activeHostId === null ? null : subscribePtyOutput}
        subscribeResync={activeHostId === null ? null : subscribeResync}
        title={activeHostLabel ?? t("workspace.title")}
      />
    </div>
  );
};
