import type {
  ApprovalDecision,
  ApprovalId,
  ApprovalRequest,
  ThreadId,
  TurnId,
} from "@maltor/contract";
import {
  DomainError,
  RunIdSchema,
  ThreadIdSchema,
  TurnIdSchema,
} from "@maltor/contract";
import { describe, expect, it } from "vitest";

import { createApprovalGate, selectPermissionDecision } from "./gate";
import type { ApprovalEventRecord, ApprovalRepository } from "./ports";

const createMemoryApprovalRepo = (): ApprovalRepository => {
  const store = new Map<ApprovalId, ApprovalRequest>();
  return {
    create: (approval) => {
      store.set(approval.id, approval);
      return approval;
    },
    getById: (id) => store.get(id),
    listPending: (threadId) =>
      [...store.values()].filter(
        (item) =>
          item.status === "pending" &&
          (threadId === undefined || item.threadId === threadId)
      ),
    resolve: ({ id, decision, resolvedAt, reason }) => {
      const existing = store.get(id);
      if (existing !== undefined && existing.status === "pending") {
        const next: ApprovalRequest = {
          ...existing,
          status: decision,
          ...(reason === undefined ? {} : { decisionReason: reason }),
          resolvedAt,
        };
        store.set(id, next);
        return next;
      }
      return existing?.status === "pending" ? existing : undefined;
    },
    countPending: () =>
      [...store.values()].filter((item) => item.status === "pending").length,
  };
};

describe("approval gate state machine", () => {
  it.each([
    {
      decision: "approved_once" as ApprovalDecision,
      expected: { outcome: "selected", optionId: "allow_once" },
    },
    {
      decision: "approved_session" as ApprovalDecision,
      expected: { outcome: "selected", optionId: "allow_always" },
    },
    {
      decision: "denied" as ApprovalDecision,
      expected: { outcome: "selected", optionId: "reject_once" },
    },
  ])(
    "maps resolution decision $decision to matching ACP permission option",
    ({ decision, expected }) => {
      const options = [
        { optionId: "allow_once", name: "Allow once", kind: "allow_once" },
        {
          optionId: "allow_always",
          name: "Allow always",
          kind: "allow_always",
        },
        { optionId: "reject_once", name: "Reject once", kind: "reject_once" },
      ];
      expect(selectPermissionDecision(decision, options)).toStrictEqual(
        expected
      );
    }
  );

  it("suspends agent permission promise until resolved, emits events, and rejects double-resolve with CONFLICT", async () => {
    const repo = createMemoryApprovalRepo();
    const events: ApprovalEventRecord[] = [];
    const gate = createApprovalGate({
      repository: repo,
      onEvent: (event) => {
        events.push(event);
      },
      now: () => "2026-12-23T12:00:00.000Z",
    });

    const threadId: ThreadId = ThreadIdSchema.parse("thd-1");
    const turnId: TurnId = TurnIdSchema.parse("turn-1");
    const runId = RunIdSchema.parse("run-1");

    const decisionPromise = gate.requestApproval({
      threadId,
      turnId,
      runId,
      toolName: "shell.exec",
      summary: "Run diagnostic",
      risk: "medium",
      payload: { toolCallId: "tc-1" },
      options: [
        { optionId: "allow_once", name: "Allow once", kind: "allow_once" },
        { optionId: "reject_once", name: "Reject once", kind: "reject_once" },
      ],
    });

    const pending = gate.listPending(threadId);
    expect(pending).toHaveLength(1);
    const approvalId = pending[0]?.id;
    expect(approvalId).toBeDefined();
    if (approvalId === undefined) {
      throw new Error("Expected pending approval");
    }

    const resolved = gate.resolve({
      approvalId,
      decision: "approved_once",
      reason: "Safe command",
    });
    const decision = await decisionPromise;

    expect({
      decision,
      resolvedStatus: resolved.status,
      eventTypes: events.map((entry) => entry.type),
    }).toStrictEqual({
      decision: { outcome: "selected", optionId: "allow_once" },
      resolvedStatus: "approved_once",
      eventTypes: ["approval.requested", "approval.resolved"],
    });

    expect(() => gate.resolve({ approvalId, decision: "denied" })).toThrow(
      DomainError
    );
  });

  it("unblocks pending approvals as cancelled when thread is interrupted and honors approved_session reuse", async () => {
    const repo = createMemoryApprovalRepo();
    const events: ApprovalEventRecord[] = [];
    const gate = createApprovalGate({
      repository: repo,
      onEvent: (event) => {
        events.push(event);
      },
      now: () => "2026-12-23T12:00:00.000Z",
    });

    const threadId = ThreadIdSchema.parse("thd-2");
    const turnId = TurnIdSchema.parse("turn-2");
    const runId = RunIdSchema.parse("run-2");
    const options = [
      { optionId: "allow_once", name: "Allow once", kind: "allow_once" },
      { optionId: "reject_once", name: "Reject once", kind: "reject_once" },
    ];

    const interruptedPromise = gate.requestApproval({
      threadId,
      turnId,
      runId,
      toolName: "git.push",
      summary: "Push branch",
      risk: "high",
      payload: {},
      options,
    });
    gate.cancelPendingForThread(threadId, "Thread interrupted");
    await expect(interruptedPromise).resolves.toStrictEqual({
      outcome: "cancelled",
    });

    const firstSessionReq = gate.requestApproval({
      threadId,
      turnId,
      runId,
      toolName: "fs.read",
      summary: "Read file",
      risk: "low",
      payload: {},
      options,
    });
    const [pending] = gate.listPending(threadId);
    if (pending === undefined) {
      throw new Error("Expected pending session approval");
    }
    gate.resolve({ approvalId: pending.id, decision: "approved_session" });
    await expect(firstSessionReq).resolves.toStrictEqual({
      outcome: "selected",
      optionId: "allow_once",
    });

    const autoApproved = await gate.requestApproval({
      threadId,
      turnId,
      runId,
      toolName: "fs.read",
      summary: "Read second file",
      risk: "low",
      payload: {},
      options,
    });
    expect(autoApproved).toStrictEqual({
      outcome: "selected",
      optionId: "allow_once",
    });
    expect(gate.listPending(threadId)).toHaveLength(0);
  });
});
