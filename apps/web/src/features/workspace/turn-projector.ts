import type {
  ApprovalRequest,
  Thread,
  ThreadEvent,
  Turn,
} from "@maltor/contract";
import type { ChatApprovalItem } from "@maltor/ui/blocks/chat/approval-card";
import type {
  AssistantTurnData,
  ChatFileArtifact,
  ChatToolStep,
  ChatToolStepStatus,
} from "@maltor/ui/blocks/chat/assistant-turn";
import type {
  ChatQuestionAnswer,
  ChatQuestionItem,
} from "@maltor/ui/blocks/chat/question-card";
import type { ChatSubagentItem } from "@maltor/ui/blocks/chat/subagent-card";
import type {
  ChatTaskPlanData,
  ChatTaskStep,
} from "@maltor/ui/blocks/chat/task-plan";
import type { ChatTimelineItem } from "@maltor/ui/blocks/chat/timeline-event";

import type { ProjectedConversationItem, ProjectedDiffFile } from "./types";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const formatShortClock = (iso: string): string => {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  return date.toTimeString().slice(0, 8);
};

const formatPayloadPreview = (
  payload: unknown
): { text?: string; language?: string } => {
  if (payload === undefined || payload === null) {
    return {};
  }
  if (typeof payload === "string") {
    return payload.length > 0 ? { text: payload } : {};
  }
  if (isRecord(payload)) {
    const { command } = payload;
    if (typeof command === "string" && command.trim().length > 0) {
      return { text: command, language: "bash" };
    }
  }
  try {
    return { text: JSON.stringify(payload, null, 2), language: "json" };
  } catch {
    return { text: "[unserializable payload]" };
  }
};

const mapToolStatus = (
  rawStatus: string,
  isError: boolean | undefined
): ChatToolStepStatus => {
  if (isError === true) {
    return "error";
  }
  const normalized = rawStatus.toLowerCase();
  if (normalized === "error" || normalized === "failed") {
    return "error";
  }
  if (normalized === "completed" || normalized === "done") {
    return "completed";
  }
  if (normalized === "pending") {
    return "pending";
  }
  return "running";
};

const extractTaskPlan = (input: unknown): ChatTaskPlanData | null => {
  if (!isRecord(input) || !Array.isArray(input.steps)) {
    return null;
  }
  const steps: ChatTaskStep[] = [];
  for (const rawStep of input.steps) {
    if (!isRecord(rawStep) || typeof rawStep.title !== "string") {
      continue;
    }
    const rawStatus = rawStep.status;
    let status: ChatTaskStep["status"] = "pending";
    if (
      rawStatus === "pending" ||
      rawStatus === "in_progress" ||
      rawStatus === "done" ||
      rawStatus === "failed" ||
      rawStatus === "skipped"
    ) {
      status = rawStatus;
    }
    steps.push({
      id: typeof rawStep.id === "string" ? rawStep.id : `step-${steps.length}`,
      title: rawStep.title,
      status,
      ...(typeof rawStep.note === "string" ? { note: rawStep.note } : {}),
    });
  }
  if (steps.length === 0) {
    return null;
  }
  return {
    ...(typeof input.id === "string" ? { id: input.id } : {}),
    ...(typeof input.title === "string" ? { title: input.title } : {}),
    steps,
  };
};

const extractSubagent = (
  toolCallId: string,
  input: unknown
): ChatSubagentItem | null => {
  if (!isRecord(input) || typeof input.role !== "string") {
    return null;
  }
  const rawStatus = input.status;
  let status: ChatSubagentItem["status"] = "running";
  if (
    rawStatus === "running" ||
    rawStatus === "completed" ||
    rawStatus === "blocked" ||
    rawStatus === "failed"
  ) {
    status = rawStatus;
  }
  return {
    id: typeof input.id === "string" ? input.id : toolCallId,
    role: input.role,
    status,
    summary: typeof input.summary === "string" ? input.summary : "",
    ...(typeof input.modelLabel === "string"
      ? { modelLabel: input.modelLabel }
      : {}),
    ...(typeof input.driverLabel === "string"
      ? { driverLabel: input.driverLabel }
      : {}),
    ...(typeof input.durationMs === "number"
      ? { durationMs: input.durationMs }
      : {}),
  };
};

