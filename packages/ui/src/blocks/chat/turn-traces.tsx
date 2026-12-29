import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceDescription,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from "@maltor/ui/components/ui/trace";
import {
  IconAlertCircle,
  IconBrain,
  IconCircle,
  IconCircleCheck,
  IconFile,
  IconLoader2,
  IconSearch,
  IconTerminal2,
  IconTool,
} from "@tabler/icons-react";
import type { TablerIcon } from "@tabler/icons-react";
import { cn } from "cn";
import { useState } from "react";

import type { CodeThemeId } from "../../theme/code-themes";
import { CodeBlock } from "../code/code-block";
import { formatChatDurationMs } from "./format";
import type { TaskPlanLabels } from "./task-plan";
import { TaskPlan } from "./task-plan";
import type {
  AssistantTurnData,
  ChatDetailLevel,
  ChatThinkingBlock,
  ChatToolStep,
  ChatToolStepStatus,
} from "./types";

export interface TurnTraceLabels {
  readonly thinkingActive: string;
  readonly thoughtForPrefix: string;
  readonly thoughtTitle: string;
  readonly runningPrefix: string;
  readonly ranSingular: string;
  readonly ranPlural: string;
  readonly toolInput: string;
  readonly toolOutput: string;
  readonly toolErrorOutput: string;
  readonly statusPending: string;
  readonly statusRunning: string;
  readonly statusCompleted: string;
  readonly statusError: string;
  readonly copyPayload: string;
  readonly copiedPayload: string;
}

export interface ScopedOpenOverride {
  readonly scope: ChatDetailLevel;
  readonly open: boolean;
}

type TraceLineStatus = "running" | "error" | "pending";

const COARSE_TOUCH_TRIGGER_CLASS =
  "relative pointer-coarse:after:absolute pointer-coarse:after:top-1/2 pointer-coarse:after:left-1/2 pointer-coarse:after:size-full pointer-coarse:after:min-h-11 pointer-coarse:after:min-w-11 pointer-coarse:after:-translate-1/2";

type ToolIconKind = "terminal" | "search" | "file" | "generic";

const TOOL_ICONS: Readonly<Record<ToolIconKind, TablerIcon>> = {
  terminal: IconTerminal2,
  search: IconSearch,
  file: IconFile,
  generic: IconTool,
};

const resolveToolIconKind = (toolName: string): ToolIconKind => {
  const normalized = toolName.toLowerCase();
  if (
    normalized.includes("bash") ||
    normalized.includes("shell") ||
    normalized.includes("terminal") ||
    normalized.includes("exec") ||
    normalized.includes("command")
  ) {
    return "terminal";
  }
  if (
    normalized.includes("search") ||
    normalized.includes("grep") ||
    normalized.includes("glob") ||
    normalized.includes("find")
  ) {
    return "search";
  }
  if (
    normalized.includes("read") ||
    normalized.includes("write") ||
    normalized.includes("edit") ||
    normalized.includes("file")
  ) {
    return "file";
  }
  return "generic";
};

const isToolStepError = (step: ChatToolStep): boolean =>
  step.status === "error" || step.isError === true;

const resolveStepLineStatus = (
  step: ChatToolStep,
  isError: boolean
): TraceLineStatus | undefined => {
  if (isError) {
    return "error";
  }
  if (step.status === "running" || step.status === "pending") {
    return step.status;
  }
  return undefined;
};

const resolveGroupLineStatus = (
  hasRunning: boolean,
  hasError: boolean
): TraceLineStatus | undefined => {
  if (hasRunning) {
    return "running";
  }
  if (hasError) {
    return "error";
  }
  return undefined;
};

const formatToolGroupSummary = (
  steps: readonly ChatToolStep[],
  labels: TurnTraceLabels
): string => {
  const runningStep = steps.find((step) => step.status === "running");
  if (runningStep !== undefined) {
    return `${labels.runningPrefix} ${runningStep.toolName}…`;
  }

  const uniqueNames: string[] = [];
  for (const step of steps) {
    if (!uniqueNames.includes(step.toolName)) {
      uniqueNames.push(step.toolName);
    }
  }
  const previewNames = uniqueNames.slice(0, 3).join(", ");
  const overflowCount = uniqueNames.length - 3;
  const namesSuffix =
    overflowCount > 0 ? `${previewNames} +${overflowCount}` : previewNames;

  const baseCount =
    steps.length === 1
      ? labels.ranSingular
      : labels.ranPlural.replace("{count}", String(steps.length));

  return namesSuffix.length > 0 ? `${baseCount} · ${namesSuffix}` : baseCount;
};

