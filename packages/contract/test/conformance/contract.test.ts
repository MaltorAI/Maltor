import { describe, expect, it } from "vitest";

import { zProject, zThread, zTurn } from "../../src/generated/zod.gen";
import {
  ApprovalIdSchema,
  ApprovalRequestSchema,
  DaemonInstanceIdSchema,
  DesktopThemeSourceSchema,
  DomainError,
  DomainErrorEnvelopeSchema,
  EventIdSchema,
  HostConnectionStateSchema,
  HostIdSchema,
  HostStatusPayloadSchema,
  IdempotencyKeySchema,
  LocalDaemonCredentialsSchema,
  ProjectIdSchema,
  PtyOutputPayloadSchema,
  RunIdSchema,
  SessionIdSchema,
  ThreadEventSchema,
  ThreadIdSchema,
  TurnIdSchema,
  WsClientFrameSchema,
  WsServerControlFrameSchema,
  WsServerEventEnvelopeSchema,
} from "../../src/index";

describe("ID schemas", () => {
  it("accepts valid trimmed host, daemon, and session IDs", () => {
    expect(HostIdSchema.parse("  host-local  ")).toBe("host-local");
    expect(DaemonInstanceIdSchema.parse("daemon-1")).toBe("daemon-1");
    expect(SessionIdSchema.parse("sess-1")).toBe("sess-1");
  });

  it("accepts valid run, event, and idempotency IDs", () => {
    expect(RunIdSchema.parse("run-1")).toBe("run-1");
    expect(EventIdSchema.parse("evt-1")).toBe("evt-1");
    expect(IdempotencyKeySchema.parse("idem-1")).toBe("idem-1");
  });

  it("rejects empty, whitespace-only, and overlong IDs", () => {
    expect(HostIdSchema.safeParse("").success).toBeFalsy();
    expect(HostIdSchema.safeParse("   \t\n  ").success).toBeFalsy();
    expect(
      DaemonInstanceIdSchema.safeParse("a".repeat(129)).success
    ).toBeFalsy();
  });
});

describe("domain error envelope", () => {
  it("round-trips valid error envelopes with and without details", () => {
    const withoutDetails = {
      code: "UNAUTHORIZED",
      message: "Token expired",
      retryable: false,
    } as const;
    expect(DomainErrorEnvelopeSchema.parse(withoutDetails)).toStrictEqual(
      withoutDetails
    );

    const withDetails = {
      code: "REPLAY_TOO_OLD",
      message: "Cursor fell behind ring buffer",
      retryable: true,
      details: { oldestAvailableSeq: 42, requestedSeq: 10 },
    } as const;
    expect(DomainErrorEnvelopeSchema.parse(withDetails)).toStrictEqual(
      withDetails
    );
  });

  it("rejects unknown error codes and empty messages", () => {
    expect(
      DomainErrorEnvelopeSchema.safeParse({
        code: "UNKNOWN_CODE",
        message: "oops",
        retryable: false,
      }).success
    ).toBeFalsy();

    expect(
      DomainErrorEnvelopeSchema.safeParse({
        code: "INTERNAL_ERROR",
        message: "",
        retryable: true,
      }).success
    ).toBeFalsy();
  });
});

