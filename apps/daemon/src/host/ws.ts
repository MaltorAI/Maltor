import crypto from "node:crypto";
import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";
import { promisify } from "node:util";

import type {
  DaemonInstanceId,
  HostStatusPayload,
  WsChannel,
  WsClientFrame,
  WsServerControlFrame,
  WsServerEventEnvelope,
} from "@maltor/contract";
import {
  EventIdSchema,
  WS_CHANNELS,
  WsClientFrameSchema,
} from "@maltor/contract";
import type { Logger } from "pino";
import type { RawData, WebSocket } from "ws";
import { WebSocketServer } from "ws";

import type { OriginHostPolicy } from "#infrastructure/auth/origin-host";
import type { TokenStore } from "#infrastructure/auth/token";
import { extractBearerToken } from "#infrastructure/auth/token";

import { createDomainError } from "./errors";

const AUTH_ERROR_CLOSE_CODE = 4001;
const DEFAULT_RING_CAPACITY = 512;
const DEFAULT_AUTH_TIMEOUT_MS = 5000;
const DEFAULT_PTY_COALESCE_MS = 32;

interface ChannelBuffer {
  latestSeq: number;
  events: WsServerEventEnvelope[];
}

interface ClientState {
  socket: WebSocket;
  authenticated: boolean;
  authTimer: ReturnType<typeof setTimeout> | null;
  subscriptions: Set<WsChannel>;
}

interface PendingPtyBatch {
  chunks: string[];
  timer: ReturnType<typeof setTimeout>;
}

export interface CreateWsHubOptions {
  daemonInstanceId: DaemonInstanceId;
  originHostPolicy: OriginHostPolicy;
  tokenStore: TokenStore;
  logger: Logger;
  ringCapacity?: number;
  authTimeoutMs?: number;
  ptyCoalesceMs?: number;
}

export interface WsHub {
  handleUpgrade: (
    request: IncomingMessage,
    socket: Duplex,
    head: Buffer
  ) => void;
  publish: (
    channel: WsChannel,
    type: string,
    payload: unknown
  ) => WsServerEventEnvelope;
  enqueuePtyOutput: (ptyId: string, chunk: string) => void;
  flushPtyOutput: (ptyId: string) => void;
  startStatusPublisher: (
    intervalMs: number,
    getStatus: () => HostStatusPayload
  ) => void;
  stopStatusPublisher: () => void;
  close: () => Promise<void>;
}

const rawDataToUtf8 = (data: RawData): string => {
  if (typeof data === "string") {
    return data;
  }
  if (Buffer.isBuffer(data)) {
    return data.toString("utf-8");
  }
  if (Array.isArray(data)) {
    return Buffer.concat(data).toString("utf-8");
  }
  return Buffer.from(data).toString("utf-8");
};

const sendFrame = (ws: WebSocket, frame: WsServerControlFrame): void => {
  if (ws.readyState !== ws.OPEN) {
    return;
  }
  ws.send(JSON.stringify(frame));
};

const writeRawHttpRejection = (socket: Duplex, statusLine: string): void => {
  try {
    socket.write(`HTTP/1.1 ${statusLine}\r\nConnection: close\r\n\r\n`);
  } catch {
    // Socket may already be destroyed.
  } finally {
    socket.destroy();
  }
};

