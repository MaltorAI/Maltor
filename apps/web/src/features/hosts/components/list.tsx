import { Delete02Icon, ServerStack01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import type { HostId } from "@maltor/contract";
import { Badge } from "@maltor/ui/components/ui/badge";
import { Button } from "@maltor/ui/components/ui/button";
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
        "flex flex-col gap-2 rounded-xl border p-3 transition-colors",
        isActive ? "border-ring bg-accent" : "border-border bg-card"
      )}
      data-host-active={isActive ? "true" : "false"}
      data-host-label={live.label}
      data-host-state={live.state}
      data-testid="host-list-item"
    >
      <div className="flex items-start justify-between gap-2">
        {/* oxlint-disable-next-line outtrue/no-rebuilt-primitives -- Multi-line host list item selector; Button primitive has fixed single-line height. */}
        <button
          className="hover:bg-muted focus-visible:border-ring focus-visible:ring-ring/50 flex min-w-0 flex-1 items-center gap-2 rounded-lg border border-transparent px-2 py-1.5 text-left transition-colors outline-none focus-visible:ring-3"
          data-testid="host-select-button"
          onClick={handleSelect}
          type="button"
        >
          <HugeiconsIcon
            aria-hidden="true"
            className="text-muted-foreground size-4 shrink-0"
            icon={ServerStack01Icon}
            strokeWidth={2}
          />
          <span className="flex min-w-0 flex-1 flex-col items-start">
            <span className="text-foreground w-full truncate text-sm font-medium">
              {live.label}
            </span>
            <span className="text-muted-foreground w-full truncate text-xs">
              {live.baseUrl}
            </span>
          </span>
        </button>
        <Button
          aria-label={`${t("app.removeHost")}: ${live.label}`}
          onClick={handleRemove}
          size="icon-sm"
          type="button"
          variant="ghost"
        >
          <HugeiconsIcon
            aria-hidden="true"
            icon={Delete02Icon}
            strokeWidth={2}
          />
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