const extractQuestion = (
  toolCallId: string,
  input: unknown,
  answeredQuestionsById: Readonly<Record<string, ChatQuestionAnswer>>
): ChatQuestionItem | null => {
  if (!isRecord(input) || typeof input.prompt !== "string") {
    return null;
  }
  const id = typeof input.id === "string" ? input.id : toolCallId;
  const options = Array.isArray(input.options)
    ? input.options.flatMap((rawOption, idx) => {
        if (!isRecord(rawOption) || typeof rawOption.label !== "string") {
          return [];
        }
        return [
          {
            id: typeof rawOption.id === "string" ? rawOption.id : `opt-${idx}`,
            label: rawOption.label,
            ...(typeof rawOption.description === "string"
              ? { description: rawOption.description }
              : {}),
            ...(typeof rawOption.recommended === "boolean"
              ? { recommended: rawOption.recommended }
              : {}),
          },
        ];
      })
    : [];
  const recordedAnswer = answeredQuestionsById[id];
  return {
    id,
    prompt: input.prompt,
    ...(typeof input.description === "string"
      ? { description: input.description }
      : {}),
    selectionMode: input.selectionMode === "multiple" ? "multiple" : "single",
    options,
    status: recordedAnswer === undefined ? "pending" : "answered",
    ...(recordedAnswer === undefined ? {} : { answer: recordedAnswer }),
  };
};

const extractEditDiff = (
  toolCallId: string,
  input: unknown
): ProjectedDiffFile | null => {
  if (!isRecord(input)) {
    return null;
  }
  const { path: filePath, oldContents, newContents } = input;
  if (
    typeof filePath === "string" &&
    typeof oldContents === "string" &&
    typeof newContents === "string"
  ) {
    return {
      id: toolCallId,
      name: filePath,
      oldContents,
      newContents,
    };
  }
  return null;
};

/** Converts a persisted contract `ApprovalRequest` into a pure-UI `ChatApprovalItem`. */
export const toChatApprovalItem = (
  approval: ApprovalRequest
): ChatApprovalItem => {
  const preview = formatPayloadPreview(approval.payload);
  return {
    id: approval.id,
    toolName: approval.toolName,
    summary: approval.summary,
    risk: approval.risk,
    status: approval.status,
    ...(preview.text === undefined ? {} : { payload: preview.text }),
    ...(preview.language === undefined
      ? {}
      : { payloadLanguage: preview.language }),
    ...(typeof approval.decisionReason === "string"
      ? { decisionReason: approval.decisionReason }
      : {}),
  };
};

export interface ProjectThreadConversationInput {
  readonly thread: Thread;
  readonly turns: readonly Turn[];
  readonly events: readonly ThreadEvent[];
  readonly approvalsById: Readonly<Record<string, ApprovalRequest>>;
  readonly answeredQuestionsById: Readonly<Record<string, ChatQuestionAnswer>>;
}

export interface ProjectThreadConversationResult {
  readonly items: readonly ProjectedConversationItem[];
  readonly diffs: readonly ProjectedDiffFile[];
  readonly pendingApprovals: readonly ApprovalRequest[];
  readonly allApprovals: readonly ApprovalRequest[];
}

interface AssistantEventAccumulator {
  thinkingParts: string[];
  textParts: string[];
  completedContent: string | null;
  toolStepsById: Map<string, ChatToolStep>;
  toolOrder: string[];
  subagentsById: Map<string, ChatSubagentItem>;
  questionsById: Map<string, ChatQuestionItem>;
  approvalsById: Map<string, ApprovalRequest>;
  artifactsById: Map<string, ChatFileArtifact>;
  timelineEvents: ChatTimelineItem[];
  taskPlan: ChatTaskPlanData | null;
}

const createAccumulator = (): AssistantEventAccumulator => ({
  thinkingParts: [],
  textParts: [],
  completedContent: null,
  toolStepsById: new Map(),
  toolOrder: [],
  subagentsById: new Map(),
  questionsById: new Map(),
  approvalsById: new Map(),
  artifactsById: new Map(),
  timelineEvents: [],
  taskPlan: null,
});

const tryApplySpecialToolCall = (
  acc: AssistantEventAccumulator,
  toolCallId: string,
  lowerToolName: string,
  input: unknown,
  answeredQuestionsById: Readonly<Record<string, ChatQuestionAnswer>>
): boolean => {
  if (lowerToolName === "task_plan" || lowerToolName === "update_plan") {
    const plan = extractTaskPlan(input);
    if (plan !== null) {
      acc.taskPlan = plan;
      return true;
    }
  }
  if (lowerToolName === "subagent" || lowerToolName === "invoke_subagent") {
    const subagent = extractSubagent(toolCallId, input);
    if (subagent !== null) {
      acc.subagentsById.set(subagent.id, subagent);
      return true;
    }
  }
  if (lowerToolName === "ask_question" || lowerToolName === "question") {
    const question = extractQuestion(toolCallId, input, answeredQuestionsById);
    if (question !== null) {
      acc.questionsById.set(question.id, question);
      return true;
    }
  }
  return false;
};

