// Type-only import: spawning is strictly delegated to the injected `ProcessSpawner`.
import type { ChildProcess, SpawnOptions } from "node:child_process";
import crypto from "node:crypto";
import { Readable, Writable } from "node:stream";

// Quarantine `@agentclientprotocol/sdk` types and helpers inside `drivers/acp-v1/**`.
import type {
  AgentCapabilities as SdkAgentCapabilities,
  ContentBlock,
  McpServer as SdkMcpServer,
  RequestPermissionRequest,
  RequestPermissionResponse,
  SessionNotification,
  SessionUpdate,
} from "@agentclientprotocol/sdk";
import {
  client as createAcpClient,
  ndJsonStream,
  PROTOCOL_VERSION,
} from "@agentclientprotocol/sdk";

import type {
  AgentCapabilities,
  AgentConnection,
  AgentDriver,
  AgentEventListener,
  AgentMcpServerConfig,
  AgentPermissionOption,
  AgentPermissionRequest,
  AgentSession,
  AgentSpawnSpec,
  AgentTurnHandle,
  CanonicalAgentEvent,
  CanonicalAgentEventBase,
  CreateAgentSessionOptions,
} from "../../driver";

/**
 * Mandatory process-spawning capability injected by `@maltor/daemon` (no `child_process` fallback).
 */
export interface ProcessSpawner {
  spawn: (
    command: string,
    args: readonly string[],
    options?: {
      cwd?: string;
      env?: NodeJS.ProcessEnv;
      stdio?: SpawnOptions["stdio"];
    }
  ) => ChildProcess;
  kill: (child: ChildProcess, graceMs?: number) => Promise<void>;
}

export interface AgentLogger {
  debug: (context: Record<string, unknown>, message: string) => void;
}

export interface CreateAcpV1DriverOptions {
  daemonInstanceId: string;
  processSpawner: ProcessSpawner;
  logger: AgentLogger;
  defaultClientVersion?: string;
}

const isPresentObject = (value: unknown): boolean =>
  value !== undefined && value !== null;

const hasOwnNonNullProperty = (obj: unknown, key: string): boolean => {
  if (typeof obj !== "object" || obj === null || !(key in obj)) {
    return false;
  }
  const value = Reflect.get(obj, key) as unknown;
  return isPresentObject(value);
};

const normalizeCapabilities = (
  raw: SdkAgentCapabilities | undefined
): AgentCapabilities => {
  const sessionCaps = raw?.sessionCapabilities;
  const promptCaps = raw?.promptCapabilities;
  const mcpCaps = raw?.mcpCapabilities;

  return {
    loadSession: raw?.loadSession === true,
    resumeSession: isPresentObject(sessionCaps?.resume),
    listSessions: isPresentObject(sessionCaps?.list),
    forkSession: hasOwnNonNullProperty(sessionCaps, "fork"),
    imageInput: promptCaps?.image === true,
    audioInput: promptCaps?.audio === true,
    embeddedContext: promptCaps?.embeddedContext === true,
    mcpHttp: mcpCaps?.http === true,
    mcpSse: mcpCaps?.sse === true,
    systemPrompt: isPresentObject(sessionCaps?.systemPrompt),
  };
};

const toSdkMcpServers = (
  servers: readonly AgentMcpServerConfig[] | undefined
): SdkMcpServer[] => {
  if (!servers || servers.length === 0) {
    return [];
  }
  return servers.map((server) => ({
    type: server.type,
    name: server.name,
    url: server.url,
    headers: server.headers ? [...server.headers] : [],
  }));
};

const extractTextFromContentBlock = (block: ContentBlock): string | null => {
  if (block.type === "text") {
    return block.text;
  }
  return null;
};

interface ActiveRunState {
  runId: string;
  seq: number;
}

interface SessionEventRouter {
  emit: (
    makePayload: (base: CanonicalAgentEventBase) => CanonicalAgentEvent
  ) => void;
  setActiveRun: (runId: string) => void;
  addListener: (listener: AgentEventListener) => () => void;
}

