import { once } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import type {
  ThreadEvent,
  WsServerControlFrame,
  WsServerEventEnvelope,
} from "@maltor/contract";
import {
  ApprovalListPendingOutputSchema,
  ApprovalRequestSchema,
  ProjectListOutputSchema,
  ProjectSchema,
  ThreadEventSchema,
  ThreadGetOutputSchema,
  ThreadInterruptOutputSchema,
  ThreadListEventsOutputSchema,
  ThreadListOutputSchema,
  ThreadSchema,
  ThreadSendMessageOutputSchema,
  WsServerControlFrameSchema,
} from "@maltor/contract";
import { afterEach, describe, expect, it } from "vitest";
import type { RawData } from "ws";
import { WebSocket } from "ws";
import { z } from "zod";

import type { DaemonHandle } from "#compose/daemon";
import { startDaemon } from "#compose/daemon";

const OrpcEnvelopeSchema = z.object({ json: z.unknown() });
const OrpcErrorEnvelopeSchema = z.object({
  json: z.object({ code: z.string() }),
});

/**
 * Deterministic ACP v1 stdio agent fixture speaking JSON-RPC NDJSON.
 * Exercises real `@maltor/agents` `createAcpV1Driver` + `@maltor/process` spawning.
 */
const FAKE_ACP_AGENT_SOURCE = `
let nextOutgoingId = 2000;
let sessionCounter = 0;
let lineBuffer = "";
const pendingResponses = new Map();
const activePrompts = new Map();

const writeMessage = (msg) => {
  process.stdout.write(JSON.stringify(msg) + "\\n");
};

const sendRequest = (method, params) =>
  new Promise((resolve, reject) => {
    const id = nextOutgoingId++;
    pendingResponses.set(id, { resolve, reject });
    writeMessage({ jsonrpc: "2.0", id, method, params });
  });

const sendUpdate = (sessionId, update) => {
  writeMessage({
    jsonrpc: "2.0",
    method: "session/update",
    params: { sessionId, update },
  });
};

const extractText = (blocks) =>
  Array.isArray(blocks)
    ? blocks
        .filter((b) => b && b.type === "text" && typeof b.text === "string")
        .map((b) => b.text)
        .join("")
    : "";

const handlePrompt = async (id, params) => {
  const { sessionId } = params;
  const prompt = extractText(params.prompt);

  if (prompt.includes("APPROVAL_FLOW")) {
    sendUpdate(sessionId, {
      sessionUpdate: "agent_thought_chunk",
      content: { type: "text", text: "Evaluating command safety" },
    });
    sendUpdate(sessionId, {
      sessionUpdate: "agent_message_chunk",
      content: { type: "text", text: "Checking workspace... " },
    });
    sendUpdate(sessionId, {
      sessionUpdate: "tool_call",
      toolCallId: "tc-diag-1",
      title: "Run diagnostic command",
      status: "in_progress",
      rawInput: { cmd: "uname -a" },
    });

    const decision = await sendRequest("session/request_permission", {
      sessionId,
      toolCall: {
        toolCallId: "tc-diag-1",
        title: "Run diagnostic command",
        status: "pending",
      },
      options: [
        { optionId: "allow_once", name: "Allow once", kind: "allow_once" },
        { optionId: "reject_once", name: "Reject once", kind: "reject_once" },
      ],
    });

    const selectedId =
      decision?.outcome?.outcome === "selected"
        ? decision.outcome.optionId
        : "cancelled";

    sendUpdate(sessionId, {
      sessionUpdate: "tool_call_update",
      toolCallId: "tc-diag-1",
      title: "Run diagnostic command",
      status: selectedId === "allow_once" ? "completed" : "failed",
      rawOutput: { decision: selectedId, exitCode: selectedId === "allow_once" ? 0 : 1 },
    });
    sendUpdate(sessionId, {
      sessionUpdate: "agent_message_chunk",
      content: { type: "text", text: "Done:" + selectedId },
    });
    writeMessage({ jsonrpc: "2.0", id, result: { stopReason: "end_turn" } });
    return;
  }

  if (prompt.includes("CANCEL_APPROVAL")) {
    sendUpdate(sessionId, {
      sessionUpdate: "tool_call",
      toolCallId: "tc-cancel-1",
      title: "Delete temp files",
      status: "in_progress",
      rawInput: { path: "/tmp/example" },
    });

    const cancelled = new Promise((resolve) => {
      activePrompts.set(sessionId, () => resolve("cancelled"));
    });

    const decision = await Promise.race([
      sendRequest("session/request_permission", {
        sessionId,
        toolCall: {
          toolCallId: "tc-cancel-1",
          title: "Delete temp files",
          status: "pending",
        },
        options: [
          { optionId: "allow_once", name: "Allow once", kind: "allow_once" },
          { optionId: "reject_once", name: "Reject once", kind: "reject_once" },
        ],
      }).then((res) => (res?.outcome?.outcome === "cancelled" ? "cancelled" : "end_turn")),
      cancelled,
    ]);

    activePrompts.delete(sessionId);
    writeMessage({ jsonrpc: "2.0", id, result: { stopReason: decision } });
    return;
  }

  sendUpdate(sessionId, {
    sessionUpdate: "agent_message_chunk",
    content: { type: "text", text: "Echo:" + prompt },
  });
  writeMessage({ jsonrpc: "2.0", id, result: { stopReason: "end_turn" } });
};

const handleMessage = (msg) => {
  if (msg.id !== undefined && msg.method === undefined && pendingResponses.has(msg.id)) {
    const pending = pendingResponses.get(msg.id);
    pendingResponses.delete(msg.id);
    if (msg.error) {
      pending.reject(new Error(msg.error.message ?? "RPC error"));
    } else {
      pending.resolve(msg.result);
    }
    return;
  }

  if (msg.method === "initialize") {
    writeMessage({
      jsonrpc: "2.0",
      id: msg.id,
      result: {
        protocolVersion: 1,
        agentInfo: { name: "fake-loop-agent", version: "1.0.0" },
        agentCapabilities: { loadSession: false },
      },
    });
    return;
  }

  if (msg.method === "session/new") {
    sessionCounter += 1;
    writeMessage({
      jsonrpc: "2.0",
      id: msg.id,
      result: { sessionId: "fake-sess-" + sessionCounter },
    });
    return;
  }

  if (msg.method === "session/prompt") {
    void handlePrompt(msg.id, msg.params);
    return;
  }

  if (msg.method === "session/cancel") {
    const cancel = activePrompts.get(msg.params?.sessionId);
    if (cancel) cancel();
  }
};

process.stdin.setEncoding("utf-8");
process.stdin.on("data", (chunk) => {
  lineBuffer += chunk;
  const lines = lineBuffer.split("\\n");
  lineBuffer = lines.pop() ?? "";
  for (const raw of lines) {
    const trimmed = raw.trim();
    if (trimmed.length === 0) continue;
    try {
      handleMessage(JSON.parse(trimmed));
    } catch {
      // Ignore malformed lines in fixture.
    }
  }
});
`;