const applyToolCallEvent = (
  acc: AssistantEventAccumulator,
  payload: Extract<ThreadEvent, { type: "tool.call" }>["payload"],
  diffs: ProjectedDiffFile[],
  answeredQuestionsById: Readonly<Record<string, ChatQuestionAnswer>>
): void => {
  const { toolCallId, toolName, status, input } = payload;
  if (
    tryApplySpecialToolCall(
      acc,
      toolCallId,
      toolName.toLowerCase(),
      input,
      answeredQuestionsById
    )
  ) {
    return;
  }

  const diffFile = extractEditDiff(toolCallId, input);
  if (diffFile !== null) {
    diffs.push(diffFile);
    const basename = diffFile.name.split("/").at(-1) ?? diffFile.name;
    acc.artifactsById.set(diffFile.id, {
      id: diffFile.id,
      name: basename,
      path: diffFile.name,
    });
  }

  const preview = formatPayloadPreview(input);
  const summary =
    isRecord(input) && typeof input.path === "string" ? input.path : undefined;
  if (!acc.toolStepsById.has(toolCallId)) {
    acc.toolOrder.push(toolCallId);
  }
  acc.toolStepsById.set(toolCallId, {
    id: toolCallId,
    toolName,
    ...(summary === undefined ? {} : { summary }),
    status: mapToolStatus(status, undefined),
    ...(preview.text === undefined ? {} : { input: preview.text }),
    ...(preview.language === undefined
      ? {}
      : { inputLanguage: preview.language }),
  });
};

const applyToolResultEvent = (
  acc: AssistantEventAccumulator,
  payload: Extract<ThreadEvent, { type: "tool.result" }>["payload"]
): void => {
  const { toolCallId, toolName, status, output, isError } = payload;
  const existing = acc.toolStepsById.get(toolCallId);
  const preview = formatPayloadPreview(output);
  if (!acc.toolStepsById.has(toolCallId)) {
    acc.toolOrder.push(toolCallId);
  }
  acc.toolStepsById.set(toolCallId, {
    ...(existing ?? {
      id: toolCallId,
      toolName: toolName ?? "tool",
    }),
    status: mapToolStatus(status, isError),
    ...(isError === undefined ? {} : { isError }),
    ...(preview.text === undefined ? {} : { output: preview.text }),
    ...(preview.language === undefined
      ? {}
      : { outputLanguage: preview.language }),
  });
};

const applyEventToAccumulator = (
  acc: AssistantEventAccumulator,
  event: ThreadEvent,
  diffs: ProjectedDiffFile[],
  answeredQuestionsById: Readonly<Record<string, ChatQuestionAnswer>>
): void => {
  switch (event.type) {
    case "thinking.delta": {
      acc.thinkingParts.push(event.payload.delta);
      break;
    }
    case "text.delta": {
      acc.textParts.push(event.payload.delta);
      break;
    }
    case "turn.completed": {
      if (event.payload.content.length > 0) {
        acc.completedContent = event.payload.content;
      }
      if (event.payload.stopReason === "cancelled") {
        acc.timelineEvents.push({
          id: event.id,
          kind: "interrupted",
          message: "Turn interrupted",
          timestamp: formatShortClock(event.occurredAt),
        });
      }
      break;
    }
    case "turn.failed": {
      acc.timelineEvents.push({
        id: event.id,
        kind: "error",
        message: event.payload.message,
        ...(event.payload.code === undefined
          ? {}
          : { detail: `Code: ${event.payload.code}` }),
        timestamp: formatShortClock(event.occurredAt),
        retryable: true,
      });
      break;
    }
    case "approval.requested":
    case "approval.resolved": {
      acc.approvalsById.set(event.payload.approval.id, event.payload.approval);
      break;
    }
    case "tool.call": {
      applyToolCallEvent(acc, event.payload, diffs, answeredQuestionsById);
      break;
    }
    case "tool.result": {
      applyToolResultEvent(acc, event.payload);
      break;
    }
    case "turn.started": {
      break;
    }
    default: {
      break;
    }
  }
};

