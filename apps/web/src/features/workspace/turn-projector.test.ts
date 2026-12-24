import type {
  ApprovalRequest,
  Thread,
  ThreadEvent,
  Turn,
} from "@maltor/contract";
import {
  ApprovalIdSchema,
  EventIdSchema,
  RunIdSchema,
  ThreadIdSchema,
  TurnIdSchema,
} from "@maltor/contract";
import { describe, expect, it } from "vitest";

import { projectThreadConversation } from "./turn-projector";

describe("workspace turn conversation projection", () => {
  it("projects streaming deltas, tool steps, edit diffs, and live approval overrides cleanly", () => {
    const threadId = ThreadIdSchema.parse("thd-1");
    const userTurnId = TurnIdSchema.parse("turn-u1");
    const assistantTurnId = TurnIdSchema.parse("turn-a1");
    const runId = RunIdSchema.parse("run-1");
    const approvalId = ApprovalIdSchema.parse("appr-1");

    const thread: Thread = {
      id: threadId,
      projectId: null,
      title: "Test Thread",
      agentDriver: "acp-v1",
      model: "claude-sonnet-4-6",
      status: "running",
      createdAt: "2026-12-23T12:00:00.000Z",
      updatedAt: "2026-12-23T12:00:00.000Z",
    };

    const turns: Turn[] = [
      {
        id: userTurnId,
        threadId,
        role: "user",
        content: "Fix store sync",
        status: "completed",
        createdAt: "2026-12-23T12:00:00.000Z",
        completedAt: "2026-12-23T12:00:00.000Z",
      },
      {
        id: assistantTurnId,
        threadId,
        role: "assistant",
        content: "",
        status: "streaming",
        createdAt: "2026-12-23T12:00:01.000Z",
        completedAt: null,
      },
    ];

    const pendingApproval: ApprovalRequest = {
      id: approvalId,
      threadId,
      turnId: assistantTurnId,
      toolName: "Bash",
      summary: "Run pnpm test",
      risk: "medium",
      payload: { command: "pnpm test" },
      status: "pending",
      createdAt: "2026-12-23T12:00:02.000Z",
      resolvedAt: null,
    };

    const resolvedApproval: ApprovalRequest = {
      ...pendingApproval,
      status: "approved_once",
      resolvedAt: "2026-12-23T12:00:05.000Z",
    };

    const events: ThreadEvent[] = [
      {
        id: EventIdSchema.parse("evt-1"),
        seq: 1,
        threadId,
        turnId: assistantTurnId,
        runId,
        type: "thinking.delta",
        payload: { delta: "Planning patch" },
        occurredAt: "2026-12-23T12:00:01.000Z",
      },
      {
        id: EventIdSchema.parse("evt-2"),
        seq: 2,
        threadId,
        turnId: assistantTurnId,
        runId,
        type: "tool.call",
        payload: {
          toolCallId: "tc-1",
          toolName: "Edit",
          status: "completed",
          input: {
            path: "src/store.ts",
            oldContents: "old()",
            newContents: "new()",
          },
        },
        occurredAt: "2026-12-23T12:00:02.000Z",
      },
      {
        id: EventIdSchema.parse("evt-3"),
        seq: 3,
        threadId,
        turnId: assistantTurnId,
        runId,
        type: "tool.result",
        payload: {
          toolCallId: "tc-1",
          toolName: "Edit",
          status: "completed",
          output: "ok",
        },
        occurredAt: "2026-12-23T12:00:02.500Z",
      },
      {
        id: EventIdSchema.parse("evt-4"),
        seq: 4,
        threadId,
        turnId: assistantTurnId,
        runId,
        type: "approval.requested",
        payload: { approval: pendingApproval },
        occurredAt: "2026-12-23T12:00:03.000Z",
      },
      {
        id: EventIdSchema.parse("evt-5"),
        seq: 5,
        threadId,
        turnId: assistantTurnId,
        runId,
        type: "text.delta",
        payload: { delta: "Patched " },
        occurredAt: "2026-12-23T12:00:04.000Z",
      },
      {
        id: EventIdSchema.parse("evt-6"),
        seq: 6,
        threadId,
        turnId: assistantTurnId,
        runId,
        type: "text.delta",
        payload: { delta: "store.ts." },
        occurredAt: "2026-12-23T12:00:04.500Z",
      },
    ];

    const projected = projectThreadConversation({
      thread,
      turns,
      events,
      approvalsById: { [approvalId]: resolvedApproval },
      answeredQuestionsById: {},
    });

    const [, assistantItem] = projected.items;
    expect(projected.items).toHaveLength(2);
    expect(projected.diffs).toStrictEqual([
      {
        id: "tc-1",
        name: "src/store.ts",
        oldContents: "old()",
        newContents: "new()",
      },
    ]);
    expect(projected.pendingApprovals).toHaveLength(0);
    expect(assistantItem?.kind).toBe("assistant");
    if (assistantItem?.kind !== "assistant") {
      throw new Error("Expected assistant turn");
    }
    expect({
      content: assistantItem.turn.content,
      thinking: assistantItem.turn.thinking?.content,
      toolCount: assistantItem.turn.toolSteps?.length,
      approvalStatus: assistantItem.turn.approvals?.[0]?.status,
      approvalPayload: assistantItem.turn.approvals?.[0]?.payload,
      artifactName: assistantItem.turn.artifacts?.[0]?.name,
      isStreaming: assistantItem.turn.isStreaming,
    }).toStrictEqual({
      content: "Patched store.ts.",
      thinking: "Planning patch",
      toolCount: 1,
      approvalStatus: "approved_once",
      approvalPayload: "pnpm test",
      artifactName: "store.ts",
      isStreaming: true,
    });
  });
});
