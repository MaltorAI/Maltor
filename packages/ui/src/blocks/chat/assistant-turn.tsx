import { SegmentedControl } from "@maltor/ui/components/segmented-control";
import { Badge } from "@maltor/ui/components/ui/badge";
import { Button } from "@maltor/ui/components/ui/button";
import {
  Message,
  MessageContent,
  MessageHeader,
} from "@maltor/ui/components/ui/message";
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
  IconChevronDown,
  IconChevronRight,
  IconCircle,
  IconCircleCheck,
  IconClock,
  IconFile,
  IconLoader2,
  IconSearch,
  IconSparkles,
  IconTerminal2,
  IconTool,
} from "@tabler/icons-react";
import type { TablerIcon } from "@tabler/icons-react";
import { cn } from "cn";
import type { ReactNode } from "react";
import { memo, useId, useMemo, useState } from "react";

import type { CodeThemeId } from "../../theme/code-themes";
import { CodeBlock } from "../code/code-block";
import type {
  MarkdownFileLinkTarget,
  MarkdownLabels,
} from "../markdown/markdown";
import { Markdown } from "../markdown/markdown";
import type { ApprovalCardLabels } from "./approval-card";
import { ApprovalCard } from "./approval-card";
import { formatChatDurationMs } from "./format";
import type { QuestionCardLabels } from "./question-card";
import { QuestionCard } from "./question-card";
import type { SubagentCardLabels } from "./subagent-card";
import { SubagentCard } from "./subagent-card";
import type { TaskPlanLabels } from "./task-plan";
import { TaskPlan } from "./task-plan";
import type { TimelineEventLabels } from "./timeline-event";
import { TimelineEvent } from "./timeline-event";
import type {
  AssistantTurnData,
  ChatApprovalDecision,
  ChatApprovalItem,
  ChatDetailLevel,
  ChatFileArtifact,
  ChatQuestionAnswer,
  ChatQuestionItem,
  ChatThinkingBlock,
  ChatToolStep,
  ChatToolStepStatus,
} from "./types";

export type {
  AssistantTurnData,
  ChatDetailLevel,
  ChatFileArtifact,
  ChatThinkingBlock,
  ChatToolStep,
  ChatToolStepStatus,
} from "./types";

/** Localized labels for `ChatDetailLevelControl`. */
export interface ChatDetailLevelLabels {
  readonly compact: string;
  readonly balanced: string;
  readonly verbose: string;
  readonly ariaLabel: string;
}

const DEFAULT_DETAIL_LEVEL_LABELS: ChatDetailLevelLabels = {
  compact: "Compact",
  balanced: "Balanced",
  verbose: "Verbose",
  ariaLabel: "Chat detail density",
};

/** Props for the 3-level detail density segmented switcher. */
export interface ChatDetailLevelControlProps {
  readonly value: ChatDetailLevel;
  readonly onValueChange: (value: ChatDetailLevel) => void;
  readonly layoutId?: string | undefined;
  readonly size?: "sm" | "default" | undefined;
  readonly labels?: Partial<ChatDetailLevelLabels> | undefined;
  readonly className?: string | undefined;
  readonly testId?: string | undefined;
}

/**
 * Three-level detail density selector (`Compact` / `Balanced` / `Verbose`)
 * composed on Maltor's `SegmentedControl` with zero-bounce spring motion.
 */
export const ChatDetailLevelControl = ({
  value,
  onValueChange,
  layoutId,
  size = "sm",
  labels: customLabels,
  className,
  testId,
}: ChatDetailLevelControlProps) => {
  const generatedId = useId();
  const labels: ChatDetailLevelLabels = {
    ...DEFAULT_DETAIL_LEVEL_LABELS,
    ...customLabels,
  };
  const prefix = testId ?? "chat-detail-level";

  return (
    <SegmentedControl<ChatDetailLevel>
      ariaLabel={labels.ariaLabel}
      layoutId={layoutId ?? `chat-detail-${generatedId}`}
      onValueChange={onValueChange}
      options={[
        {
          value: "compact",
          label: labels.compact,
          testId: `${prefix}-compact`,
        },
        {
          value: "balanced",
          label: labels.balanced,
          testId: `${prefix}-balanced`,
        },
        {
          value: "verbose",
          label: labels.verbose,
          testId: `${prefix}-verbose`,
        },
      ]}
      size={size}
      value={value}
      {...(className === undefined ? {} : { className })}
      {...(testId === undefined ? {} : { testId })}
    />
  );
};

