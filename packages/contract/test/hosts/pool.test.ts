import { describe, expect, it } from "vitest";

import {
  zSystemEchoInput,
  zThreadSendMessageInput,
} from "../../src/generated/zod.gen";
import type {
  CancelTimer,
  ConnectionClock,
  FetchFn,
  HostLiveState,
  HostProfile,
  ResyncReason,
  WebSocketCloseEventLike,
  WebSocketEventMapLike,
  WebSocketLike,
} from "../../src/hosts";
import {
  ContractClientError,
  createHostApiClient,
  createIdempotencyKey,
  deriveWebSocketUrl,
  HostConnectionPool,
} from "../../src/hosts";
import {
  ApprovalIdSchema,
  DaemonInstanceIdSchema,
  EventIdSchema,
  HostIdSchema,
  IdempotencyKeySchema,
  ProjectIdSchema,
  RunIdSchema,
  ThreadIdSchema,
  TurnIdSchema,
} from "../../src/ids";
import type {
  ApprovalRequest,
  PtyOutputPayload,
  ThreadEvent,
  WsApprovalUpdatedPayload,
} from "../../src/index";

const HOST_A_ID = HostIdSchema.parse("host-a");
const HOST_B_ID = HostIdSchema.parse("host-b");
const DAEMON_A_1 = DaemonInstanceIdSchema.parse("daemon-a-1");
const DAEMON_A_2 = DaemonInstanceIdSchema.parse("daemon-a-2");
const DAEMON_B_1 = DaemonInstanceIdSchema.parse("daemon-b-1");

const isFrameType = (frame: unknown, type: string): boolean =>
  typeof frame === "object" &&
  frame !== null &&
  "type" in frame &&
  frame.type === type;

const isPingFrame = (frame: unknown): boolean => isFrameType(frame, "ping");

const DEFAULT_STATUS_PAYLOAD = {
  activeRuns: 0,
  pendingApprovals: 0,
  uptimeMs: 100,
};

const isPtySubscribeFrame = (frame: unknown): boolean =>
  typeof frame === "object" &&
  frame !== null &&
  "type" in frame &&
  frame.type === "subscribe" &&
  "channel" in frame &&
  frame.channel === "pty.output";

const openAndAuth = (
  socket: FakeWebSocket | undefined,
  daemonInstanceId: string
): void => {
  socket?.emitOpen();
  socket?.emitJson({ type: "auth_ok", daemonInstanceId });
};

const statusEventFrame = (
  daemonInstanceId: string,
  seq: number,
  eventId: string,
  payload = DEFAULT_STATUS_PAYLOAD
) => ({
  type: "event",
  event: {
    daemonInstanceId,
    stream: "host.status",
    seq,
    eventId: EventIdSchema.parse(eventId),
    occurredAt: "2026-12-26T00:00:01Z",
    type: "host.status",
    payload,
  },
});

const ptyEventFrame = (
  daemonInstanceId: string,
  seq: number,
  eventId: string,
  ptyId: string,
  chunk: string
) => ({
  type: "event",
  event: {
    daemonInstanceId,
    stream: "pty.output",
    seq,
    eventId: EventIdSchema.parse(eventId),
    occurredAt: "2026-12-26T00:00:02Z",
    type: "pty.output",
    payload: { ptyId, chunk },
  },
});

const countFrames = (
  socket: FakeWebSocket | undefined,
  predicate: (frame: unknown) => boolean
): number => socket?.sentFrames.filter(predicate).length ?? 0;

interface ScheduledTimer {
  id: number;
  runAt: number;
  intervalMs: number | null;
  callback: () => void;
  active: boolean;
}

interface FakeClock extends ConnectionClock {
  advanceBy: (deltaMs: number) => void;
  activeTimerCount: () => number;
}

const createFakeClock = (): FakeClock => {
  let currentMs = 1_700_000_000_000;
  let nextId = 1;
  const timers = new Map<number, ScheduledTimer>();

  const schedule = (
    callback: () => void,
    delayMs: number,
    intervalMs: number | null
  ): CancelTimer => {
    const id = nextId;
    nextId += 1;
    timers.set(id, {
      id,
      runAt: currentMs + delayMs,
      intervalMs,
      callback,
      active: true,
    });
    return () => {
      const timer = timers.get(id);
      if (timer !== undefined) {
        timer.active = false;
        timers.delete(id);
      }
    };
  };

  return {
    now: () => currentMs,
    setTimeout: (callback, delayMs) => schedule(callback, delayMs, null),
    setInterval: (callback, intervalMs) =>
      schedule(callback, intervalMs, intervalMs),
    advanceBy: (deltaMs) => {
      const targetMs = currentMs + deltaMs;
      while (true) {
        let nextDue: ScheduledTimer | null = null;
        for (const timer of timers.values()) {
          if (!timer.active || timer.runAt > targetMs) {
            continue;
          }
          if (
            nextDue === null ||
            timer.runAt < nextDue.runAt ||
            (timer.runAt === nextDue.runAt && timer.id < nextDue.id)
          ) {
            nextDue = timer;
          }
        }
        if (nextDue === null) {
          break;
        }
        currentMs = nextDue.runAt;
        if (nextDue.intervalMs === null) {
          nextDue.active = false;
          timers.delete(nextDue.id);
        } else {
          nextDue.runAt = currentMs + nextDue.intervalMs;
        }
        nextDue.callback();
      }
      currentMs = targetMs;
    },
    activeTimerCount: () => timers.size,
  };
};

type ListenerMap = {
  [K in keyof WebSocketEventMapLike]: Set<
    (event: WebSocketEventMapLike[K]) => void
  >;
};

interface FakeWebSocket extends WebSocketLike {
  readonly url: string;
  readonly sentFrames: unknown[];
  readonly closeCalls: { code?: number; reason?: string }[];
  emitOpen: () => void;
  emitRawMessage: (data: unknown) => void;
  emitJson: (frame: unknown) => void;
  emitClose: (event?: WebSocketCloseEventLike) => void;
  listenerCount: () => number;
}

