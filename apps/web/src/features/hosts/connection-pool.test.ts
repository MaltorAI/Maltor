import type {
  PtyOutputPayload,
  ThreadEvent,
  WsApprovalUpdatedPayload,
} from "@maltor/contract";
import {
  DaemonInstanceIdSchema,
  EventIdSchema,
  HostIdSchema,
  ThreadIdSchema,
  TurnIdSchema,
} from "@maltor/contract";
import { QueryClient } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { ResyncReason } from "@/features/hosts";
import {
  bootstrapInitialHosts,
  HostConnectionPool,
  hostQueryKeys,
} from "@/features/hosts";

import { FakeClock } from "../../../test/helpers/fake-clock";
import { FakeWebSocket } from "../../../test/helpers/fake-ws";

const HOST_A = HostIdSchema.parse("host-a");
const HOST_B = HostIdSchema.parse("host-b");
const INSTANCE_A = DaemonInstanceIdSchema.parse(
  "00000000-0000-4000-8000-00000000000a"
);
const INSTANCE_B = DaemonInstanceIdSchema.parse(
  "00000000-0000-4000-8000-00000000000b"
);
const INSTANCE_A_RESTARTED = DaemonInstanceIdSchema.parse(
  "00000000-0000-4000-8000-0000000000aa"
);

const addMockListener = (
  map: Map<string, Set<() => void>>,
  type: string,
  listener: () => void
) => {
  const set = map.get(type) ?? new Set<() => void>();
  set.add(listener);
  map.set(type, set);
};

const removeMockListener = (
  map: Map<string, Set<() => void>>,
  type: string,
  listener: () => void
) => {
  map.get(type)?.delete(listener);
};

const dispatchMockListeners = (
  map: Map<string, Set<() => void>>,
  type: string
): void => {
  for (const listener of map.get(type) ?? []) {
    listener();
  }
};

const createTwoHostHarness = (options?: {
  onInvalidateHostCache?: (hostId: string, reason: ResyncReason) => void;
}) => {
  const clock = new FakeClock();
  const queryClient = new QueryClient();
  const socketsByUrl = new Map<string, FakeWebSocket[]>();

  const pool = new HostConnectionPool({
    queryClient,
    clock,
    autoBindNetworkEvents: false,
    ...(options?.onInvalidateHostCache === undefined
      ? {}
      : { onInvalidateHostCache: options.onInvalidateHostCache }),
    webSocketFactory: (url) => {
      const ws = new FakeWebSocket(url);
      const list = socketsByUrl.get(url) ?? [];
      list.push(ws);
      socketsByUrl.set(url, list);
      return ws;
    },
  });

  pool.addHost({
    hostId: HOST_A,
    label: "Host A",
    baseUrl: "http://127.0.0.1:14310",
    token: "token-a",
    isLocal: true,
  });
  pool.addHost({
    hostId: HOST_B,
    label: "Host B",
    baseUrl: "https://remote-b.ts.net:4310",
    token: "token-b",
  });

  const wsA = socketsByUrl.get("ws://127.0.0.1:14310/ws")?.[0];
  const wsB = socketsByUrl.get("wss://remote-b.ts.net:4310/ws")?.[0];
  if (wsA === undefined || wsB === undefined) {
    throw new Error("Expected both sockets to be created");
  }

  wsA.open();
  wsB.open();
  wsA.emitServerFrame({ type: "auth_ok", daemonInstanceId: INSTANCE_A });
  wsB.emitServerFrame({ type: "auth_ok", daemonInstanceId: INSTANCE_B });
  wsA.emitServerFrame({
    type: "replay_complete",
    channel: "host.status",
    latestSeq: 1,
  });
  wsA.emitServerFrame({
    type: "replay_complete",
    channel: "pty.output",
    latestSeq: 0,
  });
  wsB.emitServerFrame({
    type: "replay_complete",
    channel: "host.status",
    latestSeq: 1,
  });

  return { pool, queryClient, wsA, wsB, clock, socketsByUrl };
};

const countPings = (ws: FakeWebSocket): number =>
  ws.sentFrames.filter((f) => f.type === "ping").length;

