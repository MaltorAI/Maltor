import type { DaemonInstanceId, EventId, RunId } from "@maltor/contract";

export interface AgentCapabilities {
  loadSession: boolean;
  resumeSession: boolean;
  listSessions: boolean;
  forkSession: boolean;
  imageInput: boolean;
  audioInput: boolean;
  embeddedContext: boolean;
  mcpHttp: boolean;
  mcpSse: boolean;
  systemPrompt: boolean;
}

export interface CanonicalAgentEventBase {
  daemonInstanceId: DaemonInstanceId;
  runId: RunId;
  seq: number;
  eventId: EventId;
  occurredAt: string;
}

export interface AgentPermissionOption {
  optionId: string;
  name: string;
  kind: string;
}

export type CanonicalAgentEvent = CanonicalAgentEventBase &
  (
    | { kind: "text_delta"; text: string; messageId?: string }
    | { kind: "thought_delta"; text: string; messageId?: string }
    | {
        kind: "tool_update";
        toolCallId: string;
        title?: string;
        status?: string;
        rawInput?: unknown;
        rawOutput?: unknown;
      }
    | { kind: "terminal_output"; terminalId: string; chunk: string }
    | {
        kind: "usage_patch";
        used?: number;
        size?: number;
        costAmount?: number;
        costCurrency?: string;
      }
    | {
        kind: "permission_request";
        sessionId: string;
        toolCallId: string;
        title?: string;
        options: readonly AgentPermissionOption[];
      }
    | { kind: "turn_finished"; stopReason: string }
    | { kind: "replay_complete"; sessionId: string }
    | { kind: "error"; message: string; code?: string }
  );

export type PermissionDecision =
  | { outcome: "selected"; optionId: string }
  | { outcome: "cancelled" };

export interface AgentPermissionRequest {
  sessionId: string;
  toolCallId: string;
  title?: string;
  options: readonly AgentPermissionOption[];
}

export type PermissionRequestHandler = (
  request: AgentPermissionRequest
) => Promise<PermissionDecision> | PermissionDecision;

export type AgentEventListener = (event: CanonicalAgentEvent) => void;

export interface AgentMcpServerConfig {
  type: "http" | "sse";
  name: string;
  url: string;
  headers?: readonly { name: string; value: string }[];
}

export interface AgentSpawnSpec {
  command: string;
  args: readonly string[];
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  clientVersion?: string;
  onPermissionRequest?: PermissionRequestHandler;
}

export interface CreateAgentSessionOptions {
  cwd: string;
  mcpServers?: readonly AgentMcpServerConfig[];
}

export interface AgentTurnHandle {
  runId: RunId;
  done: Promise<{ stopReason: string }>;
}

export interface AgentSession {
  readonly sessionId: string;
  onEvent: (listener: AgentEventListener) => () => void;
  startTurn: (prompt: string, runId?: RunId) => AgentTurnHandle;
  cancelTurn: () => Promise<void>;
}

export interface AgentConnection {
  readonly protocolVersion: number;
  readonly pid: number | undefined;
  readonly capabilities: AgentCapabilities;
  readonly agentInfo?: { name: string; version: string };
  createSession: (options: CreateAgentSessionOptions) => Promise<AgentSession>;
  close: (graceMs?: number) => Promise<void>;
}

export interface AgentDriver {
  readonly protocolName: string;
  connect: (spec: AgentSpawnSpec) => Promise<AgentConnection>;
}
