import type { CanonicalAgentEvent } from "@maltor/agents";
import type { EventId, RunId, ThreadId, TurnId } from "@maltor/contract";
import { EventIdSchema } from "@maltor/contract";

import type { NewThreadEvent } from "./ports";

export interface ToContractAgentEventContext {
  threadId: ThreadId;
  turnId: TurnId;
  runId: RunId;
  accumulatedContent?: string;
}

interface EventBaseFields {
  id: EventId;
  threadId: ThreadId;
  turnId: TurnId;
  runId: RunId;
  occurredAt: string;
}

const TERMINAL_TOOL_STATUSES = new Set([
  "completed",
  "failed",
  "error",
  "cancelled",
  "canceled",
]);

const ERROR_TOOL_STATUSES = new Set(["failed", "error"]);

const normalizeOccurredAt = (raw: string): string =>
  Number.isNaN(Date.parse(raw)) ? new Date().toISOString() : raw;

const mapToolUpdateEvent = (
  event: Extract<CanonicalAgentEvent, { kind: "tool_update" }>,
  base: EventBaseFields
): NewThreadEvent => {
  const normalizedStatus = event.status?.toLowerCase();
  const isResult =
    event.rawOutput !== undefined ||
    (normalizedStatus !== undefined &&
      TERMINAL_TOOL_STATUSES.has(normalizedStatus));

  if (isResult) {
    const isError =
      normalizedStatus !== undefined &&
      ERROR_TOOL_STATUSES.has(normalizedStatus);
    return {
      ...base,
      type: "tool.result",
      payload: {
        toolCallId: event.toolCallId,
        ...(event.title === undefined ? {} : { toolName: event.title }),
        status: event.status ?? "completed",
        ...(event.rawOutput === undefined ? {} : { output: event.rawOutput }),
        isError,
      },
    };
  }

  return {
    ...base,
    type: "tool.call",
    payload: {
      toolCallId: event.toolCallId,
      toolName: event.title ?? event.toolCallId,
      status: event.status ?? "in_progress",
      ...(event.rawInput === undefined ? {} : { input: event.rawInput }),
    },
  };
};

/**
 * Anti-corruption mapper translating `@maltor/agents`'s opaque-ID `CanonicalAgentEvent`
 * stream into validated `@maltor/contract` `ThreadEvent` records at the daemon boundary.
 *
 * Returns `null` for substrate-internal events (`permission_request`, `usage_patch`,
 * `terminal_output`, `replay_complete`) that are owned by dedicated subsystems
 * (such as `ApprovalGate` or telemetry).
 */
export const toContractAgentEvent = (
  event: CanonicalAgentEvent,
  context: ToContractAgentEventContext
): NewThreadEvent | null => {
  const base: EventBaseFields = {
    id: EventIdSchema.parse(event.eventId),
    threadId: context.threadId,
    turnId: context.turnId,
    runId: context.runId,
    occurredAt: normalizeOccurredAt(event.occurredAt),
  };

  switch (event.kind) {
    case "text_delta": {
      return {
        ...base,
        type: "text.delta",
        payload: {
          delta: event.text,
          ...(event.messageId === undefined
            ? {}
            : { messageId: event.messageId }),
        },
      };
    }

    case "thought_delta": {
      return {
        ...base,
        type: "thinking.delta",
        payload: {
          delta: event.text,
          ...(event.messageId === undefined
            ? {}
            : { messageId: event.messageId }),
        },
      };
    }

    case "tool_update": {
      return mapToolUpdateEvent(event, base);
    }

    case "turn_finished": {
      return {
        ...base,
        type: "turn.completed",
        payload: {
          stopReason: event.stopReason,
          content: context.accumulatedContent ?? "",
        },
      };
    }

    case "error": {
      return {
        ...base,
        type: "turn.failed",
        payload: {
          message: event.message,
          ...(event.code === undefined ? {} : { code: event.code }),
        },
      };
    }

    case "permission_request":
    case "usage_patch":
    case "terminal_output":
    case "replay_complete": {
      return null;
    }

    default: {
      return null;
    }
  }
};
