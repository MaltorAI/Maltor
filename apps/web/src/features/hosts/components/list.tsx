import { Delete02Icon, ServerStack01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import type { HostId } from "@maltor/contract";
import { Badge } from "@maltor/ui/components/ui/badge";
import { Button } from "@maltor/ui/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@maltor/ui/components/ui/tooltip";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import { useHostLiveState } from "../pool-context";
import { ConnectionStatusBadge } from "./status-badge";

interface HostListItemProps {
  hostId: HostId;
  isActive: boolean;
  onSelectHost: (hostId: HostId) => void;
  onRemoveHost: (hostId: HostId) => void;
}

const HostListItem = ({
  hostId,
  isActive,
  onSelectHost,
  onRemoveHost,
}: HostListItemProps) => {
  const { t } = useTranslation();
  const live = useHostLiveState(hostId);

  if (live === null) {
    return null;
  }

  const handleSelect = () => {
    onSelectHost(hostId);
  };

  const handleRemove = () => {
    onRemoveHost(hostId);
  };

  return (
    <div
      className={cn(
        "flex flex-col gap-2 rounded-md p-2.5 transition-colors",
        isActive
          ? "bg-sidebar-accent text-sidebar-accent-foreground"
          : "bg-muted/35 hover:bg-muted/55"
      )}
      data-host-active={isActive ? "true" : "false"}
      data-host-label={live.label}
      data-host-state={live.state}
      data-testid="host-list-item"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <button
            className="hover:bg-muted/70 flex min-w-0 items-center gap-2 rounded-md px-2 py-1 text-left transition-colors"
            data-testid="host-select-button"
            onClick={handleSelect}
            type="button"
          >
            <HugeiconsIcon
              aria-hidden="true"
              className="text-muted-foreground size-3.5 shrink-0"
              icon={ServerStack01Icon}
              strokeWidth={1.75}
            />
            <span className="text-foreground min-w-0 flex-1 truncate text-sm font-medium">
              {live.label}
            </span>
          </button>
          <span
            className="text-muted-foreground block truncate pr-2 pl-7.5 font-mono text-xs"
            data-selectable="true"
          >
            {live.baseUrl}
          </span>
        </div>
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                aria-label={`${t("app.removeHost")}: ${live.label}`}
                className="text-muted-foreground hover:text-foreground"
                onClick={handleRemove}
                size="icon-sm"
                type="button"
                variant="ghost"
              >
                <HugeiconsIcon
                  aria-hidden="true"
                  icon={Delete02Icon}
                  strokeWidth={1.75}
                />
              </Button>
            }
          />
          <TooltipContent>{`${t("app.removeHost")}: ${live.label}`}</TooltipContent>
        </Tooltip>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-1.5 px-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <ConnectionStatusBadge
            state={live.state}
            testId="host-item-status-badge"
          />
          <Badge variant={isActive ? "default" : "secondary"}>
            {isActive
              ? t("connection.activeBadge")
              : t("connection.backgroundBadge")}
          </Badge>
        </div>
        <span
          className="text-muted-foreground font-mono text-xs tabular-nums"
          data-testid="host-heartbeat-count"
        >
          {t("system.heartbeats")}: {live.heartbeatCount}
        </span>
      </div>
    </div>
  );
};

export interface HostListProps {
  hostIds: readonly HostId[];
  activeHostId: HostId | null;
  onSelectHost: (hostId: HostId) => void;
  onRemoveHost: (hostId: HostId) => void;
}

export const HostList = ({
  hostIds,
  activeHostId,
  onSelectHost,
  onRemoveHost,
}: HostListProps) => (
  <div className="flex flex-col gap-2">
    {hostIds.map((hostId) => (
      <HostListItem
        hostId={hostId}
        isActive={hostId === activeHostId}
        key={hostId}
        onRemoveHost={onRemoveHost}
        onSelectHost={onSelectHost}
      />
    ))}
  </div>
);
