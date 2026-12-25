import { Settings01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import type { HostConnectionState } from "@maltor/contract";
import { Button } from "@maltor/ui/components/ui/button";
import { Kbd } from "@maltor/ui/components/ui/kbd";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@maltor/ui/components/ui/tooltip";
import { SidebarRail } from "@maltor/ui/layouts/sidebar-rail";
import { useTranslation } from "react-i18next";

import { formatAppShortcut } from "@/lib/shortcuts";
import { cn } from "@/lib/utils";

const resolveStatusDotClass = (state: HostConnectionState): string => {
  if (state === "connected") {
    return "bg-success";
  }
  if (
    state === "connecting" ||
    state === "reconnecting" ||
    state === "degraded" ||
    state === "replay-too-old"
  ) {
    return "bg-warning";
  }
  return "bg-muted-foreground/45";
};

export interface WorkspaceSidebarSkeletonProps {
  readonly hostLabel: string | null;
  readonly hostState: HostConnectionState;
  readonly onOpenHosts: () => void;
  readonly onOpenSettings: () => void;
}

/** Clean left sidebar skeleton with quiet footer host status and Settings trigger. */
export const WorkspaceSidebarSkeleton = ({
  hostLabel,
  hostState,
  onOpenHosts,
  onOpenSettings,
}: WorkspaceSidebarSkeletonProps) => {
  const { t } = useTranslation();

  return (
    <SidebarRail
      bottom={
        <div className="flex w-full items-center justify-between gap-1.5">
          <button
            className="text-muted-foreground hover:text-sidebar-foreground hover:bg-sidebar-accent/60 -ml-2 inline-flex h-6 min-w-0 items-center gap-1.5 rounded-md px-2 text-left text-xs transition-colors"
            data-state={hostState}
            data-testid="connection-status-badge"
            onClick={onOpenHosts}
            type="button"
          >
            <span
              aria-hidden="true"
              className={cn(
                "size-1.5 shrink-0 rounded-full",
                resolveStatusDotClass(hostState)
              )}
            />
            <span className="truncate">
              {hostLabel ?? t("app.noActiveHost")}
            </span>
          </button>

          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  aria-label={t("settings.title")}
                  className="text-muted-foreground hover:text-sidebar-foreground -mr-2"
                  data-testid="settings-trigger"
                  onClick={onOpenSettings}
                  size="icon-sm"
                  type="button"
                  variant="ghost"
                >
                  <HugeiconsIcon
                    aria-hidden="true"
                    icon={Settings01Icon}
                    strokeWidth={1.75}
                  />
                </Button>
              }
            />
            <TooltipContent side="top">
              <span>{t("settings.title")}</span>
              <Kbd>{formatAppShortcut("openSettings")}</Kbd>
            </TooltipContent>
          </Tooltip>
        </div>
      }
    >
      <div
        className="flex min-h-6 flex-1 flex-col"
        data-testid="workspace-sidebar-pane"
      />
    </SidebarRail>
  );
};
