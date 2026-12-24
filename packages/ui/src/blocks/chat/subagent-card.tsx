import {
  Alert02Icon,
  ArrowUpRight01Icon,
  CheckmarkCircle02Icon,
  Clock01Icon,
  MultiplicationSignCircleIcon,
  Robot01Icon,
  SparklesIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Badge } from "@maltor/ui/components/ui/badge";
import { Button } from "@maltor/ui/components/ui/button";
import { Card, CardContent } from "@maltor/ui/components/ui/card";
import { cn } from "cn";

import { formatChatDurationMs } from "./format";
import type { ChatSubagentItem, ChatSubagentStatus } from "./types";

export type { ChatSubagentItem, ChatSubagentStatus } from "./types";

/** Localized copy for `SubagentCard` (all fields have clean English defaults). */
export interface SubagentCardLabels {
  readonly statusRunning: string;
  readonly statusCompleted: string;
  readonly statusBlocked: string;
  readonly statusFailed: string;
  readonly openThread: string;
}

const DEFAULT_SUBAGENT_LABELS: SubagentCardLabels = {
  statusRunning: "Running",
  statusCompleted: "Completed",
  statusBlocked: "Blocked",
  statusFailed: "Failed",
  openThread: "Open thread",
};

/** Pure-UI props for `SubagentCard`. */
export interface SubagentCardProps {
  readonly item: ChatSubagentItem;
  readonly onOpen?: ((subagentId: string) => void) | undefined;
  readonly labels?: Partial<SubagentCardLabels> | undefined;
  readonly className?: string | undefined;
}

const SUBAGENT_STATUS_CONFIG: Readonly<
  Record<
    ChatSubagentStatus,
    {
      readonly badgeClass: string;
      readonly iconClass: string;
      readonly icon: typeof SparklesIcon;
    }
  >
> = {
  running: {
    badgeClass: "border-info/25 bg-info/10 text-info-foreground",
    iconClass: "text-info",
    icon: SparklesIcon,
  },
  completed: {
    badgeClass: "border-success/25 bg-success/10 text-success-foreground",
    iconClass: "text-success",
    icon: CheckmarkCircle02Icon,
  },
  blocked: {
    badgeClass: "border-warning/25 bg-warning/10 text-warning-foreground",
    iconClass: "text-warning",
    icon: Alert02Icon,
  },
  failed: {
    badgeClass:
      "border-destructive/25 bg-destructive/10 text-destructive-foreground",
    iconClass: "text-destructive",
    icon: MultiplicationSignCircleIcon,
  },
};

const getStatusLabel = (
  status: ChatSubagentStatus,
  labels: SubagentCardLabels
): string => {
  if (status === "running") {
    return labels.statusRunning;
  }
  if (status === "completed") {
    return labels.statusCompleted;
  }
  if (status === "blocked") {
    return labels.statusBlocked;
  }
  return labels.statusFailed;
};

/**
 * Delegated subagent status card displaying role, model/driver chips,
 * live status with calm shimmer while running, progress summary,
 * `tabular-nums` duration, and an optional thread jump action.
 */
export const SubagentCard = ({
  item,
  onOpen,
  labels: customLabels,
  className,
}: SubagentCardProps) => {
  const labels: SubagentCardLabels = {
    ...DEFAULT_SUBAGENT_LABELS,
    ...customLabels,
  };
  const statusConfig = SUBAGENT_STATUS_CONFIG[item.status];
  const statusLabel = getStatusLabel(item.status, labels);
  const isRunning = item.status === "running";

  return (
    <Card
      className={cn("min-w-0", className)}
      data-slot="subagent-card"
      data-status={item.status}
      data-subagent-id={item.id}
      size="sm"
    >
      <CardContent className="flex min-w-0 flex-col gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <span
              aria-hidden="true"
              className="bg-muted text-foreground flex size-6 shrink-0 items-center justify-center rounded-md"
            >
              <HugeiconsIcon
                aria-hidden="true"
                className="size-3.5"
                icon={Robot01Icon}
                strokeWidth={1.75}
              />
            </span>

            <span className="text-foreground min-w-0 truncate text-sm font-medium">
              {item.role}
            </span>

            {item.modelLabel !== undefined && item.modelLabel.length > 0 ? (
              <Badge className="hidden sm:inline-flex" variant="outline">
                {item.modelLabel}
              </Badge>
            ) : null}

            {item.driverLabel !== undefined && item.driverLabel.length > 0 ? (
              <span className="text-muted-foreground hidden shrink-0 font-mono text-xs md:inline">
                {item.driverLabel}
              </span>
            ) : null}
          </div>

          <span
            className={cn(
              "inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium",
              statusConfig.badgeClass
            )}
            data-slot="subagent-status"
          >
            <HugeiconsIcon
              aria-hidden="true"
              className={cn("size-3.5 shrink-0", statusConfig.iconClass)}
              icon={statusConfig.icon}
              strokeWidth={1.75}
            />
            <span className={cn(isRunning && "text-shimmer")}>
              {statusLabel}
            </span>
          </span>
        </div>

        {(item.modelLabel !== undefined && item.modelLabel.length > 0) ||
        (item.driverLabel !== undefined && item.driverLabel.length > 0) ? (
          <div className="flex min-w-0 flex-wrap items-center gap-1.5 sm:hidden">
            {item.modelLabel !== undefined && item.modelLabel.length > 0 ? (
              <Badge variant="outline">{item.modelLabel}</Badge>
            ) : null}
            {item.driverLabel !== undefined && item.driverLabel.length > 0 ? (
              <span className="text-muted-foreground font-mono text-xs">
                {item.driverLabel}
              </span>
            ) : null}
          </div>
        ) : null}

        <div className="flex min-w-0 flex-wrap items-end justify-between gap-2">
          <p className="text-muted-foreground min-w-0 flex-1 text-xs leading-relaxed wrap-break-word">
            {item.summary}
          </p>

          <div className="flex shrink-0 items-center gap-2">
            {item.durationMs === undefined ? null : (
              <span
                className="text-muted-foreground inline-flex shrink-0 items-center gap-1 font-mono text-xs tabular-nums"
                data-slot="subagent-duration"
              >
                <HugeiconsIcon
                  aria-hidden="true"
                  className="size-3 shrink-0"
                  icon={Clock01Icon}
                  strokeWidth={1.75}
                />
                {formatChatDurationMs(item.durationMs)}
              </span>
            )}

            {onOpen === undefined ? null : (
              <Button
                data-slot="subagent-open"
                onClick={() => {
                  onOpen(item.id);
                }}
                size="xs"
                type="button"
                variant="ghost"
              >
                {labels.openThread}
                <HugeiconsIcon
                  aria-hidden="true"
                  className="size-3.5"
                  icon={ArrowUpRight01Icon}
                  strokeWidth={1.75}
                />
              </Button>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  );
};