const createLifecycleHarness = (options: {
  pingIntervalMs: number;
  pongTimeoutMs: number;
}) => {
  const windowListeners = new Map<string, Set<() => void>>();
  const documentListeners = new Map<string, Set<() => void>>();
  const focusListeners = new Set<(focused: boolean) => void>();
  let visibilityState: "visible" | "hidden" = "visible";

  vi.stubGlobal("window", {
    __MALTOR_DESKTOP__: {
      onWindowFocusChange: (listener: (focused: boolean) => void) => {
        focusListeners.add(listener);
        return () => {
          focusListeners.delete(listener);
        };
      },
    },
    addEventListener: (type: string, listener: () => void) => {
      addMockListener(windowListeners, type, listener);
    },
    removeEventListener: (type: string, listener: () => void) => {
      removeMockListener(windowListeners, type, listener);
    },
  });
  vi.stubGlobal("document", {
    get visibilityState() {
      return visibilityState;
    },
    addEventListener: (type: string, listener: () => void) => {
      addMockListener(documentListeners, type, listener);
    },
    removeEventListener: (type: string, listener: () => void) => {
      removeMockListener(documentListeners, type, listener);
    },
  });

  const clock = new FakeClock();
  const sockets: FakeWebSocket[] = [];
  const pool = new HostConnectionPool({
    clock,
    pingIntervalMs: options.pingIntervalMs,
    pongTimeoutMs: options.pongTimeoutMs,
    webSocketFactory: (url) => {
      const ws = new FakeWebSocket(url);
      sockets.push(ws);
      return ws;
    },
  });

  pool.addHost({
    hostId: HOST_A,
    label: "Host A",
    baseUrl: "http://127.0.0.1:14310",
    token: "token-a",
    isLocal: true,
  });
  const [ws1] = sockets;
  if (ws1 === undefined) {
    throw new Error("Expected Host A socket");
  }
  ws1.open();
  ws1.emitServerFrame({ type: "auth_ok", daemonInstanceId: INSTANCE_A });

  return {
    pool,
    clock,
    sockets,
    ws1,
    windowListeners,
    documentListeners,
    focusListeners,
    setVisibility: (next: "visible" | "hidden") => {
      visibilityState = next;
    },
    emitDesktopFocus: (focused: boolean) => {
      for (const listener of focusListeners) {
        listener(focused);
      }
    },
  };
};