const sumStepDurations = (steps: readonly ChatToolStep[]): number | null => {
  let total = 0;
  let hasAny = false;
  for (const step of steps) {
    if (step.durationMs !== undefined && Number.isFinite(step.durationMs)) {
      total += step.durationMs;
      hasAny = true;
    }
  }
  return hasAny ? total : null;
};

const getStepStatusMeta = (
  status: ChatToolStepStatus,
  isError: boolean,
  labels: TurnTraceLabels
) => {
  if (isError || status === "error") {
    return {
      label: labels.statusError,
      badgeClass:
        "border-destructive/25 bg-destructive/10 text-destructive-foreground",
      icon: IconAlertCircle,
      iconClass: "text-destructive",
    };
  }
  if (status === "running") {
    return {
      label: labels.statusRunning,
      badgeClass: "border-info/25 bg-info/10 text-info-foreground",
      icon: IconLoader2,
      iconClass: "text-info",
    };
  }
  if (status === "pending") {
    return {
      label: labels.statusPending,
      badgeClass: "border-border bg-muted text-muted-foreground",
      icon: IconCircle,
      iconClass: "text-muted-foreground",
    };
  }
  return {
    label: labels.statusCompleted,
    badgeClass: "border-success/25 bg-success/10 text-success-foreground",
    icon: IconCircleCheck,
    iconClass: "text-success",
  };
};

interface ThinkingTraceSectionProps {
  readonly thinking: ChatThinkingBlock;
  readonly detailLevel: ChatDetailLevel;
  readonly labels: TurnTraceLabels;
}

export const ThinkingTraceSection = ({
  thinking,
  detailLevel,
  labels,
}: ThinkingTraceSectionProps) => {
  const defaultOpen = detailLevel === "verbose";
  const [override, setOverride] = useState<ScopedOpenOverride | null>(null);
  const isOpen =
    override !== null && override.scope === detailLevel
      ? override.open
      : defaultOpen;

  let heading = labels.thoughtTitle;
  if (thinking.isStreaming === true) {
    heading = labels.thinkingActive;
  } else if (thinking.durationMs !== undefined) {
    heading = `${labels.thoughtForPrefix} ${formatChatDurationMs(thinking.durationMs)}`;
  }

  return (
    <Trace data-slot="thinking-trace">
      <TraceCollapsible
        onOpenChange={(nextOpen) => {
          setOverride({ scope: detailLevel, open: nextOpen });
        }}
        open={isOpen}
      >
        <TraceCollapsibleTrigger
          className={COARSE_TOUCH_TRIGGER_CLASS}
          data-slot="thinking-trigger"
        >
          <TraceLine
            {...(thinking.isStreaming === true ? { status: "running" } : {})}
          >
            <TraceIcon>
              <IconBrain aria-hidden="true" stroke={1.75} />
            </TraceIcon>
            <TraceTitle
              className={cn(
                "tabular-nums",
                thinking.isStreaming === true && "text-shimmer"
              )}
            >
              {heading}
            </TraceTitle>
          </TraceLine>
        </TraceCollapsibleTrigger>

        <TraceCollapsibleContent data-slot="thinking-content">
          <div className="text-muted-foreground min-w-0 text-xs leading-relaxed wrap-break-word whitespace-pre-wrap">
            {thinking.content}
          </div>
        </TraceCollapsibleContent>
      </TraceCollapsible>
    </Trace>
  );
};

interface ToolStepPayloadProps {
  readonly step: ChatToolStep;
  readonly isError: boolean;
  readonly detailLevel: ChatDetailLevel;
  readonly appearance: "light" | "dark";
  readonly codeThemeId?: CodeThemeId | undefined;
  readonly labels: TurnTraceLabels;
}

