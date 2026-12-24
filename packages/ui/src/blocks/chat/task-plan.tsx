import {
  ArrowRight01Icon,
  CheckListIcon,
  CheckmarkCircle02Icon,
  CircleIcon,
  Loading03Icon,
  MinusSignCircleIcon,
  MultiplicationSignCircleIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@maltor/ui/components/ui/collapsible";
import { cn } from "cn";
import { useState } from "react";

import type {
  ChatTaskPlanData,
  ChatTaskStep,
  ChatTaskStepStatus,
} from "./types";

export type {
  ChatTaskPlanData,
  ChatTaskStep,
  ChatTaskStepStatus,
} from "./types";

/** Localized copy for `TaskPlan` (all fields have clean English defaults). */
export interface TaskPlanLabels {
  readonly defaultTitle: string;
  readonly progressAriaLabel: string;
  readonly statusPending: string;
  readonly statusInProgress: string;
  readonly statusDone: string;
  readonly statusFailed: string;
  readonly statusSkipped: string;
}

const DEFAULT_TASK_PLAN_LABELS: TaskPlanLabels = {
  defaultTitle: "Execution plan",
  progressAriaLabel: "Plan completion progress",
  statusPending: "Pending",
  statusInProgress: "In progress",
  statusDone: "Done",
  statusFailed: "Failed",
  statusSkipped: "Skipped",
};

/** Pure-UI props for `TaskPlan`. */
export interface TaskPlanProps {
  readonly plan: ChatTaskPlanData;
  readonly open?: boolean | undefined;
  readonly defaultOpen?: boolean | undefined;
  readonly onOpenChange?: ((open: boolean) => void) | undefined;
  readonly labels?: Partial<TaskPlanLabels> | undefined;
  readonly className?: string | undefined;
}

const STEP_STYLE_MAP: Readonly<
  Record<
    ChatTaskStepStatus,
    {
      readonly icon: typeof CircleIcon;
      readonly iconClass: string;
      readonly textClass: string;
    }
  >
> = {
  pending: {
    icon: CircleIcon,
    iconClass: "text-muted-foreground/60",
    textClass: "text-muted-foreground",
  },
  in_progress: {
    icon: Loading03Icon,
    iconClass: "text-info",
    textClass: "text-foreground font-medium",
  },
  done: {
    icon: CheckmarkCircle02Icon,
    iconClass: "text-success",
    textClass: "text-muted-foreground",
  },
  failed: {
    icon: MultiplicationSignCircleIcon,
    iconClass: "text-destructive",
    textClass: "text-destructive-foreground font-medium",
  },
  skipped: {
    icon: MinusSignCircleIcon,
    iconClass: "text-muted-foreground/60",
    textClass: "text-muted-foreground/70 line-through",
  },
};

const getStepStatusLabel = (
  status: ChatTaskStepStatus,
  labels: TaskPlanLabels
): string => {
  if (status === "done") {
    return labels.statusDone;
  }
  if (status === "in_progress") {
    return labels.statusInProgress;
  }
  if (status === "failed") {
    return labels.statusFailed;
  }
  if (status === "skipped") {
    return labels.statusSkipped;
  }
  return labels.statusPending;
};

const renderStepRow = (step: ChatTaskStep, labels: TaskPlanLabels) => {
  const style = STEP_STYLE_MAP[step.status];
  const statusLabel = getStepStatusLabel(step.status, labels);
  const hasNote = step.note !== undefined && step.note.length > 0;

  return (
    <li
      className="flex min-w-0 items-start gap-2 text-xs"
      data-slot="task-plan-step"
      data-status={step.status}
      data-step-id={step.id}
      key={step.id}
    >
      <HugeiconsIcon
        aria-hidden="true"
        className={cn("mt-0.5 size-3.5 shrink-0", style.iconClass)}
        icon={style.icon}
        strokeWidth={1.75}
      />

      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <span
            className={cn(
              "min-w-0 leading-snug wrap-break-word",
              style.textClass
            )}
          >
            {step.title}
          </span>
          {step.status === "in_progress" ? (
            <span className="text-shimmer shrink-0 text-xs font-medium">
              {statusLabel}
            </span>
          ) : (
            <span className="sr-only">{statusLabel}</span>
          )}
        </div>

        {hasNote ? (
          <span className="text-muted-foreground min-w-0 leading-relaxed wrap-break-word">
            {step.note}
          </span>
        ) : null}
      </div>
    </li>
  );
};

/**
 * Collapsible execution plan checklist displaying title, `m/n` `tabular-nums`
 * ratio, thin completion progress bar, and step statuses with Hugeicons glyphs.
 */
export const TaskPlan = ({
  plan,
  open: controlledOpen,
  defaultOpen = true,
  onOpenChange,
  labels: customLabels,
  className,
}: TaskPlanProps) => {
  const labels: TaskPlanLabels = {
    ...DEFAULT_TASK_PLAN_LABELS,
    ...customLabels,
  };
  const [uncontrolledOpen, setUncontrolledOpen] = useState(defaultOpen);
  const isOpen = controlledOpen ?? uncontrolledOpen;

  const totalCount = plan.steps.length;
  const completedCount = plan.steps.filter(
    (step) => step.status === "done"
  ).length;
  const hasFailed = plan.steps.some((step) => step.status === "failed");
  const isAllDone = totalCount > 0 && completedCount === totalCount;
  const progressPercent =
    totalCount === 0 ? 0 : Math.round((completedCount / totalCount) * 100);

  const handleOpenChange = (nextOpen: boolean) => {
    if (controlledOpen === undefined) {
      setUncontrolledOpen(nextOpen);
    }
    onOpenChange?.(nextOpen);
  };

  let barFillClass = "bg-primary";
  if (hasFailed) {
    barFillClass = "bg-destructive";
  } else if (isAllDone) {
    barFillClass = "bg-success";
  }

  return (
    <Collapsible
      className={cn(
        "border-border bg-card text-card-foreground min-w-0 overflow-hidden rounded-xl border",
        className
      )}
      data-slot="task-plan"
      onOpenChange={handleOpenChange}
      open={isOpen}
    >
      <CollapsibleTrigger
        className="focus-ring hover:bg-muted/40 flex w-full min-w-0 cursor-pointer flex-col gap-2 px-3 py-2.5 text-left transition-colors pointer-coarse:min-h-11"
        data-focus-ring="inset"
        data-slot="task-plan-trigger"
      >
        <div className="flex w-full min-w-0 items-center gap-2">
          <HugeiconsIcon
            aria-hidden="true"
            className="text-muted-foreground size-4 shrink-0"
            icon={CheckListIcon}
            strokeWidth={1.75}
          />
          <span className="text-foreground min-w-0 flex-1 truncate text-sm font-medium">
            {plan.title !== undefined && plan.title.length > 0
              ? plan.title
              : labels.defaultTitle}
          </span>
          <span
            className="text-muted-foreground shrink-0 font-mono text-xs tabular-nums"
            data-slot="task-plan-ratio"
          >
            {completedCount}/{totalCount}
          </span>
          <HugeiconsIcon
            aria-hidden="true"
            className={cn(
              "text-muted-foreground size-3.5 shrink-0 transition-transform duration-200",
              isOpen && "rotate-90"
            )}
            icon={ArrowRight01Icon}
            strokeWidth={2}
          />
        </div>

        <progress
          aria-label={labels.progressAriaLabel}
          className="sr-only"
          data-slot="task-plan-progress"
          max={Math.max(totalCount, 1)}
          value={completedCount}
        />

        <div
          aria-hidden="true"
          className="bg-muted h-1 w-full overflow-hidden rounded-full"
        >
          <div
            className={cn(
              "h-full rounded-full transition-[width] duration-300",
              barFillClass
            )}
            style={{ width: `${progressPercent}%` }}
          />
        </div>
      </CollapsibleTrigger>

      <CollapsibleContent
        className="h-(--collapsible-panel-height) min-w-0 overflow-hidden transition-[height] duration-200 data-ending-style:h-0 data-starting-style:h-0"
        data-slot="task-plan-content"
      >
        <ol className="border-border flex min-w-0 flex-col gap-2 border-t px-3 py-2.5">
          {plan.steps.map((step) => renderStepRow(step, labels))}
        </ol>
      </CollapsibleContent>
    </Collapsible>
  );
};
