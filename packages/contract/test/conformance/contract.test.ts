import { describe, expect, it } from "vitest";

import {
  contract,
  DaemonInstanceIdSchema,
  DesktopThemeSourceSchema,
  DomainErrorEnvelopeSchema,
  EventIdSchema,
  HostConnectionStateSchema,
  HostIdSchema,
  HostStatusPayloadSchema,
  IdempotencyKeySchema,
  LocalDaemonCredentialsSchema,
  PtyOutputPayloadSchema,
  RunIdSchema,
  SessionIdSchema,
  SystemEchoInputSchema,
  SystemEchoOutputSchema,
  SystemHealthOutputSchema,
  SystemInfoOutputSchema,
  WsClientFrameSchema,
  WsServerControlFrameSchema,
  WsServerEventEnvelopeSchema,
} from "../../src/index";

describe("ID schemas", () => {
  it("accepts valid trimmed host, daemon, and session IDs", () => {
    expect(HostIdSchema.parse("  host-local  ")).toBe("host-local");
    expect(DaemonInstanceIdSchema.parse("daemon-1")).toBe("daemon-1");
    expect(SessionIdSchema.parse("sess-1")).toBe("sess-1");
  });

  it("accepts valid run, event, and idempotency IDs", () => {
    expect(RunIdSchema.parse("run-1")).toBe("run-1");
    expect(EventIdSchema.parse("evt-1")).toBe("evt-1");
    expect(IdempotencyKeySchema.parse("idem-1")).toBe("idem-1");
  });

  it("rejects empty, whitespace-only, and overlong IDs", () => {
    expect(HostIdSchema.safeParse("").success).toBeFalsy();
    expect(HostIdSchema.safeParse("   \t\n  ").success).toBeFalsy();
    expect(
      DaemonInstanceIdSchema.safeParse("a".repeat(129)).success
    ).toBeFalsy();
  });
});

describe("domain error envelope", () => {
  it("round-trips valid error envelopes with and without details", () => {
    const withoutDetails = {
      code: "UNAUTHORIZED",
      message: "Token expired",
      retryable: false,
    } as const;
    expect(DomainErrorEnvelopeSchema.parse(withoutDetails)).toStrictEqual(
      withoutDetails
    );

    const withDetails = {
      code: "REPLAY_TOO_OLD",
      message: "Cursor fell behind ring buffer",
      retryable: true,
      details: { oldestAvailableSeq: 42, requestedSeq: 10 },
    } as const;
    expect(DomainErrorEnvelopeSchema.parse(withDetails)).toStrictEqual(
      withDetails
    );
  });

  it("rejects unknown error codes and empty messages", () => {
    expect(
      DomainErrorEnvelopeSchema.safeParse({
        code: "UNKNOWN_CODE",
        message: "oops",
        retryable: false,
      }).success
    ).toBeFalsy();

    expect(
      DomainErrorEnvelopeSchema.safeParse({
        code: "INTERNAL_ERROR",
        message: "",
        retryable: true,
      }).success
    ).toBeFalsy();
  });
});

describe("system oRPC contract", () => {
  it("exposes health, info, and echo procedures", () => {
    expect(contract.system.health["~orpc"].outputSchema).toBeDefined();
    expect(contract.system.info["~orpc"].outputSchema).toBeDefined();
    expect(contract.system.echo["~orpc"].inputSchema).toBeDefined();
    expect(contract.system.echo["~orpc"].outputSchema).toBeDefined();
  });

  it("validates system.health outputs", () => {
    const valid = { ok: true, timestamp: "2026-12-15T00:00:00.000Z" };
    expect(SystemHealthOutputSchema.parse(valid)).toStrictEqual(valid);
    expect(
      SystemHealthOutputSchema.safeParse({
        ok: false,
        timestamp: "2026-12-15T00:00:00.000Z",
      }).success
    ).toBeFalsy();
  });

  it("validates system.info outputs", () => {
    const valid = {
      daemonInstanceId: "daemon-abc",
      protocolVersion: "1.0",
      version: "0.1.0",
      platform: "darwin",
      arch: "arm64",
      nodeVersion: "v24.14.0",
      capabilities: {
        acpV1: true,
        mcpStreamableHttp: true,
        pty: true,
        webStatic: false,
      },
    };
    expect(SystemInfoOutputSchema.parse(valid)).toStrictEqual(valid);
    expect(
      SystemInfoOutputSchema.safeParse({
        ...valid,
        capabilities: { acpV1: true },
      }).success
    ).toBeFalsy();
  });

  it("validates system.echo inputs and outputs", () => {
    const input = { idempotencyKey: "key-123", message: "hello maltor" };
    expect(SystemEchoInputSchema.parse(input)).toStrictEqual(input);
    expect(
      SystemEchoInputSchema.safeParse({ idempotencyKey: " ", message: "hi" })
        .success
    ).toBeFalsy();

    const output = {
      idempotencyKey: "key-123",
      message: "hello maltor",
      echoedAt: "2026-12-15T00:00:00.000Z",
      daemonInstanceId: "daemon-abc",
    };
    expect(SystemEchoOutputSchema.parse(output)).toStrictEqual(output);
  });
});