const createFakeWebSocket = (url: string): FakeWebSocket => {
  let readyState = 0;
  const sentFrames: unknown[] = [];
  const closeCalls: { code?: number; reason?: string }[] = [];
  const listeners: ListenerMap = {
    open: new Set(),
    message: new Set(),
    error: new Set(),
    close: new Set(),
  };

  return {
    get readyState() {
      return readyState;
    },
    url,
    sentFrames,
    closeCalls,
    send: (data) => {
      sentFrames.push(JSON.parse(data));
    },
    close: (code, reason) => {
      closeCalls.push({
        ...(code === undefined ? {} : { code }),
        ...(reason === undefined ? {} : { reason }),
      });
      readyState = 3;
    },
    addEventListener: (type, listener) => {
      listeners[type].add(listener);
    },
    removeEventListener: (type, listener) => {
      listeners[type].delete(listener);
    },
    emitOpen: () => {
      readyState = 1;
      for (const listener of listeners.open) {
        listener({});
      }
    },
    emitRawMessage: (data) => {
      for (const listener of listeners.message) {
        listener({ data });
      }
    },
    emitJson: (frame) => {
      const encoded = JSON.stringify(frame);
      for (const listener of listeners.message) {
        listener({ data: encoded });
      }
    },
    emitClose: (event = {}) => {
      readyState = 3;
      for (const listener of listeners.close) {
        listener(event);
      }
    },
    listenerCount: () =>
      listeners.open.size +
      listeners.message.size +
      listeners.error.size +
      listeners.close.size,
  };
};

const createPoolHarness = (
  extraOptions: Partial<
    ConstructorParameters<typeof HostConnectionPool>[0]
  > = {}
) => {
  const clock = createFakeClock();
  const sockets: FakeWebSocket[] = [];
  const pool = new HostConnectionPool({
    clock,
    webSocketFactory: (url) => {
      const socket = createFakeWebSocket(url);
      sockets.push(socket);
      return socket;
    },
    ...extraOptions,
  });
  return { clock, sockets, pool };
};

const makeProfile = (overrides: Partial<HostProfile> = {}): HostProfile => ({
  hostId: HOST_A_ID,
  label: "Local Host",
  baseUrl: "http://127.0.0.1:4310/",
  token: "secret-token-a",
  isLocal: true,
  ...overrides,
});

const jsonResponse = (body: unknown, status = 200): Response =>
  Response.json(body, { status });

const createRecordedFetch = (
  handler: (request: Request) => Response | Promise<Response>
) => {
  const requests: {
    url: string;
    method: string;
    authorization: string | null;
    body: unknown;
  }[] = [];

  const fetchImpl: FetchFn = async (input, init) => {
    const request = input instanceof Request ? input : new Request(input, init);
    const cloned = request.clone();
    const rawBody = await cloned.text();
    let parsedBody: unknown;
    if (rawBody.length > 0) {
      parsedBody = JSON.parse(rawBody);
    }
    requests.push({
      url: request.url,
      method: request.method,
      authorization: request.headers.get("authorization"),
      body: parsedBody,
    });
    return await handler(request);
  };

  return { fetchImpl, requests };
};

const emitSampleMultiHostEvents = (
  sockA: FakeWebSocket,
  sockB: FakeWebSocket,
  approval: ApprovalRequest
): void => {
  sockA.emitJson(
    statusEventFrame(DAEMON_A_1, 4, "evt-status-4", {
      activeRuns: 2,
      pendingApprovals: 1,
      uptimeMs: 12_345,
    })
  );
  // Out-of-order lower seq must be dropped and never regress lastSeqByChannel.
  sockA.emitJson(
    statusEventFrame(DAEMON_A_1, 2, "evt-status-stale-2", {
      activeRuns: 99,
      pendingApprovals: 99,
      uptimeMs: 1,
    })
  );
  sockA.emitJson({
    type: "event",
    event: {
      daemonInstanceId: DAEMON_A_1,
      stream: "host.status",
      seq: 5,
      eventId: EventIdSchema.parse("evt-thread-5"),
      occurredAt: "2026-12-26T00:00:02Z",
      type: "text.delta",
      payload: {
        id: EventIdSchema.parse("evt-thread-5"),
        seq: 2,
        threadId: ThreadIdSchema.parse("thd-1"),
        turnId: TurnIdSchema.parse("turn-1"),
        runId: RunIdSchema.parse("run-1"),
        occurredAt: "2026-12-26T00:00:02Z",
        type: "text.delta",
        payload: { delta: "Hello from A" },
      },
    },
  });
  sockA.emitJson({
    type: "event",
    event: {
      daemonInstanceId: DAEMON_A_1,
      stream: "host.status",
      seq: 6,
      eventId: EventIdSchema.parse("evt-apr-6"),
      occurredAt: "2026-12-26T00:00:03Z",
      type: "approval.updated",
      payload: { approval },
    },
  });
  sockB.emitJson(
    ptyEventFrame(DAEMON_B_1, 1, "evt-pty-1", "pty-9", "$ ls\r\n")
  );
};

describe(deriveWebSocketUrl, () => {
  it.each([
    ["http://127.0.0.1:4310", "ws://127.0.0.1:4310/ws"],
    ["http://127.0.0.1:4310/", "ws://127.0.0.1:4310/ws"],
    ["https://remote.ts.net/maltor/", "wss://remote.ts.net/maltor/ws"],
    ["https://remote.ts.net:8443", "wss://remote.ts.net:8443/ws"],
  ])("maps %s to %s", (baseUrl, expectedWsUrl) => {
    expect(deriveWebSocketUrl(baseUrl)).toBe(expectedWsUrl);
  });

  it("rejects non-http(s) base URLs", () => {
    expect(() => deriveWebSocketUrl("ftp://127.0.0.1:4310")).toThrow(
      /http:\/\/ or https:\/\//u
    );
  });
});

