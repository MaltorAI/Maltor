import { once } from "node:events";
import { IncomingMessage } from "node:http";
import { setTimeout as delay } from "node:timers/promises";

import type { WsServerControlFrame } from "@maltor/contract";
import {
  DaemonInstanceIdSchema,
  WsServerControlFrameSchema,
} from "@maltor/contract";
import { afterEach, describe, expect, it } from "vitest";
import type { RawData } from "ws";
import { WebSocket } from "ws";

import type { DaemonHandle } from "#compose/daemon";
import { startDaemon } from "#compose/daemon";

const activeDaemons: DaemonHandle[] = [];
const activeSockets: WebSocket[] = [];

const ignoreError = (): void => {
  // Expected error listener for intentionally rejected WS handshakes.
};

const rawToString = (raw: RawData): string => {
  if (typeof raw === "string") {
    return raw;
  }
  if (Buffer.isBuffer(raw)) {
    return raw.toString("utf-8");
  }
  if (Array.isArray(raw)) {
    return Buffer.concat(raw).toString("utf-8");
  }
  return Buffer.from(raw).toString("utf-8");
};

interface MessageQueue {
  next: (timeoutMs?: number) => Promise<WsServerControlFrame>;
  waitForClose: (
    timeoutMs?: number
  ) => Promise<{ code: number; reason: string }>;
}

const attachQueue = (ws: WebSocket): MessageQueue => {
  const buffered: WsServerControlFrame[] = [];

  ws.on("message", (raw: RawData) => {
    const parsed = WsServerControlFrameSchema.parse(
      JSON.parse(rawToString(raw))
    );
    buffered.push(parsed);
  });

  const closePromise = once(ws, "close").then(([code, reasonBuf]) => ({
    code: Number(code),
    reason: Buffer.isBuffer(reasonBuf) ? reasonBuf.toString("utf-8") : "",
  }));

  const pollNext = async (deadline: number): Promise<WsServerControlFrame> => {
    const existing = buffered.shift();
    if (existing !== undefined) {
      return existing;
    }
    if (Date.now() >= deadline) {
      throw new Error("Timed out waiting for WS frame");
    }
    await delay(10);
    return await pollNext(deadline);
  };

  return {
    next: async (timeoutMs = 3000) => await pollNext(Date.now() + timeoutMs),
    waitForClose: async (timeoutMs = 3000) => {
      const winner = await Promise.race([closePromise, delay(timeoutMs, null)]);
      if (winner === null) {
        throw new Error(`Timed out waiting for WS close (${timeoutMs}ms)`);
      }
      return winner;
    },
  };
};

const connectWs = async (
  url: string,
  headers?: Record<string, string>
): Promise<{ ws: WebSocket; queue: MessageQueue }> => {
  const ws = new WebSocket(
    url,
    headers === undefined ? undefined : { headers }
  );
  activeSockets.push(ws);
  const queue = attachQueue(ws);
  await once(ws, "open");
  return { ws, queue };
};

const expectUpgradeRejected = async (
  url: string,
  headers: Record<string, string>
): Promise<number> => {
  const ws = new WebSocket(url, { headers });
  activeSockets.push(ws);
  ws.on("error", ignoreError);
  const eventArgs: unknown = await once(ws, "unexpected-response");
  const res: unknown = Array.isArray(eventArgs) ? eventArgs.at(1) : undefined;
  if (!(res instanceof IncomingMessage)) {
    throw new TypeError("Expected IncomingMessage on unexpected-response");
  }
  const statusCode = res.statusCode ?? 0;
  res.resume();
  res.destroy();
  return statusCode;
};