export const createWsHub = (options: CreateWsHubOptions): WsHub => {
  const ringCapacity = Math.max(
    1,
    options.ringCapacity ?? DEFAULT_RING_CAPACITY
  );
  const authTimeoutMs = options.authTimeoutMs ?? DEFAULT_AUTH_TIMEOUT_MS;
  const ptyCoalesceMs = options.ptyCoalesceMs ?? DEFAULT_PTY_COALESCE_MS;

  const wss = new WebSocketServer({ noServer: true });
  const closeWss = promisify(wss.close.bind(wss));
  const clients = new Set<ClientState>();
  const channels = new Map<WsChannel, ChannelBuffer>();
  const pendingPty = new Map<string, PendingPtyBatch>();
  let statusInterval: ReturnType<typeof setInterval> | null = null;

  for (const channel of WS_CHANNELS) {
    channels.set(channel, { latestSeq: 0, events: [] });
  }

  const failAuth = (client: ClientState, message: string): void => {
    if (client.authTimer !== null) {
      clearTimeout(client.authTimer);
      client.authTimer = null;
    }
    sendFrame(client.socket, {
      type: "auth_error",
      error: createDomainError("UNAUTHORIZED", message),
    });
    client.socket.close(AUTH_ERROR_CLOSE_CODE, "Unauthorized");
  };

  const authenticateClient = (client: ClientState): void => {
    if (client.authTimer !== null) {
      clearTimeout(client.authTimer);
      client.authTimer = null;
    }
    client.authenticated = true;
    sendFrame(client.socket, {
      type: "auth_ok",
      daemonInstanceId: options.daemonInstanceId,
    });
  };

  const handleSubscribe = (
    client: ClientState,
    frame: Extract<WsClientFrame, { type: "subscribe" }>
  ): void => {
    // Step 1: Always check daemonInstanceId BEFORE lastSeq!
    if (
      frame.daemonInstanceId !== undefined &&
      frame.daemonInstanceId !== options.daemonInstanceId
    ) {
      sendFrame(client.socket, {
        type: "instance_mismatch",
        expectedDaemonInstanceId: frame.daemonInstanceId,
        actualDaemonInstanceId: options.daemonInstanceId,
      });
      return;
    }

    const buffer = channels.get(frame.channel);
    if (!buffer) {
      return;
    }

    // Step 2: Handle replay cursor if lastSeq was supplied.
    if (frame.lastSeq !== undefined) {
      const [oldestEvent] = buffer.events;
      if (oldestEvent !== undefined && frame.lastSeq < oldestEvent.seq - 1) {
        sendFrame(client.socket, {
          type: "replay_too_old",
          channel: frame.channel,
          oldestAvailableSeq: oldestEvent.seq,
          latestSeq: buffer.latestSeq,
        });
        return;
      }

      client.subscriptions.add(frame.channel);
      for (const event of buffer.events) {
        if (event.seq > frame.lastSeq) {
          sendFrame(client.socket, {
            type: "event",
            event,
          });
        }
      }
      sendFrame(client.socket, {
        type: "replay_complete",
        channel: frame.channel,
        latestSeq: buffer.latestSeq,
      });
      return;
    }

    // Step 3: Live subscription without replay cursor.
    client.subscriptions.add(frame.channel);
    sendFrame(client.socket, {
      type: "replay_complete",
      channel: frame.channel,
      latestSeq: buffer.latestSeq,
    });
  };

  const handleClientFrame = (client: ClientState, raw: RawData): void => {
    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(rawDataToUtf8(raw));
    } catch {
      if (!client.authenticated) {
        failAuth(client, "Malformed JSON frame before authentication");
      }
      return;
    }

    const parsed = WsClientFrameSchema.safeParse(parsedJson);
    if (!parsed.success) {
      if (!client.authenticated) {
        failAuth(client, "Invalid frame before authentication");
      }
      return;
    }

    const frame = parsed.data;

    if (!client.authenticated) {
      if (frame.type !== "auth") {
        failAuth(client, "Authentication required before sending frames");
        return;
      }
      if (!options.tokenStore.verify(frame.token)) {
        failAuth(client, "Invalid bearer token");
        return;
      }
      authenticateClient(client);
      return;
    }

    switch (frame.type) {
      case "auth": {
        if (!options.tokenStore.verify(frame.token)) {
          failAuth(client, "Invalid bearer token");
          return;
        }
        sendFrame(client.socket, {
          type: "auth_ok",
          daemonInstanceId: options.daemonInstanceId,
        });
        break;
      }
      case "subscribe": {
        handleSubscribe(client, frame);
        break;
      }
      case "unsubscribe": {
        client.subscriptions.delete(frame.channel);
        break;
      }
      case "ping": {
        sendFrame(client.socket, {
          type: "pong",
          timestamp: new Date().toISOString(),
        });
        break;
      }
      default: {
        break;
      }
    }
  };

  const publish = (
    channel: WsChannel,
    type: string,
    payload: unknown
  ): WsServerEventEnvelope => {
    const buffer = channels.get(channel);
    if (!buffer) {
      throw new Error(`Unknown WS channel: ${channel}`);
    }

    buffer.latestSeq += 1;
    const event: WsServerEventEnvelope = {
      daemonInstanceId: options.daemonInstanceId,
      stream: channel,
      seq: buffer.latestSeq,
      eventId: EventIdSchema.parse(crypto.randomUUID()),
      occurredAt: new Date().toISOString(),
      type,
      payload,
    };

    buffer.events.push(event);
    if (buffer.events.length > ringCapacity) {
      buffer.events.splice(0, buffer.events.length - ringCapacity);
    }

    for (const client of clients) {
      if (client.authenticated && client.subscriptions.has(channel)) {
        sendFrame(client.socket, {
          type: "event",
          event,
        });
      }
    }

    return event;
  };

  const flushPtyOutput = (ptyId: string): void => {
    const batch = pendingPty.get(ptyId);
    if (!batch) {
      return;
    }
    clearTimeout(batch.timer);
    pendingPty.delete(ptyId);

    const combined = batch.chunks.join("");
    if (combined.length === 0) {
      return;
    }

    publish("pty.output", "pty.output", {
      ptyId,
      chunk: combined,
    });
  };

  const enqueuePtyOutput = (ptyId: string, chunk: string): void => {
    if (chunk.length === 0) {
      return;
    }
    const existing = pendingPty.get(ptyId);
    if (existing) {
      existing.chunks.push(chunk);
      return;
    }

    const timer = setTimeout(() => {
      flushPtyOutput(ptyId);
    }, ptyCoalesceMs);
    timer.unref();

    pendingPty.set(ptyId, {
      chunks: [chunk],
      timer,
    });
  };

  const stopStatusPublisher = (): void => {
    if (statusInterval !== null) {
      clearInterval(statusInterval);
      statusInterval = null;
    }
  };

  const startStatusPublisher = (
    intervalMs: number,
    getStatus: () => HostStatusPayload
  ): void => {
    stopStatusPublisher();
    if (intervalMs <= 0) {
      return;
    }
    statusInterval = setInterval(() => {
      publish("host.status", "host.status", getStatus());
    }, intervalMs);
    statusInterval.unref();
  };

  const handleUpgrade = (
    request: IncomingMessage,
    socket: Duplex,
    head: Buffer
  ): void => {
    let pathname: string;
    try {
      ({ pathname } = new URL(request.url ?? "/", "http://127.0.0.1"));
    } catch {
      writeRawHttpRejection(socket, "400 Bad Request");
      return;
    }

    if (pathname !== "/ws") {
      writeRawHttpRejection(socket, "404 Not Found");
      return;
    }

    const { host, origin, authorization } = request.headers;
    const hostHeader = typeof host === "string" ? host : undefined;
    const originHeader = typeof origin === "string" ? origin : undefined;

    const validation = options.originHostPolicy.validateRequest(
      hostHeader,
      originHeader
    );
    if (!validation.ok) {
      options.logger.warn(
        { host: hostHeader, origin: originHeader },
        "ws upgrade rejected by origin/host policy"
      );
      writeRawHttpRejection(socket, "403 Forbidden");
      return;
    }

    const upgradeAuthHeader =
      typeof authorization === "string" ? authorization : undefined;

    wss.handleUpgrade(request, socket, head, (ws) => {
      const client: ClientState = {
        socket: ws,
        authenticated: false,
        authTimer: null,
        subscriptions: new Set(),
      };
      clients.add(client);

      const cleanupClient = () => {
        if (client.authTimer !== null) {
          clearTimeout(client.authTimer);
          client.authTimer = null;
        }
        clients.delete(client);
      };

      ws.once("close", cleanupClient);
      ws.on("error", (error) => {
        options.logger.debug({ err: error }, "ws client socket error");
      });
      ws.on("message", (data) => {
        handleClientFrame(client, data);
      });

      if (upgradeAuthHeader !== undefined) {
        const token = extractBearerToken(upgradeAuthHeader);
        if (options.tokenStore.verify(token)) {
          authenticateClient(client);
        } else {
          failAuth(client, "Invalid bearer token on upgrade");
        }
        return;
      }

      const timer = setTimeout(() => {
        if (!client.authenticated) {
          failAuth(client, "Authentication timeout");
        }
      }, authTimeoutMs);
      timer.unref();
      client.authTimer = timer;
    });
  };

  const close = async (): Promise<void> => {
    stopStatusPublisher();

    for (const [ptyId, batch] of pendingPty.entries()) {
      clearTimeout(batch.timer);
      pendingPty.delete(ptyId);
    }

    for (const client of clients) {
      if (client.authTimer !== null) {
        clearTimeout(client.authTimer);
        client.authTimer = null;
      }
      try {
        client.socket.terminate();
      } catch {
        // Ignore already-closed sockets.
      }
    }
    clients.clear();

    await closeWss();
  };

  return {
    handleUpgrade,
    publish,
    enqueuePtyOutput,
    flushPtyOutput,
    startStatusPublisher,
    stopStatusPublisher,
    close,
  };
};