describe(createHostApiClient, () => {
  it("injects Bearer auth, validates Zod v4 responses, and auto-generates IdempotencyKey", async () => {
    const { fetchImpl, requests } = createRecordedFetch(async (request) => {
      const { pathname } = new URL(request.url);
      if (pathname === "/api/v1/system/health") {
        return jsonResponse({ ok: true, timestamp: "2026-12-26T00:00:00Z" });
      }
      if (pathname === "/api/v1/system/info") {
        return jsonResponse({
          daemonInstanceId: DAEMON_A_1,
          protocolVersion: "1.0.0",
          version: "0.1.0",
          platform: "macos",
          arch: "aarch64",
          runtimeVersion: "rustc 1.93.0",
          capabilities: {
            acpV1: true,
            mcpStreamableHttp: true,
            pty: true,
            webStatic: false,
          },
        });
      }
      if (pathname === "/api/v1/system/echo") {
        const body = zSystemEchoInput.parse(await request.json());
        return jsonResponse({
          idempotencyKey: body.idempotencyKey,
          message: body.message,
          echoedAt: "2026-12-26T00:00:01Z",
          daemonInstanceId: DAEMON_A_1,
        });
      }
      if (pathname === "/api/v1/threads/thd-1/messages") {
        const body = zThreadSendMessageInput.parse(await request.json());
        return jsonResponse({
          threadId: "thd-1",
          runId: "run-1",
          idempotencyKey: body.idempotencyKey,
          userTurn: {
            id: "turn-u",
            threadId: "thd-1",
            role: "user",
            content: body.content,
            status: "completed",
            createdAt: "2026-12-26T00:00:02Z",
            completedAt: "2026-12-26T00:00:02Z",
          },
          assistantTurn: {
            id: "turn-a",
            threadId: "thd-1",
            role: "assistant",
            content: "",
            status: "pending",
            createdAt: "2026-12-26T00:00:02Z",
            completedAt: null,
          },
        });
      }
      return jsonResponse(
        { code: "NOT_FOUND", message: "Route not mocked", retryable: false },
        404
      );
    });

    const client = createHostApiClient({
      baseUrl: "http://127.0.0.1:4310/",
      token: "token-123",
      fetch: fetchImpl,
    });

    const health = await client.system.health();
    const info = await client.system.info();
    const autoEcho = await client.system.echo({ message: "ping-1" });
    const explicitKey = IdempotencyKeySchema.parse("idem-explicit-42");
    const explicitEcho = await client.system.echo({
      message: "ping-2",
      idempotencyKey: explicitKey,
    });
    const msgResult = await client.threads.sendMessage(
      ThreadIdSchema.parse("thd-1"),
      { content: "Run tests" }
    );

    expect({
      health,
      daemonInstanceId: info.daemonInstanceId,
      runtimeVersion: info.runtimeVersion,
      autoEchoMessage: autoEcho.message,
      explicitKey: explicitEcho.idempotencyKey,
      authHeaders: requests.map((req) => req.authorization),
    }).toStrictEqual({
      health: { ok: true, timestamp: "2026-12-26T00:00:00Z" },
      daemonInstanceId: DAEMON_A_1,
      runtimeVersion: "rustc 1.93.0",
      autoEchoMessage: "ping-1",
      explicitKey,
      authHeaders: [
        null,
        "Bearer token-123",
        "Bearer token-123",
        "Bearer token-123",
        "Bearer token-123",
      ],
    });
    expect(autoEcho.idempotencyKey).toMatch(/^idem-/u);
    expect(msgResult.idempotencyKey).toMatch(/^idem-/u);
    expect(msgResult.idempotencyKey).not.toBe(autoEcho.idempotencyKey);
  });

  it("supports projects, threads, and approvals namespaces with strict response validation", async () => {
    const projectId = ProjectIdSchema.parse("proj-1");
    const threadId = ThreadIdSchema.parse("thd-1");
    const approvalId = ApprovalIdSchema.parse("apr-1");

    const projectRecord = {
      id: projectId,
      name: "Maltor",
      directories: ["/repo/maltor"],
      createdAt: "2026-12-26T00:00:00Z",
      updatedAt: "2026-12-26T00:00:00Z",
    };
    const threadRecord = {
      id: threadId,
      projectId,
      title: "Build engine",
      agentDriver: "acp-v1",
      model: null,
      status: "idle",
      createdAt: "2026-12-26T00:00:00Z",
      updatedAt: "2026-12-26T00:00:00Z",
    };
    const approvalRecord = {
      id: approvalId,
      threadId,
      turnId: "turn-1",
      toolName: "shell.exec",
      summary: "Run pnpm check",
      risk: "medium",
      payload: { cmd: "pnpm check" },
      status: "approved_once",
      decisionReason: "Looks safe",
      createdAt: "2026-12-26T00:00:00Z",
      resolvedAt: "2026-12-26T00:00:05Z",
    };

    const { fetchImpl } = createRecordedFetch((request) => {
      const url = new URL(request.url);
      const key = `${request.method} ${url.pathname}`;
      switch (key) {
        case "GET /api/v1/projects": {
          return jsonResponse({ projects: [projectRecord] });
        }
        case "POST /api/v1/projects": {
          return jsonResponse(projectRecord, 201);
        }
        case "GET /api/v1/projects/proj-1": {
          return jsonResponse(projectRecord);
        }
        case "PATCH /api/v1/projects/proj-1": {
          return jsonResponse({ ...projectRecord, name: "Maltor v2" });
        }
        case "DELETE /api/v1/projects/proj-1": {
          return jsonResponse({ projectId, deleted: true });
        }
        case "GET /api/v1/threads": {
          return jsonResponse({ threads: [threadRecord] });
        }
        case "POST /api/v1/threads": {
          return jsonResponse(threadRecord, 201);
        }
        case "GET /api/v1/threads/thd-1": {
          return jsonResponse({
            thread: threadRecord,
            turns: [],
            pendingApprovals: [],
          });
        }
        case "POST /api/v1/threads/thd-1/interrupt": {
          return jsonResponse({
            threadId,
            interrupted: true,
            status: "interrupted",
          });
        }
        case "GET /api/v1/threads/thd-1/events": {
          return jsonResponse({ threadId, events: [], latestSeq: 5 });
        }
        case "GET /api/v1/approvals/pending": {
          return jsonResponse({ approvals: [approvalRecord] });
        }
        case "POST /api/v1/approvals/apr-1/resolve": {
          return jsonResponse(approvalRecord);
        }
        default: {
          return jsonResponse(
            { code: "NOT_FOUND", message: key, retryable: false },
            404
          );
        }
      }
    });

    const client = createHostApiClient({
      baseUrl: "http://127.0.0.1:4310",
      token: "tok",
      fetch: fetchImpl,
    });

    const projectList = await client.projects.list();
    const createdProject = await client.projects.create({ name: "Maltor" });
    const fetchedProject = await client.projects.get(projectId);
    const updatedProject = await client.projects.update(projectId, {
      name: "Maltor v2",
    });
    const deletedProject = await client.projects.delete(projectId);

    const threadList = await client.threads.list({ projectId });
    const createdThread = await client.threads.create({
      title: "Build engine",
    });
    const fetchedThread = await client.threads.get(threadId);
    const interruptedThread = await client.threads.interrupt(threadId);
    const threadEvents = await client.threads.listEvents(threadId, {
      lastSeq: 0,
      limit: 10,
    });

    const pendingApprovals = await client.approvals.listPending({ threadId });
    const resolvedApproval = await client.approvals.resolve(approvalId, {
      decision: "approved_once",
      reason: "Looks safe",
    });

    expect({
      projectCount: projectList.projects.length,
      createdProjectId: createdProject.id,
      fetchedProjectName: fetchedProject.name,
      updatedProjectName: updatedProject.name,
      deleted: deletedProject.deleted,
      threadCount: threadList.threads.length,
      createdThreadId: createdThread.id,
      fetchedThreadId: fetchedThread.thread.id,
      interrupted: interruptedThread.interrupted,
      latestSeq: threadEvents.latestSeq,
      pendingCount: pendingApprovals.approvals.length,
      resolvedStatus: resolvedApproval.status,
    }).toStrictEqual({
      projectCount: 1,
      createdProjectId: projectId,
      fetchedProjectName: "Maltor",
      updatedProjectName: "Maltor v2",
      deleted: true,
      threadCount: 1,
      createdThreadId: threadId,
      fetchedThreadId: threadId,
      interrupted: true,
      latestSeq: 5,
      pendingCount: 1,
      resolvedStatus: "approved_once",
    });
  });

  it("parses non-2xx DomainErrorEnvelope into ContractClientError and fails closed on invalid 2xx payload", async () => {
    const { fetchImpl } = createRecordedFetch((request) => {
      const { pathname } = new URL(request.url);
      if (pathname === "/api/v1/system/info") {
        return jsonResponse(
          {
            code: "UNAUTHORIZED",
            message: "Bearer token revoked",
            retryable: false,
            details: { reason: "revoked" },
          },
          401
        );
      }
      return jsonResponse({ ok: "not-a-boolean" }, 200);
    });

    const client = createHostApiClient({
      baseUrl: "http://127.0.0.1:4310",
      token: "bad-token",
      fetch: fetchImpl,
    });

    await expect(client.system.info()).rejects.toSatisfy((error: unknown) => {
      if (!(error instanceof ContractClientError)) {
        return false;
      }
      return (
        error.code === "UNAUTHORIZED" &&
        error.status === 401 &&
        !error.retryable &&
        error.envelope.details?.reason === "revoked"
      );
    });

    await expect(client.system.health()).rejects.toSatisfy((error: unknown) => {
      if (!(error instanceof ContractClientError)) {
        return false;
      }
      return error.code === "INTERNAL_ERROR" && error.status === 200;
    });
  });

  it("generates unique non-empty IdempotencyKeys", () => {
    const first = createIdempotencyKey();
    const second = createIdempotencyKey();
    expect(first).toMatch(/^idem-/u);
    expect(second).toMatch(/^idem-/u);
    expect(first).not.toBe(second);
  });
});

