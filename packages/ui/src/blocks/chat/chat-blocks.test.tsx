// @vitest-environment happy-dom

import { MotionProvider } from "@maltor/ui/motion/provider";
import { act, useState } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ChatApprovalDecision, ChatApprovalItem } from "./approval-card";
import { ApprovalCard } from "./approval-card";
import type {
  AssistantTurnData,
  ChatDetailLevel,
  ChatFileArtifact,
} from "./assistant-turn";
import { AssistantTurn, ChatDetailLevelControl } from "./assistant-turn";
import { formatChatDurationMs } from "./format";
import type { ChatQuestionAnswer, ChatQuestionItem } from "./question-card";
import { QuestionCard } from "./question-card";
import type { ChatSubagentItem } from "./subagent-card";
import { SubagentCard } from "./subagent-card";
import type { ChatTaskPlanData } from "./task-plan";
import { TaskPlan } from "./task-plan";
import type { ChatTimelineItem } from "./timeline-event";
import { TimelineEvent } from "./timeline-event";

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);

const requireEl = (root: ParentNode, selector: string): HTMLElement => {
  const el = root.querySelector(selector);
  if (!(el instanceof HTMLElement)) {
    throw new TypeError(`Expected HTMLElement matching "${selector}"`);
  }
  return el;
};

const requireInput = (root: ParentNode, selector: string): HTMLInputElement => {
  const el = root.querySelector(selector);
  if (!(el instanceof HTMLInputElement)) {
    throw new TypeError(`Expected HTMLInputElement matching "${selector}"`);
  }
  return el;
};

const setNativeInputValue = (input: HTMLInputElement, value: string): void => {
  const descriptor = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "value"
  );
  descriptor?.set?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
};

const SAMPLE_TURN: AssistantTurnData = {
  id: "turn_01",
  agentName: "Maltor Orchestrator",
  modelLabel: "Claude Sonnet 4.6",
  timestamp: "19:24:08",
  durationMs: 4200,
  thinking: {
    content: "Inspecting reconnect cursor logic before patching the WS frame.",
    durationMs: 2400,
  },
  taskPlan: {
    id: "plan_01",
    title: "Verify reconnect cursor",
    steps: [
      { id: "s1", title: "Inspect WS handler", status: "done" },
      { id: "s2", title: "Run daemon unit tests", status: "in_progress" },
      { id: "s3", title: "Verify mobile viewport", status: "pending" },
    ],
  },
  toolSteps: [
    {
      id: "tool_1",
      toolName: "Read",
      summary: "apps/daemon/src/transport/ws.ts",
      status: "completed",
      durationMs: 140,
      input: '{"path":"apps/daemon/src/transport/ws.ts"}',
      inputLanguage: "json",
      output: "export const resumeCursor = (seq: number) => seq + 1;",
      outputLanguage: "ts",
    },
    {
      id: "tool_2",
      toolName: "Bash",
      summary: "pnpm --filter @maltor/daemon test",
      status: "error",
      isError: true,
      durationMs: 1250,
      input: "pnpm --filter @maltor/daemon test",
      inputLanguage: "bash",
      output: "FAIL test/ws.test.ts: expected seq 42, received 41",
    },
    {
      id: "tool_3",
      toolName: "Edit",
      summary: "apps/daemon/src/transport/ws.ts",
      status: "completed",
      durationMs: 210,
      input: "Replace off-by-one cursor offset",
      output: "Updated 1 hunk cleanly.",
    },
  ],
  subagents: [
    {
      id: "sub_01",
      role: "Contract Verifier",
      modelLabel: "Gemini Flash",
      driverLabel: "acp-v1",
      status: "completed",
      summary: "Confirmed zero breaking schema changes.",
      durationMs: 1800,
    },
  ],
  timelineEvents: [
    {
      id: "evt_compact",
      kind: "compacted",
      message: "Compacted 18 earlier messages",
      timestamp: "19:23:40",
    },
    {
      id: "evt_error",
      kind: "error",
      message: "Daemon host heartbeat timed out",
      detail: "127.0.0.1:14310 failed to respond within 5s",
      timestamp: "19:24:01",
    },
  ],
  content:
    "Patched the off-by-one reconnect cursor and re-ran the daemon suite.",
  artifacts: [
    {
      id: "art_1",
      name: "ws.ts",
      path: "/repo/apps/daemon/src/transport/ws.ts",
      line: 142,
      endLine: 168,
      meta: "+12 -4",
    },
  ],
  approvals: [
    {
      id: "apr_pending",
      toolName: "Bash",
      summary: "Apply SQLite schema migration on local daemon",
      risk: "high",
      payload: "pnpm --filter @maltor/daemon db:migrate",
      payloadLanguage: "bash",
      status: "pending",
    },
    {
      id: "apr_resolved",
      toolName: "Bash",
      summary: "Read local git status",
      risk: "low",
      payload: "git status -sb",
      status: "approved_once",
    },
  ],
  questions: [
    {
      id: "q_pending",
      prompt: "Should we also prune stale worktree branches?",
      selectionMode: "single",
      options: [
        { id: "yes", label: "Yes, prune merged branches", recommended: true },
        { id: "no", label: "No, keep all branches" },
      ],
      status: "pending",
    },
    {
      id: "q_answered",
      prompt: "Target test environment?",
      selectionMode: "single",
      options: [{ id: "local", label: "Local daemon" }],
      status: "answered",
      answer: { selectedOptionIds: ["local"] },
    },
  ],
};

