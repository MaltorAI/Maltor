import type {
  HostConnectionState,
  PtyOutputPayload,
  ThreadEvent,
  WsApprovalUpdatedPayload,
} from "@maltor/contract";
import {
  ApprovalIdSchema,
  DaemonInstanceIdSchema,
  EventIdSchema,
  HOST_CONNECTION_STATES,
  HostIdSchema,
  RunIdSchema,
  ThreadIdSchema,
  TurnIdSchema,
} from "@maltor/contract";
import { describe, expect, it } from "vitest";

import type { HostProfile, ResyncReason } from "@/features/hosts";
import { HostConnection, HostStoreRegistry } from "@/features/hosts";

import { FakeClock } from "../../../test/helpers/fake-clock";
import { FakeWebSocket } from "../../../test/helpers/fake-ws";

const HOST_ID = HostIdSchema.parse("diag-host");
const INSTANCE_1 = DaemonInstanceIdSchema.parse(
  "00000000-0000-4000-8000-000000000011"
);
const INSTANCE_2 = DaemonInstanceIdSchema.parse(
  "00000000-0000-4000-8000-000000000022"
);

const PROFILE: HostProfile = {
  hostId: HOST_ID,
  label: "Diagnostic Host",
  baseUrl: "http://127.0.0.1:14310",
  token: "secret-token",
  isLocal: true,
};

const createConnectionHarness = () => {
  const clock = new FakeClock();
  const stores = new HostStoreRegistry();
  const store = stores.getOrCreate(PROFILE);
  const sockets: FakeWebSocket[] = [];
  const observedStates = new Set<HostConnectionState>([store.getState().state]);
  const resyncCalls: { hostId: string; reason: ResyncReason }[] = [];
  let online = true;

  store.subscribe((next) => {
    observedStates.add(next.state);
  });

  const connection = new HostConnection({
    profile: PROFILE,
    store,
    clock,
    isOnline: () => online,
    heartbeatIntervalMs: 1000,
    pongTimeoutMs: 500,
    reconnectBaseDelayMs: 200,
    reconnectMaxDelayMs: 1000,
    maxReconnectAttemptsBeforeUnavailable: 2,
    webSocketFactory: (url) => {
      const ws = new FakeWebSocket(url);
      sockets.push(ws);
      return ws;
    },
    onRequireFullResync: (hostId, reason) => {
      resyncCalls.push({ hostId, reason });
    },
  });

  connection.setFocusMode(true);

  const connectAndAuth = (instanceId = INSTANCE_1): FakeWebSocket => {
    connection.connect();
    const ws = sockets.at(-1);
    if (ws === undefined) {
      throw new Error("Expected socket");
    }
    ws.open();
    ws.emitServerFrame({ type: "auth_ok", daemonInstanceId: instanceId });
    ws.emitServerFrame({
      type: "replay_complete",
      channel: "host.status",
      latestSeq: 5,
    });
    ws.emitServerFrame({
      type: "replay_complete",
      channel: "pty.output",
      latestSeq: 2,
    });
    return ws;
  };

  return {
    clock,
    store,
    sockets,
    observedStates,
    resyncCalls,
    connection,
    connectAndAuth,
    setOnline: (next: boolean) => {
      online = next;
    },
  };
};

