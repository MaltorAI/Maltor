import type {
  DaemonInstanceId,
  SystemEchoOutput,
  WsChannel,
  WsServerControlFrame,
} from "@maltor/contract";
import {
  DaemonInstanceIdSchema,
  EventIdSchema,
  HostStatusPayloadSchema,
  PtyOutputPayloadSchema,
  SystemEchoInputSchema,
  SystemEchoOutputSchema,
  SystemHealthOutputSchema,
  SystemInfoOutputSchema,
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
  json: z.unknown(),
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

const createHostHandlers = (host: MockHostConfig) => {
  const startedAt = Date.now();
  const echoCache = new Map<
    string,
    { message: string; output: SystemEchoOutput }
  >();
  const socketLink = ws.link(host.wsUrl);
  const seqByChannel: Record<WsChannel, number> = {
    "host.status": 0,
    "pty.output": 0,
  };

  const nextEventId = () =>
    EventIdSchema.parse(
      globalThis.crypto !== undefined &&
        typeof globalThis.crypto.randomUUID === "function"
        ? globalThis.crypto.randomUUID()
        : `${host.id}-${Date.now()}-${Math.random().toString(16).slice(2)}`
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
      if (!hasValidBearerToken(request, host.token)) {
        return createOrpcErrorResponse(
          "UNAUTHORIZED",
          "Invalid or missing bearer token",
          401
        );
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
      if (!hasValidBearerToken(request, host.token)) {
        return createOrpcErrorResponse(
          "UNAUTHORIZED",
          "Invalid or missing bearer token",
          401
        );
      }

      const rawBody = OrpcBodySchema.safeParse(await request.json());
      if (!rawBody.success) {
        return createOrpcErrorResponse(
          "INVALID_INPUT",
          "Invalid RPC body",
          400
        );
      }

      const parsedInput = SystemEchoInputSchema.safeParse(rawBody.data.json);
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

    socketLink.addEventListener("connection", ({ client }) => {
      let authenticated = false;
      const subscriptions = new Set<WsChannel>();

      const sendControlFrame = (frame: WsServerControlFrame) => {
        const validated = WsServerControlFrameSchema.parse(frame);
        client.send(JSON.stringify(validated));
      };

      const statusTimer = globalThis.setInterval(() => {
        if (!authenticated || !subscriptions.has("host.status")) {
          return;
        }
        seqByChannel["host.status"] += 1;
        const payload = HostStatusPayloadSchema.parse({
          activeRuns: host.id === "mock-local" ? 2 : 1,
          pendingApprovals: host.id === "mock-local" ? 1 : 0,
          uptimeMs: Date.now() - startedAt,
        });
        sendControlFrame({
          type: "event",
          event: {
            daemonInstanceId: host.daemonInstanceId,
            stream: "host.status",
            seq: seqByChannel["host.status"],
            eventId: nextEventId(),
            occurredAt: new Date().toISOString(),
            type: "host.status",
            payload,
          },
        });
      }, 3000);

      const ptyTimer = globalThis.setInterval(() => {
        if (!authenticated || !subscriptions.has("pty.output")) {
          return;
        }
        seqByChannel["pty.output"] += 1;
        const payload = PtyOutputPayloadSchema.parse({
          ptyId: `${host.id}-pty-1`,
          chunk: `[${host.id}] seq=${seqByChannel["pty.output"]} pty.output ok\r\n`,
        });
        sendControlFrame({
          type: "event",
          event: {
            daemonInstanceId: host.daemonInstanceId,
            stream: "pty.output",
            seq: seqByChannel["pty.output"],
            eventId: nextEventId(),
            occurredAt: new Date().toISOString(),
            type: "pty.output",
            payload,
          },
        });
      }, 2500);

      client.addEventListener("close", () => {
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
