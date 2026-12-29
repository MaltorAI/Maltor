import type {
  HostStatusPayload,
  PtyOutputPayload,
  ThreadEvent,
  WsApprovalUpdatedPayload,
  WsChannel,
  WsServerControlFrame,
  WsServerEventEnvelope,
} from "../events/ws";
import { THREAD_EVENT_TYPES } from "../events/ws";
import {
  zHostStatusPayload,
  zPtyOutputPayload,
  zThreadEvent,
  zWsApprovalUpdatedPayload,
  zWsServerControlFrame,
} from "../generated/zod.gen";
import { normalizeHttpBaseUrl } from "./client";
import type { CancelTimer } from "./types";

const THREAD_EVENT_TYPE_SET: ReadonlySet<string> = new Set<string>(
  THREAD_EVENT_TYPES
);

/** Derives the daemon `/ws` endpoint URL cleanly from an HTTP(S) base URL. */
export const deriveWebSocketUrl = (baseUrl: string): string => {
  const normalized = normalizeHttpBaseUrl(baseUrl);
  const parsed = new URL(normalized);
  const protocol = parsed.protocol === "https:" ? "wss:" : "ws:";
  const basePath = parsed.pathname.replace(/\/+$/u, "");
  return `${protocol}//${parsed.host}${basePath}/ws`;
};

export const addListener = <T>(set: Set<T>, listener: T): (() => void) => {
  set.add(listener);
  return () => {
    set.delete(listener);
  };
};

export const dispatchListeners = <TArgs extends unknown[]>(
  set: ReadonlySet<(...args: TArgs) => void>,
  ...args: TArgs
): void => {
  // Snapshot before invoking so re-entrant subscribe/unsubscribe cannot loop or skip listeners.
  const listeners = [...set];
  for (const listener of listeners) {
    listener(...args);
  }
};

export const invokeAndClear = (cancel: CancelTimer | null): null => {
  cancel?.();
  return null;
};

export const omitChannelCursor = (
  cursors: Partial<Record<WsChannel, number>>,
  channel: WsChannel
): Partial<Record<WsChannel, number>> => {
  const next: Partial<Record<WsChannel, number>> = {};
  for (const [key, value] of Object.entries(cursors)) {
    if (
      key !== channel &&
      value !== undefined &&
      (key === "host.status" || key === "pty.output")
    ) {
      next[key] = value;
    }
  }
  return next;
};

export type ParsedControlFrameResult =
  | { readonly ok: true; readonly frame: WsServerControlFrame }
  | { readonly ok: false; readonly message: string };

/** Parses and schema-validates an incoming raw WebSocket message into a typed server control frame. */
export const parseServerControlFrame = (
  rawData: unknown
): ParsedControlFrameResult => {
  if (typeof rawData !== "string") {
    return {
      ok: false,
      message: "Expected UTF-8 JSON WebSocket text frame",
    };
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawData);
  } catch {
    return {
      ok: false,
      message: "Malformed WebSocket JSON frame",
    };
  }

  const parsed = zWsServerControlFrame.safeParse(parsedJson);
  if (!parsed.success) {
    return {
      ok: false,
      message: "Invalid WebSocket control frame",
    };
  }

  return { ok: true, frame: parsed.data };
};

export type DecodedServerEvent =
  | {
      readonly ok: true;
      readonly kind: "host.status";
      readonly data: HostStatusPayload;
    }
  | {
      readonly ok: true;
      readonly kind: "approval.updated";
      readonly data: WsApprovalUpdatedPayload;
    }
  | { readonly ok: true; readonly kind: "thread"; readonly data: ThreadEvent }
  | {
      readonly ok: true;
      readonly kind: "pty.output";
      readonly data: PtyOutputPayload;
    }
  | { readonly ok: false; readonly message: string };

/** Schema-validates the typed payload inside a WebSocket server event envelope. */
export const decodeServerEventPayload = (
  envelope: WsServerEventEnvelope
): DecodedServerEvent => {
  if (envelope.type === "host.status") {
    const parsedStatus = zHostStatusPayload.safeParse(envelope.payload);
    if (!parsedStatus.success) {
      return { ok: false, message: "Invalid host.status event payload" };
    }
    return { ok: true, kind: "host.status", data: parsedStatus.data };
  }

  if (envelope.type === "approval.updated") {
    const parsedApproval = zWsApprovalUpdatedPayload.safeParse(
      envelope.payload
    );
    if (!parsedApproval.success) {
      return { ok: false, message: "Invalid approval.updated event payload" };
    }
    return { ok: true, kind: "approval.updated", data: parsedApproval.data };
  }

  if (THREAD_EVENT_TYPE_SET.has(envelope.type)) {
    const parsedThread = zThreadEvent.safeParse(envelope.payload);
    if (!parsedThread.success) {
      return { ok: false, message: `Invalid ${envelope.type} event payload` };
    }
    return { ok: true, kind: "thread", data: parsedThread.data };
  }

  if (envelope.stream === "pty.output" && envelope.type === "pty.output") {
    const parsedPty = zPtyOutputPayload.safeParse(envelope.payload);
    if (!parsedPty.success) {
      return { ok: false, message: "Invalid pty.output event payload" };
    }
    return { ok: true, kind: "pty.output", data: parsedPty.data };
  }

  return {
    ok: false,
    message: `Unsupported WebSocket event type "${envelope.type}" on stream "${envelope.stream}"`,
  };
};
