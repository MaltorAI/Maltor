/**
 * Pure-UI types for Maltor chat flow blocks.
 * Designed to map 1:1 from daemon/contract events in consuming apps without
 * introducing any workspace dependency on `@maltor/contract`.
 */

/** Three-level detail density controlling trace and tool verbosity in an assistant turn. */
export type ChatDetailLevel = "compact" | "balanced" | "verbose";

/** Lifecycle state of a single tool invocation step. */
export type ChatToolStepStatus = "pending" | "running" | "completed" | "error";

/** Pure-UI representation of a single tool call and its result. */
export interface ChatToolStep {
  readonly id: string;
  readonly toolName: string;
  /** Concise single-line summary shown in balanced/verbose trace headers. */
  readonly summary?: string | undefined;
  readonly status: ChatToolStepStatus;
  /** Formatted input payload (shell command, JSON arguments, or target path). */
  readonly input?: string | undefined;
  /** Optional Shiki language hint for `input` (defaults to plain-text fast path). */
  readonly inputLanguage?: string | undefined;
  /** Formatted output payload (stdout, excerpt, or error stack). */
  readonly output?: string | undefined;
  /** Optional Shiki language hint for `output` (errors and raw logs use plain-text fast path). */
  readonly outputLanguage?: string | undefined;
  /** Explicit error marker (also inferred when `status === "error"`). */
  readonly isError?: boolean | undefined;
  /** Step execution duration in milliseconds (rendered with `tabular-nums`). */
  readonly durationMs?: number | undefined;
}

/** Local file or artifact reference pill displayed alongside an assistant response. */
export interface ChatFileArtifact {
  readonly id: string;
  readonly name: string;
  readonly path: string;
  readonly line?: number | undefined;
  readonly endLine?: number | undefined;
  /** Short secondary metadata such as diff delta (`+42 -8`) or status label. */
  readonly meta?: string | undefined;
}

/** Severity level for a host approval gate. */
export type ChatApprovalRisk = "low" | "medium" | "high";

/** User decision resolving a pending approval gate. */
export type ChatApprovalDecision =
  | "approved_once"
  | "approved_session"
  | "denied";

/** Current approval gate lifecycle status. */
export type ChatApprovalStatus = "pending" | ChatApprovalDecision;

/** Pure-UI model for an interactive or resolved approval gate card. */
export interface ChatApprovalItem {
  readonly id: string;
  readonly toolName: string;
  readonly summary: string;
  readonly risk: ChatApprovalRisk;
  /** Command or structured payload preview rendered in `CodeBlock`. */
  readonly payload?: string | undefined;
  /** Optional Shiki language hint for `payload` (e.g. `"bash"`, `"json"`). */
  readonly payloadLanguage?: string | undefined;
  readonly status: ChatApprovalStatus;
  /** Optional rationale recorded when the approval was resolved. */
  readonly decisionReason?: string | undefined;
}

/** Selectable option inside a structured clarification question card. */
export interface ChatQuestionOption {
  readonly id: string;
  readonly label: string;
  readonly description?: string | undefined;
  readonly recommended?: boolean | undefined;
}

/** Submitted answer payload for a clarification question card. */
export interface ChatQuestionAnswer {
  readonly selectedOptionIds: readonly string[];
  readonly customText?: string | undefined;
}

/** Pure-UI model for an interactive or answered agent clarification card. */
export interface ChatQuestionItem {
  readonly id: string;
  readonly prompt: string;
  readonly description?: string | undefined;
  readonly selectionMode: "single" | "multiple";
  readonly options: readonly ChatQuestionOption[];
  /** Show an optional free-text reply input (defaults to `true`). */
  readonly allowCustomText?: boolean | undefined;
  readonly customPlaceholder?: string | undefined;
  readonly status: "pending" | "answered";
  readonly answer?: ChatQuestionAnswer | undefined;
}

/** Execution status of a delegated subagent. */
export type ChatSubagentStatus = "running" | "completed" | "blocked" | "failed";

/** Pure-UI model for a delegated subagent status card. */
export interface ChatSubagentItem {
  readonly id: string;
  readonly role: string;
  readonly modelLabel?: string | undefined;
  readonly driverLabel?: string | undefined;
  readonly status: ChatSubagentStatus;
  readonly summary: string;
  readonly durationMs?: number | undefined;
}

/** Lifecycle or error classification for an inline timeline event row. */
export type ChatTimelineEventKind =
  | "compacted"
  | "model_changed"
  | "interrupted"
  | "retrying"
  | "error"
  | "info";

/** Pure-UI model for a compact lifecycle or error timeline row. */
export interface ChatTimelineItem {
  readonly id: string;
  readonly kind: ChatTimelineEventKind;
  readonly message: string;
  readonly detail?: string | undefined;
  readonly timestamp?: string | undefined;
  /** Overrides default retry visibility (defaults to `true` for `kind === "error"`). */
  readonly retryable?: boolean | undefined;
}

/** Status of an individual step inside an execution task plan. */
export type ChatTaskStepStatus =
  | "pending"
  | "in_progress"
  | "done"
  | "failed"
  | "skipped";

/** Single step row in an execution plan checklist. */
export interface ChatTaskStep {
  readonly id: string;
  readonly title: string;
  readonly status: ChatTaskStepStatus;
  readonly note?: string | undefined;
}

/** Pure-UI model for a collapsible execution plan checklist. */
export interface ChatTaskPlanData {
  readonly id?: string | undefined;
  readonly title?: string | undefined;
  readonly steps: readonly ChatTaskStep[];
}

/** Model reasoning trace attached to an assistant turn. */
export interface ChatThinkingBlock {
  readonly content: string;
  readonly durationMs?: number | undefined;
  readonly isStreaming?: boolean | undefined;
}

/** Complete pure-UI payload rendered by `AssistantTurn`. */
export interface AssistantTurnData {
  readonly id: string;
  readonly agentName?: string | undefined;
  readonly modelLabel?: string | undefined;
  readonly timestamp?: string | undefined;
  readonly durationMs?: number | undefined;
  readonly isStreaming?: boolean | undefined;
  /** Optional status caption displayed with calm shimmer while streaming. */
  readonly streamingStatus?: string | undefined;
  readonly thinking?: ChatThinkingBlock | undefined;
  readonly taskPlan?: ChatTaskPlanData | undefined;
  readonly toolSteps?: readonly ChatToolStep[] | undefined;
  readonly subagents?: readonly ChatSubagentItem[] | undefined;
  readonly approvals?: readonly ChatApprovalItem[] | undefined;
  readonly questions?: readonly ChatQuestionItem[] | undefined;
  readonly timelineEvents?: readonly ChatTimelineItem[] | undefined;
  readonly content?: string | undefined;
  readonly artifacts?: readonly ChatFileArtifact[] | undefined;
}