describe("chat flow blocks", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    vi.restoreAllMocks();
  });

  it("formats durations consistently for ms, seconds, and minutes", () => {
    expect({
      zero: formatChatDurationMs(0),
      ms: formatChatDurationMs(420),
      wholeSec: formatChatDurationMs(2000),
      fracSec: formatChatDurationMs(2400),
      minutes: formatChatDurationMs(74_000),
      exactMinutes: formatChatDurationMs(120_000),
    }).toStrictEqual({
      zero: "0ms",
      ms: "420ms",
      wholeSec: "2s",
      fracSec: "2.4s",
      minutes: "1m 14s",
      exactMinutes: "2m",
    });
  });

  it("enforces compact, balanced, and verbose detail density modes on AssistantTurn", async () => {
    const onArtifactOpen = vi.fn<(artifact: ChatFileArtifact) => void>();

    const Harness = () => {
      const [detailLevel, setDetailLevel] =
        useState<ChatDetailLevel>("compact");
      return (
        <MotionProvider>
          <ChatDetailLevelControl
            layoutId="test-detail-control"
            onValueChange={setDetailLevel}
            testId="density"
            value={detailLevel}
          />
          <AssistantTurn
            detailLevel={detailLevel}
            onArtifactOpen={onArtifactOpen}
            turn={SAMPLE_TURN}
          />
        </MotionProvider>
      );
    };

    await act(async () => {
      root.render(<Harness />);
      await Promise.resolve();
    });

    // 1. Compact mode hides routine traces/plan/subagents/resolved items while keeping final response, artifacts, pending gates, and error events.
    const compactSnapshot = {
      hasMarkdown: container.textContent.includes(
        "Patched the off-by-one reconnect cursor"
      ),
      hasArtifactBadge:
        container.querySelector('[data-slot="turn-artifact-badge"]') !== null,
      hasPendingApproval:
        container.querySelector('[data-approval-id="apr_pending"]') !== null,
      hasResolvedApproval:
        container.querySelector('[data-approval-id="apr_resolved"]') !== null,
      hasPendingQuestion:
        container.querySelector('[data-question-id="q_pending"]') !== null,
      hasAnsweredQuestion:
        container.querySelector('[data-question-id="q_answered"]') !== null,
      hasErrorEvent:
        container.querySelector('[data-event-id="evt_error"]') !== null,
      hasRoutineEvent:
        container.querySelector('[data-event-id="evt_compact"]') !== null,
      hasThinkingTrace:
        container.querySelector('[data-slot="thinking-trace"]') !== null,
      hasToolTrace:
        container.querySelector('[data-slot="tool-trace"]') !== null,
      hasTaskPlan: container.querySelector('[data-slot="task-plan"]') !== null,
      hasSubagentCard:
        container.querySelector('[data-slot="subagent-card"]') !== null,
      hasStepsPill:
        container.querySelector('[data-slot="compact-steps-toggle"]') !== null,
    };

    // Clicking artifact badge fires onArtifactOpen.
    act(() => {
      requireEl(container, '[data-slot="turn-artifact-badge"]').click();
    });

    // Clicking the compact steps pill temporarily reveals hidden traces, and clicking again hides them.
    act(() => {
      requireEl(container, '[data-slot="compact-steps-toggle"]').click();
    });
    const expandedInCompact =
      container.querySelector('[data-slot="thinking-trace"]') !== null &&
      container.querySelector('[data-slot="tool-trace"]') !== null;

    act(() => {
      requireEl(container, '[data-slot="compact-steps-toggle"]').click();
    });
    const recollapsedInCompact =
      container.querySelector('[data-slot="thinking-trace"]') === null;

    // 2. Switch to Balanced via ChatDetailLevelControl: summaries visible, payloads collapsed until clicked.
    act(() => {
      requireEl(container, '[data-testid="density-balanced"]').click();
    });

    const thinkingTrigger = requireEl(
      container,
      '[data-slot="thinking-trigger"]'
    );
    const toolTraceTrigger = requireEl(
      container,
      '[data-slot="tool-trace-trigger"]'
    );

    const balancedCollapsed = {
      thinkingText: thinkingTrigger.textContent,
      toolSummaryText: toolTraceTrigger.textContent,
      thinkingExpandedBeforeClick:
        thinkingTrigger.getAttribute("aria-expanded") === "true",
      toolsExpandedBeforeClick:
        toolTraceTrigger.getAttribute("aria-expanded") === "true",
      hasTaskPlan: container.querySelector('[data-slot="task-plan"]') !== null,
      hasSubagentCard:
        container.querySelector('[data-slot="subagent-card"]') !== null,
      hasResolvedApproval:
        container.querySelector('[data-approval-id="apr_resolved"]') !== null,
      hasRoutineEvent:
        container.querySelector('[data-event-id="evt_compact"]') !== null,
    };

    // Expand thinking and tool group in Balanced mode.
    act(() => {
      thinkingTrigger.click();
      toolTraceTrigger.click();
    });
    const balancedAfterClick = {
      thinkingExpanded:
        requireEl(container, '[data-slot="thinking-trigger"]').getAttribute(
          "aria-expanded"
        ) === "true",
      thinkingContentVisible: container.textContent.includes(
        "Inspecting reconnect cursor logic"
      ),
      toolStepCount: container.querySelectorAll('[data-slot="tool-step"]')
        .length,
    };

    // 3. Switch to Verbose via ChatDetailLevelControl: thinking & full tool CodeBlocks expand automatically.
    await act(async () => {
      requireEl(container, '[data-testid="density-verbose"]').click();
      await Promise.resolve();
    });

    const verboseState = {
      thinkingAutoExpanded:
        requireEl(container, '[data-slot="thinking-trigger"]').getAttribute(
          "aria-expanded"
        ) === "true",
      toolGroupAutoExpanded:
        requireEl(container, '[data-slot="tool-trace-trigger"]').getAttribute(
          "aria-expanded"
        ) === "true",
      hasToolStepMeta:
        container.querySelectorAll('[data-slot="tool-step-meta"]').length === 3,
      hasDestructiveCodeBlock:
        container.querySelector(
          '[data-slot="code-block"][data-variant="destructive"][data-size="sm"]'
        ) !== null,
      showsErrorOutput: container.textContent.includes(
        "FAIL test/ws.test.ts: expected seq 42, received 41"
      ),
    };

    expect({
      artifactCallCount: onArtifactOpen.mock.calls.length,
      balancedAfterClick,
      balancedCollapsed,
      compactSnapshot,
      expandedInCompact,
      recollapsedInCompact,
      verboseState,
    }).toStrictEqual({
      artifactCallCount: 1,
      balancedAfterClick: {
        thinkingContentVisible: true,
        thinkingExpanded: true,
        toolStepCount: 3,
      },
      balancedCollapsed: {
        hasResolvedApproval: true,
        hasRoutineEvent: true,
        hasSubagentCard: true,
        hasTaskPlan: true,
        thinkingExpandedBeforeClick: false,
        thinkingText: "Thought for 2.4s",
        toolSummaryText: "Ran 3 tools · Read, Bash, Edit1.6s",
        toolsExpandedBeforeClick: false,
      },
      compactSnapshot: {
        hasArtifactBadge: true,
        hasAnsweredQuestion: false,
        hasErrorEvent: true,
        hasMarkdown: true,
        hasPendingApproval: true,
        hasPendingQuestion: true,
        hasResolvedApproval: false,
        hasRoutineEvent: false,
        hasStepsPill: true,
        hasSubagentCard: false,
        hasTaskPlan: false,
        hasThinkingTrace: false,
        hasToolTrace: false,
      },
      expandedInCompact: true,
      recollapsedInCompact: true,
      verboseState: {
        hasDestructiveCodeBlock: true,
        hasToolStepMeta: true,
        showsErrorOutput: true,
        thinkingAutoExpanded: true,
        toolGroupAutoExpanded: true,
      },
    });
  });

  it("renders streaming shimmer status cleanly when AssistantTurn is streaming without content yet", () => {
    act(() => {
      root.render(
        <AssistantTurn
          detailLevel="compact"
          turn={{
            id: "turn_stream",
            agentName: "Maltor",
            isStreaming: true,
            streamingStatus: "Analyzing diff…",
          }}
        />
      );
    });

    const headerStatus = requireEl(
      container,
      '[data-slot="turn-streaming-status"]'
    );
    const bodyPlaceholder = requireEl(
      container,
      '[data-slot="turn-streaming-placeholder"]'
    );

    expect({
      headerHasShimmer: headerStatus.className.includes("text-shimmer"),
      headerText: headerStatus.textContent,
      placeholderHasShimmer: bodyPlaceholder.className.includes("text-shimmer"),
      placeholderText: bodyPlaceholder.textContent,
    }).toStrictEqual({
      headerHasShimmer: true,
      headerText: "Analyzing diff…",
      placeholderHasShimmer: true,
      placeholderText: "Analyzing diff…",
    });
  });

  it("fires ApprovalCard decision callbacks and renders read-only resolved badges", async () => {
    const decisions: {
      readonly decision: ChatApprovalDecision;
      readonly id: string;
    }[] = [];

    const pendingItem: ChatApprovalItem = {
      id: "apr_1",
      toolName: "Bash",
      summary: "Delete build artifacts and run clean build",
      risk: "high",
      payload: "rm -rf dist && pnpm build",
      status: "pending",
    };

    await act(async () => {
      root.render(
        <ApprovalCard
          item={pendingItem}
          onDecision={(decision, id) => {
            decisions.push({ decision, id });
          }}
        />
      );
      await Promise.resolve();
    });

    act(() => {
      requireEl(container, '[data-decision="approved_once"]').click();
      requireEl(container, '[data-decision="approved_session"]').click();
      requireEl(container, '[data-decision="denied"]').click();
    });

    // Submitting state disables buttons and marks card aria-busy.
    act(() => {
      root.render(
        <ApprovalCard
          isSubmitting
          item={pendingItem}
          onDecision={(decision, id) => {
            decisions.push({ decision, id });
          }}
          submittingDecision="approved_once"
        />
      );
    });
    const busyCard = requireEl(container, '[data-slot="approval-card"]');
    const onceBtnWhileBusy = requireEl(
      container,
      '[data-decision="approved_once"]'
    );
    const busyAttr = busyCard.getAttribute("aria-busy");
    const busyLabel = onceBtnWhileBusy.textContent;
    act(() => {
      onceBtnWhileBusy.click();
    });

    // Resolved states hide action buttons and display semantic resolution badges.
    const resolvedStates = (
      ["approved_once", "approved_session", "denied"] as const
    ).map((status) => {
      act(() => {
        root.render(
          <ApprovalCard
            item={{
              ...pendingItem,
              status,
              decisionReason:
                status === "denied"
                  ? "Avoid deleting dist right now"
                  : undefined,
            }}
          />
        );
      });
      return {
        status,
        badgeText: requireEl(container, '[data-slot="approval-resolution"]')
          .textContent,
        actionButtonCount: container.querySelectorAll("[data-decision]").length,
        hasReason: container.textContent.includes(
          "Avoid deleting dist right now"
        ),
      };
    });

    expect({
      busyAttr,
      busyLabel,
      decisions,
      resolvedStates,
    }).toStrictEqual({
      busyAttr: "true",
      busyLabel: "Submitting…",
      decisions: [
        { decision: "approved_once", id: "apr_1" },
        { decision: "approved_session", id: "apr_1" },
        { decision: "denied", id: "apr_1" },
      ],
      resolvedStates: [
        {
          actionButtonCount: 0,
          badgeText: "Approved once",
          hasReason: false,
          status: "approved_once",
        },
        {
          actionButtonCount: 0,
          badgeText: "Approved for session",
          hasReason: false,
          status: "approved_session",
        },
        {
          actionButtonCount: 0,
          badgeText: "Denied",
          hasReason: true,
          status: "denied",
        },
      ],
    });
  });

  it("handles QuestionCard single-select, multi-select, custom note submit, and answered summary", () => {
    const submissions: {
      readonly answer: ChatQuestionAnswer;
      readonly id: string;
    }[] = [];

    // 1. Single-select
    const singleQuestion: ChatQuestionItem = {
      id: "q_single",
      prompt: "Choose database migration strategy",
      selectionMode: "single",
      options: [
        { id: "push", label: "Schema push" },
        { id: "migrate", label: "Versioned SQL migration", recommended: true },
      ],
      status: "pending",
    };

    act(() => {
      root.render(
        <QuestionCard
          item={singleQuestion}
          onSubmit={(answer, id) => {
            submissions.push({ answer, id });
          }}
        />
      );
    });

    const inputEl = requireInput(
      container,
      '[data-slot="question-custom-input"]'
    );
    const inputHasMobileFloor = inputEl.className.includes("text-[1rem]");

    act(() => {
      requireEl(container, '[data-option-id="push"]').click();
      requireEl(container, '[data-option-id="migrate"]').click();
    });
    act(() => {
      requireEl(container, '[data-slot="question-submit"]').click();
    });

    // 2. Multi-select + custom note
    const multiQuestion: ChatQuestionItem = {
      id: "q_multi",
      prompt: "Which viewports should we verify?",
      selectionMode: "multiple",
      options: [
        { id: "desktop", label: "Desktop 1280" },
        { id: "tablet", label: "Tablet 768" },
        { id: "mobile", label: "Mobile 390" },
      ],
      status: "pending",
    };

    act(() => {
      root.render(
        <QuestionCard
          item={multiQuestion}
          onSubmit={(answer, id) => {
            submissions.push({ answer, id });
          }}
        />
      );
    });

    act(() => {
      requireEl(container, '[data-option-id="desktop"]').click();
      requireEl(container, '[data-option-id="mobile"]').click();
      const customInput = requireInput(
        container,
        '[data-slot="question-custom-input"]'
      );
      setNativeInputValue(customInput, "Also check dark mode");
    });
    act(() => {
      requireEl(container, '[data-slot="question-submit"]').click();
    });

    // 3. Answered read-only state
    act(() => {
      root.render(
        <QuestionCard
          item={{
            ...multiQuestion,
            status: "answered",
            answer: {
              selectedOptionIds: ["desktop", "mobile"],
              customText: "Also check dark mode",
            },
          }}
        />
      );
    });

    const summary = requireEl(
      container,
      '[data-slot="question-resolved-summary"]'
    );

    expect({
      answeredBadge: requireEl(
        container,
        '[data-slot="question-answered-badge"]'
      ).textContent,
      hasSubmitInAnswered:
        container.querySelector('[data-slot="question-submit"]') !== null,
      inputHasMobileFloor,
      submissions,
      summaryText: summary.textContent,
    }).toStrictEqual({
      answeredBadge: "Answered",
      hasSubmitInAnswered: false,
      inputHasMobileFloor: true,
      submissions: [
        {
          answer: { selectedOptionIds: ["migrate"] },
          id: "q_single",
        },
        {
          answer: {
            customText: "Also check dark mode",
            selectedOptionIds: ["desktop", "mobile"],
          },
          id: "q_multi",
        },
      ],
      summaryText: "Desktop 1280Mobile 390Also check dark mode",
    });
  });

  it("renders SubagentCard statuses with running shimmer and triggers onOpen", () => {
    const opened: string[] = [];
    const runningItem: ChatSubagentItem = {
      id: "sub_run",
      role: "UI Verification Auditor",
      modelLabel: "Gemini Pro",
      driverLabel: "acp-v1",
      status: "running",
      summary: "Auditing mobile 390px overflow constraints.",
      durationMs: 3600,
    };

    act(() => {
      root.render(
        <SubagentCard
          item={runningItem}
          onOpen={(id) => {
            opened.push(id);
          }}
        />
      );
    });

    const statusBadge = requireEl(container, '[data-slot="subagent-status"]');
    const runningShimmer = statusBadge.querySelector(".text-shimmer") !== null;
    const durationText = requireEl(
      container,
      '[data-slot="subagent-duration"]'
    ).textContent;

    act(() => {
      requireEl(container, '[data-slot="subagent-open"]').click();
    });

    act(() => {
      root.render(
        <SubagentCard item={{ ...runningItem, status: "blocked" }} />
      );
    });
    const blockedStatus = requireEl(
      container,
      '[data-slot="subagent-status"]'
    ).textContent;

    expect({
      blockedStatus,
      durationText,
      opened,
      runningShimmer,
    }).toStrictEqual({
      blockedStatus: "Blocked",
      durationText: "3.6s",
      opened: ["sub_run"],
      runningShimmer: true,
    });
  });

  it("renders TimelineEvent lifecycle and error rows with retry callback", () => {
    const retried: string[] = [];
    const errorItem: ChatTimelineItem = {
      id: "evt_err_1",
      kind: "error",
      message: "Stream interrupted before turn completion",
      detail: "WS close code 1006",
      timestamp: "19:25:12",
    };

    act(() => {
      root.render(
        <TimelineEvent
          item={errorItem}
          onRetry={(id) => {
            retried.push(id);
          }}
        />
      );
    });

    const alertRow = requireEl(container, '[data-slot="timeline-event"]');
    const timestamp = requireEl(
      container,
      '[data-slot="timeline-timestamp"]'
    ).textContent;
    act(() => {
      requireEl(container, '[data-slot="timeline-retry"]').click();
    });

    act(() => {
      root.render(
        <TimelineEvent
          item={{
            id: "evt_model",
            kind: "model_changed",
            message: "Switched model to Claude Sonnet 4.6",
            timestamp: "19:25:18",
          }}
          onRetry={(id) => {
            retried.push(id);
          }}
        />
      );
    });
    const nonErrorHasRetry =
      container.querySelector('[data-slot="timeline-retry"]') !== null;

    expect({
      errorRole: alertRow.getAttribute("role"),
      nonErrorHasRetry,
      retried,
      timestamp,
    }).toStrictEqual({
      errorRole: "alert",
      nonErrorHasRetry: false,
      retried: ["evt_err_1"],
      timestamp: "19:25:12",
    });
  });

  it("tracks TaskPlan progress ratio and toggles step list visibility", () => {
    const plan: ChatTaskPlanData = {
      id: "plan_check",
      title: "Rollout checklist",
      steps: [
        { id: "1", title: "Define pure-UI types", status: "done" },
        { id: "2", title: "Build 6 chat blocks", status: "done" },
        { id: "3", title: "Verify mobile layout", status: "in_progress" },
        { id: "4", title: "Skipped legacy adapter", status: "skipped" },
        { id: "5", title: "Run pnpm check", status: "pending" },
      ],
    };

    act(() => {
      root.render(<TaskPlan defaultOpen plan={plan} />);
    });

    const ratio = requireEl(
      container,
      '[data-slot="task-plan-ratio"]'
    ).textContent;
    const progressbar = requireEl(
      container,
      '[data-slot="task-plan-progress"]'
    );
    const trigger = requireEl(container, '[data-slot="task-plan-trigger"]');
    const initialStepCount = container.querySelectorAll(
      '[data-slot="task-plan-step"]'
    ).length;

    // Collapse the checklist via header click.
    act(() => {
      trigger.click();
    });
    const collapsedExpandedAttr = trigger.getAttribute("aria-expanded");

    // Re-expand the checklist.
    act(() => {
      trigger.click();
    });
    const reopenedExpandedAttr = trigger.getAttribute("aria-expanded");

    expect({
      collapsedExpandedAttr,
      initialStepCount,
      progressMax: progressbar.getAttribute("max"),
      progressNow: progressbar.getAttribute("value"),
      ratio,
      reopenedExpandedAttr,
    }).toStrictEqual({
      collapsedExpandedAttr: "false",
      initialStepCount: 5,
      progressMax: "5",
      progressNow: "2",
      ratio: "2/5",
      reopenedExpandedAttr: "true",
    });
  });
});