describe("HostConnection 8-state machine, replay, resync, and ref-piped PTY", () => {
  it("dispatches pty.output directly to listeners without storing chunks in Zustand", () => {
    const { store, connection, connectAndAuth } = createConnectionHarness();
    const ws = connectAndAuth();
    const receivedPty: PtyOutputPayload[] = [];
    const unsubscribe = connection.onPtyOutput((payload) => {
      receivedPty.push(payload);
    });

    ws.emitServerFrame({
      type: "event",
      event: {
        daemonInstanceId: INSTANCE_1,
        stream: "pty.output",
        seq: 3,
        eventId: EventIdSchema.parse("evt-pty-3"),
        occurredAt: "2026-12-15T10:00:01.000Z",
        type: "pty.output",
        payload: { ptyId: "pty-1", chunk: "hello-pty\r\n" },
      },
    });

    expect(receivedPty).toStrictEqual([
      { ptyId: "pty-1", chunk: "hello-pty\r\n" },
    ]);
    expect(JSON.stringify(store.getState())).not.toContain("hello-pty");
    expect(store.getState().lastSeqByChannel["pty.output"]).toBe(3);

    unsubscribe();
    connection.dispose();
  });

  it("handles degraded heartbeat recovery and lastSeq gap replay across reconnect", () => {
    const { clock, store, sockets, connection, connectAndAuth } =
      createConnectionHarness();
    const ws1 = connectAndAuth();

    clock.advanceBy(1500);
    expect(store.getState().state).toBe("degraded");

    ws1.emitServerFrame({
      type: "pong",
      timestamp: "2026-12-15T10:00:02.000Z",
    });
    expect(store.getState().state).toBe("connected");

    ws1.simulateServerClose(1006, "network-drop");
    clock.advanceBy(200);
    const [, ws2] = sockets;
    ws2?.open();
    ws2?.emitServerFrame({ type: "auth_ok", daemonInstanceId: INSTANCE_1 });

    expect(ws2?.sentFrames).toContainEqual({
      type: "subscribe",
      channel: "host.status",
      lastSeq: 5,
      daemonInstanceId: INSTANCE_1,
    });

    ws2?.emitServerFrame({
      type: "replay_complete",
      channel: "host.status",
      latestSeq: 6,
    });
    expect(store.getState().state).toBe("connected");
    expect(store.getState().lastSeqByChannel["host.status"]).toBe(6);

    connection.dispose();
  });

  it("handles replay_too_old by triggering full resync and clearing stale channel cursor", () => {
    const { store, resyncCalls, connection, connectAndAuth } =
      createConnectionHarness();
    const ws = connectAndAuth();

    ws.emitServerFrame({
      type: "replay_too_old",
      channel: "host.status",
      oldestAvailableSeq: 50,
      latestSeq: 100,
    });

    expect(store.getState().state).toBe("replay-too-old");
    expect(store.getState().lastSeqByChannel["host.status"]).toBeUndefined();
    expect(resyncCalls).toStrictEqual([
      { hostId: HOST_ID, reason: "replay_too_old" },
    ]);
    expect(ws.sentFrames.at(-1)).toStrictEqual({
      type: "subscribe",
      channel: "host.status",
      daemonInstanceId: INSTANCE_1,
    });

    connection.dispose();
  });

  it("handles instance_mismatch by updating daemonInstanceId, clearing stale cursors, and re-subscribing cleanly", () => {
    const { store, resyncCalls, connection, connectAndAuth } =
      createConnectionHarness();
    const ws = connectAndAuth();

    ws.emitServerFrame({
      type: "instance_mismatch",
      expectedDaemonInstanceId: INSTANCE_1,
      actualDaemonInstanceId: INSTANCE_2,
    });

    expect(store.getState().daemonInstanceId).toBe(INSTANCE_2);
    expect(store.getState().lastSeqByChannel).toStrictEqual({});
    expect(resyncCalls).toStrictEqual([
      { hostId: HOST_ID, reason: "instance_mismatch" },
    ]);
    expect(ws.sentFrames.slice(-2)).toStrictEqual([
      {
        type: "subscribe",
        channel: "host.status",
        daemonInstanceId: INSTANCE_2,
      },
      {
        type: "subscribe",
        channel: "pty.output",
        daemonInstanceId: INSTANCE_2,
      },
    ]);

    connection.dispose();
  });

  it("covers all 8 HostConnectionState transitions including offline, host-unavailable, and auth-expired stop", () => {
    const {
      clock,
      store,
      sockets,
      observedStates,
      connection,
      connectAndAuth,
      setOnline,
    } = createConnectionHarness();

    const ws1 = connectAndAuth();
    // Transition to degraded via missed pong.
    clock.advanceBy(1500);
    // Transition to replay-too-old.
    ws1.emitServerFrame({
      type: "replay_too_old",
      channel: "host.status",
      oldestAvailableSeq: 10,
      latestSeq: 20,
    });

    // Transition to offline then reconnect on online.
    setOnline(false);
    connection.notifyOffline();
    setOnline(true);
    connection.notifyOnline();

    // Transition to reconnecting then host-unavailable.
    sockets.at(-1)?.simulateServerClose(1006, "refused-1");
    clock.advanceBy(200);
    sockets.at(-1)?.simulateServerClose(1006, "refused-2");

    // Transition to auth-expired and verify auto-reconnect halts.
    connection.reconnect();
    const authSocket = sockets.at(-1);
    authSocket?.open();
    authSocket?.emitServerFrame({
      type: "auth_error",
      error: {
        code: "UNAUTHORIZED",
        message: "Token revoked",
        retryable: false,
      },
    });

    const countBeforeWait = sockets.length;
    clock.advanceBy(60_000);

    expect(store.getState().state).toBe("auth-expired");
    expect(sockets).toHaveLength(countBeforeWait);
    expect([...observedStates].toSorted()).toStrictEqual(
      [...HOST_CONNECTION_STATES].toSorted()
    );

    connection.dispose();
  });

  it("cancels an in-flight pty.output subscribe when unfocused before replay_complete arrives", () => {
    const { store, sockets, connection } = createConnectionHarness();
    // Start connected in background (unfocused).
    connection.setFocusMode(false);
    connection.connect();
    const ws = sockets.at(-1);
    if (ws === undefined) {
      throw new Error("Expected socket");
    }
    ws.open();
    ws.emitServerFrame({ type: "auth_ok", daemonInstanceId: INSTANCE_1 });
    ws.emitServerFrame({
      type: "replay_complete",
      channel: "host.status",
      latestSeq: 1,
    });

    // Focus host -> sends subscribe("pty.output") (now pending replay_complete).
    connection.setFocusMode(true);
    expect(ws.sentFrames.at(-1)).toStrictEqual({
      type: "subscribe",
      channel: "pty.output",
      daemonInstanceId: INSTANCE_1,
    });

    // Unfocus BEFORE server sends replay_complete("pty.output") -> immediate unsubscribe.
    connection.setFocusMode(false);
    expect(ws.sentFrames.at(-1)).toStrictEqual({
      type: "unsubscribe",
      channel: "pty.output",
    });

    // Stale in-flight replay_complete("pty.output") arrives -> must NOT re-add pty.output.
    const framesBeforeStaleReplay = ws.sentFrames.length;
    ws.emitServerFrame({
      type: "replay_complete",
      channel: "pty.output",
      latestSeq: 4,
    });

    const snapshot = store.getState();
    expect({
      state: snapshot.state,
      subscribedChannels: snapshot.subscribedChannels,
      ptyLastSeq: snapshot.lastSeqByChannel["pty.output"],
    }).toStrictEqual({
      state: "connected",
      subscribedChannels: ["host.status"],
      ptyLastSeq: 4,
    });
    expect(ws.sentFrames.slice(framesBeforeStaleReplay)).toContainEqual({
      type: "unsubscribe",
      channel: "pty.output",
    });

    connection.dispose();
  });

  it("does not re-subscribe pty.output when stale replay_too_old arrives while unfocused", () => {
    const { store, sockets, resyncCalls, connection } =
      createConnectionHarness();
    connection.setFocusMode(false);
    connection.connect();
    const ws = sockets.at(-1);
    if (ws === undefined) {
      throw new Error("Expected socket");
    }
    ws.open();
    ws.emitServerFrame({ type: "auth_ok", daemonInstanceId: INSTANCE_1 });
    ws.emitServerFrame({
      type: "replay_complete",
      channel: "host.status",
      latestSeq: 1,
    });

    connection.setFocusMode(true);
    connection.setFocusMode(false);
    const frameCountBefore = ws.sentFrames.length;

    ws.emitServerFrame({
      type: "replay_too_old",
      channel: "pty.output",
      oldestAvailableSeq: 10,
      latestSeq: 20,
    });

    const emittedAfter = ws.sentFrames.slice(frameCountBefore);
    expect(emittedAfter).not.toContainEqual(
      expect.objectContaining({ type: "subscribe", channel: "pty.output" })
    );
    expect(store.getState().state).toBe("connected");
    expect(store.getState().subscribedChannels).toStrictEqual(["host.status"]);
    expect(resyncCalls).toStrictEqual([]);

    connection.dispose();
  });

  it("dispatches live thread events and approval.updated envelopes while advancing host.status cursor", () => {
    const { store, connection, connectAndAuth } = createConnectionHarness();
    const ws = connectAndAuth();
    const threadEvents: ThreadEvent[] = [];
    const approvalUpdates: WsApprovalUpdatedPayload[] = [];

    const unsubThread = connection.onThreadEvent((event) => {
      threadEvents.push(event);
    });
    const unsubApproval = connection.onApprovalUpdated((payload) => {
      approvalUpdates.push(payload);
    });

    const threadId = ThreadIdSchema.parse("thd-live-1");
    const turnId = TurnIdSchema.parse("turn-live-1");
    const runId = RunIdSchema.parse("run-live-1");
    const approvalId = ApprovalIdSchema.parse("appr-live-1");

    const textEvent: ThreadEvent = {
      id: EventIdSchema.parse("evt-text-1"),
      seq: 1,
      threadId,
      turnId,
      runId,
      type: "text.delta",
      payload: { delta: "Hello from agent" },
      occurredAt: "2026-12-23T12:00:00.000Z",
    };

    const approvalRecord = {
      id: approvalId,
      threadId,
      turnId,
      toolName: "Bash",
      summary: "Run pnpm test",
      risk: "medium" as const,
      payload: { command: "pnpm test" },
      status: "pending" as const,
      createdAt: "2026-12-23T12:00:01.000Z",
      resolvedAt: null,
    };

    const approvalEvent: ThreadEvent = {
      id: EventIdSchema.parse("evt-appr-1"),
      seq: 2,
      threadId,
      turnId,
      runId,
      type: "approval.requested",
      payload: { approval: approvalRecord },
      occurredAt: "2026-12-23T12:00:01.000Z",
    };

    ws.emitServerFrame({
      type: "event",
      event: {
        daemonInstanceId: INSTANCE_1,
        stream: "host.status",
        seq: 6,
        eventId: EventIdSchema.parse("evt-ws-6"),
        occurredAt: "2026-12-23T12:00:00.000Z",
        type: "text.delta",
        payload: textEvent,
      },
    });

    ws.emitServerFrame({
      type: "event",
      event: {
        daemonInstanceId: INSTANCE_1,
        stream: "host.status",
        seq: 7,
        eventId: EventIdSchema.parse("evt-ws-7"),
        occurredAt: "2026-12-23T12:00:01.000Z",
        type: "approval.requested",
        payload: approvalEvent,
      },
    });

    ws.emitServerFrame({
      type: "event",
      event: {
        daemonInstanceId: INSTANCE_1,
        stream: "host.status",
        seq: 8,
        eventId: EventIdSchema.parse("evt-ws-8"),
        occurredAt: "2026-12-23T12:00:02.000Z",
        type: "approval.updated",
        payload: {
          approval: {
            ...approvalRecord,
            status: "approved_once",
            resolvedAt: "2026-12-23T12:00:02.000Z",
          },
        },
      },
    });

    expect({
      threadEventTypes: threadEvents.map((item) => item.type),
      approvalStatuses: approvalUpdates.map((item) => item.approval.status),
      hostStatusSeq: store.getState().lastSeqByChannel["host.status"],
      heartbeatCount: store.getState().heartbeatCount,
    }).toStrictEqual({
      threadEventTypes: ["text.delta", "approval.requested"],
      approvalStatuses: ["pending", "approved_once"],
      hostStatusSeq: 8,
      heartbeatCount: 0,
    });

    unsubThread();
    unsubApproval();
    connection.dispose();
  });
});
