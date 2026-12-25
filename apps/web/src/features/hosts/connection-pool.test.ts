import {
  DaemonInstanceIdSchema,
  EventIdSchema,
  HostIdSchema,
} from "@maltor/contract";
import { QueryClient } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";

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

const createTwoHostHarness = () => {
  const clock = new FakeClock();
  const queryClient = new QueryClient();
  const socketsByUrl = new Map<string, FakeWebSocket[]>();

  const pool = new HostConnectionPool({
    queryClient,
    clock,
    autoBindNetworkEvents: false,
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

  return { pool, queryClient, wsA, wsB };
};

describe("HostConnectionPool multi-host concurrency & isolation", () => {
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

    expect(pool.getSnapshot().hostIds).toStrictEqual([]);
    expect(pool.getActiveHostId()).toBeNull();

    pool.disposeAll();
  });

  it("connects two hosts concurrently with focused vs background channel tiers", () => {
    const { pool, wsA, wsB } = createTwoHostHarness();

    expect(pool.getActiveHostId()).toBe(HOST_A);
    expect(
      wsA.sentFrames
        .filter((frame) => frame.type === "subscribe")
        .map((frame) => frame.channel)
    ).toStrictEqual(["host.status", "pty.output"]);
    expect(
      wsB.sentFrames
        .filter((frame) => frame.type === "subscribe")
        .map((frame) => frame.channel)
    ).toStrictEqual(["host.status"]);
    expect(pool.getHostStore(HOST_A)?.getState().state).toBe("connected");
    expect(pool.getHostStore(HOST_B)?.getState().state).toBe("connected");

    pool.disposeAll();
  });

  it("switches activeHostId without disconnecting Host A and swaps pty.output subscription", () => {
    const { pool, wsA, wsB } = createTwoHostHarness();

    pool.setActiveHost(HOST_B);

    expect(pool.getActiveHostId()).toBe(HOST_B);
    expect(wsA.closed).toBeFalsy();
    expect(wsA.sentFrames.at(-1)).toStrictEqual({
      type: "unsubscribe",
      channel: "pty.output",
    });
    expect(wsB.sentFrames.at(-1)).toMatchObject({
      type: "subscribe",
      channel: "pty.output",
      daemonInstanceId: INSTANCE_B,
    });
    expect(
      pool.getHostStore(HOST_A)?.getState().subscribedChannels
    ).toStrictEqual(["host.status"]);

    pool.disposeAll();
  });

  it("keeps Host A background host.status updates isolated from Host B store and query keys", () => {
    const { pool, wsA } = createTwoHostHarness();
    pool.setActiveHost(HOST_B);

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

    expect(pool.getHostStore(HOST_A)).not.toBe(pool.getHostStore(HOST_B));
    expect(pool.getHostStore(HOST_A)?.getState().heartbeatCount).toBe(1);
    expect(pool.getHostStore(HOST_B)?.getState().heartbeatCount).toBe(0);
    expect(hostQueryKeys.all(HOST_A)).toStrictEqual(["host", HOST_A]);
    expect(hostQueryKeys.all(HOST_B)).toStrictEqual(["host", HOST_B]);

    pool.disposeAll();
  });

  it("removes a host by closing its socket, cleaning its store, and purging only its Query cache", () => {
    const { pool, queryClient, wsA, wsB } = createTwoHostHarness();
    queryClient.setQueryData(hostQueryKeys.info(HOST_A), { host: "A" });
    queryClient.setQueryData(hostQueryKeys.info(HOST_B), { host: "B" });

    pool.removeHost(HOST_A);

    expect(wsA.closed).toBeTruthy();
    expect(wsB.closed).toBeFalsy();
    expect(pool.getHostStore(HOST_A)).toBeUndefined();
    expect(
      queryClient.getQueryData(hostQueryKeys.info(HOST_A))
    ).toBeUndefined();
    expect(queryClient.getQueryData(hostQueryKeys.info(HOST_B))).toStrictEqual({
      host: "B",
    });

    pool.disposeAll();
  });

  it("fans out document visibilitychange to pooled hosts, initializes hidden hosts, and unbinds on disposeAll", () => {
    const windowListeners = new Map<string, Set<() => void>>();
    const documentListeners = new Map<string, Set<() => void>>();
    let visibilityState: "visible" | "hidden" = "visible";

    vi.stubGlobal("window", {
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

    const dispatchVisibilityChange = (nextState: "visible" | "hidden") => {
      visibilityState = nextState;
      for (const listener of documentListeners.get("visibilitychange") ?? []) {
        listener();
      }
    };

    const clock = new FakeClock();
    const socketsByUrl = new Map<string, FakeWebSocket[]>();
    const pool = new HostConnectionPool({
      clock,
      heartbeatIntervalMs: 1000,
      pongTimeoutMs: 500,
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
    const wsA = socketsByUrl.get("ws://127.0.0.1:14310/ws")?.[0];
    if (wsA === undefined) {
      throw new Error("Expected Host A socket");
    }
    wsA.open();
    wsA.emitServerFrame({ type: "auth_ok", daemonInstanceId: INSTANCE_A });
    wsA.emitServerFrame({
      type: "replay_complete",
      channel: "host.status",
      latestSeq: 1,
    });

    // Transition to hidden: Host A suppresses pings, and newly added Host B starts hidden.
    dispatchVisibilityChange("hidden");
    const hostAPingsBeforeWait = wsA.sentFrames.filter(
      (frame) => frame.type === "ping"
    ).length;
    clock.advanceBy(60_000);
    const hostAPingsWhileHidden =
      wsA.sentFrames.filter((frame) => frame.type === "ping").length -
      hostAPingsBeforeWait;
    const hostAStateWhileHidden = pool.getHostStore(HOST_A)?.getState().state;

    pool.addHost({
      hostId: HOST_B,
      label: "Host B",
      baseUrl: "https://remote-b.ts.net:4310",
      token: "token-b",
    });
    const wsB = socketsByUrl.get("wss://remote-b.ts.net:4310/ws")?.[0];
    if (wsB === undefined) {
      throw new Error("Expected Host B socket");
    }
    wsB.open();
    wsB.emitServerFrame({ type: "auth_ok", daemonInstanceId: INSTANCE_B });
    wsB.emitServerFrame({
      type: "replay_complete",
      channel: "host.status",
      latestSeq: 1,
    });

    clock.advanceBy(60_000);
    const hostBPingsWhileHidden = wsB.sentFrames.filter(
      (frame) => frame.type === "ping"
    ).length;

    // Transition back to visible: both pooled connections probe immediately.
    dispatchVisibilityChange("visible");
    const hostAPingsAfterVisible =
      wsA.sentFrames.filter((frame) => frame.type === "ping").length -
      hostAPingsBeforeWait;
    const hostBPingsAfterVisible = wsB.sentFrames.filter(
      (frame) => frame.type === "ping"
    ).length;

    // disposeAll cleans up document visibilitychange and window network listeners with zero leaks.
    pool.disposeAll();

    expect({
      hostAPingsWhileHidden,
      hostAStateWhileHidden,
      hostBPingsWhileHidden,
      hostAPingsAfterVisible,
      hostBPingsAfterVisible,
      remainingListeners: {
        visibilitychange: documentListeners.get("visibilitychange")?.size ?? 0,
        online: windowListeners.get("online")?.size ?? 0,
        offline: windowListeners.get("offline")?.size ?? 0,
      },
    }).toStrictEqual({
      hostAPingsWhileHidden: 0,
      hostAStateWhileHidden: "connected",
      hostBPingsWhileHidden: 0,
      hostAPingsAfterVisible: 1,
      hostBPingsAfterVisible: 1,
      remainingListeners: {
        visibilitychange: 0,
        online: 0,
        offline: 0,
      },
    });
  });
});