/** Localized copy for `AssistantTurn` (all fields have clean English defaults). */
export interface AssistantTurnLabels {
  readonly streaming: string;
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
  readonly stepsSingular: string;
  readonly stepsPlural: string;
  readonly hideDetails: string;
  readonly copyPayload: string;
  readonly copiedPayload: string;
}

const DEFAULT_ASSISTANT_TURN_LABELS: AssistantTurnLabels = {
  streaming: "Responding…",
  thinkingActive: "Thinking…",
  thoughtForPrefix: "Thought for",
  thoughtTitle: "Thought",
  runningPrefix: "Running",
  ranSingular: "Ran 1 tool",
  ranPlural: "Ran {count} tools",
  toolInput: "Input",
  toolOutput: "Output",
  toolErrorOutput: "Error output",
  statusPending: "Pending",
  statusRunning: "Running",
  statusCompleted: "Done",
  statusError: "Failed",
  stepsSingular: "1 step",
  stepsPlural: "{count} steps",
  hideDetails: "Hide details",
  copyPayload: "Copy",
  copiedPayload: "Copied",
};

/** Pure-UI props for `AssistantTurn`. */
export interface AssistantTurnProps {
  readonly turn: AssistantTurnData;
  readonly detailLevel?: ChatDetailLevel | undefined;
  readonly appearance?: "light" | "dark" | undefined;
  readonly codeThemeId?: CodeThemeId | undefined;
  readonly agentIcon?: ReactNode | undefined;
  readonly hideHeader?: boolean | undefined;
  readonly submittingApprovalId?: string | undefined;
  readonly submittingApprovalDecision?: ChatApprovalDecision | undefined;
  readonly submittingQuestionId?: string | undefined;
  readonly onApprovalDecision?:
    | ((decision: ChatApprovalDecision, approvalId: string) => void)
    | undefined;
  readonly onQuestionSubmit?:
    | ((answer: ChatQuestionAnswer, questionId: string) => void)
    | undefined;
  readonly onSubagentOpen?: ((subagentId: string) => void) | undefined;
  readonly onTimelineRetry?: ((eventId: string) => void) | undefined;
  readonly onArtifactOpen?: ((artifact: ChatFileArtifact) => void) | undefined;
  readonly onFileOpen?: ((target: MarkdownFileLinkTarget) => void) | undefined;
  readonly onLinkOpen?: ((url: string) => void) | undefined;
  readonly labels?: Partial<AssistantTurnLabels> | undefined;
  readonly approvalLabels?: Partial<ApprovalCardLabels> | undefined;
  readonly questionLabels?: Partial<QuestionCardLabels> | undefined;
  readonly subagentLabels?: Partial<SubagentCardLabels> | undefined;
  readonly timelineLabels?: Partial<TimelineEventLabels> | undefined;
  readonly taskPlanLabels?: Partial<TaskPlanLabels> | undefined;
  readonly markdownLabels?: MarkdownLabels | undefined;
  readonly className?: string | undefined;
}

