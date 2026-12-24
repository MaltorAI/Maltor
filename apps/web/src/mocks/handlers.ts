import type {
  ApprovalRequest,
  DaemonInstanceId,
  Project,
  ProjectId,
  SystemEchoOutput,
  Thread,
  ThreadEvent,
  ThreadId,
  Turn,
  WsChannel,
  WsServerControlFrame,
} from "@maltor/contract";
import {
  ApprovalIdSchema,
  ApprovalListPendingInputSchema,
  ApprovalListPendingOutputSchema,
  ApprovalRequestSchema,
  ApprovalResolveInputSchema,
  DaemonInstanceIdSchema,
  EventIdSchema,
  HostStatusPayloadSchema,
  ProjectCreateInputSchema,
  ProjectDeleteInputSchema,
  ProjectDeleteOutputSchema,
  ProjectGetInputSchema,
  ProjectIdSchema,
  ProjectListOutputSchema,
  ProjectSchema,
  ProjectUpdateInputSchema,
  PtyOutputPayloadSchema,
  RunIdSchema,
  SystemEchoInputSchema,
  SystemEchoOutputSchema,
  SystemHealthOutputSchema,
  SystemInfoOutputSchema,
  ThreadCreateInputSchema,
  ThreadEventSchema,
  ThreadGetInputSchema,
  ThreadGetOutputSchema,
  ThreadIdSchema,
  ThreadInterruptInputSchema,
  ThreadInterruptOutputSchema,
  ThreadListEventsInputSchema,
  ThreadListEventsOutputSchema,
  ThreadListInputSchema,
  ThreadListOutputSchema,
  ThreadSchema,
  ThreadSendMessageInputSchema,
  ThreadSendMessageOutputSchema,
  TurnIdSchema,
  WsClientFrameSchema,
  WsServerControlFrameSchema,
} from "@maltor/contract";
import { HttpResponse, http, ws } from "msw";
import { z } from "zod";

interface MockHostConfig {
  id: string;
  baseUrl: string;
  wsUrl: string;
  token: string;
  daemonInstanceId: DaemonInstanceId;
  platform: string;
  arch: string;
}

const OrpcBodySchema = z.object({
  json: z.unknown().optional(),
});

const MOCK_HOSTS: readonly MockHostConfig[] = [
  {
    id: "mock-local",
    baseUrl: "http://127.0.0.1:14310",
    wsUrl: "ws://127.0.0.1:14310/ws",
    token: "mock-local-token",
    daemonInstanceId: DaemonInstanceIdSchema.parse(
      "00000000-0000-4000-8000-0000000000a1"
    ),
    platform: "darwin",
    arch: "arm64",
  },
  {
    id: "mock-remote",
    baseUrl: "https://remote-host.ts.net:4310",
    wsUrl: "wss://remote-host.ts.net:4310/ws",
    token: "mock-remote-token",
    daemonInstanceId: DaemonInstanceIdSchema.parse(
      "00000000-0000-4000-8000-0000000000b2"
    ),
    platform: "linux",
    arch: "x64",
  },
];

const hasValidBearerToken = (request: Request, expectedToken: string) =>
  request.headers.get("authorization") === `Bearer ${expectedToken}`;

const createOrpcErrorResponse = (
  code: string,
  message: string,
  status: number
) =>
  HttpResponse.json(
    {
      json: {
        defined: true,
        code,
        status,
        message,
        data: { code, message, retryable: false },
      },
    },
    { status }
  );

const parseOptionalRpcInput = async (request: Request): Promise<unknown> => {
  try {
    const raw: unknown = await request.json();
    const parsed = OrpcBodySchema.safeParse(raw);
    return parsed.success ? parsed.data.json : undefined;
  } catch {
    return undefined;
  }
};

const makeRandomId = (prefix: string): string =>
  globalThis.crypto !== undefined &&
  typeof globalThis.crypto.randomUUID === "function"
    ? `${prefix}-${globalThis.crypto.randomUUID()}`
    : `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}`;

interface MockHostState {
  projects: Project[];
  threads: Thread[];
  turnsByThread: Map<ThreadId, Turn[]>;
  eventsByThread: Map<ThreadId, ThreadEvent[]>;
  approvals: Map<string, ApprovalRequest>;
  sendCache: Map<
    string,
    {
      content: string;
      userTurn: Turn;
      assistantTurn: Turn;
      runId: ReturnType<typeof RunIdSchema.parse>;
    }
  >;
  activeRunTimers: Map<ThreadId, ReturnType<typeof globalThis.setTimeout>[]>;
}