const activeDaemons: DaemonHandle[] = [];
const activeSockets: WebSocket[] = [];
const tempDirs: string[] = [];

const ignoreError = (): void => {
  // Expected error sink during socket teardown.
};

const makeTempDir = (): string => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "maltor-agent-loop-"));
  tempDirs.push(dir);
  return dir;
};

const rawToString = (raw: RawData): string => {
  if (typeof raw === "string") {
    return raw;
  }
  if (Buffer.isBuffer(raw)) {
    return raw.toString("utf-8");
  }
  if (Array.isArray(raw)) {
    return Buffer.concat(raw).toString("utf-8");
  }
  return Buffer.from(raw).toString("utf-8");
};

interface WsQueue {
  next: (timeoutMs?: number) => Promise<WsServerControlFrame>;
  waitForClose: (timeoutMs?: number) => Promise<void>;
}

const attachQueue = (ws: WebSocket): WsQueue => {
  const buffered: WsServerControlFrame[] = [];

  ws.on("message", (raw: RawData) => {
    buffered.push(
      WsServerControlFrameSchema.parse(JSON.parse(rawToString(raw)))
    );
  });

  const closedPromise = once(ws, "close");

  const pollNext = async (deadline: number): Promise<WsServerControlFrame> => {
    const item = buffered.shift();
    if (item !== undefined) {
      return item;
    }
    if (Date.now() >= deadline) {
      throw new Error("Timed out waiting for WS frame");
    }
    await delay(10);
    return await pollNext(deadline);
  };

  return {
    next: async (timeoutMs = 5000) => await pollNext(Date.now() + timeoutMs),
    waitForClose: async (timeoutMs = 3000) => {
      const winner = await Promise.race([
        closedPromise.then(() => "closed"),
        delay(timeoutMs, "timeout"),
      ]);
      if (winner !== "closed") {
        throw new Error("Timed out waiting for WS close");
      }
    },
  };
};

