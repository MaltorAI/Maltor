import {
  AlertCircleIcon,
  CpuIcon,
  InformationCircleIcon,
  Layers01Icon,
  RefreshIcon,
  StopCircleIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Button } from "@maltor/ui/components/ui/button";
import {
  Marker,
  MarkerContent,
  MarkerIcon,
} from "@maltor/ui/components/ui/marker";
import { cn } from "cn";

import type { ChatTimelineEventKind, ChatTimelineItem } from "./types";

export type { ChatTimelineEventKind, ChatTimelineItem } from "./types";

/** Localized copy for `TimelineEvent` (all fields have clean English defaults). */
export interface TimelineEventLabels {
  readonly retry: string;
}

const DEFAULT_TIMELINE_LABELS: TimelineEventLabels = {
  retry: "Retry",
};

/** Pure-UI props for `TimelineEvent`. */
export interface TimelineEventProps {
  readonly item: ChatTimelineItem;
  readonly onRetry?: ((eventId: string) => void) | undefined;
  readonly labels?: Partial<TimelineEventLabels> | undefined;
  readonly className?: string | undefined;
}

const KIND_CONFIG: Readonly<
  Record<
    ChatTimelineEventKind,
    {
      readonly icon: typeof InformationCircleIcon;
      readonly iconClass: string;
    }
  >
> = {
  compacted: {
    icon: Layers01Icon,
    iconClass: "text-muted-foreground",
  },
  model_changed: {
    icon: CpuIcon,
    iconClass: "text-muted-foreground",
  },
  interrupted: {
    icon: StopCircleIcon,
    iconClass: "text-warning",
  },
  retrying: {
    icon: RefreshIcon,
    iconClass: "text-info",
  },
  error: {
    icon: AlertCircleIcon,
    iconClass: "text-destructive",
  },
  info: {
    icon: InformationCircleIcon,
    iconClass: "text-muted-foreground",
  },
};

/**
 * Compact lifecycle and error event row (`compacted`, `model_changed`,
 * `interrupted`, `retrying`, `error`) with subtle icon, `tabular-nums` timestamp,
 * and an optional retry callback action.
 */
export const TimelineEvent = ({
  item,
  onRetry,
  labels: customLabels,
  className,
}: TimelineEventProps) => {
  const labels: TimelineEventLabels = {
    ...DEFAULT_TIMELINE_LABELS,
    ...customLabels,
  };
  const config = KIND_CONFIG[item.kind];
  const showRetry =
    onRetry !== undefined && (item.retryable ?? item.kind === "error");
  const hasDetail = item.detail !== undefined && item.detail.length > 0;
  const hasTimestamp =
    item.timestamp !== undefined && item.timestamp.length > 0;

  if (item.kind === "error") {
    return (
      <div
        className={cn(
          "border-destructive/25 bg-destructive/10 text-destructive-foreground flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs",
          className
        )}
        data-event-id={item.id}
        data-kind={item.kind}
        data-slot="timeline-event"
        role="alert"
      >
        <div className="flex min-w-0 flex-1 items-start gap-2">
          <HugeiconsIcon
            aria-hidden="true"
            className={cn("mt-0.5 size-3.5 shrink-0", config.iconClass)}
            icon={config.icon}
            strokeWidth={1.75}
          />
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="min-w-0 leading-snug font-medium wrap-break-word">
              {item.message}
            </span>
            {hasDetail ? (
              <span className="text-destructive-foreground/80 min-w-0 leading-relaxed wrap-break-word">
                {item.detail}
              </span>
            ) : null}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {hasTimestamp ? (
            <span
              className="text-destructive-foreground/75 font-mono text-xs tabular-nums"
              data-slot="timeline-timestamp"
            >
              {item.timestamp}
            </span>
          ) : null}
          {showRetry ? (
            <Button
              data-slot="timeline-retry"
              onClick={() => {
                onRetry(item.id);
              }}
              size="xs"
              type="button"
              variant="outline"
            >
              <HugeiconsIcon
                aria-hidden="true"
                className="size-3"
                icon={RefreshIcon}
                strokeWidth={1.75}
              />
              {labels.retry}
            </Button>
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <Marker
      className={cn("min-w-0 flex-wrap gap-y-1 text-xs", className)}
      data-event-id={item.id}
      data-kind={item.kind}
      data-slot="timeline-event"
    >
      <MarkerIcon className="flex size-3.5 items-center justify-center">
        <HugeiconsIcon
          aria-hidden="true"
          className={cn("size-3.5 shrink-0", config.iconClass)}
          icon={config.icon}
          strokeWidth={1.75}
        />
      </MarkerIcon>

      <MarkerContent className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <span
          className={cn(
            "min-w-0 wrap-break-word",
            item.kind === "retrying" && "text-shimmer font-medium"
          )}
        >
          {item.message}
        </span>
        {hasDetail ? (
          <span className="text-muted-foreground/80 min-w-0 wrap-break-word">
            {item.detail}
          </span>
        ) : null}
      </MarkerContent>

      <div className="ms-auto flex shrink-0 items-center gap-2">
        {hasTimestamp ? (
          <span
            className="text-muted-foreground/75 font-mono text-xs tabular-nums"
            data-slot="timeline-timestamp"
          >
            {item.timestamp}
          </span>
        ) : null}
        {showRetry ? (
          <Button
            data-slot="timeline-retry"
            onClick={() => {
              onRetry(item.id);
            }}
            size="xs"
            type="button"
            variant="ghost"
          >
            <HugeiconsIcon
              aria-hidden="true"
              className="size-3"
              icon={RefreshIcon}
              strokeWidth={1.75}
            />
            {labels.retry}
          </Button>
        ) : null}
      </div>
    </Marker>
  );
};