describe("websocket hub", () => {
  afterEach(async () => {
    while (activeSockets.length > 0) {
      const ws = activeSockets.pop();
      if (ws && ws.readyState !== WebSocket.CLOSED) {
        ws.on("error", ignoreError);
        ws.terminate();
      }
    }
    const daemons = activeDaemons.splice(0);
    await Promise.all(
      daemons.map(async (daemon) => {
        await daemon.stop("test-cleanup");
      })
    );
  });

  it("rejects disallowed Origin and Host headers at HTTP upgrade with 403", async () => {
    const daemon = await startDaemon({
      mode: "test",
      hostStatusIntervalMs: 0,
    });
    activeDaemons.push(daemon);

    const badOriginStatus = await expectUpgradeRejected(daemon.wsUrl, {
      origin: "https://evil.example",
    });
    const badHostStatus = await expectUpgradeRejected(daemon.wsUrl, {
      host: "evil.example:9999",
    });

    expect(badOriginStatus).toBe(403);
    expect(badHostStatus).toBe(403);
  });

  it("enforces auth frame before other frames and responds to ping with pong", async () => {
    const daemon = await startDaemon({
      mode: "test",
      hostStatusIntervalMs: 0,
    });
    activeDaemons.push(daemon);

    const badTokenClient = await connectWs(daemon.wsUrl);
    badTokenClient.ws.send(JSON.stringify({ type: "auth", token: "wrong" }));
    const badTokenFrame = await badTokenClient.queue.next();
    const badTokenClosed = await badTokenClient.queue.waitForClose();
    expect(badTokenFrame.type).toBe("auth_error");
    expect(badTokenClosed.code).toBe(4001);

    const unauthSubClient = await connectWs(daemon.wsUrl);
    unauthSubClient.ws.send(
      JSON.stringify({ type: "subscribe", channel: "host.status" })
    );
    const unauthSubFrame = await unauthSubClient.queue.next();
    expect(unauthSubFrame.type).toBe("auth_error");

    const validClient = await connectWs(daemon.wsUrl);
    validClient.ws.send(JSON.stringify({ type: "auth", token: daemon.token }));
    const authOk = await validClient.queue.next();
    expect(authOk).toStrictEqual({
      type: "auth_ok",
      daemonInstanceId: daemon.daemonInstanceId,
    });

    validClient.ws.send(JSON.stringify({ type: "ping" }));
    const pong = await validClient.queue.next();
    expect(pong.type).toBe("pong");
  });

  it("replays exact missed events after reconnect with lastSeq", async () => {
    const daemon = await startDaemon({
      mode: "test",
      wsRingCapacity: 8,
      hostStatusIntervalMs: 0,
    });
    activeDaemons.push(daemon);

    const client1 = await connectWs(daemon.wsUrl, {
      authorization: `Bearer ${daemon.token}`,
    });
    await client1.queue.next();
    client1.ws.send(
      JSON.stringify({ type: "subscribe", channel: "host.status" })
    );
    await client1.queue.next();

    daemon.wsHub.publish("host.status", "host.status", {
      activeRuns: 1,
      pendingApprovals: 0,
      uptimeMs: 100,
    });
    const ev1 = await client1.queue.next();
    expect(ev1).toMatchObject({ type: "event", event: { seq: 1 } });

    client1.ws.send(
      JSON.stringify({ type: "unsubscribe", channel: "host.status" })
    );
    client1.ws.close();
    await client1.queue.waitForClose();

    daemon.wsHub.publish("host.status", "host.status", {
      activeRuns: 2,
      pendingApprovals: 0,
      uptimeMs: 200,
    });
    daemon.wsHub.publish("host.status", "host.status", {
      activeRuns: 3,
      pendingApprovals: 0,
      uptimeMs: 300,
    });

    const client2 = await connectWs(daemon.wsUrl, {
      authorization: `Bearer ${daemon.token}`,
    });
    await client2.queue.next();
    client2.ws.send(
      JSON.stringify({
        type: "subscribe",
        channel: "host.status",
        lastSeq: 1,
        daemonInstanceId: daemon.daemonInstanceId,
      })
    );

    const replayEv2 = await client2.queue.next();
    const replayEv3 = await client2.queue.next();
    const replayDone = await client2.queue.next();

    expect(replayEv2).toMatchObject({ type: "event", event: { seq: 2 } });
    expect(replayEv3).toMatchObject({ type: "event", event: { seq: 3 } });
    expect(replayDone).toStrictEqual({
      type: "replay_complete",
      channel: "host.status",
      latestSeq: 3,
    });
  });

  it("checks daemonInstanceId mismatch before replay_too_old", async () => {
    const daemon = await startDaemon({
      mode: "test",
      wsRingCapacity: 3,
      hostStatusIntervalMs: 0,
    });
    activeDaemons.push(daemon);

    for (let i = 1; i <= 6; i += 1) {
      daemon.wsHub.publish("host.status", "host.status", {
        activeRuns: i,
        pendingApprovals: 0,
        uptimeMs: i * 100,
      });
    }

    const client = await connectWs(daemon.wsUrl, {
      authorization: `Bearer ${daemon.token}`,
    });
    await client.queue.next();

    client.ws.send(
      JSON.stringify({
        type: "subscribe",
        channel: "host.status",
        lastSeq: 1,
        daemonInstanceId: daemon.daemonInstanceId,
      })
    );
    const tooOld = await client.queue.next();
    expect(tooOld).toStrictEqual({
      type: "replay_too_old",
      channel: "host.status",
      oldestAvailableSeq: 4,
      latestSeq: 6,
    });

    const wrongInstanceId = DaemonInstanceIdSchema.parse(
      "99999999-9999-4999-8999-999999999999"
    );
    client.ws.send(
      JSON.stringify({
        type: "subscribe",
        channel: "host.status",
        lastSeq: 1,
        daemonInstanceId: wrongInstanceId,
      })
    );
    const mismatch = await client.queue.next();
    expect(mismatch).toStrictEqual({
      type: "instance_mismatch",
      expectedDaemonInstanceId: wrongInstanceId,
      actualDaemonInstanceId: daemon.daemonInstanceId,
    });
  });

  it("coalesces rapid pty.output chunks per ptyId without merging across PTYs", async () => {
    const daemon = await startDaemon({
      mode: "test",
      wsPtyCoalesceMs: 32,
      hostStatusIntervalMs: 0,
    });
    activeDaemons.push(daemon);

    const { ws, queue } = await connectWs(daemon.wsUrl, {
      authorization: `Bearer ${daemon.token}`,
    });
    await queue.next();

    ws.send(JSON.stringify({ type: "subscribe", channel: "pty.output" }));
    await queue.next();

    daemon.wsHub.enqueuePtyOutput("pty-a", "A1-");
    daemon.wsHub.enqueuePtyOutput("pty-b", "B1-");
    daemon.wsHub.enqueuePtyOutput("pty-a", "A2-");
    daemon.wsHub.enqueuePtyOutput("pty-b", "B2");
    daemon.wsHub.enqueuePtyOutput("pty-a", "A3");

    const frame1 = await queue.next();
    const frame2 = await queue.next();
    const payloads = [frame1, frame2].map((frame) =>
      frame.type === "event" ? frame.event.payload : null
    );

    expect(payloads).toContainEqual({ ptyId: "pty-a", chunk: "A1-A2-A3" });
    expect(payloads).toContainEqual({ ptyId: "pty-b", chunk: "B1-B2" });
  });
});