describe(HostConnectionPool, () => {
  it("maintains concurrent multi-host connections and toggles pty.output on focus switch without dropping Host A", () => {
    const { sockets, pool } = createPoolHarness();
    const ptyEvents: { hostId: string; payload: PtyOutputPayload }[] = [];
    const threadEvents: { hostId: string; event: ThreadEvent }[] = [];
    const approvalEvents: {
      hostId: string;
      payload: WsApprovalUpdatedPayload;
    }[] = [];

    pool.onPtyOutput((hostId, payload) => {
      ptyEvents.push({ hostId, payload });
    });
    pool.onThreadEvent((hostId, event) => {
      threadEvents.push({ hostId, event });
    });
    pool.onApprovalUpdated((hostId, payload) => {
      approvalEvents.push({ hostId, payload });
    });

    pool.addHost(makeProfile({ hostId: HOST_A_ID, label: "Host A" }), {
      focus: true,
    });
    pool.addHost(
      makeProfile({
        hostId: HOST_B_ID,
        label: "Host B",
        baseUrl: "https://remote.ts.net",
        token: "secret-token-b",
        isLocal: false,
      }),
      { focus: false }
    );

    const [sockA, sockB] = sockets;
    if (sockA === undefined || sockB === undefined) {
      throw new Error("Expected two sockets to be opened");
    }
    openAndAuth(sockA, DAEMON_A_1);
    openAndAuth(sockB, DAEMON_B_1);

    const beforeSwitch = {
      urlA: sockA.url,
      urlB: sockB.url,
      authA: sockA.sentFrames[0],
      authB: sockB.sentFrames[0],
      channelsA: pool.getHostState(HOST_A_ID)?.subscribedChannels,
      channelsB: pool.getHostState(HOST_B_ID)?.subscribedChannels,
    };

    pool.setActiveHost(HOST_B_ID);

    const stateA = pool.getHostState(HOST_A_ID);
    const stateB = pool.getHostState(HOST_B_ID);
    const afterSwitch = {
      lastFrameA: sockA.sentFrames.at(-1),
      lastFrameB: sockB.sentFrames.at(-1),
      stateA: stateA?.state,
      focusedA: stateA?.isFocused,
      channelsA: stateA?.subscribedChannels,
      focusedB: stateB?.isFocused,
      channelsB: stateB?.subscribedChannels,
    };

    const approval: ApprovalRequest = {
      id: ApprovalIdSchema.parse("apr-1"),
      threadId: ThreadIdSchema.parse("thd-1"),
      turnId: TurnIdSchema.parse("turn-1"),
      toolName: "shell.exec",
      summary: "Run build",
      risk: "medium",
      payload: { cmd: "pnpm build" },
      status: "pending",
      createdAt: "2026-12-26T00:00:03Z",
      resolvedAt: null,
    };
    emitSampleMultiHostEvents(sockA, sockB, approval);

    expect(beforeSwitch).toStrictEqual({
      urlA: "ws://127.0.0.1:4310/ws",
      urlB: "wss://remote.ts.net/ws",
      authA: { type: "auth", token: "secret-token-a" },
      authB: { type: "auth", token: "secret-token-b" },
      channelsA: ["host.status", "pty.output"],
      channelsB: ["host.status"],
    });
    expect(afterSwitch).toStrictEqual({
      lastFrameA: { type: "unsubscribe", channel: "pty.output" },
      lastFrameB: {
        type: "subscribe",
        channel: "pty.output",
        daemonInstanceId: DAEMON_B_1,
      },
      stateA: "connected",
      focusedA: false,
      channelsA: ["host.status"],
      focusedB: true,
      channelsB: ["host.status", "pty.output"],
    });
    expect({
      heartbeatCountA: pool.getHostState(HOST_A_ID)?.heartbeatCount,
      lastHeartbeatA: pool.getHostState(HOST_A_ID)?.lastHeartbeat,
      lastSeqA: pool.getHostState(HOST_A_ID)?.lastSeqByChannel,
      threadEventHosts: threadEvents.map((item) => item.hostId),
      approvalIds: approvalEvents.map((item) => item.payload.approval.id),
      ptyEvents,
    }).toStrictEqual({
      heartbeatCountA: 1,
      lastHeartbeatA: { activeRuns: 2, pendingApprovals: 1, uptimeMs: 12_345 },
      lastSeqA: { "host.status": 6 },
      threadEventHosts: [HOST_A_ID],
      approvalIds: [approval.id],
      ptyEvents: [
        { hostId: HOST_B_ID, payload: { ptyId: "pty-9", chunk: "$ ls\r\n" } },
      ],
    });

    pool.dispose();
  });

  it("fails closed on malformed JSON and invalid control frames without dropping the connection", () => {
    const { sockets, pool } = createPoolHarness();
    pool.addHost(makeProfile());
    const [sock] = sockets;
    openAndAuth(sock, DAEMON_A_1);

    sock?.emitRawMessage("{not-valid-json");
    const afterMalformedJson = {
      state: pool.getHostState(HOST_A_ID)?.state,
      errorCode: pool.getHostState(HOST_A_ID)?.lastError?.code,
    };

    sock?.emitJson({ type: "unknown_control_frame", foo: "bar" });
    const afterInvalidControl = {
      state: pool.getHostState(HOST_A_ID)?.state,
      errorCode: pool.getHostState(HOST_A_ID)?.lastError?.code,
    };

    sock?.emitJson(statusEventFrame(DAEMON_A_1, 1, "evt-1"));

    expect({
      afterMalformedJson,
      afterInvalidControl,
      heartbeatCount: pool.getHostState(HOST_A_ID)?.heartbeatCount,
    }).toStrictEqual({
      afterMalformedJson: { state: "connected", errorCode: "INVALID_INPUT" },
      afterInvalidControl: { state: "connected", errorCode: "INVALID_INPUT" },
      heartbeatCount: 1,
    });
    pool.dispose();
  });

  it("transitions to auth-expired without reconnect loop on auth_error or close 4001 until updateToken", () => {
    const { clock, sockets, pool } = createPoolHarness();
    pool.addHost(makeProfile());
    const [sock1] = sockets;
    sock1?.emitOpen();
    sock1?.emitJson({
      type: "auth_error",
      error: {
        code: "UNAUTHORIZED",
        message: "Token rejected",
        retryable: false,
      },
    });
    sock1?.emitClose({ code: 4001, reason: "Unauthorized" });

    clock.advanceBy(60_000);
    pool.notifyOnlineChange(false);
    pool.notifyOnlineChange(true);
    const afterAuthError = {
      state: pool.getHostState(HOST_A_ID)?.state,
      errorCode: pool.getHostState(HOST_A_ID)?.lastError?.code,
      socketCount: sockets.length,
    };

    pool.updateHostToken(HOST_A_ID, "rotated-token");
    const [, sock2] = sockets;
    openAndAuth(sock2, DAEMON_A_1);
    const afterRotate = {
      authFrame: sock2?.sentFrames[0],
      state: pool.getHostState(HOST_A_ID)?.state,
    };

    sock2?.emitClose({ code: 4001, reason: "Revoked" });
    clock.advanceBy(30_000);

    expect({
      afterAuthError,
      afterRotate,
      afterClose4001State: pool.getHostState(HOST_A_ID)?.state,
      finalSocketCount: sockets.length,
    }).toStrictEqual({
      afterAuthError: {
        state: "auth-expired",
        errorCode: "UNAUTHORIZED",
        socketCount: 1,
      },
      afterRotate: {
        authFrame: { type: "auth", token: "rotated-token" },
        state: "connected",
      },
      afterClose4001State: "auth-expired",
      finalSocketCount: 2,
    });

    pool.dispose();
  });

  it("resets cursors, fires onResync, and re-subscribes on replay_too_old and instance_mismatch", () => {
    const { sockets, pool } = createPoolHarness();
    const resyncs: { hostId: string; reason: ResyncReason }[] = [];
    pool.onResync((hostId, reason) => {
      resyncs.push({ hostId, reason });
    });

    pool.addHost(makeProfile());
    const [sock1] = sockets;
    openAndAuth(sock1, DAEMON_A_1);
    sock1?.emitJson(
      statusEventFrame(DAEMON_A_1, 10, "evt-10", {
        activeRuns: 1,
        pendingApprovals: 0,
        uptimeMs: 1000,
      })
    );

    sock1?.emitJson({
      type: "replay_too_old",
      channel: "host.status",
      oldestAvailableSeq: 50,
      latestSeq: 80,
    });
    const afterReplayTooOld = {
      hostStatusSeq:
        pool.getHostState(HOST_A_ID)?.lastSeqByChannel["host.status"],
      reason: pool.getHostState(HOST_A_ID)?.lastResyncReason,
      resubFrame: sock1?.sentFrames.at(-1),
    };

    sock1?.emitJson(ptyEventFrame(DAEMON_A_1, 3, "evt-pty-3", "pty-1", "ok"));
    sock1?.emitJson({
      type: "instance_mismatch",
      expectedDaemonInstanceId: DAEMON_A_1,
      actualDaemonInstanceId: DAEMON_A_2,
    });
    const afterMismatchFrame = {
      daemonInstanceId: pool.getHostState(HOST_A_ID)?.daemonInstanceId,
      cursors: pool.getHostState(HOST_A_ID)?.lastSeqByChannel,
      resubFrames: sock1?.sentFrames.slice(-2),
    };

    pool.reconnectHost(HOST_A_ID);
    const [, sock2] = sockets;
    const daemonA3 = DaemonInstanceIdSchema.parse("daemon-a-3");
    openAndAuth(sock2, daemonA3);

    expect({
      afterReplayTooOld,
      afterMismatchFrame,
      finalDaemonInstanceId: pool.getHostState(HOST_A_ID)?.daemonInstanceId,
      resyncs,
    }).toStrictEqual({
      afterReplayTooOld: {
        hostStatusSeq: undefined,
        reason: "replay_too_old",
        resubFrame: {
          type: "subscribe",
          channel: "host.status",
          daemonInstanceId: DAEMON_A_1,
        },
      },
      afterMismatchFrame: {
        daemonInstanceId: DAEMON_A_2,
        cursors: {},
        resubFrames: [
          {
            type: "subscribe",
            channel: "host.status",
            daemonInstanceId: DAEMON_A_2,
          },
          {
            type: "subscribe",
            channel: "pty.output",
            daemonInstanceId: DAEMON_A_2,
          },
        ],
      },
      finalDaemonInstanceId: daemonA3,
      resyncs: [
        { hostId: HOST_A_ID, reason: "replay_too_old" },
        { hostId: HOST_A_ID, reason: "instance_mismatch" },
        { hostId: HOST_A_ID, reason: "instance_mismatch" },
      ],
    });

    pool.dispose();
  });

  it("suspends ping/pong timers while backgrounded (WKWebView immunity) and recovers immediately on foreground wake", () => {
    const { clock, sockets, pool } = createPoolHarness();
    const states: HostLiveState["state"][] = [];
    pool.subscribe((snapshot) => {
      const host = snapshot.byHostId[HOST_A_ID];
      if (host !== undefined) {
        states.push(host.state);
      }
    });

    pool.addHost(makeProfile());
    const [sock1] = sockets;
    openAndAuth(sock1, DAEMON_A_1);

    const framesBeforeHide = sock1?.sentFrames.length ?? 0;
    pool.notifyVisibilityChange(false);
    clock.advanceBy(120_000);
    const hiddenCheck = {
      frameCountUnchanged: sock1?.sentFrames.length === framesBeforeHide,
      state: pool.getHostState(HOST_A_ID)?.state,
    };

    pool.notifyVisibilityChange(true);
    const wakeFrame = sock1?.sentFrames.at(-1);
    sock1?.emitJson({ type: "pong", timestamp: "2026-12-26T00:05:00Z" });
    clock.advanceBy(15_000);
    const intervalPingFrame = sock1?.sentFrames.at(-1);
    clock.advanceBy(10_000);
    const afterPongTimeoutState = pool.getHostState(HOST_A_ID)?.state;

    pool.notifyVisibilityChange(false);
    pool.notifyVisibilityChange(true);

    expect({
      hiddenCheck,
      sawDegraded: states.includes("degraded"),
      afterPongTimeoutState,
      socketsAfterWake: sockets.length,
      stateAfterWake: pool.getHostState(HOST_A_ID)?.state,
    }).toStrictEqual({
      hiddenCheck: { frameCountUnchanged: true, state: "connected" },
      sawDegraded: true,
      afterPongTimeoutState: "reconnecting",
      socketsAfterWake: 2,
      stateAfterWake: "connecting",
    });
    expect(wakeFrame).toMatchObject({ type: "ping" });
    expect(intervalPingFrame).toMatchObject({ type: "ping" });

    pool.dispose();
  });

  it("enforces exponential backoff 500ms..10s up to 6 attempts before transitioning offline", () => {
    const { clock, sockets, pool } = createPoolHarness();
    pool.addHost(makeProfile());

    const expectedDelays = [500, 1000, 2000, 4000, 8000, 10_000];
    const observedBackoff: {
      attempt: number | undefined;
      state: HostLiveState["state"] | undefined;
      reconnectedBeforeDelay: boolean;
      reconnectedAtDelay: boolean;
    }[] = [];

    for (const [index, delayMs] of expectedDelays.entries()) {
      sockets.at(-1)?.emitClose({ code: 1006 });
      const attempt = pool.getHostState(HOST_A_ID)?.reconnectAttempt;
      const state = pool.getHostState(HOST_A_ID)?.state;

      clock.advanceBy(delayMs - 1);
      const reconnectedBeforeDelay = sockets.length !== index + 1;
      clock.advanceBy(1);
      const reconnectedAtDelay = sockets.length === index + 2;

      observedBackoff.push({
        attempt,
        state,
        reconnectedBeforeDelay,
        reconnectedAtDelay,
      });
    }

    sockets.at(-1)?.emitClose({ code: 1006 });
    const offlineState = pool.getHostState(HOST_A_ID)?.state;
    clock.advanceBy(60_000);
    const socketsWhileOffline = sockets.length;

    pool.notifyOnlineChange(false);
    pool.notifyOnlineChange(true);

    expect(observedBackoff).toStrictEqual(
      expectedDelays.map((_, idx) => ({
        attempt: idx + 1,
        state: "reconnecting",
        reconnectedBeforeDelay: false,
        reconnectedAtDelay: true,
      }))
    );
    expect({
      offlineState,
      socketsWhileOffline,
      socketsAfterOnline: sockets.length,
      stateAfterOnline: pool.getHostState(HOST_A_ID)?.state,
    }).toStrictEqual({
      offlineState: "offline",
      socketsWhileOffline: 7,
      socketsAfterOnline: 8,
      stateAfterOnline: "connecting",
    });

    pool.dispose();
  });

  it("enforces auth handshake timeout and cleans up all timers and listeners on dispose", () => {
    const { clock, sockets, pool } = createPoolHarness();
    let notifications = 0;
    pool.subscribe(() => {
      notifications += 1;
    });

    pool.addHost(makeProfile());
    const [sock1] = sockets;
    sock1?.emitOpen();
    const timersDuringAuth = clock.activeTimerCount();

    clock.advanceBy(5000);
    const afterAuthTimeout = {
      closeCalls: sock1?.closeCalls.length,
      state: pool.getHostState(HOST_A_ID)?.state,
    };

    const countBeforeDispose = notifications;
    pool.dispose();

    sock1?.emitJson({ type: "auth_ok", daemonInstanceId: DAEMON_A_1 });
    clock.advanceBy(60_000);

    expect({
      hadAuthTimer: timersDuringAuth > 0,
      afterAuthTimeout,
      timersAfterDispose: clock.activeTimerCount(),
      listenersAfterDispose: sock1?.listenerCount(),
      hostsAfterDispose: pool.getSnapshot().hosts,
      notificationsAfterDispose: notifications - countBeforeDispose,
    }).toStrictEqual({
      hadAuthTimer: true,
      afterAuthTimeout: { closeCalls: 1, state: "reconnecting" },
      timersAfterDispose: 0,
      listenersAfterDispose: 0,
      hostsAfterDispose: [],
      notificationsAfterDispose: 0,
    });
  });

  it("wakes and probes immediately on notifyForegroundWake even when isVisible remained true", () => {
    const { clock, sockets, pool } = createPoolHarness();
    pool.addHost(makeProfile());
    const [sock1] = sockets;
    openAndAuth(sock1, DAEMON_A_1);

    // Connected socket while already visible: sends immediate probe ping, skips duplicate while pong is in flight.
    const pingsBeforeWake = countFrames(sock1, isPingFrame);
    pool.notifyForegroundWake();
    const pingsAfterFirstWake = countFrames(sock1, isPingFrame);
    pool.notifyForegroundWake();
    const pingsAfterInFlightWake = countFrames(sock1, isPingFrame);

    // Backoff-waiting socket while already visible: cancels backoff, resets attempt, reconnects immediately.
    sock1?.emitClose({ code: 1006 });
    const stateBeforeBackoffWake = pool.getHostState(HOST_A_ID)?.state;
    const socketsBeforeBackoffWake = sockets.length;
    pool.notifyForegroundWake();
    const afterBackoffWake = {
      state: pool.getHostState(HOST_A_ID)?.state,
      reconnectAttempt: pool.getHostState(HOST_A_ID)?.reconnectAttempt,
      socketsOpened: sockets.length - socketsBeforeBackoffWake,
    };

    // Offline socket after exhausting retries while already visible: reconnects immediately.
    for (let i = 0; i < 7; i += 1) {
      sockets.at(-1)?.emitClose({ code: 1006 });
      if (i < 6) {
        clock.advanceBy(10_000);
      }
    }
    const stateBeforeOfflineWake = pool.getHostState(HOST_A_ID)?.state;
    const socketsBeforeOfflineWake = sockets.length;
    pool.notifyForegroundWake();
    const afterOfflineWake = {
      state: pool.getHostState(HOST_A_ID)?.state,
      reconnectAttempt: pool.getHostState(HOST_A_ID)?.reconnectAttempt,
      socketsOpened: sockets.length - socketsBeforeOfflineWake,
    };

    expect({
      pingsAfterFirstWake: pingsAfterFirstWake - pingsBeforeWake,
      pingsAfterInFlightWake: pingsAfterInFlightWake - pingsBeforeWake,
      stateBeforeBackoffWake,
      afterBackoffWake,
      stateBeforeOfflineWake,
      afterOfflineWake,
    }).toStrictEqual({
      pingsAfterFirstWake: 1,
      pingsAfterInFlightWake: 1,
      stateBeforeBackoffWake: "reconnecting",
      afterBackoffWake: {
        state: "connecting",
        reconnectAttempt: 0,
        socketsOpened: 1,
      },
      stateBeforeOfflineWake: "offline",
      afterOfflineWake: {
        state: "connecting",
        reconnectAttempt: 0,
        socketsOpened: 1,
      },
    });

    pool.dispose();
  });

  it("avoids duplicate pty.output subscribe when a listener focuses the host on connected", () => {
    const { sockets, pool } = createPoolHarness();
    let focusedOnce = false;
    pool.addHost(makeProfile(), { focus: false });
    const connection = pool.getConnection(HOST_A_ID);
    connection?.subscribe((state) => {
      if (state.state === "connected" && !focusedOnce) {
        focusedOnce = true;
        connection.setFocused(true);
      }
    });

    const [sock1] = sockets;
    openAndAuth(sock1, DAEMON_A_1);

    const ptySubscribeCount = countFrames(sock1, isPtySubscribeFrame);

    expect({
      ptySubscribeCount,
      subscribedChannels: pool.getHostState(HOST_A_ID)?.subscribedChannels,
    }).toStrictEqual({
      ptySubscribeCount: 1,
      subscribedChannels: ["host.status", "pty.output"],
    });

    pool.dispose();
  });

  it("keeps the replacement socket open when a listener synchronously reconnects on degraded pong timeout", () => {
    const { clock, sockets, pool } = createPoolHarness();
    let reconnectedOnce = false;
    pool.addHost(makeProfile());
    const connection = pool.getConnection(HOST_A_ID);
    connection?.subscribe((state) => {
      if (state.state === "degraded" && !reconnectedOnce) {
        reconnectedOnce = true;
        connection.reconnect();
      }
    });

    const [sock1] = sockets;
    openAndAuth(sock1, DAEMON_A_1);
    clock.advanceBy(15_000 + 10_000);

    const [, sock2] = sockets;
    expect({
      socketCount: sockets.length,
      sock1CloseCount: sock1?.closeCalls.length,
      sock2CloseCount: sock2?.closeCalls.length,
      state: pool.getHostState(HOST_A_ID)?.state,
    }).toStrictEqual({
      socketCount: 2,
      sock1CloseCount: 1,
      sock2CloseCount: 0,
      state: "connecting",
    });

    pool.dispose();
  });

  it("clears cursor and emits resync without re-subscribing unfocused host on late replay_too_old for pty.output", () => {
    const { sockets, pool } = createPoolHarness();
    const resyncs: { hostId: string; reason: ResyncReason }[] = [];
    pool.onResync((hostId, reason) => {
      resyncs.push({ hostId, reason });
    });

    pool.addHost(makeProfile(), { focus: true });
    const [sock1] = sockets;
    openAndAuth(sock1, DAEMON_A_1);
    sock1?.emitJson(ptyEventFrame(DAEMON_A_1, 7, "evt-pty-7", "pty-1", "hi"));

    pool.getConnection(HOST_A_ID)?.setFocused(false);
    const subscribesBefore = countFrames(sock1, isPtySubscribeFrame);

    sock1?.emitJson({
      type: "replay_too_old",
      channel: "pty.output",
      oldestAvailableSeq: 20,
      latestSeq: 30,
    });

    const subscribesAfter = countFrames(sock1, isPtySubscribeFrame);

    expect({
      ptyCursor: pool.getHostState(HOST_A_ID)?.lastSeqByChannel["pty.output"],
      resyncs,
      newPtySubscribes: subscribesAfter - subscribesBefore,
      subscribedChannels: pool.getHostState(HOST_A_ID)?.subscribedChannels,
    }).toStrictEqual({
      ptyCursor: undefined,
      resyncs: [{ hostId: HOST_A_ID, reason: "replay_too_old" }],
      newPtySubscribes: 0,
      subscribedChannels: ["host.status"],
    });

    pool.dispose();
  });

  it("snapshots listener sets during dispatch so re-entrant subscribe/unsubscribe does not loop", () => {
    const { sockets, pool } = createPoolHarness();
    let calls: string[] = [];
    const unsub1 = pool.onResync(() => {
      calls.push("first");
      unsub1();
      pool.onResync(() => {
        calls.push("added-during-dispatch");
      });
    });
    pool.onResync(() => {
      calls.push("second");
    });

    pool.addHost(makeProfile());
    const [sock1] = sockets;
    openAndAuth(sock1, DAEMON_A_1);
    sock1?.emitJson({
      type: "replay_too_old",
      channel: "host.status",
      oldestAvailableSeq: 5,
      latestSeq: 10,
    });

    const firstPass = [...calls];
    calls = [];
    sock1?.emitJson({
      type: "replay_too_old",
      channel: "host.status",
      oldestAvailableSeq: 11,
      latestSeq: 20,
    });

    expect({
      firstPass,
      secondPass: calls,
    }).toStrictEqual({
      firstPass: ["first", "second"],
      secondPass: ["second", "added-during-dispatch"],
    });

    pool.dispose();
  });

  it("refreshes credentials on reconnect and auth-expired without infinite auth loops", async () => {
    const refreshCalls: string[] = [];
    let nextCreds: { baseUrl: string; token: string } | null = {
      baseUrl: "http://127.0.0.1:19999",
      token: "fresh-sidecar-token",
    };

    const { clock, sockets, pool } = createPoolHarness({
      refreshCredentials: async (hostId) => {
        refreshCalls.push(hostId);
        return await Promise.resolve(nextCreds);
      },
    });

    pool.addHost(makeProfile({ isLocal: true }));
    const [sock1] = sockets;
    openAndAuth(sock1, DAEMON_A_1);

    // Sidecar restarts on a new port with a new token: old socket drops with abnormal close.
    sock1?.emitClose({ code: 1006, reason: "sidecar crashed" });
    clock.advanceBy(1000);
    await Promise.resolve();
    await Promise.resolve();

    const [, sock2] = sockets;
    expect({
      refreshCount: refreshCalls.length,
      newWsUrl: sock2?.url,
      clientBaseUrl: pool.getClient(HOST_A_ID)?.baseUrl,
      stateBaseUrl: pool.getHostState(HOST_A_ID)?.baseUrl,
    }).toStrictEqual({
      refreshCount: 1,
      newWsUrl: "ws://127.0.0.1:19999/ws",
      clientBaseUrl: "http://127.0.0.1:19999",
      stateBaseUrl: "http://127.0.0.1:19999",
    });

    sock2?.emitOpen();
    expect(sock2?.sentFrames[0]).toStrictEqual({
      type: "auth",
      token: "fresh-sidecar-token",
    });

    // If the refreshed credentials are ALSO rejected (4001), transition to auth-expired instead of looping.
    nextCreds = {
      baseUrl: "http://127.0.0.1:19999",
      token: "still-bad-token",
    };
    sock2?.emitClose({ code: 4001, reason: "unauthorized" });
    await Promise.resolve();
    await Promise.resolve();

    // One bounded auth-refresh retry allowed, then a second 4001 must terminate in auth-expired.
    const sock3 = sockets.at(2);
    sock3?.emitOpen();
    sock3?.emitClose({ code: 4001, reason: "unauthorized again" });
    await Promise.resolve();
    await Promise.resolve();

    expect({
      socketCount: sockets.length,
      state: pool.getHostState(HOST_A_ID)?.state,
    }).toStrictEqual({
      socketCount: 3,
      state: "auth-expired",
    });

    pool.dispose();
  });

  it("validates WS inner payloads before advancing cursors, drops duplicate seq, and avoids per-chunk snapshot churn", () => {
    const { sockets, pool } = createPoolHarness();
    const ptyChunks: string[] = [];
    let snapshotNotifications = 0;

    pool.addHost(makeProfile());
    const [sock1] = sockets;
    openAndAuth(sock1, DAEMON_A_1);

    pool.onPtyOutput((_hostId, payload) => {
      ptyChunks.push(payload.chunk);
    });
    pool.subscribe(() => {
      snapshotNotifications += 1;
    });

    // Valid seq=1 advances cursor without triggering whole-shell snapshot broadcasts.
    sock1?.emitJson(ptyEventFrame(DAEMON_A_1, 1, "evt-1", "pty-1", "first"));
    // Duplicate seq=1 must be dropped without re-dispatching.
    sock1?.emitJson(ptyEventFrame(DAEMON_A_1, 1, "evt-1-dup", "pty-1", "dup"));
    // Out-of-order seq=0 must be dropped.
    sock1?.emitJson(ptyEventFrame(DAEMON_A_1, 0, "evt-0-old", "pty-1", "old"));
    const snapshotsAfterValidStreams = snapshotNotifications;

    // Malformed payload at seq=2 must NOT advance cursor and must record malformed frame error.
    sock1?.emitJson({
      type: "event",
      event: {
        daemonInstanceId: DAEMON_A_1,
        stream: "pty.output",
        seq: 2,
        eventId: "evt-bad-2",
        occurredAt: "2026-12-26T00:00:03Z",
        type: "pty.output",
        payload: { ptyId: "pty-1", chunk: 12_345 },
      },
    });

    expect({
      ptyChunks,
      snapshotsAfterValidStreams,
      cursorAfterBadFrame:
        pool.getHostState(HOST_A_ID)?.lastSeqByChannel["pty.output"],
      lastErrorCode: pool.getHostState(HOST_A_ID)?.lastError?.code,
    }).toStrictEqual({
      ptyChunks: ["first"],
      snapshotsAfterValidStreams: 0,
      cursorAfterBadFrame: 1,
      lastErrorCode: "INVALID_INPUT",
    });

    pool.dispose();
  });

  it("validates outgoing HTTP request payloads and queries client-side before calling fetch", async () => {
    let fetchCalls = 0;
    const client = createHostApiClient({
      baseUrl: "http://127.0.0.1:4310",
      token: "secret-token-a",
      fetch: async () => {
        fetchCalls += 1;
        return await Promise.resolve(jsonResponse({}));
      },
    });

    await expect(
      client.threads.sendMessage("thr-1", { content: "" })
    ).rejects.toMatchObject({ code: "INVALID_INPUT", status: 400 });
    await expect(
      client.threads.listEvents("thr-1", { limit: 9999 })
    ).rejects.toMatchObject({ code: "INVALID_INPUT", status: 400 });
    expect(fetchCalls).toBe(0);
  });
});
