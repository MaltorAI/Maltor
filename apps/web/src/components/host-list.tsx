import type { HostId } from "@maltor/contract";
import { Server, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";

import { ConnectionStatusBadge } from "@/components/connection-status-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useHostLiveState } from "@/connection/host-pool-context";
import { cn } from "@/lib/utils";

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
        "flex flex-col gap-2 rounded-md border p-3 transition-colors",
        isActive ? "border-ring bg-accent" : "border-border bg-card"
      )}
      data-host-active={isActive ? "true" : "false"}
      data-host-label={live.label}
      data-host-state={live.state}
      data-testid="host-list-item"
    >
      <div className="flex items-start justify-between gap-2">
        <Button
          className="h-auto min-w-0 flex-1 justify-start"
          data-testid="host-select-button"
          onClick={handleSelect}
          size="sm"
          type="button"
          variant="ghost"
        >
          <Server className="text-muted-foreground size-4 shrink-0" />
          <div className="flex min-w-0 flex-1 flex-col items-start text-left">
            <span className="text-foreground w-full truncate text-sm font-medium">
              {live.label}
            </span>
            <span className="text-muted-foreground w-full truncate text-xs">
              {live.baseUrl}
            </span>
          </div>
        </Button>
        <Button
          aria-label={`${t("app.removeHost")}: ${live.label}`}
          onClick={handleRemove}
          size="icon"
          type="button"
          variant="ghost"
        >
          <Trash2 className="size-3.5" />
        </Button>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <ConnectionStatusBadge state={live.state} />
          <Badge variant={isActive ? "default" : "secondary"}>
            {isActive
              ? t("connection.activeBadge")
              : t("connection.backgroundBadge")}
          </Badge>
        </div>
        <span
          className="text-muted-foreground text-xs tabular-nums"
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