const seedMockHostState = (host: MockHostConfig): MockHostState => {
  const now = new Date().toISOString();
  const coreProjectId = ProjectIdSchema.parse(`prj-${host.id}-core`);
  const mobileProjectId = ProjectIdSchema.parse(`prj-${host.id}-mobile`);

  const projects: Project[] = [
    ProjectSchema.parse({
      id: coreProjectId,
      name: host.id === "mock-local" ? "Maltor Core" : "Remote Build Runner",
      directories: [
        host.id === "mock-local" ? "/Users/dev/Maltor" : "/srv/maltor/runner",
      ],
      createdAt: now,
      updatedAt: now,
    }),
    ProjectSchema.parse({
      id: mobileProjectId,
      name: "Mobile Shell Polish",
      directories: ["/Users/dev/Maltor/apps/web"],
      createdAt: now,
      updatedAt: now,
    }),
  ];

  const primaryThreadId = ThreadIdSchema.parse(`thd-${host.id}-slice1`);
  const secondaryThreads: Thread[] = [
    {
      id: primaryThreadId,
      projectId: coreProjectId,
      title: "Wire Slice 1 Workspace & Desktop Bridge",
      agentDriver: "acp-v1",
      model: "claude-sonnet-4-6",
      status: host.id === "mock-local" ? "waiting_approval" : "idle",
      createdAt: now,
      updatedAt: now,
    },
    ...[
      "Audit WS cursor replay gap handling",
      "Verify Shiki lazy chunks in Vite build",
      "Tune Retina hairline dark contrast",
      "Review SQLite WAL busy_timeout settings",
      "Clean up stale worktree lockfiles",
    ].map((title, idx) =>
      ThreadSchema.parse({
        id: ThreadIdSchema.parse(`thd-${host.id}-core-${idx + 2}`),
        projectId: coreProjectId,
        title,
        agentDriver: "acp-v1",
        model: "claude-sonnet-4-6",
        status: "idle",
        createdAt: now,
        updatedAt: now,
      })
    ),
    ThreadSchema.parse({
      id: ThreadIdSchema.parse(`thd-${host.id}-mobile-1`),
      projectId: mobileProjectId,
      title: "CompactShell 390x844 drawer & sheet focus",
      agentDriver: "acp-v1",
      model: "gemini-2.5-pro",
      status: "idle",
      createdAt: now,
      updatedAt: now,
    }),
    ThreadSchema.parse({
      id: ThreadIdSchema.parse(`thd-${host.id}-general-1`),
      projectId: null,
      title: "Scratchpad architecture notes",
      agentDriver: "acp-v1",
      model: null,
      status: "idle",
      createdAt: now,
      updatedAt: now,
    }),
  ];

  const turnsByThread = new Map<ThreadId, Turn[]>();
  const eventsByThread = new Map<ThreadId, ThreadEvent[]>();
  const approvals = new Map<string, ApprovalRequest>();

  const userTurnId = TurnIdSchema.parse(`turn-${host.id}-u1`);
  const assistantTurnId = TurnIdSchema.parse(`turn-${host.id}-a1`);
  const runId = RunIdSchema.parse(`run-${host.id}-1`);

  turnsByThread.set(primaryThreadId, [
    {
      id: userTurnId,
      threadId: primaryThreadId,
      role: "user",
      content:
        "Wire the Slice 1 Workspace with 3-level detail density, inspect diff pane, and verify approvals.",
      status: "completed",
      createdAt: now,
      completedAt: now,
    },
    {
      id: assistantTurnId,
      threadId: primaryThreadId,
      role: "assistant",
      content:
        "Wired the flush `WorkspaceShell`, host-scoped `projects`/`threads`/`approvals` RPC hooks, and live WS event replay.\n\n```ts\nconst bridge = window.__MALTOR_DESKTOP__;\nthemeStore.initialize({\n  syncDesktopThemeSource: (theme) => bridge?.setThemeSource(theme) ?? Promise.resolve(),\n});\n```\n\nReview the pending command approval below to run the verification gate.",
      status: host.id === "mock-local" ? "waiting_approval" : "completed",
      createdAt: now,
      completedAt: host.id === "mock-local" ? null : now,
    },
  ]);

  const seededApproval = ApprovalRequestSchema.parse({
    id: ApprovalIdSchema.parse(`appr-${host.id}-1`),
    threadId: primaryThreadId,
    turnId: assistantTurnId,
    toolName: "Bash",
    summary: "Run workspace quality gate (pnpm check && pnpm spec:check)",
    risk: "medium",
    payload: { command: "pnpm check && pnpm spec:check" },
    status: host.id === "mock-local" ? "pending" : "approved_once",
    createdAt: now,
    resolvedAt: host.id === "mock-local" ? null : now,
  });
  approvals.set(seededApproval.id, seededApproval);

  const seededEvents: ThreadEvent[] = [
    ThreadEventSchema.parse({
      id: EventIdSchema.parse(`evt-${host.id}-1`),
      seq: 1,
      threadId: primaryThreadId,
      turnId: assistantTurnId,
      runId,
      type: "thinking.delta",
      payload: {
        delta:
          "Checking ADR 001 boundaries before wiring WorkspaceShell, DesktopPanes, and live WS stream subscriptions.",
      },
      occurredAt: now,
    }),
    ThreadEventSchema.parse({
      id: EventIdSchema.parse(`evt-${host.id}-2`),
      seq: 2,
      threadId: primaryThreadId,
      turnId: assistantTurnId,
      runId,
      type: "tool.call",
      payload: {
        toolCallId: "tc-plan-1",
        toolName: "task_plan",
        status: "completed",
        input: {
          title: "Slice 1 Workspace Wiring",
          steps: [
            { id: "s1", title: "Extend desktop shell bridge", status: "done" },
            {
              id: "s2",
              title: "Wire threads, approvals & live WS replay",
              status: "done",
            },
            {
              id: "s3",
              title: "Verify E2E and bundle budgets",
              status: "in_progress",
            },
          ],
        },
      },
      occurredAt: now,
    }),
    ThreadEventSchema.parse({
      id: EventIdSchema.parse(`evt-${host.id}-3`),
      seq: 3,
      threadId: primaryThreadId,
      turnId: assistantTurnId,
      runId,
      type: "tool.call",
      payload: {
        toolCallId: "tc-edit-1",
        toolName: "Edit",
        status: "completed",
        input: {
          path: "packages/ui/src/theme/store.ts",
          oldContents:
            'const bridge: unknown = Reflect.get(globalThis.window, "__MALTOR_DESKTOP__");\n',
          newContents:
            "const noopSyncDesktopThemeSource = async () => {};\n// Injected via themeStore.initialize({ syncDesktopThemeSource })\n",
        },
      },
      occurredAt: now,
    }),
    ThreadEventSchema.parse({
      id: EventIdSchema.parse(`evt-${host.id}-4`),
      seq: 4,
      threadId: primaryThreadId,
      turnId: assistantTurnId,
      runId,
      type: "tool.result",
      payload: {
        toolCallId: "tc-edit-1",
        toolName: "Edit",
        status: "completed",
        output: "Updated packages/ui/src/theme/store.ts (+4/-18 lines)",
      },
      occurredAt: now,
    }),
    ThreadEventSchema.parse({
      id: EventIdSchema.parse(`evt-${host.id}-5`),
      seq: 5,
      threadId: primaryThreadId,
      turnId: assistantTurnId,
      runId,
      type: "tool.call",
      payload: {
        toolCallId: "tc-sub-1",
        toolName: "subagent",
        status: "completed",
        input: {
          id: "sub-audit-1",
          role: "Boundary Auditor",
          modelLabel: "Gemini Flash",
          driverLabel: "acp-v1",
          status: "completed",
          summary:
            "Verified 0 __MALTOR_DESKTOP__ hits in packages/ui and clean chunk splitting.",
          durationMs: 1420,
        },
      },
      occurredAt: now,
    }),
    ThreadEventSchema.parse({
      id: EventIdSchema.parse(`evt-${host.id}-6`),
      seq: 6,
      threadId: primaryThreadId,
      turnId: assistantTurnId,
      runId,
      type: "approval.requested",
      payload: {
        approval: seededApproval,
      },
      occurredAt: now,
    }),
  ];

  eventsByThread.set(primaryThreadId, seededEvents);

  return {
    projects,
    threads: secondaryThreads,
    turnsByThread,
    eventsByThread,
    approvals,
    sendCache: new Map(),
    activeRunTimers: new Map(),
  };
};