const ToolStepPayload = ({
  step,
  isError,
  detailLevel,
  appearance,
  codeThemeId,
  labels,
}: ToolStepPayloadProps) => {
  const statusMeta = getStepStatusMeta(step.status, isError, labels);
  const StatusIcon = statusMeta.icon;
  const hasInput = step.input !== undefined && step.input.length > 0;
  const hasOutput = step.output !== undefined && step.output.length > 0;

  return (
    <TraceCollapsibleContent
      className="flex min-w-0 flex-col gap-2"
      data-slot="tool-step-payload"
    >
      {detailLevel === "verbose" ? (
        <div
          className="flex min-w-0 flex-wrap items-center gap-2 text-xs"
          data-slot="tool-step-meta"
        >
          <span
            className={cn(
              "inline-flex shrink-0 items-center gap-1 rounded-md border px-1.5 py-0.5 font-medium",
              statusMeta.badgeClass
            )}
          >
            <StatusIcon
              aria-hidden="true"
              className={cn("size-3 shrink-0", statusMeta.iconClass)}
              stroke={1.75}
            />
            {statusMeta.label}
          </span>
          <span className="text-muted-foreground font-mono">
            {step.toolName}
          </span>
          {step.durationMs === undefined ? null : (
            <span className="text-muted-foreground font-mono tabular-nums">
              {formatChatDurationMs(step.durationMs)}
            </span>
          )}
        </div>
      ) : null}

      {hasInput ? (
        <CodeBlock
          appearance={appearance}
          codeThemeId={codeThemeId}
          contents={step.input ?? ""}
          copiedLabel={labels.copiedPayload}
          copyLabel={labels.copyPayload}
          disableLineNumbers
          lang={step.inputLanguage}
          maxHeight={200}
          name={labels.toolInput}
          overflow="wrap"
          plainText={step.inputLanguage === undefined}
          size="sm"
        />
      ) : null}

      {hasOutput ? (
        <CodeBlock
          appearance={appearance}
          codeThemeId={codeThemeId}
          contents={step.output ?? ""}
          copiedLabel={labels.copiedPayload}
          copyLabel={labels.copyPayload}
          disableLineNumbers
          lang={isError ? undefined : step.outputLanguage}
          maxHeight={240}
          name={isError ? labels.toolErrorOutput : labels.toolOutput}
          overflow="wrap"
          plainText={isError || step.outputLanguage === undefined}
          size="sm"
          variant={isError ? "destructive" : "default"}
        />
      ) : null}
    </TraceCollapsibleContent>
  );
};

interface ToolStepRowProps {
  readonly step: ChatToolStep;
  readonly detailLevel: ChatDetailLevel;
  readonly appearance: "light" | "dark";
  readonly codeThemeId?: CodeThemeId | undefined;
  readonly labels: TurnTraceLabels;
}

const ToolStepRow = ({
  step,
  detailLevel,
  appearance,
  codeThemeId,
  labels,
}: ToolStepRowProps) => {
  const isError = isToolStepError(step);
  const hasPayload =
    (step.input !== undefined && step.input.length > 0) ||
    (step.output !== undefined && step.output.length > 0);
  const defaultOpen = detailLevel === "verbose" && hasPayload;
  const [override, setOverride] = useState<ScopedOpenOverride | null>(null);
  const isOpen =
    override !== null && override.scope === detailLevel
      ? override.open
      : defaultOpen;

  const ToolIcon = TOOL_ICONS[resolveToolIconKind(step.toolName)];
  const lineStatus = resolveStepLineStatus(step, isError);
  const statusProps = lineStatus === undefined ? {} : { status: lineStatus };
  const titleText =
    step.summary !== undefined && step.summary.length > 0
      ? `${step.toolName} · ${step.summary}`
      : step.toolName;

  const lineContent = (
    <>
      <TraceIcon>
        <ToolIcon aria-hidden="true" stroke={1.75} />
      </TraceIcon>
      <TraceTitle className={cn(step.status === "running" && "text-shimmer")}>
        {titleText}
      </TraceTitle>
      {step.durationMs === undefined ? null : (
        <TraceDescription className="font-mono text-xs tabular-nums">
          {formatChatDurationMs(step.durationMs)}
        </TraceDescription>
      )}
    </>
  );

  if (!hasPayload) {
    return (
      <TraceLine
        data-slot="tool-step"
        data-status={step.status}
        data-step-id={step.id}
        {...statusProps}
      >
        {lineContent}
      </TraceLine>
    );
  }

  return (
    <TraceCollapsible
      data-slot="tool-step"
      data-status={step.status}
      data-step-id={step.id}
      onOpenChange={(nextOpen) => {
        setOverride({ scope: detailLevel, open: nextOpen });
      }}
      open={isOpen}
    >
      <TraceCollapsibleTrigger
        className={COARSE_TOUCH_TRIGGER_CLASS}
        data-slot="tool-step-trigger"
      >
        <TraceLine {...statusProps}>{lineContent}</TraceLine>
      </TraceCollapsibleTrigger>

      <ToolStepPayload
        appearance={appearance}
        codeThemeId={codeThemeId}
        detailLevel={detailLevel}
        isError={isError}
        labels={labels}
        step={step}
      />
    </TraceCollapsible>
  );
};