describe("WebSocket frames and connection states", () => {
  it("validates all 8 host connection states", () => {
    const states = [
      "connecting",
      "connected",
      "degraded",
      "reconnecting",
      "offline",
      "auth-expired",
      "host-unavailable",
      "replay-too-old",
    ];
    expect(
      states.map((state) => HostConnectionStateSchema.parse(state))
    ).toStrictEqual(states);
    expect(HostConnectionStateSchema.safeParse("unknown").success).toBeFalsy();
  });

  it("validates WS client frames", () => {
    expect(
      WsClientFrameSchema.parse({ type: "auth", token: "secret-token" })
    ).toStrictEqual({ type: "auth", token: "secret-token" });

    expect(
      WsClientFrameSchema.parse({
        type: "subscribe",
        channel: "host.status",
        lastSeq: 12,
        daemonInstanceId: "daemon-1",
      })
    ).toStrictEqual({
      type: "subscribe",
      channel: "host.status",
      lastSeq: 12,
      daemonInstanceId: "daemon-1",
    });

    expect(
      WsClientFrameSchema.parse({ type: "unsubscribe", channel: "pty.output" })
    ).toStrictEqual({ type: "unsubscribe", channel: "pty.output" });

    expect(WsClientFrameSchema.parse({ type: "ping" })).toStrictEqual({
      type: "ping",
    });

    expect(
      WsClientFrameSchema.safeParse({
        type: "subscribe",
        channel: "invalid.channel",
      }).success
    ).toBeFalsy();
  });

  it("validates WS server control frames", () => {
    const replayTooOld = {
      type: "replay_too_old",
      channel: "host.status",
      oldestAvailableSeq: 50,
      latestSeq: 120,
    } as const;
    expect(WsServerControlFrameSchema.parse(replayTooOld)).toStrictEqual(
      replayTooOld
    );

    const instanceMismatch = {
      type: "instance_mismatch",
      expectedDaemonInstanceId: "daemon-old",
      actualDaemonInstanceId: "daemon-new",
    } as const;
    expect(WsServerControlFrameSchema.parse(instanceMismatch)).toStrictEqual(
      instanceMismatch
    );

    const envelope = {
      daemonInstanceId: "daemon-1",
      stream: "pty.output",
      seq: 0,
      eventId: "evt-0",
      occurredAt: "2026-12-15T00:00:00.000Z",
      type: "pty.chunk",
      payload: { ptyId: "pty-1", chunk: "hello\r\n" },
    } as const;
    expect(WsServerEventEnvelopeSchema.parse(envelope)).toStrictEqual(envelope);
    expect(
      WsServerControlFrameSchema.parse({ type: "event", event: envelope })
    ).toStrictEqual({ type: "event", event: envelope });
  });

  it("validates WS channel payloads", () => {
    expect(
      HostStatusPayloadSchema.parse({
        activeRuns: 2,
        pendingApprovals: 1,
        uptimeMs: 5000,
      })
    ).toStrictEqual({
      activeRuns: 2,
      pendingApprovals: 1,
      uptimeMs: 5000,
    });

    expect(
      PtyOutputPayloadSchema.parse({ ptyId: "pty-1", chunk: "ls -la\n" })
    ).toStrictEqual({ ptyId: "pty-1", chunk: "ls -la\n" });
  });
});

describe("Desktop bridge schemas", () => {
  it("round-trips LocalDaemonCredentialsSchema", () => {
    const creds = {
      baseUrl: "http://127.0.0.1:14310",
      token: "dev-session-token",
      daemonInstanceId: "daemon-dev-1",
    };
    expect(LocalDaemonCredentialsSchema.parse(creds)).toStrictEqual(creds);
    expect(
      LocalDaemonCredentialsSchema.safeParse({
        baseUrl: "not-a-url",
        token: "dev-session-token",
      }).success
    ).toBeFalsy();
  });

  it("validates DesktopThemeSourceSchema values", () => {
    const validThemes = ["system", "light", "dark"] as const;
    expect(
      validThemes.map((theme) => DesktopThemeSourceSchema.parse(theme))
    ).toStrictEqual(validThemes);

    const invalidThemes = ["auto", "DARK", "", null, 42];
    expect(
      invalidThemes.map(
        (theme) => DesktopThemeSourceSchema.safeParse(theme).success
      )
    ).toStrictEqual(invalidThemes.map(() => false));
  });
});