const connectAndSubscribe = async (
  daemon: DaemonHandle,
  afterSeq?: number
): Promise<{
  ws: WebSocket;
  queue: WsQueue;
  replayed: WsServerEventEnvelope[];
}> => {
  const ws = new WebSocket(daemon.wsUrl, {
    headers: { authorization: `Bearer ${daemon.token}` },
  });
  activeSockets.push(ws);
  const queue = attachQueue(ws);
  await once(ws, "open");

  const authFrame = await queue.next();
  if (authFrame.type !== "auth_ok") {
    throw new Error(`Expected auth_ok, got ${authFrame.type}`);
  }

  ws.send(
    JSON.stringify({
      type: "subscribe",
      channel: "host.status",
      ...(afterSeq === undefined
        ? {}
        : { afterSeq, daemonInstanceId: daemon.daemonInstanceId }),
    })
  );

  const replayed: WsServerEventEnvelope[] = [];
  const collectReplay = async (): Promise<void> => {
    const frame = await queue.next();
    if (frame.type === "replay_complete") {
      return;
    }
    if (frame.type === "event") {
      replayed.push(frame.event);
      await collectReplay();
      return;
    }
    throw new Error(`Unexpected frame during subscribe replay: ${frame.type}`);
  };
  await collectReplay();

  return { ws, queue, replayed };
};

const callRpc = async <T>(
  daemon: DaemonHandle,
  procedurePath: string,
  input: unknown,
  schema: z.ZodType<T>
): Promise<T> => {
  const res = await fetch(`${daemon.baseUrl}/rpc/${procedurePath}`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${daemon.token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ json: input }),
  });
  const body = await res.json();
  if (!res.ok) {
    throw new Error(
      `RPC ${procedurePath} failed (${res.status}): ${JSON.stringify(body)}`
    );
  }
  const envelope = OrpcEnvelopeSchema.parse(body);
  return schema.parse(envelope.json);
};

const callRpcRaw = async (
  daemon: DaemonHandle,
  procedurePath: string,
  input: unknown,
  token?: string
): Promise<{ status: number; json: unknown }> => {
  const res = await fetch(`${daemon.baseUrl}/rpc/${procedurePath}`, {
    method: "POST",
    headers: {
      ...(token === undefined ? {} : { authorization: `Bearer ${token}` }),
      "content-type": "application/json",
    },
    body: JSON.stringify({ json: input }),
  });
  return { status: res.status, json: await res.json() };
};

const collectThreadEventsUntil = async (
  queue: WsQueue,
  stopType: ThreadEvent["type"]
): Promise<{ envelopes: WsServerEventEnvelope[]; events: ThreadEvent[] }> => {
  const envelopes: WsServerEventEnvelope[] = [];
  const events: ThreadEvent[] = [];

  const step = async (): Promise<void> => {
    const frame = await queue.next(5000);
    if (frame.type !== "event") {
      await step();
      return;
    }
    envelopes.push(frame.event);
    const parsed = ThreadEventSchema.parse(frame.event.payload);
    events.push(parsed);
    if (parsed.type === stopType) {
      return;
    }
    await step();
  };

  await step();
  return { envelopes, events };
};

