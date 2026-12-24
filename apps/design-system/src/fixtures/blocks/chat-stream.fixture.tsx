import {
  File01Icon,
  FileCodeIcon,
  RefreshIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import type {
  ChatApprovalDecision,
  ChatApprovalItem,
} from "@maltor/ui/blocks/chat/approval-card";
import { ApprovalCard } from "@maltor/ui/blocks/chat/approval-card";
import type {
  AssistantTurnData,
  ChatDetailLevel,
  ChatFileArtifact,
} from "@maltor/ui/blocks/chat/assistant-turn";
import {
  AssistantTurn,
  ChatDetailLevelControl,
} from "@maltor/ui/blocks/chat/assistant-turn";
import type {
  ChatQuestionAnswer,
  ChatQuestionItem,
} from "@maltor/ui/blocks/chat/question-card";
import { QuestionCard } from "@maltor/ui/blocks/chat/question-card";
import type { ChatSubagentItem } from "@maltor/ui/blocks/chat/subagent-card";
import { SubagentCard } from "@maltor/ui/blocks/chat/subagent-card";
import type { ChatTaskPlanData } from "@maltor/ui/blocks/chat/task-plan";
import { TaskPlan } from "@maltor/ui/blocks/chat/task-plan";
import type { ChatTimelineItem } from "@maltor/ui/blocks/chat/timeline-event";
import { TimelineEvent } from "@maltor/ui/blocks/chat/timeline-event";
import type { MarkdownFileLinkTarget } from "@maltor/ui/blocks/markdown/markdown";
import {
  Attachment,
  AttachmentContent,
  AttachmentDescription,
  AttachmentGroup,
  AttachmentMedia,
  AttachmentTitle,
} from "@maltor/ui/components/ui/attachment";
import { Bubble, BubbleContent } from "@maltor/ui/components/ui/bubble";
import { Button } from "@maltor/ui/components/ui/button";
import {
  Message,
  MessageContent,
  MessageHeader,
} from "@maltor/ui/components/ui/message";
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from "@maltor/ui/components/ui/message-scroller";
import { toast } from "@maltor/ui/components/ui/toast";
import { themeStore } from "@maltor/ui/theme";
import { useEffect, useState, useSyncExternalStore } from "react";

import { CodeTypographyToolbar } from "../shared/code-toolbar";

const INITIAL_APPROVAL: ChatApprovalItem = {
  id: "apr_migrate_01",
  toolName: "Bash",
  summary: "Apply Drizzle SQLite migration and run daemon contract check",
  risk: "high",
  payload:
    "pnpm --filter @maltor/daemon db:check && pnpm --filter @maltor/daemon test",
  payloadLanguage: "bash",
  status: "pending",
};

const INITIAL_QUESTION: ChatQuestionItem = {
  id: "q_replay_policy",
  prompt: "How should reconnecting clients handle dropped terminal chunks?",
  description:
    "Affects both Desktop Electron sessions and mobile web clients resuming after background sleep.",
  selectionMode: "multiple",
  options: [
    {
      id: "cursor-replay",
      label: "Replay missed WS events from last acknowledged seq",
      description:
        "Zero lost approvals or tool outputs across transient drops.",
      recommended: true,
    },
    {
      id: "snapshot-fallback",
      label: "Fallback to full thread snapshot when gap > 500 events",
      description: "Prevents unbounded burst decoding on mobile Safari.",
    },
    {
      id: "banner-notice",
      label: "Show subtle inline TimelineEvent marker on resync",
    },
  ],
  customPlaceholder: "Add custom retention or timeout constraints…",
  status: "pending",
};

const BASE_ASSISTANT_TURN: Omit<AssistantTurnData, "approvals" | "questions"> =
  {
    id: "turn_assist_01",
    agentName: "Maltor Orchestrator",
    modelLabel: "Claude Sonnet 4.6",
    timestamp: "19:22:14",
    durationMs: 4280,
    thinking: {
      durationMs: 2400,
      content: `1. Inspect apps/daemon/src/transport/ws.ts cursor replay bounds.
2. Reproduce the duplicate seq frame emitted when a client reconnects mid-turn.
3. Verify zero regressions in @maltor/daemon tests and confirm Mobile 390px readability.`,
    },
    taskPlan: {
      id: "plan_reconnect",
      title: "Fix WebSocket cursor replay & verify gates",
      steps: [
        {
          id: "step_read",
          title: "Inspect cursor replay handler in ws.ts",
          status: "done",
        },
        {
          id: "step_repro",
          title: "Run daemon unit test suite to isolate off-by-one bug",
          status: "done",
          note: "First run failed with seq mismatch (expected 42, got 41).",
        },
        {
          id: "step_patch",
          title: "Patch cursor lower bound to strict greater-than",
          status: "done",
        },
        {
          id: "step_verify",
          title: "Apply schema check & re-verify full test suite",
          status: "in_progress",
          note: "Waiting on host approval below.",
        },
        {
          id: "step_mobile",
          title: "Sign off mobile 390px chat stream review",
          status: "pending",
        },
      ],
    },
    toolSteps: [
      {
        id: "tool_read",
        toolName: "Read",
        summary: "apps/daemon/src/transport/ws.ts",
        status: "completed",
        durationMs: 145,
        input: JSON.stringify(
          {
            path: "apps/daemon/src/transport/ws.ts",
            startLine: 132,
            endLine: 168,
          },
          null,
          2
        ),
        inputLanguage: "json",
        output: `export function replaySinceCursor(events: ThreadEvent[], afterSeq: number) {
  return events.filter((event) => event.seq >= afterSeq);
}`,
        outputLanguage: "ts",
      },
      {
        id: "tool_bash_fail",
        toolName: "Bash",
        summary: "pnpm --filter @maltor/daemon test",
        status: "error",
        isError: true,
        durationMs: 1480,
        input: "pnpm --filter @maltor/daemon test -- ws-reconnect",
        inputLanguage: "bash",
        output: `FAIL  test/integration/ws-reconnect.test.ts > replays strictly unseen events
AssertionError: expected [41, 42, 43] to deeply equal [42, 43]
    at test/integration/ws-reconnect.test.ts:68:24
Test Files  1 failed (1)
     Tests  1 failed | 11 passed (12)`,
      },
      {
        id: "tool_edit",
        toolName: "Edit",
        summary: "apps/daemon/src/transport/ws.ts",
        status: "completed",
        durationMs: 220,
        input: `--- a/apps/daemon/src/transport/ws.ts
+++ b/apps/daemon/src/transport/ws.ts
-  return events.filter((event) => event.seq >= afterSeq);
+  return events.filter((event) => event.seq > afterSeq);`,
        inputLanguage: "diff",
        output: "Applied 1 hunk to apps/daemon/src/transport/ws.ts cleanly.",
      },
    ],
    subagents: [
      {
        id: "sub_contract",
        role: "Contract Verifier",
        modelLabel: "Gemini Flash",
        driverLabel: "acp-v1",
        status: "completed",
        summary:
          "Verified WS envelope schemas and cursor replay invariants across 14 conformance cases.",
        durationMs: 1840,
      },
      {
        id: "sub_mobile_qa",
        role: "Mobile 390px Auditor",
        modelLabel: "Claude Haiku",
        driverLabel: "native",
        status: "running",
        summary:
          "Checking long tool outputs, CJK wrapping, and 44px touch targets under narrow viewports…",
        durationMs: 6200,
      },
    ],
    timelineEvents: [
      {
        id: "evt_compacted",
        kind: "compacted",
        message: "Compacted 16 earlier turns into session summary",
        timestamp: "19:21:50",
      },
      {
        id: "evt_err_heartbeat",
        kind: "error",
        message: "Secondary remote host heartbeat timed out",
        detail: "ssh://dev-box-02 (100.64.0.14:14310) dropped after 5.0s",
        timestamp: "19:22:09",
      },
    ],
    content: `已定位并修复断线重连时的重复事件帧问题（\`seq >= afterSeq\` 误包含最后一条已确认序号）：

- 更新 [ws.ts:142-168](file:///Users/dev/Maltor/apps/daemon/src/transport/ws.ts#L142-L168) 为严格 \`event.seq > afterSeq\` 过滤；
- 补充 [ws-reconnect.test.ts:58](file:///Users/dev/Maltor/apps/daemon/test/integration/ws-reconnect.test.ts:58) 回归用例覆盖跨重连边界的审批事件。

请确认下方的高危命令审批并选择超长断线时的回放策略。`,
    artifacts: [
      {
        id: "art_ws",
        name: "ws.ts",
        path: "/Users/dev/Maltor/apps/daemon/src/transport/ws.ts",
        line: 142,
        endLine: 168,
        meta: "+8 -2",
      },
      {
        id: "art_test",
        name: "ws-reconnect.test.ts",
        path: "/Users/dev/Maltor/apps/daemon/test/integration/ws-reconnect.test.ts",
        line: 58,
        meta: "+34 -0",
      },
    ],
  };

const STREAMING_PROSE = `Running final verification against \`127.0.0.1:14310\` after cursor fix:

1. **Cursor monotonicity**: verified \`seq > afterSeq\` across 3 consecutive WebSocket drops.
2. **File badge isolation**: inspect [assistant-turn.tsx:1-60](file:///Users/dev/Maltor/packages/ui/src/blocks/chat/assistant-turn.tsx#L1-L60) — zero raw \`file://\` anchors in the DOM.
3. **Mobile 390px safety**: all action bars wrap cleanly with \`>= 44px\` coarse touch targets.`;

const formatFileTarget = (target: MarkdownFileLinkTarget): string => {
  if (target.line === undefined) {
    return target.path;
  }
  if (target.endLine !== undefined && target.endLine > target.line) {
    return `${target.path} (L${target.line}-L${target.endLine})`;
  }
  return `${target.path} (L${target.line})`;
};

const handleFileOpen = (target: MarkdownFileLinkTarget) => {
  toast.add({
    title: "Opened file reference",
    description: formatFileTarget(target),
    type: "info",
  });
};

const formatArtifactLinePart = (artifact: ChatFileArtifact): string => {
  if (artifact.line === undefined) {
    return "";
  }
  if (artifact.endLine === undefined) {
    return `:${artifact.line}`;
  }
  return `:${artifact.line}-${artifact.endLine}`;
};

const handleArtifactOpen = (artifact: ChatFileArtifact) => {
  toast.add({
    title: `Opened ${artifact.name}${formatArtifactLinePart(artifact)}`,
    description: artifact.path,
    type: "info",
  });
};

const handleLinkOpen = (url: string) => {
  toast.add({
    title: "Confirmed external link",
    description: url,
    type: "info",
  });
};

const ConversationStreamCase = () => {
  const snapshot = useSyncExternalStore(
    themeStore.subscribe,
    themeStore.getSnapshot
  );
  const [detailLevel, setDetailLevel] = useState<ChatDetailLevel>("balanced");
  const [approval, setApproval] = useState<ChatApprovalItem>(INITIAL_APPROVAL);
  const [question, setQuestion] = useState<ChatQuestionItem>(INITIAL_QUESTION);
  const [retryingEventId, setRetryingEventId] = useState<string | null>(null);

  const handleApprovalDecision = (decision: ChatApprovalDecision) => {
    setApproval((prev) => ({
      ...prev,
      status: decision,
      decisionReason:
        decision === "denied"
          ? "Deferred migration until remote host reconnects."
          : undefined,
    }));
    toast.add({
      title: `Approval ${decision.replace("_", " ")}`,
      description: approval.toolName,
      type: decision === "denied" ? "warning" : "success",
    });
  };

  const handleQuestionSubmit = (answer: ChatQuestionAnswer) => {
    setQuestion((prev) => ({
      ...prev,
      status: "answered",
      answer,
    }));
    toast.add({
      title: "Clarification submitted",
      description: `${answer.selectedOptionIds.length} option(s) selected`,
      type: "success",
    });
  };

  const handleTimelineRetry = (eventId: string) => {
    setRetryingEventId(eventId);
    toast.add({
      title: "Reconnecting remote host…",
      description: "Scheduled immediate heartbeat probe.",
      type: "info",
    });
  };

  const handleReset = () => {
    setApproval(INITIAL_APPROVAL);
    setQuestion(INITIAL_QUESTION);
    setRetryingEventId(null);
  };

  const resolvedTimelineEvents: readonly ChatTimelineItem[] = (
    BASE_ASSISTANT_TURN.timelineEvents ?? []
  ).map((event) =>
    event.id === retryingEventId
      ? {
          ...event,
          kind: "retrying",
          message: "Retrying secondary remote host connection…",
          detail: "Attempt 2 of 3 · backoff 1.5s",
        }
      : event
  );

  const assistantTurn: AssistantTurnData = {
    ...BASE_ASSISTANT_TURN,
    timelineEvents: resolvedTimelineEvents,
    approvals: [approval],
    questions: [question],
  };

  const streamingFollowUpTurn: AssistantTurnData = {
    id: "turn_assist_02",
    agentName: "Maltor Orchestrator",
    modelLabel: "Claude Sonnet 4.6",
    isStreaming: true,
    streamingStatus: "Streaming verification report…",
    thinking: {
      isStreaming: true,
      content:
        "Comparing cursor sequence numbers across local and remote host event logs…",
    },
    toolSteps: [
      {
        id: "tool_live_check",
        toolName: "Bash",
        summary: "pnpm --filter @maltor/ui test",
        status: "running",
        input: "pnpm --filter @maltor/ui test",
        inputLanguage: "bash",
      },
    ],
    content: STREAMING_PROSE,
  };

  return (
    <div className="border-border bg-background mx-auto flex h-170 w-full max-w-4xl min-w-0 flex-col overflow-hidden rounded-2xl border">
      <div className="border-border bg-muted/30 flex shrink-0 flex-wrap items-center justify-between gap-2 border-b px-3 py-2 sm:px-4">
        <div className="flex min-w-0 items-center gap-2">
          <span className="text-foreground truncate text-xs font-medium">
            Detail density
          </span>
          <ChatDetailLevelControl
            layoutId="fixture-chat-stream-density"
            onValueChange={setDetailLevel}
            value={detailLevel}
          />
        </div>

        <Button onClick={handleReset} size="xs" type="button" variant="outline">
          <HugeiconsIcon
            aria-hidden="true"
            className="size-3.5"
            icon={RefreshIcon}
            strokeWidth={1.75}
          />
          Reset interactive states
        </Button>
      </div>

      <MessageScrollerProvider>
        <MessageScroller className="min-h-0 flex-1">
          <MessageScrollerViewport className="px-3 py-4 sm:px-5 sm:py-5">
            <MessageScrollerContent className="mx-auto w-full max-w-3xl gap-6">
              <MessageScrollerItem>
                <Message align="end">
                  <MessageContent>
                    <MessageHeader>You · 19:21:42</MessageHeader>
                    <Bubble align="end" variant="secondary">
                      <BubbleContent>
                        排查 `ws.ts` 重连后重复回放事件帧的问题，跑通 daemon
                        单测，并确认移动端 390px 视图没有横向溢出。
                      </BubbleContent>
                    </Bubble>
                    <AttachmentGroup className="self-end">
                      <Attachment size="sm" state="done">
                        <AttachmentMedia variant="icon">
                          <HugeiconsIcon
                            aria-hidden="true"
                            icon={File01Icon}
                            strokeWidth={1.75}
                          />
                        </AttachmentMedia>
                        <AttachmentContent>
                          <AttachmentTitle>
                            daemon-reconnect.log
                          </AttachmentTitle>
                          <AttachmentDescription>
                            Log · 18.4 KB
                          </AttachmentDescription>
                        </AttachmentContent>
                      </Attachment>
                      <Attachment size="sm" state="done">
                        <AttachmentMedia variant="icon">
                          <HugeiconsIcon
                            aria-hidden="true"
                            icon={FileCodeIcon}
                            strokeWidth={1.75}
                          />
                        </AttachmentMedia>
                        <AttachmentContent>
                          <AttachmentTitle>
                            mobile-390-trace.json
                          </AttachmentTitle>
                          <AttachmentDescription>
                            JSON · 6.2 KB
                          </AttachmentDescription>
                        </AttachmentContent>
                      </Attachment>
                    </AttachmentGroup>
                  </MessageContent>
                </Message>
              </MessageScrollerItem>

              <MessageScrollerItem>
                <AssistantTurn
                  appearance={snapshot.resolvedTheme}
                  codeThemeId={snapshot.codeThemeId}
                  detailLevel={detailLevel}
                  onApprovalDecision={handleApprovalDecision}
                  onArtifactOpen={handleArtifactOpen}
                  onFileOpen={handleFileOpen}
                  onLinkOpen={handleLinkOpen}
                  onQuestionSubmit={handleQuestionSubmit}
                  onSubagentOpen={(subagentId) => {
                    toast.add({
                      title: "Jump to subagent thread",
                      description: subagentId,
                      type: "info",
                    });
                  }}
                  onTimelineRetry={handleTimelineRetry}
                  turn={assistantTurn}
                />
              </MessageScrollerItem>

              <MessageScrollerItem>
                <Message align="end">
                  <MessageContent>
                    <MessageHeader>You · 19:24:10</MessageHeader>
                    <Bubble align="end" variant="secondary">
                      <BubbleContent>
                        Looks solid — run the final UI test pass and summarize
                        the streaming checks.
                      </BubbleContent>
                    </Bubble>
                  </MessageContent>
                </Message>
              </MessageScrollerItem>

              <MessageScrollerItem scrollAnchor>
                <AssistantTurn
                  appearance={snapshot.resolvedTheme}
                  codeThemeId={snapshot.codeThemeId}
                  detailLevel={detailLevel}
                  onFileOpen={handleFileOpen}
                  onLinkOpen={handleLinkOpen}
                  turn={streamingFollowUpTurn}
                />
              </MessageScrollerItem>
            </MessageScrollerContent>
          </MessageScrollerViewport>
          <MessageScrollerButton direction="end" />
        </MessageScroller>
      </MessageScrollerProvider>
    </div>
  );
};

const STANDALONE_PLAN: ChatTaskPlanData = {
  id: "plan_standalone",
  title: "Release verification checklist",
  steps: [
    { id: "1", title: "Format & type-aware lint", status: "done" },
    { id: "2", title: "Build design-system workbench", status: "done" },
    { id: "3", title: "Verify mobile 390px layout", status: "in_progress" },
    { id: "4", title: "Legacy browser polyfill", status: "skipped" },
    { id: "5", title: "Tag release artifact", status: "pending" },
  ],
};

const STANDALONE_SUBAGENTS: readonly ChatSubagentItem[] = [
  {
    id: "sa_running",
    role: "Security Auditor",
    modelLabel: "Claude Sonnet",
    driverLabel: "acp-v1",
    status: "running",
    summary: "Scanning HTTP Origin/Host validation on loopback listeners…",
    durationMs: 4900,
  },
  {
    id: "sa_completed",
    role: "Type-Check Runner",
    modelLabel: "Gemini Flash",
    driverLabel: "native",
    status: "completed",
    summary: "All 8 workspace packages compiled cleanly with zero errors.",
    durationMs: 1240,
  },
  {
    id: "sa_blocked",
    role: "Migration Worker",
    modelLabel: "GPT-5.2",
    driverLabel: "codex",
    status: "blocked",
    summary: "Waiting for host approval to alter SQLite sessions table.",
    durationMs: 18_200,
  },
  {
    id: "sa_failed",
    role: "Playwright Smoke Runner",
    modelLabel: "Gemini Flash",
    driverLabel: "acp-v1",
    status: "failed",
    summary: "Daemon port 14310 already bound by another process (EADDRINUSE).",
    durationMs: 890,
  },
];

const STANDALONE_EVENTS: readonly ChatTimelineItem[] = [
  {
    id: "tl_compact",
    kind: "compacted",
    message: "Compacted 24 messages into rolling context summary",
    timestamp: "19:10:02",
  },
  {
    id: "tl_model",
    kind: "model_changed",
    message: "Switched active model to Claude Sonnet 4.6",
    detail: "Fallback after rate limit",
    timestamp: "19:12:44",
  },
  {
    id: "tl_interrupt",
    kind: "interrupted",
    message: "Turn interrupted by user",
    timestamp: "19:15:19",
  },
  {
    id: "tl_retry",
    kind: "retrying",
    message: "Reconnecting to local daemon…",
    detail: "Attempt 2 of 5",
    timestamp: "19:16:01",
  },
  {
    id: "tl_error",
    kind: "error",
    message: "Failed to stream tool result from host",
    detail: "WebSocket closed unexpectedly (1006)",
    timestamp: "19:16:08",
  },
];

const StandaloneBlocksCase = () => {
  const snapshot = useSyncExternalStore(
    themeStore.subscribe,
    themeStore.getSnapshot
  );

  return (
    <div className="mx-auto flex w-full max-w-4xl min-w-0 flex-col gap-6">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <ApprovalCard
          appearance={snapshot.resolvedTheme}
          codeThemeId={snapshot.codeThemeId}
          item={{
            id: "apr_demo_med",
            toolName: "Bash",
            summary: "Run workspace test suite across all packages",
            risk: "medium",
            payload: "pnpm check",
            payloadLanguage: "bash",
            status: "pending",
          }}
          onDecision={(decision) => {
            toast.add({ title: `Decision: ${decision}`, type: "info" });
          }}
        />
        <ApprovalCard
          appearance={snapshot.resolvedTheme}
          codeThemeId={snapshot.codeThemeId}
          item={{
            id: "apr_demo_resolved",
            toolName: "Edit",
            summary: "Update oxlint package boundary allowlist",
            risk: "low",
            payload: "oxlint.config.ts",
            status: "approved_session",
          }}
        />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <QuestionCard
          item={{
            id: "q_demo_single",
            prompt: "Select default chat detail density for new threads",
            selectionMode: "single",
            options: [
              {
                id: "compact",
                label: "Compact",
                description: "Answer & gates only",
              },
              {
                id: "balanced",
                label: "Balanced",
                description: "Collapsed trace summaries",
                recommended: true,
              },
              {
                id: "verbose",
                label: "Verbose",
                description: "Expanded payloads",
              },
            ],
            status: "pending",
          }}
          onSubmit={(answer) => {
            toast.add({
              title: "Submitted preference",
              description: answer.selectedOptionIds.join(", "),
              type: "success",
            });
          }}
        />
        <QuestionCard
          item={{
            id: "q_demo_answered",
            prompt: "Include design-system build in CI gate?",
            selectionMode: "single",
            options: [{ id: "yes", label: "Yes, run pnpm build:design" }],
            status: "answered",
            answer: {
              selectedOptionIds: ["yes"],
              customText: "Keep bundle chunks lazily split.",
            },
          }}
        />
      </div>

      <TaskPlan defaultOpen plan={STANDALONE_PLAN} />

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {STANDALONE_SUBAGENTS.map((subagent) => (
          <SubagentCard
            item={subagent}
            key={subagent.id}
            onOpen={(id) => {
              toast.add({ title: `Opened ${id}`, type: "info" });
            }}
          />
        ))}
      </div>

      <div className="flex min-w-0 flex-col gap-2">
        {STANDALONE_EVENTS.map((event) => (
          <TimelineEvent
            item={event}
            key={event.id}
            onRetry={(id) => {
              toast.add({ title: `Retrying ${id}`, type: "info" });
            }}
          />
        ))}
      </div>
    </div>
  );
};

const STREAM_CHARS_PER_SECOND = 180;
const STREAM_INTERVAL_MS = 32;

const LiveStreamingDensityCase = () => {
  const snapshot = useSyncExternalStore(
    themeStore.subscribe,
    themeStore.getSnapshot
  );
  const [detailLevel, setDetailLevel] = useState<ChatDetailLevel>("balanced");
  const [visibleChars, setVisibleChars] = useState(STREAMING_PROSE.length);
  const [streaming, setStreaming] = useState(false);

  useEffect(() => {
    if (!streaming) {
      return () => {
        // Idle when stream replay is paused or complete.
      };
    }

    const timer = globalThis.setInterval(() => {
      setVisibleChars((prev) => {
        const next = Math.min(
          STREAMING_PROSE.length,
          prev +
            Math.round((STREAM_CHARS_PER_SECOND * STREAM_INTERVAL_MS) / 1000)
        );
        if (next >= STREAMING_PROSE.length) {
          setStreaming(false);
        }
        return next;
      });
    }, STREAM_INTERVAL_MS);

    return () => {
      globalThis.clearInterval(timer);
    };
  }, [streaming]);

  return (
    <div className="mx-auto flex w-full max-w-3xl min-w-0 flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button
          onClick={() => {
            setVisibleChars(12);
            setStreaming(true);
          }}
          size="xs"
          type="button"
          variant="outline"
        >
          Replay Streaming Turn
        </Button>

        <ChatDetailLevelControl
          layoutId="fixture-streaming-turn-density"
          onValueChange={setDetailLevel}
          value={detailLevel}
        />
      </div>

      <AssistantTurn
        appearance={snapshot.resolvedTheme}
        codeThemeId={snapshot.codeThemeId}
        detailLevel={detailLevel}
        onFileOpen={handleFileOpen}
        onLinkOpen={handleLinkOpen}
        turn={{
          id: "turn_replay",
          agentName: "Maltor Orchestrator",
          modelLabel: "Claude Sonnet 4.6",
          isStreaming: streaming,
          streamingStatus: "Streaming verification summary…",
          durationMs: streaming ? undefined : 1920,
          thinking: {
            isStreaming: streaming,
            durationMs: streaming ? undefined : 920,
            content:
              "Checking Streamdown streaming caret transitions and Trace collapse stability.",
          },
          toolSteps: [
            {
              id: "replay_tool",
              toolName: "Bash",
              summary: "pnpm --filter @maltor/ui test",
              status: streaming ? "running" : "completed",
              durationMs: streaming ? undefined : 840,
              input: "pnpm --filter @maltor/ui test",
              inputLanguage: "bash",
              output: streaming
                ? undefined
                : "✓ src/blocks/chat/chat-blocks.test.tsx (7 tests) 94ms",
            },
          ],
          content: STREAMING_PROSE.slice(0, visibleChars),
        }}
      />
    </div>
  );
};

export const toolbar = () => <CodeTypographyToolbar showProseSize />;

export default {
  "Conversation Stream": () => <ConversationStreamCase />,
  "Standalone Blocks": () => <StandaloneBlocksCase />,
  "Live Streaming": () => <LiveStreamingDensityCase />,
};