describe("domain entities, agent loop contracts, and WS extensions", () => {
  it("validates Project, Thread, Turn, and Approval branded IDs and entity schemas", () => {
    const projectId = ProjectIdSchema.parse("proj-1");
    const threadId = ThreadIdSchema.parse("thd-1");
    const turnId = TurnIdSchema.parse("turn-1");
    const approvalId = ApprovalIdSchema.parse("appr-1");

    const project = zProject.parse({
      id: projectId,
      name: "Maltor",
      directories: ["/workspace/maltor"],
      createdAt: "2026-12-23T00:00:00.000Z",
      updatedAt: "2026-12-23T00:00:00.000Z",
    });
    expect(project.directories).toStrictEqual(["/workspace/maltor"]);

    const thread = zThread.parse({
      id: threadId,
      projectId,
      title: "Implement core loop",
      agentDriver: "acp-v1",
      model: null,
      status: "idle",
      createdAt: "2026-12-23T00:00:00.000Z",
      updatedAt: "2026-12-23T00:00:00.000Z",
    });
    expect(thread.projectId).toBe(projectId);

    const turn = zTurn.parse({
      id: turnId,
      threadId,
      role: "assistant",
      content: "Working on it",
      status: "streaming",
      createdAt: "2026-12-23T00:00:00.000Z",
      completedAt: null,
    });
    expect(turn.completedAt).toBeNull();

    const approval = ApprovalRequestSchema.parse({
      id: approvalId,
      threadId,
      turnId,
      toolName: "shell.exec",
      summary: "Run pnpm test",
      risk: "medium",
      payload: { command: "pnpm test" },
      status: "pending",
      createdAt: "2026-12-23T00:00:00.000Z",
      resolvedAt: null,
    });
    expect(approval.status).toBe("pending");
  });

  it.each([
    {
      type: "turn.started",
      payload: { role: "assistant" },
    },
    {
      type: "text.delta",
      payload: { delta: "Hello" },
    },
    {
      type: "thinking.delta",
      payload: { delta: "Planning..." },
    },
    {
      type: "tool.call",
      payload: {
        toolCallId: "tc-1",
        toolName: "read_file",
        status: "in_progress",
        input: { path: "README.md" },
      },
    },
    {
      type: "tool.result",
      payload: {
        toolCallId: "tc-1",
        status: "completed",
        output: { ok: true },
        isError: false,
      },
    },
    {
      type: "approval.requested",
      payload: {
        approval: {
          id: "appr-1",
          threadId: "thd-1",
          turnId: "turn-1",
          toolName: "run_cmd",
          summary: "Execute command",
          risk: "high",
          payload: { toolCallId: "tc-2" },
          status: "pending",
          createdAt: "2026-12-23T00:00:00.000Z",
          resolvedAt: null,
        },
      },
    },
    {
      type: "approval.resolved",
      payload: {
        approval: {
          id: "appr-1",
          threadId: "thd-1",
          turnId: "turn-1",
          toolName: "run_cmd",
          summary: "Execute command",
          risk: "high",
          payload: { toolCallId: "tc-2" },
          status: "approved_once",
          decisionReason: "Safe diagnostic",
          createdAt: "2026-12-23T00:00:00.000Z",
          resolvedAt: "2026-12-23T00:00:05.000Z",
        },
        decision: "approved_once",
        reason: "Safe diagnostic",
      },
    },
    {
      type: "turn.completed",
      payload: { stopReason: "end_turn", content: "Done" },
    },
    {
      type: "turn.failed",
      payload: { message: "Agent exited unexpectedly", code: "AGENT_CRASH" },
    },
  ])("validates ThreadEvent variant $type", ({ type, payload }) => {
    const parsed = ThreadEventSchema.parse({
      id: "evt-1",
      seq: 1,
      threadId: "thd-1",
      turnId: "turn-1",
      runId: "run-1",
      occurredAt: "2026-12-23T00:00:00.000Z",
      type,
      payload,
    });
    expect(parsed.type).toBe(type);
  });

  it("normalizes afterSeq into lastSeq on WS subscribe frames and rejects mismatched cursors", () => {
    expect(
      WsClientFrameSchema.parse({
        type: "subscribe",
        channel: "host.status",
        afterSeq: 7,
        daemonInstanceId: "daemon-1",
      })
    ).toMatchObject({
      type: "subscribe",
      channel: "host.status",
      lastSeq: 7,
      afterSeq: 7,
      daemonInstanceId: "daemon-1",
    });

    expect(
      WsClientFrameSchema.safeParse({
        type: "subscribe",
        channel: "host.status",
        lastSeq: 5,
        afterSeq: 7,
      }).success
    ).toBeFalsy();

    const err = new DomainError({
      code: "NOT_FOUND",
      message: "Project not found",
      retryable: false,
    });
    expect(err.envelope.code).toBe("NOT_FOUND");
  });
});