const createSessionRouter = (daemonInstanceId: string): SessionEventRouter => {
  const listeners = new Set<AgentEventListener>();
  let activeRun: ActiveRunState | null = null;

  const ensureRun = (): ActiveRunState => {
    activeRun ??= {
      runId: `run-${crypto.randomUUID()}`,
      seq: 0,
    };
    return activeRun;
  };

  return {
    setActiveRun: (runId: string) => {
      activeRun = { runId, seq: 0 };
    },
    addListener: (listener: AgentEventListener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    emit: (makePayload) => {
      const run = ensureRun();
      run.seq += 1;
      const event = makePayload({
        daemonInstanceId,
        runId: run.runId,
        seq: run.seq,
        eventId: crypto.randomUUID(),
        occurredAt: new Date().toISOString(),
      });
      for (const listener of listeners) {
        listener(event);
      }
    },
  };
};

const mapSessionUpdateToEvent = (
  update: SessionUpdate,
  router: SessionEventRouter
): void => {
  if (
    update.sessionUpdate === "agent_message_chunk" ||
    update.sessionUpdate === "agent_thought_chunk"
  ) {
    const text = extractTextFromContentBlock(update.content);
    if (text === null) {
      return;
    }
    const kind =
      update.sessionUpdate === "agent_message_chunk"
        ? "text_delta"
        : "thought_delta";
    const messageId =
      typeof update.messageId === "string" ? update.messageId : undefined;
    router.emit((base) => ({
      ...base,
      kind,
      text,
      ...(messageId === undefined ? {} : { messageId }),
    }));
    return;
  }

  if (
    update.sessionUpdate === "tool_call" ||
    update.sessionUpdate === "tool_call_update"
  ) {
    const title = typeof update.title === "string" ? update.title : undefined;
    const status =
      typeof update.status === "string" ? update.status : undefined;
    router.emit((base) => ({
      ...base,
      kind: "tool_update",
      toolCallId: update.toolCallId,
      ...(title === undefined ? {} : { title }),
      ...(status === undefined ? {} : { status }),
      ...(update.rawInput === undefined ? {} : { rawInput: update.rawInput }),
      ...(update.rawOutput === undefined
        ? {}
        : { rawOutput: update.rawOutput }),
    }));
    return;
  }

  if (update.sessionUpdate === "usage_update") {
    const costAmount = update.cost?.amount;
    const costCurrency = update.cost?.currency;
    router.emit((base) => ({
      ...base,
      kind: "usage_patch",
      used: update.used,
      size: update.size,
      ...(costAmount === undefined ? {} : { costAmount }),
      ...(costCurrency === undefined ? {} : { costCurrency }),
    }));
  }
};

const toUint8ArrayReadableStream = (
  nodeReadable: Readable
): ReadableStream<Uint8Array> => {
  const webStream = Readable.toWeb(nodeReadable);
  const decoderTransform = new TransformStream<unknown, Uint8Array>({
    transform: (chunk, controller) => {
      if (chunk instanceof Uint8Array) {
        controller.enqueue(chunk);
      } else if (typeof chunk === "string") {
        controller.enqueue(Buffer.from(chunk, "utf-8"));
      }
    },
  });
  return webStream.pipeThrough(decoderTransform);
};

/**
 * Creates an ACP v1 `AgentDriver` backed by `@agentclientprotocol/sdk`.
 * Requires an injected `ProcessSpawner` so subprocess trees are reaped cleanly on close or init failure.
 */
export const createAcpV1Driver = (
  options: CreateAcpV1DriverOptions
): AgentDriver => ({
  protocolName: "acp-v1",
  connect: async (spec: AgentSpawnSpec): Promise<AgentConnection> => {
    const child = options.processSpawner.spawn(spec.command, spec.args, {
      stdio: ["pipe", "pipe", "pipe"],
      ...(spec.cwd === undefined ? {} : { cwd: spec.cwd }),
      ...(spec.env === undefined ? {} : { env: spec.env }),
    });

    if (!child.stdin || !child.stdout || !child.stderr) {
      await options.processSpawner.kill(child);
      throw new Error("ACP agent process missing stdio pipes");
    }

    // Route stderr exclusively to diagnostics, never into the JSON-RPC stream.
    let stderrBuffer = "";
    child.stderr.setEncoding("utf-8");
    child.stderr.on("data", (chunk: string) => {
      stderrBuffer += chunk;
      const lines = stderrBuffer.split(/\r?\n/u);
      stderrBuffer = lines.pop() ?? "";
      for (const line of lines) {
        if (line.length > 0) {
          options.logger.debug({ pid: child.pid, stderr: line }, "acp stderr");
        }
      }
    });

    const sessionRouters = new Map<string, SessionEventRouter>();

    const acpClient = createAcpClient()
      .onNotification("session/update", ({ params }) => {
        const notification: SessionNotification = params;
        const router = sessionRouters.get(notification.sessionId);
        if (!router) {
          return;
        }
        mapSessionUpdateToEvent(notification.update, router);
      })
      .onRequest(
        "session/request_permission",
        async ({ params }): Promise<RequestPermissionResponse> => {
          const req: RequestPermissionRequest = params;
          const mappedOptions: AgentPermissionOption[] = req.options.map(
            (opt) => ({
              optionId: opt.optionId,
              name: opt.name,
              kind: opt.kind,
            })
          );
          const title =
            typeof req.toolCall.title === "string"
              ? req.toolCall.title
              : undefined;

          const router = sessionRouters.get(req.sessionId);
          router?.emit((base) => ({
            ...base,
            kind: "permission_request",
            sessionId: req.sessionId,
            toolCallId: req.toolCall.toolCallId,
            ...(title === undefined ? {} : { title }),
            options: mappedOptions,
          }));

          // Fail closed: cancel the tool call if no permission handler is registered.
          if (!spec.onPermissionRequest) {
            return { outcome: { outcome: "cancelled" } };
          }

          const requestPayload: AgentPermissionRequest = {
            sessionId: req.sessionId,
            toolCallId: req.toolCall.toolCallId,
            ...(title === undefined ? {} : { title }),
            options: mappedOptions,
          };

          const decision = await spec.onPermissionRequest(requestPayload);
          if (decision.outcome === "selected") {
            return {
              outcome: {
                outcome: "selected",
                optionId: decision.optionId,
              },
            };
          }
          return { outcome: { outcome: "cancelled" } };
        }
      );

    const writable = Writable.toWeb(child.stdin) as WritableStream<Uint8Array>;
    const readable = toUint8ArrayReadableStream(child.stdout);
    const stream = ndJsonStream(writable, readable);
    const connection = acpClient.connect(stream);

    let closed = false;
    const close = async (graceMs?: number): Promise<void> => {
      if (closed) {
        return;
      }
      closed = true;
      try {
        connection.close();
      } catch {
        // Ignore already-closed stream errors.
      }
      // Always reap the full process tree via the injected spawner even after closing the stream.
      await options.processSpawner.kill(child, graceMs);
    };

    try {
      const initResponse = await connection.agent.request("initialize", {
        protocolVersion: PROTOCOL_VERSION,
        clientInfo: {
          name: "maltord",
          version:
            spec.clientVersion ?? options.defaultClientVersion ?? "0.0.0",
        },
        // Permanently empty: disables deprecated ACP v1 client `fs/*` and `terminal/*` callbacks.
        clientCapabilities: {},
      });

      const capabilities = normalizeCapabilities(
        initResponse.agentCapabilities
      );
      const agentInfo = initResponse.agentInfo
        ? {
            name: initResponse.agentInfo.name,
            version: initResponse.agentInfo.version,
          }
        : undefined;

      const createSession = async (
        sessionOptions: CreateAgentSessionOptions
      ): Promise<AgentSession> => {
        const response = await connection.agent.request("session/new", {
          cwd: sessionOptions.cwd,
          mcpServers: toSdkMcpServers(sessionOptions.mcpServers),
        });

        const { sessionId } = response;
        const router = createSessionRouter(options.daemonInstanceId);
        sessionRouters.set(sessionId, router);

        return {
          sessionId,
          onEvent: (listener) => router.addListener(listener),
          startTurn: (
            prompt: string,
            explicitRunId?: string
          ): AgentTurnHandle => {
            const runId = explicitRunId ?? `run-${crypto.randomUUID()}`;
            router.setActiveRun(runId);

            const runPrompt = async (): Promise<{ stopReason: string }> => {
              try {
                const promptResult = await connection.agent.request(
                  "session/prompt",
                  {
                    sessionId,
                    prompt: [{ type: "text", text: prompt }],
                  }
                );
                router.emit((base) => ({
                  ...base,
                  kind: "turn_finished",
                  stopReason: promptResult.stopReason,
                }));
                return { stopReason: promptResult.stopReason };
              } catch (error) {
                const message =
                  error instanceof Error ? error.message : String(error);
                router.emit((base) => ({
                  ...base,
                  kind: "error",
                  message,
                }));
                throw error;
              }
            };

            return { runId, done: runPrompt() };
          },
          cancelTurn: async (): Promise<void> => {
            await connection.agent.notify("session/cancel", { sessionId });
          },
        };
      };

      return {
        protocolVersion: initResponse.protocolVersion,
        pid: child.pid,
        capabilities,
        ...(agentInfo === undefined ? {} : { agentInfo }),
        createSession,
        close,
      };
    } catch (error) {
      await close();
      throw error;
    }
  },
});
