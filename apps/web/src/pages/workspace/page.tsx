import type { PtyOutputPayload } from "@maltor/contract";
import { useCallback } from "react";
import { useTranslation } from "react-i18next";

import {
  useHostLiveState,
  useHostPool,
  useHostPoolSnapshot,
} from "@/features/hosts";
import { WorkspaceStage } from "@/features/workspace";

/** Primary Maltor Workspace route (`/`). */
export const WorkspacePage = () => {
  const { t } = useTranslation();
  const pool = useHostPool();
  const { activeHostId } = useHostPoolSnapshot();
  const activeLive = useHostLiveState(activeHostId);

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

  return (
    <div
      className="bg-background flex min-h-0 flex-1 flex-col overflow-hidden"
      data-testid="workspace-page"
    >
      <WorkspaceStage
        activeHostId={activeHostId}
        subscribePtyOutput={activeHostId === null ? null : subscribePtyOutput}
        title={activeLive?.label ?? t("workspace.title")}
      />
    </div>
  );
};