const createHostHandlers = (host: MockHostConfig) => {
  const startedAt = Date.now();
  const state = seedMockHostState(host);
  const echoCache = new Map<
    string,
    { message: string; output: SystemEchoOutput }
  >();
  const socketLink = ws.link(host.wsUrl);
  const seqByChannel: Record<WsChannel, number> = {
    "host.status": 0,
    "pty.output": 0,
  };
  const liveBroadcasters = new Set<
    (channel: WsChannel, type: string, payload: unknown) => void
  >();

  const nextEventId = () => EventIdSchema.parse(makeRandomId(host.id));

  const broadcast = (channel: WsChannel, type: string, payload: unknown) => {
    for (const send of liveBroadcasters) {
      send(channel, type, payload);
    }
  };

  const appendThreadEvent = (
    threadId: ThreadId,
    draft: Omit<ThreadEvent, "id" | "seq" | "threadId" | "occurredAt"> & {
      occurredAt?: string;
    }
  ): ThreadEvent => {
    const existing = state.eventsByThread.get(threadId) ?? [];
    const nextSeq = (existing.at(-1)?.seq ?? 0) + 1;
    const event = ThreadEventSchema.parse({
      ...draft,
      id: nextEventId(),
      seq: nextSeq,
      threadId,
      occurredAt: draft.occurredAt ?? new Date().toISOString(),
    });
    state.eventsByThread.set(threadId, [...existing, event]);
    broadcast("host.status", event.type, event);
    return event;
  };

  const clearRunTimers = (threadId: ThreadId): void => {
    const timers = state.activeRunTimers.get(threadId);
    if (timers !== undefined) {
      for (const timer of timers) {
        globalThis.clearTimeout(timer);
      }
      state.activeRunTimers.delete(threadId);
    }
  };

  const requireAuth = (request: Request) =>
    hasValidBearerToken(request, host.token)
      ? null
      : createOrpcErrorResponse(
          "UNAUTHORIZED",
          "Invalid or missing bearer token",
          401
        );

  return [
    http.post(`${host.baseUrl}/rpc/system/health`, () => {
      const output = SystemHealthOutputSchema.parse({
        ok: true,
        timestamp: new Date().toISOString(),
      });
      return HttpResponse.json({ json: output });
    }),

    http.post(`${host.baseUrl}/rpc/system/info`, ({ request }) => {
      const authError = requireAuth(request);
      if (authError !== null) {
        return authError;
      }

      const output = SystemInfoOutputSchema.parse({
        daemonInstanceId: host.daemonInstanceId,
        protocolVersion: "0.1.0",
        version: "0.1.0-mock",
        platform: host.platform,
        arch: host.arch,
        nodeVersion: "v24.15.0",
        capabilities: {
          acpV1: true,
          mcpStreamableHttp: true,
          pty: true,
          webStatic: true,
        },
      });
      return HttpResponse.json({ json: output });
    }),

    http.post(`${host.baseUrl}/rpc/system/echo`, async ({ request }) => {
      const authError = requireAuth(request);
      if (authError !== null) {
        return authError;
      }

      const rawInput = await parseOptionalRpcInput(request);
      const parsedInput = SystemEchoInputSchema.safeParse(rawInput);
      if (!parsedInput.success) {
        return createOrpcErrorResponse(
          "INVALID_INPUT",
          "Invalid system.echo input",
          400
        );
      }

      const { idempotencyKey, message } = parsedInput.data;
      const cached = echoCache.get(idempotencyKey);
      if (cached !== undefined) {
        if (cached.message !== message) {
          return createOrpcErrorResponse(
            "IDEMPOTENCY_CONFLICT",
            "Idempotency key already used with a different message",
            409
          );
        }
        return HttpResponse.json({ json: cached.output });
      }

      const output = SystemEchoOutputSchema.parse({
        idempotencyKey,
        message,
        echoedAt: new Date().toISOString(),
        daemonInstanceId: host.daemonInstanceId,
      });
      echoCache.set(idempotencyKey, { message, output });
      return HttpResponse.json({ json: output });
    }),

    // --- Projects RPC ---
    http.post(`${host.baseUrl}/rpc/projects/list`, ({ request }) => {
      const authError = requireAuth(request);
      if (authError !== null) {
        return authError;
      }
      return HttpResponse.json({
        json: ProjectListOutputSchema.parse({ projects: state.projects }),
      });
    }),

    http.post(`${host.baseUrl}/rpc/projects/create`, async ({ request }) => {
      const authError = requireAuth(request);
      if (authError !== null) {
        return authError;
      }
      const parsed = ProjectCreateInputSchema.safeParse(
        await parseOptionalRpcInput(request)
      );
      if (!parsed.success) {
        return createOrpcErrorResponse(
          "INVALID_INPUT",
          "Invalid projects.create input",
          400
        );
      }
      const timestamp = new Date().toISOString();
      const project = ProjectSchema.parse({
        id: ProjectIdSchema.parse(makeRandomId("prj")),
        name: parsed.data.name,
        directories: parsed.data.directories ?? [],
        createdAt: timestamp,
        updatedAt: timestamp,
      });
      state.projects = [project, ...state.projects];
      return HttpResponse.json({ json: project });
    }),

    http.post(`${host.baseUrl}/rpc/projects/get`, async ({ request }) => {
      const authError = requireAuth(request);
      if (authError !== null) {
        return authError;
      }
      const parsed = ProjectGetInputSchema.safeParse(
        await parseOptionalRpcInput(request)
      );
      if (!parsed.success) {
        return createOrpcErrorResponse(
          "INVALID_INPUT",
          "Invalid projects.get input",
          400
        );
      }
      const found = state.projects.find((p) => p.id === parsed.data.projectId);
      if (found === undefined) {
        return createOrpcErrorResponse("NOT_FOUND", "Project not found", 404);
      }
      return HttpResponse.json({ json: found });
    }),

    http.post(`${host.baseUrl}/rpc/projects/update`, async ({ request }) => {
      const authError = requireAuth(request);
      if (authError !== null) {
        return authError;
      }
      const parsed = ProjectUpdateInputSchema.safeParse(
        await parseOptionalRpcInput(request)
      );
      if (!parsed.success) {
        return createOrpcErrorResponse(
          "INVALID_INPUT",
          "Invalid projects.update input",
          400
        );
      }
      const idx = state.projects.findIndex(
        (p) => p.id === parsed.data.projectId
      );
      const current = idx === -1 ? undefined : state.projects[idx];
      if (current === undefined) {
        return createOrpcErrorResponse("NOT_FOUND", "Project not found", 404);
      }
      const updated = ProjectSchema.parse({
        ...current,
        name: parsed.data.name ?? current.name,
        directories: parsed.data.directories ?? current.directories,
        updatedAt: new Date().toISOString(),
      });
      state.projects[idx] = updated;
      return HttpResponse.json({ json: updated });
    }),

    http.post(`${host.baseUrl}/rpc/projects/delete`, async ({ request }) => {
      const authError = requireAuth(request);
      if (authError !== null) {
        return authError;
      }
      const parsed = ProjectDeleteInputSchema.safeParse(
        await parseOptionalRpcInput(request)
      );
      if (!parsed.success) {
        return createOrpcErrorResponse(
          "INVALID_INPUT",
          "Invalid projects.delete input",
          400
        );
      }
      state.projects = state.projects.filter(
        (p) => p.id !== parsed.data.projectId
      );
      return HttpResponse.json({
        json: ProjectDeleteOutputSchema.parse({
          projectId: parsed.data.projectId,
          deleted: true,
        }),
      });
    }),

    // --- Threads RPC ---
    http.post(`${host.baseUrl}/rpc/threads/list`, async ({ request }) => {
      const authError = requireAuth(request);
      if (authError !== null) {
        return authError;
      }
      const parsed = ThreadListInputSchema.safeParse(
        await parseOptionalRpcInput(request)
      );
      if (!parsed.success) {
        return createOrpcErrorResponse(
          "INVALID_INPUT",
          "Invalid threads.list input",
          400
        );
      }
      const filterProjectId: ProjectId | undefined = parsed.data?.projectId;
      const filtered =
        filterProjectId === undefined
          ? state.threads
          : state.threads.filter((item) => item.projectId === filterProjectId);
      return HttpResponse.json({
        json: ThreadListOutputSchema.parse({ threads: filtered }),
      });
    }),

    http.post(`${host.baseUrl}/rpc/threads/create`, async ({ request }) => {
      const authError = requireAuth(request);
      if (authError !== null) {
        return authError;
      }
      const parsed = ThreadCreateInputSchema.safeParse(
        await parseOptionalRpcInput(request)
      );
      if (!parsed.success) {
        return createOrpcErrorResponse(
          "INVALID_INPUT",
          "Invalid threads.create input",
          400
        );
      }
      const timestamp = new Date().toISOString();
      const thread = ThreadSchema.parse({
        id: ThreadIdSchema.parse(makeRandomId("thd")),
        projectId: parsed.data.projectId ?? null,
        title: parsed.data.title,
        agentDriver: parsed.data.agentDriver ?? "acp-v1",
        model: parsed.data.model ?? "claude-sonnet-4-6",
        status: "idle",
        createdAt: timestamp,
        updatedAt: timestamp,
      });
      state.threads = [thread, ...state.threads];
      state.turnsByThread.set(thread.id, []);
      state.eventsByThread.set(thread.id, []);
      return HttpResponse.json({ json: thread });
    }),

    http.post(`${host.baseUrl}/rpc/threads/get`, async ({ request }) => {
      const authError = requireAuth(request);
      if (authError !== null) {
        return authError;
      }
      const parsed = ThreadGetInputSchema.safeParse(
        await parseOptionalRpcInput(request)
      );
      if (!parsed.success) {
        return createOrpcErrorResponse(
          "INVALID_INPUT",
          "Invalid threads.get input",
          400
        );
      }
      const thread = state.threads.find((t) => t.id === parsed.data.threadId);
      if (thread === undefined) {
        return createOrpcErrorResponse("NOT_FOUND", "Thread not found", 404);
      }
      const turns = state.turnsByThread.get(thread.id) ?? [];
      const pendingApprovals = [...state.approvals.values()].filter(
        (item) => item.threadId === thread.id && item.status === "pending"
      );
      return HttpResponse.json({
        json: ThreadGetOutputSchema.parse({ thread, turns, pendingApprovals }),
      });
    }),

    http.post(
      `${host.baseUrl}/rpc/threads/sendMessage`,
      async ({ request }) => {
        const authError = requireAuth(request);
        if (authError !== null) {
          return authError;
        }
        const parsed = ThreadSendMessageInputSchema.safeParse(
          await parseOptionalRpcInput(request)
        );
        if (!parsed.success) {
          return createOrpcErrorResponse(
            "INVALID_INPUT",
            "Invalid threads.sendMessage input",
            400
          );
        }
        const { threadId, idempotencyKey, content } = parsed.data;
        const threadIdx = state.threads.findIndex((t) => t.id === threadId);
        const thread = threadIdx === -1 ? undefined : state.threads[threadIdx];
        if (thread === undefined) {
          return createOrpcErrorResponse("NOT_FOUND", "Thread not found", 404);
        }

        const cacheKey = `${threadId}:${idempotencyKey}`;
        const cached = state.sendCache.get(cacheKey);
        if (cached !== undefined) {
          if (cached.content !== content) {
            return createOrpcErrorResponse(
              "IDEMPOTENCY_CONFLICT",
              "Idempotency key already used with different content",
              409
            );
          }
          return HttpResponse.json({
            json: ThreadSendMessageOutputSchema.parse({
              threadId,
              userTurn: cached.userTurn,
              assistantTurn: cached.assistantTurn,
              runId: cached.runId,
              idempotencyKey,
            }),
          });
        }

        const nowIso = new Date().toISOString();
        const runId = RunIdSchema.parse(makeRandomId("run"));
        const userTurn: Turn = {
          id: TurnIdSchema.parse(makeRandomId("turn")),
          threadId,
          role: "user",
          content,
          status: "completed",
          createdAt: nowIso,
          completedAt: nowIso,
        };
        const assistantTurn: Turn = {
          id: TurnIdSchema.parse(makeRandomId("turn")),
          threadId,
          role: "assistant",
          content: "",
          status: "streaming",
          createdAt: nowIso,
          completedAt: null,
        };

        const turns = [
          ...(state.turnsByThread.get(threadId) ?? []),
          userTurn,
          assistantTurn,
        ];
        state.turnsByThread.set(threadId, turns);
        state.threads[threadIdx] = {
          ...thread,
          status: "running",
          updatedAt: nowIso,
        };
        state.sendCache.set(cacheKey, {
          content,
          userTurn,
          assistantTurn,
          runId,
        });

        appendThreadEvent(threadId, {
          turnId: assistantTurn.id,
          runId,
          type: "turn.started",
          payload: { role: "assistant" },
        });

        const replyChunks = [
          `Acknowledged request: **${content.slice(0, 80)}**\n\n`,
          "Inspected active workspace state and verified all package boundaries stay intact.",
        ];

        const timers: ReturnType<typeof globalThis.setTimeout>[] = [
          globalThis.setTimeout(() => {
            appendThreadEvent(threadId, {
              turnId: assistantTurn.id,
              runId,
              type: "thinking.delta",
              payload: {
                delta: "Analyzing prompt against mock repository context...",
              },
            });
          }, 120),
          globalThis.setTimeout(() => {
            appendThreadEvent(threadId, {
              turnId: assistantTurn.id,
              runId,
              type: "text.delta",
              payload: { delta: replyChunks[0] ?? "" },
            });
          }, 260),
          globalThis.setTimeout(() => {
            appendThreadEvent(threadId, {
              turnId: assistantTurn.id,
              runId,
              type: "text.delta",
              payload: { delta: replyChunks[1] ?? "" },
            });
          }, 420),
          globalThis.setTimeout(() => {
            const finalContent = replyChunks.join("");
            const doneAt = new Date().toISOString();
            assistantTurn.content = finalContent;
            assistantTurn.status = "completed";
            assistantTurn.completedAt = doneAt;
            const currentIdx = state.threads.findIndex(
              (t) => t.id === threadId
            );
            const currentThread =
              currentIdx === -1 ? undefined : state.threads[currentIdx];
            if (currentThread !== undefined) {
              state.threads[currentIdx] = {
                ...currentThread,
                status: "idle",
                updatedAt: doneAt,
              };
            }
            state.activeRunTimers.delete(threadId);
            appendThreadEvent(threadId, {
              turnId: assistantTurn.id,
              runId,
              type: "turn.completed",
              payload: { stopReason: "end_turn", content: finalContent },
            });
          }, 580),
        ];
        state.activeRunTimers.set(threadId, timers);

        return HttpResponse.json({
          json: ThreadSendMessageOutputSchema.parse({
            threadId,
            userTurn,
            assistantTurn,
            runId,
            idempotencyKey,
          }),
        });
      }
    ),

    http.post(`${host.baseUrl}/rpc/threads/interrupt`, async ({ request }) => {
      const authError = requireAuth(request);
      if (authError !== null) {
        return authError;
      }
      const parsed = ThreadInterruptInputSchema.safeParse(
        await parseOptionalRpcInput(request)
      );
      if (!parsed.success) {
        return createOrpcErrorResponse(
          "INVALID_INPUT",
          "Invalid threads.interrupt input",
          400
        );
      }
      const idx = state.threads.findIndex((t) => t.id === parsed.data.threadId);
      const thread = idx === -1 ? undefined : state.threads[idx];
      if (thread === undefined) {
        return createOrpcErrorResponse("NOT_FOUND", "Thread not found", 404);
      }
      const wasRunning = state.activeRunTimers.has(thread.id);
      clearRunTimers(thread.id);
      if (wasRunning) {
        const doneAt = new Date().toISOString();
        state.threads[idx] = {
          ...thread,
          status: "interrupted",
          updatedAt: doneAt,
        };
        const latestTurn = state.turnsByThread.get(thread.id)?.at(-1);
        if (latestTurn !== undefined && latestTurn.role === "assistant") {
          latestTurn.status = "interrupted";
          latestTurn.completedAt = doneAt;
        }
      }
      return HttpResponse.json({
        json: ThreadInterruptOutputSchema.parse({
          threadId: thread.id,
          interrupted: wasRunning,
          status: wasRunning ? "interrupted" : thread.status,
        }),
      });
    }),

    http.post(`${host.baseUrl}/rpc/threads/listEvents`, async ({ request }) => {
      const authError = requireAuth(request);
      if (authError !== null) {
        return authError;
      }
      const parsed = ThreadListEventsInputSchema.safeParse(
        await parseOptionalRpcInput(request)
      );
      if (!parsed.success) {
        return createOrpcErrorResponse(
          "INVALID_INPUT",
          "Invalid threads.listEvents input",
          400
        );
      }
      const allEvents = state.eventsByThread.get(parsed.data.threadId) ?? [];
      const afterSeq = parsed.data.afterSeq ?? 0;
      const filtered = allEvents.filter((evt) => evt.seq > afterSeq);
      const limited =
        parsed.data.limit === undefined
          ? filtered
          : filtered.slice(0, parsed.data.limit);
      return HttpResponse.json({
        json: ThreadListEventsOutputSchema.parse({
          threadId: parsed.data.threadId,
          events: limited,
          latestSeq: allEvents.at(-1)?.seq ?? 0,
        }),
      });
    }),

    // --- Approvals RPC ---
    http.post(
      `${host.baseUrl}/rpc/approvals/listPending`,
      async ({ request }) => {
        const authError = requireAuth(request);
        if (authError !== null) {
          return authError;
        }
        const parsed = ApprovalListPendingInputSchema.safeParse(
          await parseOptionalRpcInput(request)
        );
        if (!parsed.success) {
          return createOrpcErrorResponse(
            "INVALID_INPUT",
            "Invalid approvals.listPending input",
            400
          );
        }
        const targetThreadId = parsed.data?.threadId;
        const pending = [...state.approvals.values()].filter(
          (item) =>
            item.status === "pending" &&
            (targetThreadId === undefined || item.threadId === targetThreadId)
        );
        return HttpResponse.json({
          json: ApprovalListPendingOutputSchema.parse({ approvals: pending }),
        });
      }
    ),

    http.post(`${host.baseUrl}/rpc/approvals/resolve`, async ({ request }) => {
      const authError = requireAuth(request);
      if (authError !== null) {
        return authError;
      }
      const parsed = ApprovalResolveInputSchema.safeParse(
        await parseOptionalRpcInput(request)
      );
      if (!parsed.success) {
        return createOrpcErrorResponse(
          "INVALID_INPUT",
          "Invalid approvals.resolve input",
          400
        );
      }
      const existing = state.approvals.get(parsed.data.approvalId);
      if (existing === undefined) {
        return createOrpcErrorResponse("NOT_FOUND", "Approval not found", 404);
      }
      if (existing.status !== "pending") {
        return createOrpcErrorResponse(
          "CONFLICT",
          "Approval already resolved",
          409
        );
      }
      const resolvedAt = new Date().toISOString();
      const updated = ApprovalRequestSchema.parse({
        ...existing,
        status: parsed.data.decision,
        decisionReason: parsed.data.reason ?? null,
        resolvedAt,
      });
      state.approvals.set(updated.id, updated);

      const threadIdx = state.threads.findIndex(
        (item) => item.id === updated.threadId
      );
      const thread = threadIdx === -1 ? undefined : state.threads[threadIdx];
      if (thread !== undefined) {
        state.threads[threadIdx] = {
          ...thread,
          status: "idle",
          updatedAt: resolvedAt,
        };
      }

      appendThreadEvent(updated.threadId, {
        turnId: updated.turnId,
        runId: null,
        type: "approval.resolved",
        payload: {
          approval: updated,
          decision: parsed.data.decision,
          ...(parsed.data.reason === undefined
            ? {}
            : { reason: parsed.data.reason }),
        },
        occurredAt: resolvedAt,
      });
      broadcast("host.status", "approval.updated", { approval: updated });

      return HttpResponse.json({ json: updated });
    }),

    socketLink.addEventListener("connection", ({ client }) => {
      let authenticated = false;
      const subscriptions = new Set<WsChannel>();

      const sendControlFrame = (frame: WsServerControlFrame) => {
        const validated = WsServerControlFrameSchema.parse(frame);
        client.send(JSON.stringify(validated));
      };

      const sendChannelEvent = (
        channel: WsChannel,
        type: string,
        payload: unknown
      ) => {
        if (!authenticated || !subscriptions.has(channel)) {
          return;
        }
        seqByChannel[channel] += 1;
        sendControlFrame({
          type: "event",
          event: {
            daemonInstanceId: host.daemonInstanceId,
            stream: channel,
            seq: seqByChannel[channel],
            eventId: nextEventId(),
            occurredAt: new Date().toISOString(),
            type,
            payload,
          },
        });
      };

      liveBroadcasters.add(sendChannelEvent);

      const statusTimer = globalThis.setInterval(() => {
        if (!authenticated || !subscriptions.has("host.status")) {
          return;
        }
        const pendingCount = [...state.approvals.values()].filter(
          (item) => item.status === "pending"
        ).length;
        const payload = HostStatusPayloadSchema.parse({
          activeRuns: state.activeRunTimers.size,
          pendingApprovals: pendingCount,
          uptimeMs: Date.now() - startedAt,
        });
        sendChannelEvent("host.status", "host.status", payload);
      }, 3000);

      const ptyTimer = globalThis.setInterval(() => {
        if (!authenticated || !subscriptions.has("pty.output")) {
          return;
        }
        const payload = PtyOutputPayloadSchema.parse({
          ptyId: `${host.id}-pty-1`,
          chunk: `[${host.id}] seq=${seqByChannel["pty.output"] + 1} pty.output ok\r\n`,
        });
        sendChannelEvent("pty.output", "pty.output", payload);
      }, 2500);

      client.addEventListener("close", () => {
        liveBroadcasters.delete(sendChannelEvent);
        globalThis.clearInterval(statusTimer);
        globalThis.clearInterval(ptyTimer);
      });

      client.addEventListener("message", (event) => {
        if (typeof event.data !== "string") {
          return;
        }
        let parsedJson: unknown;
        try {
          parsedJson = JSON.parse(event.data);
        } catch {
          return;
        }

        const parsed = WsClientFrameSchema.safeParse(parsedJson);
        if (!parsed.success) {
          return;
        }

        const frame = parsed.data;
        if (!authenticated) {
          if (frame.type !== "auth" || frame.token !== host.token) {
            sendControlFrame({
              type: "auth_error",
              error: {
                code: "UNAUTHORIZED",
                message: "Invalid bearer token",
                retryable: false,
              },
            });
            client.close(4001, "Unauthorized");
            return;
          }
          authenticated = true;
          sendControlFrame({
            type: "auth_ok",
            daemonInstanceId: host.daemonInstanceId,
          });
          return;
        }

        switch (frame.type) {
          case "auth": {
            sendControlFrame({
              type: "auth_ok",
              daemonInstanceId: host.daemonInstanceId,
            });
            break;
          }
          case "subscribe": {
            if (
              frame.daemonInstanceId !== undefined &&
              frame.daemonInstanceId !== host.daemonInstanceId
            ) {
              sendControlFrame({
                type: "instance_mismatch",
                expectedDaemonInstanceId: frame.daemonInstanceId,
                actualDaemonInstanceId: host.daemonInstanceId,
              });
              return;
            }
            subscriptions.add(frame.channel);
            sendControlFrame({
              type: "replay_complete",
              channel: frame.channel,
              latestSeq: seqByChannel[frame.channel],
            });
            break;
          }
          case "unsubscribe": {
            subscriptions.delete(frame.channel);
            break;
          }
          case "ping": {
            sendControlFrame({
              type: "pong",
              timestamp: new Date().toISOString(),
            });
            break;
          }
          default: {
            break;
          }
        }
      });
    }),
  ];
};

export const handlers = MOCK_HOSTS.flatMap((host) => createHostHandlers(host));