const startDaemonWithFakeAcp = async (): Promise<{
  daemon: DaemonHandle;
  workspaceDir: string;
}> => {
  const dataDir = makeTempDir();
  const workspaceDir = makeTempDir();
  const fixturePath = path.join(dataDir, "fake-acp-loop-agent.mjs");
  fs.writeFileSync(fixturePath, FAKE_ACP_AGENT_SOURCE, "utf-8");

  const daemon = await startDaemon({
    mode: "test",
    dataDir,
    hostStatusIntervalMs: 0,
    wsRingCapacity: 128,
    resolveAgentSpawnSpec: ({ cwd }) => ({
      command: process.execPath,
      args: [fixturePath],
      cwd,
    }),
  });
  activeDaemons.push(daemon);
  return { daemon, workspaceDir };
};

describe("daemon core agent business loop (HTTP oRPC + WS + SQLite + ACP v1)", () => {
  afterEach(async () => {
    while (activeSockets.length > 0) {
      const ws = activeSockets.pop();
      if (ws && ws.readyState !== WebSocket.CLOSED) {
        ws.on("error", ignoreError);
        ws.terminate();
      }
    }
    const daemons = activeDaemons.splice(0);
    await Promise.all(
      daemons.map(async (daemon) => {
        await daemon.stop("test-cleanup");
      })
    );
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir !== undefined) {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
  });

  it("executes project CRUD, idempotent sendMessage, live WS streaming, approval resolution, and afterSeq replay with zero duplicates", async () => {
    const { daemon, workspaceDir } = await startDaemonWithFakeAcp();

    // 1. Auth enforcement + Project CRUD + Thread creation.
    const unauth = await callRpcRaw(daemon, "projects/list", {});
    const createdProject = await callRpc(
      daemon,
      "projects/create",
      { name: "Maltor Core", directories: [workspaceDir] },
      ProjectSchema
    );
    const fetchedProject = await callRpc(
      daemon,
      "projects/get",
      { projectId: createdProject.id },
      ProjectSchema
    );
    const updatedProject = await callRpc(
      daemon,
      "projects/update",
      { projectId: createdProject.id, name: "Maltor Engine" },
      ProjectSchema
    );
    const listedProjects = await callRpc(
      daemon,
      "projects/list",
      {},
      ProjectListOutputSchema
    );
    const thread = await callRpc(
      daemon,
      "threads/create",
      { projectId: createdProject.id, title: "Approval loop test" },
      ThreadSchema
    );
    const listedThreads = await callRpc(
      daemon,
      "threads/list",
      { projectId: createdProject.id },
      ThreadListOutputSchema
    );
    expect({
      unauthStatus: unauth.status,
      fetchedId: fetchedProject.id,
      updatedName: updatedProject.name,
      projectCount: listedProjects.projects.length,
      threadCount: listedThreads.threads.length,
    }).toStrictEqual({
      unauthStatus: 401,
      fetchedId: createdProject.id,
      updatedName: "Maltor Engine",
      projectCount: 1,
      threadCount: 1,
    });

    // 3. Connect WS client 1 and subscribe before triggering agent turn.
    const ws1 = await connectAndSubscribe(daemon);

    const sendRes1 = await callRpc(
      daemon,
      "threads/sendMessage",
      {
        threadId: thread.id,
        idempotencyKey: "idem-turn-1",
        content: "APPROVAL_FLOW",
      },
      ThreadSendMessageOutputSchema
    );

    // Idempotent retry returns the exact same turn/run IDs without starting a second run.
    const sendResRetry = await callRpc(
      daemon,
      "threads/sendMessage",
      {
        threadId: thread.id,
        idempotencyKey: "idem-turn-1",
        content: "APPROVAL_FLOW",
      },
      ThreadSendMessageOutputSchema
    );
    const sendConflict = await callRpcRaw(
      daemon,
      "threads/sendMessage",
      {
        threadId: thread.id,
        idempotencyKey: "idem-turn-1",
        content: "DIFFERENT_PROMPT",
      },
      daemon.token
    );
    expect({
      sameRunId: sendResRetry.runId === sendRes1.runId,
      sameUserTurnId: sendResRetry.userTurn.id === sendRes1.userTurn.id,
      sameAssistantTurnId:
        sendResRetry.assistantTurn.id === sendRes1.assistantTurn.id,
      conflictStatus: sendConflict.status,
      conflictCode: OrpcErrorEnvelopeSchema.parse(sendConflict.json).json.code,
    }).toStrictEqual({
      sameRunId: true,
      sameUserTurnId: true,
      sameAssistantTurnId: true,
      conflictStatus: 409,
      conflictCode: "IDEMPOTENCY_CONFLICT",
    });

    // 4. Receive live streaming events up to approval.requested.
    const beforeApproval = await collectThreadEventsUntil(
      ws1.queue,
      "approval.requested"
    );
    const approvalReqEvent = beforeApproval.events.at(-1);
    const pendingList = await callRpc(
      daemon,
      "approvals/listPending",
      { threadId: thread.id },
      ApprovalListPendingOutputSchema
    );

    expect({
      types: beforeApproval.events.map((event) => event.type),
      pendingCount: pendingList.approvals.length,
    }).toStrictEqual({
      types: [
        "turn.started",
        "thinking.delta",
        "text.delta",
        "tool.call",
        "approval.requested",
      ],
      pendingCount: 1,
    });

    if (approvalReqEvent?.type !== "approval.requested") {
      throw new Error("Expected approval.requested event");
    }

    // 5. Resolve approval and verify tool.result + text.delta + turn.completed flow live over WS.
    const resolvedApproval = await callRpc(
      daemon,
      "approvals/resolve",
      {
        approvalId: approvalReqEvent.payload.approval.id,
        decision: "approved_once",
        reason: "Approved diagnostic",
      },
      ApprovalRequestSchema
    );
    const afterApproval = await collectThreadEventsUntil(
      ws1.queue,
      "turn.completed"
    );

    const turn1EndWsSeq = afterApproval.envelopes.at(-1)?.seq ?? 0;
    const threadAfterTurn1 = await callRpc(
      daemon,
      "threads/get",
      { threadId: thread.id },
      ThreadGetOutputSchema
    );

    expect({
      resolvedStatus: resolvedApproval.status,
      afterTypes: afterApproval.events.map((event) => event.type),
      threadStatus: threadAfterTurn1.thread.status,
      assistantContent: threadAfterTurn1.turns.find(
        (turn) => turn.role === "assistant"
      )?.content,
      pendingAfter: threadAfterTurn1.pendingApprovals.length,
    }).toStrictEqual({
      resolvedStatus: "approved_once",
      afterTypes: [
        "approval.resolved",
        "tool.result",
        "text.delta",
        "turn.completed",
      ],
      threadStatus: "idle",
      assistantContent: "Checking workspace... Done:allow_once",
      pendingAfter: 0,
    });

    // 6. Disconnect WS, trigger Turn 2 while offline, then reconnect with afterSeq cursor!
    ws1.ws.close();
    await ws1.queue.waitForClose();

    await callRpc(
      daemon,
      "threads/sendMessage",
      {
        threadId: thread.id,
        idempotencyKey: "idem-turn-2",
        content: "SECOND_TURN_OFFLINE",
      },
      ThreadSendMessageOutputSchema
    );

    // Wait for Turn 2 to persist its terminal turn.completed event in SQLite.
    const waitTurn2Done = async (deadline: number): Promise<void> => {
      const snapshot = await callRpc(
        daemon,
        "threads/listEvents",
        {
          threadId: thread.id,
          afterSeq: beforeApproval.events.length + afterApproval.events.length,
        },
        ThreadListEventsOutputSchema
      );
      if (snapshot.events.some((event) => event.type === "turn.completed")) {
        return;
      }
      if (Date.now() >= deadline) {
        throw new Error("Timed out waiting for Turn 2 completion");
      }
      await delay(15);
      await waitTurn2Done(deadline);
    };
    await waitTurn2Done(Date.now() + 5000);

    const ws2 = await connectAndSubscribe(daemon, turn1EndWsSeq);
    const replayedThreadEvents = ws2.replayed.map((env) =>
      ThreadEventSchema.parse(env.payload)
    );
    const replayedEventIds = new Set(ws2.replayed.map((env) => env.eventId));
    const replayedWsSeqs = ws2.replayed.map((env) => env.seq);

    const turn1LastDbSeq = afterApproval.events.at(-1)?.seq ?? 0;
    const dbReplay = await callRpc(
      daemon,
      "threads/listEvents",
      { threadId: thread.id, afterSeq: turn1LastDbSeq },
      ThreadListEventsOutputSchema
    );

    expect({
      replayedTypes: replayedThreadEvents.map((event) => event.type),
      allAfterCursor: replayedWsSeqs.every((seq) => seq > turn1EndWsSeq),
      uniqueCount: replayedEventIds.size,
      strictlyMonotonic: replayedWsSeqs.every(
        (seq, idx) => idx === 0 || seq > (replayedWsSeqs[idx - 1] ?? 0)
      ),
      dbReplayTypes: dbReplay.events.map((event) => event.type),
    }).toStrictEqual({
      replayedTypes: ["turn.started", "text.delta", "turn.completed"],
      allAfterCursor: true,
      uniqueCount: 3,
      strictlyMonotonic: true,
      dbReplayTypes: ["turn.started", "text.delta", "turn.completed"],
    });
  });

  it("unblocks a suspended approval gate cleanly when threads.interrupt is called", async () => {
    const { daemon, workspaceDir } = await startDaemonWithFakeAcp();

    const project = await callRpc(
      daemon,
      "projects/create",
      { name: "Interrupt Test", directories: [workspaceDir] },
      ProjectSchema
    );
    const thread = await callRpc(
      daemon,
      "threads/create",
      { projectId: project.id, title: "Interruptible turn" },
      ThreadSchema
    );

    const ws = await connectAndSubscribe(daemon);

    await callRpc(
      daemon,
      "threads/sendMessage",
      {
        threadId: thread.id,
        idempotencyKey: "idem-cancel-1",
        content: "CANCEL_APPROVAL",
      },
      ThreadSendMessageOutputSchema
    );

    await collectThreadEventsUntil(ws.queue, "approval.requested");

    const interrupted = await callRpc(
      daemon,
      "threads/interrupt",
      { threadId: thread.id },
      ThreadInterruptOutputSchema
    );

    const afterInterrupt = await collectThreadEventsUntil(
      ws.queue,
      "turn.completed"
    );
    const pendingAfter = await callRpc(
      daemon,
      "approvals/listPending",
      { threadId: thread.id },
      ApprovalListPendingOutputSchema
    );

    const deletedProject = await callRpc(
      daemon,
      "projects/delete",
      { projectId: project.id },
      z.object({ projectId: z.string(), deleted: z.literal(true) })
    );
    const missingProjectAfterDelete = await callRpcRaw(
      daemon,
      "projects/get",
      { projectId: project.id },
      daemon.token
    );

    expect({
      interrupted: interrupted.interrupted,
      interruptStatus: interrupted.status,
      afterTypes: afterInterrupt.events.map((event) => event.type),
      pendingAfterCount: pendingAfter.approvals.length,
      deleted: deletedProject.deleted,
      statusAfterDelete: missingProjectAfterDelete.status,
    }).toStrictEqual({
      interrupted: true,
      interruptStatus: "interrupted",
      afterTypes: ["approval.resolved", "turn.completed"],
      pendingAfterCount: 0,
      deleted: true,
      statusAfterDelete: 404,
    });
  });
});
