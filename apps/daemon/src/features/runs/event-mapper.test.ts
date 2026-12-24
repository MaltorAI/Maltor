import type { CanonicalAgentEvent } from "@maltor/agents";
import { RunIdSchema, ThreadIdSchema, TurnIdSchema } from "@maltor/contract";
import { describe, expect, it } from "vitest";

import { toContractAgentEvent } from "./event-mapper";

const BASE_EVENT = {
  daemonInstanceId: "00000000-0000-4000-8000-000000000001",
  runId: "run-1",
  seq: 1,
  eventId: "evt-1",
  occurredAt: "2026-12-23T12:00:00.000Z",
};

const CONTEXT = {
  threadId: ThreadIdSchema.parse("thd-1"),
  turnId: TurnIdSchema.parse("turn-1"),
  runId: RunIdSchema.parse("run-1"),
};

describe("toContractAgentEvent anti-corruption mapper", () => {
  it.each<{
    label: string;
    input: CanonicalAgentEvent;
    expectedType: string;
    expectedPayload: Record<string, unknown>;
  }>([
    {
      label: "text_delta -> text.delta",
      input: {
        ...BASE_EVENT,
        kind: "text_delta",
        text: "Hello world",
        messageId: "msg-1",
      },
      expectedType: "text.delta",
      expectedPayload: { delta: "Hello world", messageId: "msg-1" },
    },
    {
      label: "thought_delta -> thinking.delta",
      input: {
        ...BASE_EVENT,
        kind: "thought_delta",
        text: "Reasoning...",
      },
      expectedType: "thinking.delta",
      expectedPayload: { delta: "Reasoning..." },
    },
    {
      label: "in-progress tool_update -> tool.call",
      input: {
        ...BASE_EVENT,
        kind: "tool_update",
        toolCallId: "tc-1",
        title: "Inspect workspace",
        status: "in_progress",
        rawInput: { path: "." },
      },
      expectedType: "tool.call",
      expectedPayload: {
        toolCallId: "tc-1",
        toolName: "Inspect workspace",
        status: "in_progress",
        input: { path: "." },
      },
    },
    {
      label: "completed tool_update with output -> tool.result",
      input: {
        ...BASE_EVENT,
        kind: "tool_update",
        toolCallId: "tc-1",
        title: "Inspect workspace",
        status: "completed",
        rawOutput: { files: ["README.md"] },
      },
      expectedType: "tool.result",
      expectedPayload: {
        toolCallId: "tc-1",
        toolName: "Inspect workspace",
        status: "completed",
        output: { files: ["README.md"] },
        isError: false,
      },
    },
    {
      label: "failed tool_update -> tool.result with isError=true",
      input: {
        ...BASE_EVENT,
        kind: "tool_update",
        toolCallId: "tc-2",
        status: "failed",
        rawOutput: "exit code 1",
      },
      expectedType: "tool.result",
      expectedPayload: {
        toolCallId: "tc-2",
        status: "failed",
        output: "exit code 1",
        isError: true,
      },
    },
    {
      label: "error -> turn.failed",
      input: {
        ...BASE_EVENT,
        kind: "error",
        message: "Subprocess crashed",
        code: "EPIPE",
      },
      expectedType: "turn.failed",
      expectedPayload: { message: "Subprocess crashed", code: "EPIPE" },
    },
    {
      label: "turn_finished -> turn.completed",
      input: {
        ...BASE_EVENT,
        kind: "turn_finished",
        stopReason: "end_turn",
      },
      expectedType: "turn.completed",
      expectedPayload: { stopReason: "end_turn", content: "final text" },
    },
  ])("maps $label", ({ input, expectedType, expectedPayload }) => {
    const mapped = toContractAgentEvent(input, {
      ...CONTEXT,
      accumulatedContent: "final text",
    });

    expect(mapped).toMatchObject({
      id: "evt-1",
      threadId: CONTEXT.threadId,
      turnId: CONTEXT.turnId,
      runId: CONTEXT.runId,
      type: expectedType,
      payload: expectedPayload,
    });
  });

  it.each<{ label: string; input: CanonicalAgentEvent }>([
    {
      label: "permission_request (handled by ApprovalGate)",
      input: {
        ...BASE_EVENT,
        kind: "permission_request",
        sessionId: "sess-1",
        toolCallId: "tc-perm",
        title: "Run shell",
        options: [],
      },
    },
    {
      label: "usage_patch",
      input: {
        ...BASE_EVENT,
        kind: "usage_patch",
        used: 100,
        size: 8192,
      },
    },
  ])("suppresses non-thread-event kind $label", ({ input }) => {
    expect(toContractAgentEvent(input, CONTEXT)).toBeNull();
  });
});