const buildAssistantTurnData = (
  thread: Thread,
  turn: Turn,
  acc: AssistantEventAccumulator
): AssistantTurnData => {
  const isStreaming =
    (turn.status === "pending" || turn.status === "streaming") &&
    acc.completedContent === null &&
    acc.timelineEvents.every((item) => item.kind !== "error");

  const streamedText = acc.textParts.join("");
  const resolvedContent =
    acc.completedContent ??
    (streamedText.length > 0 ? streamedText : turn.content);

  const thinkingText = acc.thinkingParts.join("");
  const toolSteps: ChatToolStep[] = [];
  for (const toolId of acc.toolOrder) {
    const step = acc.toolStepsById.get(toolId);
    if (step !== undefined) {
      toolSteps.push(step);
    }
  }

  const approvalItems = [...acc.approvalsById.values()].map((item) =>
    toChatApprovalItem(item)
  );
  const subagents = [...acc.subagentsById.values()];
  const questions = [...acc.questionsById.values()];
  const artifacts = [...acc.artifactsById.values()];

  return {
    id: turn.id,
    agentName: thread.agentDriver,
    ...(thread.model === null ? {} : { modelLabel: thread.model }),
    timestamp: formatShortClock(turn.createdAt),
    isStreaming,
    ...(thinkingText.length > 0
      ? {
          thinking: {
            content: thinkingText,
            isStreaming: isStreaming && resolvedContent.length === 0,
          },
        }
      : {}),
    ...(acc.taskPlan === null ? {} : { taskPlan: acc.taskPlan }),
    ...(toolSteps.length > 0 ? { toolSteps } : {}),
    ...(subagents.length > 0 ? { subagents } : {}),
    ...(approvalItems.length > 0 ? { approvals: approvalItems } : {}),
    ...(questions.length > 0 ? { questions } : {}),
    ...(acc.timelineEvents.length > 0
      ? { timelineEvents: acc.timelineEvents }
      : {}),
    ...(resolvedContent.length > 0 ? { content: resolvedContent } : {}),
    ...(artifacts.length > 0 ? { artifacts } : {}),
  };
};

/**
 * Pure projection from persisted `Turn[]`, sequenced `ThreadEvent[]`, and live
 * `ApprovalRequest` map into `@maltor/ui` chat blocks and diff inspector snapshots.
 */
export const projectThreadConversation = ({
  thread,
  turns,
  events,
  approvalsById,
  answeredQuestionsById,
}: ProjectThreadConversationInput): ProjectThreadConversationResult => {
  const eventsByTurnId = new Map<string, ThreadEvent[]>();
  for (const event of events) {
    const bucket = eventsByTurnId.get(event.turnId);
    if (bucket === undefined) {
      eventsByTurnId.set(event.turnId, [event]);
    } else {
      bucket.push(event);
    }
  }

  const threadApprovalsByTurnId = new Map<string, ApprovalRequest[]>();
  const allThreadApprovalsMap = new Map<string, ApprovalRequest>();
  for (const approval of Object.values(approvalsById)) {
    if (approval.threadId !== thread.id) {
      continue;
    }
    allThreadApprovalsMap.set(approval.id, approval);
    const bucket = threadApprovalsByTurnId.get(approval.turnId);
    if (bucket === undefined) {
      threadApprovalsByTurnId.set(approval.turnId, [approval]);
    } else {
      bucket.push(approval);
    }
  }

  const items: ProjectedConversationItem[] = [];
  const diffs: ProjectedDiffFile[] = [];

  for (const turn of turns) {
    if (turn.role === "user") {
      items.push({
        kind: "user",
        id: turn.id,
        content: turn.content,
        createdAt: turn.createdAt,
      });
      continue;
    }

    const acc = createAccumulator();
    for (const event of eventsByTurnId.get(turn.id) ?? []) {
      applyEventToAccumulator(acc, event, diffs, answeredQuestionsById);
    }
    for (const liveApproval of threadApprovalsByTurnId.get(turn.id) ?? []) {
      acc.approvalsById.set(liveApproval.id, liveApproval);
    }
    for (const eventApproval of acc.approvalsById.values()) {
      const latest = approvalsById[eventApproval.id] ?? eventApproval;
      acc.approvalsById.set(latest.id, latest);
      allThreadApprovalsMap.set(latest.id, latest);
    }

    items.push({
      kind: "assistant",
      id: turn.id,
      turn: buildAssistantTurnData(thread, turn, acc),
    });
  }

  const allApprovals = [...allThreadApprovalsMap.values()];
  const pendingApprovals = allApprovals.filter(
    (item) => item.status === "pending"
  );

  return {
    items,
    diffs,
    pendingApprovals,
    allApprovals,
  };
};