interface ToolTraceSectionProps {
  readonly steps: readonly ChatToolStep[];
  readonly detailLevel: ChatDetailLevel;
  readonly appearance: "light" | "dark";
  readonly codeThemeId?: CodeThemeId | undefined;
  readonly labels: TurnTraceLabels;
}

export const ToolTraceSection = ({
  steps,
  detailLevel,
  appearance,
  codeThemeId,
  labels,
}: ToolTraceSectionProps) => {
  const defaultOpen = detailLevel === "verbose";
  const [override, setOverride] = useState<ScopedOpenOverride | null>(null);
  const isOpen =
    override !== null && override.scope === detailLevel
      ? override.open
      : defaultOpen;

  const hasRunning = steps.some((step) => step.status === "running");
  const hasError = steps.some((step) => isToolStepError(step));
  const totalDurationMs = sumStepDurations(steps);
  const summaryTitle = formatToolGroupSummary(steps, labels);
  const lineStatus = resolveGroupLineStatus(hasRunning, hasError);
  const TraceHeaderIcon = hasError ? IconAlertCircle : IconTool;

  return (
    <Trace data-slot="tool-trace">
      <TraceCollapsible
        onOpenChange={(nextOpen) => {
          setOverride({ scope: detailLevel, open: nextOpen });
        }}
        open={isOpen}
      >
        <TraceCollapsibleTrigger
          className={COARSE_TOUCH_TRIGGER_CLASS}
          data-slot="tool-trace-trigger"
        >
          <TraceLine
            {...(lineStatus === undefined ? {} : { status: lineStatus })}
          >
            <TraceIcon>
              <TraceHeaderIcon aria-hidden="true" stroke={1.75} />
            </TraceIcon>
            <TraceTitle className={cn(hasRunning && "text-shimmer")}>
              {summaryTitle}
            </TraceTitle>
            {totalDurationMs === null ? null : (
              <TraceDescription className="font-mono text-xs tabular-nums">
                {formatChatDurationMs(totalDurationMs)}
              </TraceDescription>
            )}
          </TraceLine>
        </TraceCollapsibleTrigger>

        <TraceCollapsibleContent data-slot="tool-trace-content">
          <Trace className="gap-2.5">
            {steps.map((step) => (
              <ToolStepRow
                appearance={appearance}
                codeThemeId={codeThemeId}
                detailLevel={detailLevel}
                key={step.id}
                labels={labels}
                step={step}
              />
            ))}
          </Trace>
        </TraceCollapsibleContent>
      </TraceCollapsible>
    </Trace>
  );
};

interface TaskPlanSectionProps {
  readonly plan: NonNullable<AssistantTurnData["taskPlan"]>;
  readonly detailLevel: ChatDetailLevel;
  readonly labels?: Partial<TaskPlanLabels> | undefined;
}

export const TaskPlanSection = ({
  plan,
  detailLevel,
  labels,
}: TaskPlanSectionProps) => {
  const defaultOpen =
    detailLevel === "verbose" ||
    plan.steps.some(
      (step) => step.status === "in_progress" || step.status === "failed"
    );
  const [override, setOverride] = useState<ScopedOpenOverride | null>(null);
  const isOpen =
    override !== null && override.scope === detailLevel
      ? override.open
      : defaultOpen;

  return (
    <TaskPlan
      labels={labels}
      onOpenChange={(nextOpen) => {
        setOverride({ scope: detailLevel, open: nextOpen });
      }}
      open={isOpen}
      plan={plan}
    />
  );
};