interface ScopedOpenOverride {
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

const formatCompactPillLabel = (
  isCompactExpanded: boolean,
  hiddenDetailCount: number,
  labels: AssistantTurnLabels
): string => {
  if (isCompactExpanded) {
    return labels.hideDetails;
  }
  if (hiddenDetailCount === 1) {
    return labels.stepsSingular;
  }
  return labels.stepsPlural.replace("{count}", String(hiddenDetailCount));
};

const formatArtifactLineSuffix = (artifact: ChatFileArtifact): string => {
  if (artifact.line === undefined) {
    return "";
  }
  if (artifact.endLine !== undefined && artifact.endLine > artifact.line) {
    return `:${artifact.line}-${artifact.endLine}`;
  }
  return `:${artifact.line}`;
};

const formatToolGroupSummary = (
  steps: readonly ChatToolStep[],
  labels: AssistantTurnLabels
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
  labels: AssistantTurnLabels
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
  readonly labels: AssistantTurnLabels;
}

const ThinkingTraceSection = ({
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
  readonly labels: AssistantTurnLabels;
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
  readonly labels: AssistantTurnLabels;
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
  readonly labels: AssistantTurnLabels;
}

const ToolTraceSection = ({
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

const TaskPlanSection = ({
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

interface TurnHeaderProps {
  readonly turn: AssistantTurnData;
  readonly agentIcon?: ReactNode | undefined;
  readonly labels: AssistantTurnLabels;
}

const TurnHeader = ({ turn, agentIcon, labels }: TurnHeaderProps) => {
  const isStreaming = turn.isStreaming === true;
  const hasAgent = turn.agentName !== undefined && turn.agentName.length > 0;
  const hasModel = turn.modelLabel !== undefined && turn.modelLabel.length > 0;
  const hasTimestamp =
    turn.timestamp !== undefined && turn.timestamp.length > 0;
  const hasDuration = turn.durationMs !== undefined;

  if (!hasAgent && !hasModel && !isStreaming && !hasTimestamp && !hasDuration) {
    return null;
  }

  return (
    <MessageHeader className="min-w-0 flex-wrap gap-x-2 gap-y-1 px-0">
      <span className="flex min-w-0 items-center gap-1.5">
        {agentIcon === undefined ? (
          <IconSparkles
            aria-hidden="true"
            className="text-muted-foreground size-3.5 shrink-0"
            stroke={1.75}
          />
        ) : (
          <span
            aria-hidden="true"
            className="inline-flex shrink-0 items-center"
          >
            {agentIcon}
          </span>
        )}
        {hasAgent ? (
          <span className="text-foreground truncate text-xs font-medium">
            {turn.agentName}
          </span>
        ) : null}
      </span>

      {hasModel ? (
        <Badge className="font-mono" variant="outline">
          {turn.modelLabel}
        </Badge>
      ) : null}

      {isStreaming ? (
        <span
          className="text-shimmer text-xs font-medium"
          data-slot="turn-streaming-status"
        >
          {turn.streamingStatus !== undefined && turn.streamingStatus.length > 0
            ? turn.streamingStatus
            : labels.streaming}
        </span>
      ) : null}

      {hasTimestamp || hasDuration ? (
        <span className="text-muted-foreground/80 ms-auto flex shrink-0 items-center gap-2 font-mono text-xs tabular-nums">
          {hasDuration ? (
            <span className="inline-flex items-center gap-1">
              <IconClock
                aria-hidden="true"
                className="size-3 shrink-0"
                stroke={1.75}
              />
              {formatChatDurationMs(turn.durationMs ?? 0)}
            </span>
          ) : null}
          {hasTimestamp ? <span>{turn.timestamp}</span> : null}
        </span>
      ) : null}
    </MessageHeader>
  );
};

interface TurnMarkdownSectionProps {
  readonly content?: string | undefined;
  readonly isStreaming: boolean;
  readonly streamingStatus?: string | undefined;
  readonly appearance: "light" | "dark";
  readonly codeThemeId?: CodeThemeId | undefined;
  readonly defaultStreamingLabel: string;
  readonly markdownLabels?: MarkdownLabels | undefined;
  readonly onFileOpen?: ((target: MarkdownFileLinkTarget) => void) | undefined;
  readonly onLinkOpen?: ((url: string) => void) | undefined;
}

const TurnMarkdownSection = memo(
  ({
    content,
    isStreaming,
    streamingStatus,
    appearance,
    codeThemeId,
    defaultStreamingLabel,
    markdownLabels,
    onFileOpen,
    onLinkOpen,
  }: TurnMarkdownSectionProps) => {
    if (content !== undefined && content.length > 0) {
      return (
        <Markdown
          animated={isStreaming ? "fade" : "none"}
          appearance={appearance}
          caret={isStreaming ? "circle" : "none"}
          codeThemeId={codeThemeId}
          content={content}
          isAnimating={isStreaming}
          labels={markdownLabels}
          mode={isStreaming ? "streaming" : "static"}
          onFileOpen={onFileOpen}
          onLinkOpen={onLinkOpen}
        />
      );
    }
    if (!isStreaming) {
      return null;
    }
    return (
      <p
        className="text-shimmer text-sm font-medium"
        data-slot="turn-streaming-placeholder"
      >
        {streamingStatus !== undefined && streamingStatus.length > 0
          ? streamingStatus
          : defaultStreamingLabel}
      </p>
    );
  }
);
TurnMarkdownSection.displayName = "TurnMarkdownSection";

interface TurnArtifactsRowProps {
  readonly artifacts: readonly ChatFileArtifact[];
  readonly onArtifactOpen?: ((artifact: ChatFileArtifact) => void) | undefined;
}

const TurnArtifactsRow = ({
  artifacts,
  onArtifactOpen,
}: TurnArtifactsRowProps) => {
  if (artifacts.length === 0) {
    return null;
  }
  return (
    <div
      className="flex min-w-0 flex-wrap items-center gap-1.5"
      data-slot="turn-artifacts"
    >
      {artifacts.map((artifact) => {
        const lineSuffix = formatArtifactLineSuffix(artifact);
        return (
          <Button
            className="max-w-full rounded-md px-1.5 text-xs font-normal"
            data-artifact-id={artifact.id}
            data-slot="turn-artifact-badge"
            key={artifact.id}
            onClick={() => {
              onArtifactOpen?.(artifact);
            }}
            size="xs"
            type="button"
            variant="secondary"
          >
            <IconFile
              aria-hidden="true"
              className="text-muted-foreground size-3.5 shrink-0"
              stroke={1.75}
            />
            <span className="min-w-0 truncate">{artifact.name}</span>
            {lineSuffix.length > 0 ? (
              <span className="text-muted-foreground shrink-0 font-mono tabular-nums">
                {lineSuffix}
              </span>
            ) : null}
            {artifact.meta !== undefined && artifact.meta.length > 0 ? (
              <span className="text-muted-foreground shrink-0 font-mono tabular-nums">
                {artifact.meta}
              </span>
            ) : null}
          </Button>
        );
      })}
    </div>
  );
};

interface TurnGatesSectionProps {
  readonly approvals: readonly ChatApprovalItem[];
  readonly questions: readonly ChatQuestionItem[];
  readonly appearance: "light" | "dark";
  readonly codeThemeId?: CodeThemeId | undefined;
  readonly submittingApprovalId?: string | undefined;
  readonly submittingApprovalDecision?: ChatApprovalDecision | undefined;
  readonly submittingQuestionId?: string | undefined;
  readonly onApprovalDecision?:
    | ((decision: ChatApprovalDecision, approvalId: string) => void)
    | undefined;
  readonly onQuestionSubmit?:
    | ((answer: ChatQuestionAnswer, questionId: string) => void)
    | undefined;
  readonly approvalLabels?: Partial<ApprovalCardLabels> | undefined;
  readonly questionLabels?: Partial<QuestionCardLabels> | undefined;
}

const TurnGatesSection = ({
  approvals,
  questions,
  appearance,
  codeThemeId,
  submittingApprovalId,
  submittingApprovalDecision,
  submittingQuestionId,
  onApprovalDecision,
  onQuestionSubmit,
  approvalLabels,
  questionLabels,
}: TurnGatesSectionProps) => (
  <>
    {approvals.length > 0 ? (
      <div className="flex min-w-0 flex-col gap-2.5" data-slot="turn-approvals">
        {approvals.map((approval) => (
          <ApprovalCard
            appearance={appearance}
            codeThemeId={codeThemeId}
            isSubmitting={submittingApprovalId === approval.id}
            item={approval}
            key={approval.id}
            labels={approvalLabels}
            onDecision={onApprovalDecision}
            submittingDecision={
              submittingApprovalId === approval.id
                ? submittingApprovalDecision
                : undefined
            }
          />
        ))}
      </div>
    ) : null}

    {questions.length > 0 ? (
      <div className="flex min-w-0 flex-col gap-2.5" data-slot="turn-questions">
        {questions.map((question) => (
          <QuestionCard
            isSubmitting={submittingQuestionId === question.id}
            item={question}
            key={question.id}
            labels={questionLabels}
            onSubmit={onQuestionSubmit}
          />
        ))}
      </div>
    ) : null}
  </>
);

const countHiddenDetails = (turn: AssistantTurnData): number => {
  const hasThinking =
    turn.thinking !== undefined &&
    (turn.thinking.content.length > 0 || turn.thinking.isStreaming === true);
  const hasTaskPlan =
    turn.taskPlan !== undefined && turn.taskPlan.steps.length > 0;
  const resolvedApprovals = (turn.approvals ?? []).filter(
    (item) => item.status !== "pending"
  ).length;
  const answeredQuestions = (turn.questions ?? []).filter(
    (item) => item.status !== "pending"
  ).length;
  const routineEvents = (turn.timelineEvents ?? []).filter(
    (item) => item.kind !== "error"
  ).length;

  return (
    (hasThinking ? 1 : 0) +
    (turn.toolSteps?.length ?? 0) +
    (turn.subagents?.length ?? 0) +
    (hasTaskPlan ? 1 : 0) +
    resolvedApprovals +
    answeredQuestions +
    routineEvents
  );
};

interface TurnDetailsSectionProps {
  readonly turn: AssistantTurnData;
  readonly detailLevel: ChatDetailLevel;
  readonly showDetailSections: boolean;
  readonly appearance: "light" | "dark";
  readonly codeThemeId?: CodeThemeId | undefined;
  readonly labels: AssistantTurnLabels;
  readonly subagentLabels?: Partial<SubagentCardLabels> | undefined;
  readonly timelineLabels?: Partial<TimelineEventLabels> | undefined;
  readonly taskPlanLabels?: Partial<TaskPlanLabels> | undefined;
  readonly onSubagentOpen?: ((subagentId: string) => void) | undefined;
  readonly onTimelineRetry?: ((eventId: string) => void) | undefined;
}

const TurnDetailsSection = ({
  turn,
  detailLevel,
  showDetailSections,
  appearance,
  codeThemeId,
  labels,
  subagentLabels,
  timelineLabels,
  taskPlanLabels,
  onSubagentOpen,
  onTimelineRetry,
}: TurnDetailsSectionProps) => {
  const toolSteps = turn.toolSteps ?? [];
  const subagents = turn.subagents ?? [];
  const timelineEvents = turn.timelineEvents ?? [];
  const visibleTimelineEvents = showDetailSections
    ? timelineEvents
    : timelineEvents.filter((item) => item.kind === "error");

  const showThinking =
    showDetailSections &&
    turn.thinking !== undefined &&
    (turn.thinking.content.length > 0 || turn.thinking.isStreaming === true);
  const showPlan =
    showDetailSections &&
    turn.taskPlan !== undefined &&
    turn.taskPlan.steps.length > 0;

  return (
    <>
      {showThinking && turn.thinking !== undefined ? (
        <ThinkingTraceSection
          detailLevel={detailLevel}
          labels={labels}
          thinking={turn.thinking}
        />
      ) : null}

      {showPlan && turn.taskPlan !== undefined ? (
        <TaskPlanSection
          detailLevel={detailLevel}
          labels={taskPlanLabels}
          plan={turn.taskPlan}
        />
      ) : null}

      {showDetailSections && toolSteps.length > 0 ? (
        <ToolTraceSection
          appearance={appearance}
          codeThemeId={codeThemeId}
          detailLevel={detailLevel}
          labels={labels}
          steps={toolSteps}
        />
      ) : null}

      {showDetailSections && subagents.length > 0 ? (
        <div className="flex min-w-0 flex-col gap-2" data-slot="turn-subagents">
          {subagents.map((subagent) => (
            <SubagentCard
              item={subagent}
              key={subagent.id}
              labels={subagentLabels}
              onOpen={onSubagentOpen}
            />
          ))}
        </div>
      ) : null}

      {visibleTimelineEvents.length > 0 ? (
        <div
          className="flex min-w-0 flex-col gap-2"
          data-slot="turn-timeline-events"
        >
          {visibleTimelineEvents.map((event) => (
            <TimelineEvent
              item={event}
              key={event.id}
              labels={timelineLabels}
              onRetry={onTimelineRetry}
            />
          ))}
        </div>
      ) : null}
    </>
  );
};

/**
 * Pure-UI assistant turn orchestrating header metadata, 3-level detail density
 * (`compact` / `balanced` / `verbose`), collapsible thinking & tool call traces,
 * execution plan checklist, subagent cards, approval & clarification gates,
 * lifecycle/error timeline rows, streaming `Markdown`, and file artifact badges.
 */
const AssistantTurnComponent = ({
  turn,
  detailLevel = "balanced",
  appearance = "light",
  codeThemeId,
  agentIcon,
  hideHeader = false,
  submittingApprovalId,
  submittingApprovalDecision,
  submittingQuestionId,
  onApprovalDecision,
  onQuestionSubmit,
  onSubagentOpen,
  onTimelineRetry,
  onArtifactOpen,
  onFileOpen,
  onLinkOpen,
  labels: customLabels,
  approvalLabels,
  questionLabels,
  subagentLabels,
  timelineLabels,
  taskPlanLabels,
  markdownLabels,
  className,
}: AssistantTurnProps) => {
  const labels = useMemo<AssistantTurnLabels>(
    () => ({
      ...DEFAULT_ASSISTANT_TURN_LABELS,
      ...customLabels,
    }),
    [customLabels]
  );
  const [compactOverride, setCompactOverride] =
    useState<ScopedOpenOverride | null>(null);

  const isCompactMode = detailLevel === "compact";
  const isCompactExpanded =
    isCompactMode &&
    compactOverride !== null &&
    compactOverride.scope === "compact" &&
    compactOverride.open;
  const showDetailSections = !isCompactMode || isCompactExpanded;
  const CompactToggleIcon = isCompactExpanded
    ? IconChevronDown
    : IconChevronRight;

  const approvals = turn.approvals ?? [];
  const questions = turn.questions ?? [];
  const visibleApprovals = showDetailSections
    ? approvals
    : approvals.filter((item) => item.status === "pending");
  const visibleQuestions = showDetailSections
    ? questions
    : questions.filter((item) => item.status === "pending");
  const hiddenDetailCount = countHiddenDetails(turn);

  return (
    <Message
      align="start"
      className={cn("min-w-0", className)}
      data-detail-level={detailLevel}
      data-slot="assistant-turn"
      data-turn-id={turn.id}
    >
      <MessageContent className="min-w-0 gap-3">
        {hideHeader ? null : (
          <TurnHeader agentIcon={agentIcon} labels={labels} turn={turn} />
        )}

        {isCompactMode && hiddenDetailCount > 0 ? (
          <div className="flex min-w-0 items-center">
            <Button
              aria-expanded={isCompactExpanded}
              className="text-muted-foreground font-normal tabular-nums"
              data-slot="compact-steps-toggle"
              onClick={() => {
                setCompactOverride({
                  scope: "compact",
                  open: !isCompactExpanded,
                });
              }}
              size="xs"
              type="button"
              variant="ghost"
            >
              <CompactToggleIcon
                aria-hidden="true"
                className="size-3"
                stroke={2}
              />
              {formatCompactPillLabel(
                isCompactExpanded,
                hiddenDetailCount,
                labels
              )}
            </Button>
          </div>
        ) : null}

        <TurnDetailsSection
          appearance={appearance}
          codeThemeId={codeThemeId}
          detailLevel={detailLevel}
          labels={labels}
          onSubagentOpen={onSubagentOpen}
          onTimelineRetry={onTimelineRetry}
          showDetailSections={showDetailSections}
          subagentLabels={subagentLabels}
          taskPlanLabels={taskPlanLabels}
          timelineLabels={timelineLabels}
          turn={turn}
        />

        <TurnMarkdownSection
          appearance={appearance}
          codeThemeId={codeThemeId}
          content={turn.content}
          defaultStreamingLabel={labels.streaming}
          isStreaming={turn.isStreaming === true}
          markdownLabels={markdownLabels}
          onFileOpen={onFileOpen}
          onLinkOpen={onLinkOpen}
          streamingStatus={turn.streamingStatus}
        />

        <TurnArtifactsRow
          artifacts={turn.artifacts ?? []}
          onArtifactOpen={onArtifactOpen}
        />

        <TurnGatesSection
          appearance={appearance}
          approvalLabels={approvalLabels}
          approvals={visibleApprovals}
          codeThemeId={codeThemeId}
          onApprovalDecision={onApprovalDecision}
          onQuestionSubmit={onQuestionSubmit}
          questionLabels={questionLabels}
          questions={visibleQuestions}
          submittingApprovalDecision={submittingApprovalDecision}
          submittingApprovalId={submittingApprovalId}
          submittingQuestionId={submittingQuestionId}
        />
      </MessageContent>
    </Message>
  );
};

export const AssistantTurn = memo(AssistantTurnComponent);
AssistantTurn.displayName = "AssistantTurn";