describe("HostConnectionPool web adapter", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("ignores URL query-string hostUrl and token credentials during bootstrap", async () => {
    vi.stubGlobal("window", {
      location: {
        search:
          "?hostUrl=http%3A%2F%2F127.0.0.1%3A14310&token=leaked-query-token&label=Leaked",
      },
    });

    const pool = new HostConnectionPool({
      autoBindNetworkEvents: false,
      webSocketFactory: (url) => new FakeWebSocket(url),
    });

    await bootstrapInitialHosts(pool);

    expect({
      hostIds: pool.getSnapshot().hostIds,
      activeHostId: pool.getActiveHostId(),
    }).toStrictEqual({
      hostIds: [],
      activeHostId: null,
    });

    pool.disposeAll();
  });

  it("syncs granular HostStoreRegistry slices, isolates background updates, and avoids duplicate re-renders", () => {
    const { pool, wsA, wsB } = createTwoHostHarness();
    const hostBNotifications = vi.fn<() => void>();
    pool.getHostStore(HOST_B)?.subscribe(hostBNotifications);

    pool.setActiveHost(HOST_B);
    const hostBCallsAfterSwitch = hostBNotifications.mock.calls.length;

    wsA.emitServerFrame({
      type: "event",
      event: {
        daemonInstanceId: INSTANCE_A,
        stream: "host.status",
        seq: 2,
        eventId: EventIdSchema.parse("evt-a-2"),
        occurredAt: "2026-12-15T10:00:00.000Z",
        type: "host.status",
        payload: {
          activeRuns: 3,
          pendingApprovals: 1,
          uptimeMs: 42_000,
        },
      },
    });

    expect({
      activeHostId: pool.getActiveHostId(),
      wsAClosed: wsA.closed,
      wsALastFrame: wsA.sentFrames.at(-1),
      wsBLastFrame: wsB.sentFrames.at(-1),
      distinctStores: pool.getHostStore(HOST_A) !== pool.getHostStore(HOST_B),
      hostAHeartbeats: pool.getHostStore(HOST_A)?.getState().heartbeatCount,
      hostBHeartbeats: pool.getHostStore(HOST_B)?.getState().heartbeatCount,
      hostBExtraNotifications:
        hostBNotifications.mock.calls.length - hostBCallsAfterSwitch,
    }).toStrictEqual({
      activeHostId: HOST_B,
      wsAClosed: false,
      wsALastFrame: { type: "unsubscribe", channel: "pty.output" },
      wsBLastFrame: {
        type: "subscribe",
        channel: "pty.output",
        daemonInstanceId: INSTANCE_B,
      },
      distinctStores: true,
      hostAHeartbeats: 1,
      hostBHeartbeats: 0,
      hostBExtraNotifications: 0,
    });

    pool.disposeAll();
  });

  it("preserves existing connection when addHost is called with an existing hostId", () => {
    const { pool, wsA } = createTwoHostHarness();
    pool.setActiveHost(HOST_B);

    pool.addHost(
      {
        hostId: HOST_A,
        label: "Host A duplicate",
        baseUrl: "http://127.0.0.1:14310",
        token: "token-a",
        isLocal: true,
      },
      { activate: true }
    );

    expect({
      wsAClosed: wsA.closed,
      activeHostId: pool.getActiveHostId(),
    }).toStrictEqual({
      wsAClosed: false,
      activeHostId: HOST_A,
    });

    pool.disposeAll();
  });

  it("removes a host by closing its socket, cleaning its store, and purging only its Query cache", () => {
    const { pool, queryClient, wsA, wsB } = createTwoHostHarness();
    queryClient.setQueryData(hostQueryKeys.info(HOST_A), { host: "A" });
    queryClient.setQueryData(hostQueryKeys.info(HOST_B), { host: "B" });

    pool.removeHost(HOST_A);

    expect({
      wsAClosed: wsA.closed,
      wsBClosed: wsB.closed,
      removedStore: pool.getHostStore(HOST_A),
      hostIds: pool.getSnapshot().hostIds,
      activeHostId: pool.getActiveHostId(),
      hostACache: queryClient.getQueryData(hostQueryKeys.info(HOST_A)),
      hostBCache: queryClient.getQueryData(hostQueryKeys.info(HOST_B)),
    }).toStrictEqual({
      wsAClosed: true,
      wsBClosed: false,
      removedStore: undefined,
      hostIds: [HOST_B],
      activeHostId: HOST_B,
      hostACache: undefined,
      hostBCache: { host: "B" },
    });

    pool.disposeAll();
  });

  it("invalidates TanStack Query host cache and fires onInvalidateHostCache on replay_too_old and instance_mismatch", () => {
    const resyncEvents: { hostId: string; reason: ResyncReason }[] = [];
    const { pool, queryClient, wsA, wsB } = createTwoHostHarness({
      onInvalidateHostCache: (hostId, reason) => {
        resyncEvents.push({ hostId, reason });
      },
    });
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");

    wsA.emitServerFrame({
      type: "replay_too_old",
      channel: "host.status",
      oldestAvailableSeq: 10,
      latestSeq: 20,
    });
    wsB.emitServerFrame({
      type: "instance_mismatch",
      expectedDaemonInstanceId: INSTANCE_B,
      actualDaemonInstanceId: INSTANCE_A_RESTARTED,
    });

    expect({
      resyncEvents,
      invalidatedKeys: invalidateSpy.mock.calls.map(([arg]) => arg?.queryKey),
      hostAResyncReason: pool.getHostStore(HOST_A)?.getState().lastResyncReason,
      hostBInstanceId: pool.getHostStore(HOST_B)?.getState().daemonInstanceId,
    }).toStrictEqual({
      resyncEvents: [
        { hostId: HOST_A, reason: "replay_too_old" },
        { hostId: HOST_B, reason: "instance_mismatch" },
      ],
      invalidatedKeys: [hostQueryKeys.all(HOST_A), hostQueryKeys.all(HOST_B)],
      hostAResyncReason: "replay_too_old",
      hostBInstanceId: INSTANCE_A_RESTARTED,
    });

    pool.disposeAll();
  });

  it("filters onPtyOutput, onThreadEvent, and onApprovalUpdated strictly by hostId", () => {
    const { pool, wsA, wsB } = createTwoHostHarness();
    const ptyA: PtyOutputPayload[] = [];
    const threadA: ThreadEvent[] = [];
    const approvalsB: WsApprovalUpdatedPayload[] = [];

    const unsubPty = pool.onPtyOutput(HOST_A, (payload) => {
      ptyA.push(payload);
    });
    const unsubThread = pool.onThreadEvent(HOST_A, (event) => {
      threadA.push(event);
    });
    const unsubApproval = pool.onApprovalUpdated(HOST_B, (payload) => {
      approvalsB.push(payload);
    });

    wsA.emitServerFrame({
      type: "event",
      event: {
        daemonInstanceId: INSTANCE_A,
        stream: "pty.output",
        seq: 1,
        eventId: EventIdSchema.parse("evt-pty-a"),
        occurredAt: "2026-12-26T10:00:00.000Z",
        type: "pty.output",
        payload: { ptyId: "pty-a", chunk: "from-a" },
      },
    });
    wsB.emitServerFrame({
      type: "event",
      event: {
        daemonInstanceId: INSTANCE_B,
        stream: "pty.output",
        seq: 1,
        eventId: EventIdSchema.parse("evt-pty-b"),
        occurredAt: "2026-12-26T10:00:01.000Z",
        type: "pty.output",
        payload: { ptyId: "pty-b", chunk: "from-b" },
      },
    });

    const threadId = ThreadIdSchema.parse("thd-1");
    const turnId = TurnIdSchema.parse("turn-1");
    wsA.emitServerFrame({
      type: "event",
      event: {
        daemonInstanceId: INSTANCE_A,
        stream: "host.status",
        seq: 2,
        eventId: EventIdSchema.parse("evt-thd-a"),
        occurredAt: "2026-12-26T10:00:02.000Z",
        type: "text.delta",
        payload: {
          id: "evt-thd-a",
          seq: 1,
          threadId,
          turnId,
          runId: null,
          occurredAt: "2026-12-26T10:00:02.000Z",
          type: "text.delta",
          payload: { delta: "hi-a" },
        },
      },
    });
    wsB.emitServerFrame({
      type: "event",
      event: {
        daemonInstanceId: INSTANCE_B,
        stream: "host.status",
        seq: 2,
        eventId: EventIdSchema.parse("evt-appr-b"),
        occurredAt: "2026-12-26T10:00:03.000Z",
        type: "approval.updated",
        payload: {
          approval: {
            id: "appr-b",
            threadId,
            turnId,
            toolName: "Bash",
            summary: "test",
            risk: "low",
            payload: {},
            status: "approved_once",
            createdAt: "2026-12-26T10:00:03.000Z",
            resolvedAt: "2026-12-26T10:00:03.000Z",
          },
        },
      },
    });

    expect({
      ptyA,
      storeContainsPtyChunk: JSON.stringify(
        pool.getHostStore(HOST_A)?.getState()
      ).includes("from-a"),
      threadEventTypes: threadA.map((item) => item.type),
      approvalIds: approvalsB.map((item) => item.approval.id),
    }).toStrictEqual({
      ptyA: [{ ptyId: "pty-a", chunk: "from-a" }],
      storeContainsPtyChunk: false,
      threadEventTypes: ["text.delta"],
      approvalIds: ["appr-b"],
    });

    unsubPty();
    unsubThread();
    unsubApproval();
    pool.disposeAll();
  });

  it("forwards browser online/offline, visibilitychange, pageshow, and desktop focus changes and cleans up on disposeAll", () => {
    const h = createLifecycleHarness({
      pingIntervalMs: 1000,
      pongTimeoutMs: 500,
    });
    h.ws1.emitServerFrame({
      type: "replay_complete",
      channel: "host.status",
      latestSeq: 1,
    });

    // Losing desktop focus must NOT suspend heartbeats while document remains visible.
    h.emitDesktopFocus(false);
    const pingsBeforeBlurWait = countPings(h.ws1);
    h.clock.advanceBy(1000);
    const pingsAfterBlurWait = countPings(h.ws1) - pingsBeforeBlurWait;
    h.ws1.emitServerFrame({
      type: "pong",
      timestamp: "2026-12-26T10:00:00.000Z",
    });

    // Hidden suppresses pings; desktop focus regain triggers catch-up ping immediately.
    h.setVisibility("hidden");
    dispatchMockListeners(h.documentListeners, "visibilitychange");
    const pingsBeforeHiddenWait = countPings(h.ws1);
    h.clock.advanceBy(10_000);
    const pingsWhileHidden = countPings(h.ws1) - pingsBeforeHiddenWait;

    h.emitDesktopFocus(true);
    const pingsAfterDesktopFocus = countPings(h.ws1) - pingsBeforeHiddenWait;

    // Visibility hide -> pageshow restore also triggers catch-up ping.
    h.setVisibility("hidden");
    dispatchMockListeners(h.documentListeners, "visibilitychange");
    const pingsBeforePageShow = countPings(h.ws1);
    h.setVisibility("visible");
    dispatchMockListeners(h.windowListeners, "pageshow");
    const pingsAfterPageShow = countPings(h.ws1) - pingsBeforePageShow;

    // offline -> online transitions state cleanly.
    dispatchMockListeners(h.windowListeners, "offline");
    const stateOffline = h.pool.getHostStore(HOST_A)?.getState().state;
    dispatchMockListeners(h.windowListeners, "online");
    const stateReconnecting = h.pool.getHostStore(HOST_A)?.getState().state;

    h.pool.disposeAll();

    expect({
      pingsAfterBlurWait,
      pingsWhileHidden,
      pingsAfterDesktopFocus,
      pingsAfterPageShow,
      stateOffline,
      stateReconnecting,
      remainingListeners: {
        visibilitychange:
          h.documentListeners.get("visibilitychange")?.size ?? 0,
        pageshow: h.windowListeners.get("pageshow")?.size ?? 0,
        online: h.windowListeners.get("online")?.size ?? 0,
        offline: h.windowListeners.get("offline")?.size ?? 0,
        desktopFocus: h.focusListeners.size,
      },
    }).toStrictEqual({
      pingsAfterBlurWait: 1,
      pingsWhileHidden: 0,
      pingsAfterDesktopFocus: 1,
      pingsAfterPageShow: 1,
      stateOffline: "offline",
      stateReconnecting: "connecting",
      remainingListeners: {
        visibilitychange: 0,
        pageshow: 0,
        online: 0,
        offline: 0,
        desktopFocus: 0,
      },
    });
  });

  it("wakes connected and backoff-waiting hosts on desktop focus regain and pageshow while visibilityState stays visible", () => {
    const h = createLifecycleHarness({
      pingIntervalMs: 10_000,
      pongTimeoutMs: 2000,
    });

    // Window focus regain while visibilityState remained "visible": immediate ping probe.
    const pingsBeforeFocus = countPings(h.ws1);
    h.emitDesktopFocus(true);
    const pingsAfterFocus = countPings(h.ws1) - pingsBeforeFocus;
    h.ws1.emitServerFrame({
      type: "pong",
      timestamp: "2026-12-26T10:00:01.000Z",
    });

    // pageshow while visibilityState remained "visible": immediate ping probe.
    const pingsBeforePageShow = countPings(h.ws1);
    dispatchMockListeners(h.windowListeners, "pageshow");
    const pingsAfterPageShow = countPings(h.ws1) - pingsBeforePageShow;

    // Backoff-waiting socket woken by desktop focus regain while visibilityState remained "visible".
    h.ws1.close();
    const socketsBeforeFocusReconnect = h.sockets.length;
    h.emitDesktopFocus(true);
    const afterFocusReconnect = {
      state: h.pool.getHostStore(HOST_A)?.getState().state,
      reconnectAttempt: h.pool.getHostStore(HOST_A)?.getState()
        .reconnectAttempt,
      openedSockets: h.sockets.length - socketsBeforeFocusReconnect,
    };

    // Backoff-waiting socket woken by pageshow while visibilityState remained "visible".
    h.sockets.at(-1)?.close();
    const socketsBeforePageShowReconnect = h.sockets.length;
    dispatchMockListeners(h.windowListeners, "pageshow");
    const afterPageShowReconnect = {
      state: h.pool.getHostStore(HOST_A)?.getState().state,
      reconnectAttempt: h.pool.getHostStore(HOST_A)?.getState()
        .reconnectAttempt,
      openedSockets: h.sockets.length - socketsBeforePageShowReconnect,
    };

    h.pool.disposeAll();

    expect({
      pingsAfterFocus,
      pingsAfterPageShow,
      afterFocusReconnect,
      afterPageShowReconnect,
    }).toStrictEqual({
      pingsAfterFocus: 1,
      pingsAfterPageShow: 1,
      afterFocusReconnect: {
        state: "connecting",
        reconnectAttempt: 0,
        openedSockets: 1,
      },
      afterPageShowReconnect: {
        state: "connecting",
        reconnectAttempt: 0,
        openedSockets: 1,
      },
    });
  });
});