describe("WebSocket frames and connection states", () => {
  it("validates all 8 host connection states", () => {
    const states = [
      "connecting",
      "connected",
      "degraded",
      "reconnecting",
      "offline",
      "auth-expired",
      "host-unavailable",
      "replay-too-old",
    ];
    expect(
      states.map((state) => HostConnectionStateSchema.parse(state))
    ).toStrictEqual(states);
    expect(HostConnectionStateSchema.safeParse("unknown").success).toBeFalsy();
  });

  it("validates WS client frames", () => {
    expect(
      WsClientFrameSchema.parse({ type: "auth", token: "secret-token" })
    ).toStrictEqual({ type: "auth", token: "secret-token" });

    expect(
      WsClientFrameSchema.parse({
        type: "subscribe",
        channel: "host.status",
        lastSeq: 12,
        daemonInstanceId: "daemon-1",
      })
    ).toStrictEqual({
      type: "subscribe",
      channel: "host.status",
      lastSeq: 12,
      daemonInstanceId: "daemon-1",
    });

    expect(
      WsClientFrameSchema.parse({ type: "unsubscribe", channel: "pty.output" })
    ).toStrictEqual({ type: "unsubscribe", channel: "pty.output" });

    expect(WsClientFrameSchema.parse({ type: "ping" })).toStrictEqual({
      type: "ping",
    });

    expect(
      WsClientFrameSchema.safeParse({
        type: "subscribe",
        channel: "invalid.channel",
      }).success
    ).toBeFalsy();
  });

  it("validates WS server control frames", () => {
    const replayTooOld = {
      type: "replay_too_old",
      channel: "host.status",
      oldestAvailableSeq: 50,
      latestSeq: 120,
    } as const;
    expect(WsServerControlFrameSchema.parse(replayTooOld)).toStrictEqual(
      replayTooOld
    );

    const instanceMismatch = {
      type: "instance_mismatch",
      expectedDaemonInstanceId: "daemon-old",
      actualDaemonInstanceId: "daemon-new",
    } as const;
    expect(WsServerControlFrameSchema.parse(instanceMismatch)).toStrictEqual(
      instanceMismatch
    );

    const envelope = {
      daemonInstanceId: "daemon-1",
      stream: "pty.output",
      seq: 0,
      eventId: "evt-0",
      occurredAt: "2026-12-15T00:00:00.000Z",
      type: "pty.chunk",
      payload: { ptyId: "pty-1", chunk: "hello\r\n" },
    } as const;
    expect(WsServerEventEnvelopeSchema.parse(envelope)).toStrictEqual(envelope);
    expect(
      WsServerControlFrameSchema.parse({ type: "event", event: envelope })
    ).toStrictEqual({ type: "event", event: envelope });
  });

  it("validates WS channel payloads", () => {
    expect(
      HostStatusPayloadSchema.parse({
        activeRuns: 2,
        pendingApprovals: 1,
        uptimeMs: 5000,
      })
    ).toStrictEqual({
      activeRuns: 2,
      pendingApprovals: 1,
      uptimeMs: 5000,
    });

    expect(
      PtyOutputPayloadSchema.parse({ ptyId: "pty-1", chunk: "ls -la\n" })
    ).toStrictEqual({ ptyId: "pty-1", chunk: "ls -la\n" });
  });
});

describe("Desktop bridge schemas", () => {
  it("round-trips LocalDaemonCredentialsSchema", () => {
    const creds = {
      baseUrl: "http://127.0.0.1:14310",
      token: "dev-session-token",
      daemonInstanceId: "daemon-dev-1",
    };
    expect(LocalDaemonCredentialsSchema.parse(creds)).toStrictEqual(creds);
    expect(
      LocalDaemonCredentialsSchema.safeParse({
        baseUrl: "not-a-url",
        token: "dev-session-token",
      }).success
    ).toBeFalsy();
  });

  it("validates DesktopThemeSourceSchema values", () => {
    const validThemes = ["system", "light", "dark"] as const;
    expect(
      validThemes.map((theme) => DesktopThemeSourceSchema.parse(theme))
    ).toStrictEqual(validThemes);

    const invalidThemes = ["auto", "DARK", "", null, 42];
    expect(
      invalidThemes.map(
        (theme) => DesktopThemeSourceSchema.safeParse(theme).success
      )
    ).toStrictEqual(invalidThemes.map(() => false));
  });
});
