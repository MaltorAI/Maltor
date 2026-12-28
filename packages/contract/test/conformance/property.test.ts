import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import { WS_CHANNELS, WsClientFrameSchema } from "../../src/events/ws";
import type {
  CancelTimer,
  ConnectionClock,
  WebSocketEventMapLike,
  WebSocketLike,
} from "../../src/hosts";
import { HostConnectionPool } from "../../src/hosts";
import {
  DaemonInstanceIdSchema,
  HostIdSchema,
  IdempotencyKeySchema,
  ThreadIdSchema,
} from "../../src/ids";

const NUM_RUNS = 60;

interface ScheduledTimer {
  id: number;
  runAt: number;
  intervalMs: number | null;
  callback: () => void;
}

const createFakeClock = (): ConnectionClock => {
  const nowMs = 1_700_000_000_000;
  let nextId = 1;
  const timers = new Map<number, ScheduledTimer>();

  const schedule = (
    callback: () => void,
    delayMs: number,
    intervalMs: number | null
  ): CancelTimer => {
    const id = nextId;
    nextId += 1;
    timers.set(id, { id, runAt: nowMs + delayMs, intervalMs, callback });
    return () => {
      timers.delete(id);
    };
  };

  return {
    now: () => nowMs,
    setTimeout: (cb, ms) => schedule(cb, ms, null),
    setInterval: (cb, ms) => schedule(cb, ms, ms),
  };
};

type ListenerMap = {
  [K in keyof WebSocketEventMapLike]: Set<
    (event: WebSocketEventMapLike[K]) => void
  >;
};

const createFakeSocket = (): WebSocketLike => {
  let readyState = 0;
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
    send: () => {
      // Property tests only assert pool state invariants.
    },
    close: () => {
      readyState = 3;
    },
    addEventListener: (type, listener) => {
      listeners[type].add(listener);
    },
    removeEventListener: (type, listener) => {
      listeners[type].delete(listener);
    },
  };
};

const validIdArb = fc
  .string({ minLength: 1, maxLength: 128 })
  .map((raw) => raw.trim())
  .filter((trimmed) => trimmed.length >= 1 && trimmed.length <= 128);

const whitespaceOnlyArb = fc
  .array(fc.constantFrom(" ", "\t", "\n", "\r"), {
    minLength: 0,
    maxLength: 16,
  })
  .map((chars) => chars.join(""));

const overlongIdArb = fc.string({ minLength: 129, maxLength: 200 });

const wsChannelArb = fc.constantFrom(...WS_CHANNELS);

type PoolCommand =
  | { readonly type: "add"; readonly hostKey: string; readonly focus?: boolean }
  | { readonly type: "focus"; readonly hostKey: string | null }
  | { readonly type: "remove"; readonly hostKey: string };

const HOST_KEYS = ["h-0", "h-1", "h-2", "h-3", "h-4"] as const;

const poolCommandArb: fc.Arbitrary<PoolCommand> = fc.oneof(
  fc.record({
    type: fc.constant("add" as const),
    hostKey: fc.constantFrom(...HOST_KEYS),
    focus: fc.boolean(),
  }),
  fc.record({
    type: fc.constant("focus" as const),
    hostKey: fc.oneof(fc.constant(null), fc.constantFrom(...HOST_KEYS)),
  }),
  fc.record({
    type: fc.constant("remove" as const),
    hostKey: fc.constantFrom(...HOST_KEYS),
  })
);

describe("contract property tests (fast-check)", () => {
  it("accepts non-empty trimmed IDs (1..=128) and rejects empty/whitespace/overlong IDs", async () => {
    const schemas = [HostIdSchema, ThreadIdSchema, IdempotencyKeySchema];

    await fc.assert(
      fc.property(validIdArb, (value) => {
        for (const schema of schemas) {
          expect(schema.safeParse(value).success).toBeTruthy();
        }
      }),
      { numRuns: NUM_RUNS }
    );

    await fc.assert(
      fc.property(fc.oneof(whitespaceOnlyArb, overlongIdArb), (invalid) => {
        for (const schema of schemas) {
          expect(schema.safeParse(invalid).success).toBeFalsy();
        }
      }),
      { numRuns: NUM_RUNS }
    );
  });

  it("roundtrips valid WS subscribe frames and fails closed on afterSeq or out-of-range lastSeq", async () => {
    const validSubscribeArb = fc.record({
      type: fc.constant("subscribe" as const),
      channel: wsChannelArb,
      lastSeq: fc.integer({ min: 0, max: Number.MAX_SAFE_INTEGER }),
      daemonInstanceId: validIdArb,
    });

    await fc.assert(
      fc.property(validSubscribeArb, (frame) => {
        const expected = {
          type: "subscribe",
          channel: frame.channel,
          lastSeq: frame.lastSeq,
          daemonInstanceId: DaemonInstanceIdSchema.parse(
            frame.daemonInstanceId
          ),
        };
        expect(WsClientFrameSchema.parse(frame)).toStrictEqual(expected);
      }),
      { numRuns: NUM_RUNS }
    );

    const outOfRangeSeqArb = fc.oneof(
      fc.integer({ min: -1_000_000, max: -1 }),
      fc.constant(Number.MAX_SAFE_INTEGER + 1),
      fc.constant(Number.MAX_SAFE_INTEGER + 1000)
    );

    await fc.assert(
      fc.property(wsChannelArb, outOfRangeSeqArb, (channel, badSeq) => {
        expect(
          WsClientFrameSchema.safeParse({
            type: "subscribe",
            channel,
            lastSeq: badSeq,
          }).success
        ).toBeFalsy();
      }),
      { numRuns: NUM_RUNS }
    );

    await fc.assert(
      fc.property(
        wsChannelArb,
        fc.integer({ min: 0, max: Number.MAX_SAFE_INTEGER }),
        (channel, afterSeq) => {
          expect(
            WsClientFrameSchema.safeParse({
              type: "subscribe",
              channel,
              afterSeq,
            }).success
          ).toBeFalsy();
        }
      ),
      { numRuns: NUM_RUNS }
    );
  });

  it("preserves HostConnectionPool invariants across arbitrary add/focus/remove sequences and dispose()", async () => {
    await fc.assert(
      fc.property(
        fc.array(poolCommandArb, { minLength: 0, maxLength: 40 }),
        (commands) => {
          const pool = new HostConnectionPool({
            clock: createFakeClock(),
            webSocketFactory: createFakeSocket,
          });

          try {
            for (const cmd of commands) {
              if (cmd.type === "add") {
                const hostId = HostIdSchema.parse(cmd.hostKey);
                pool.addHost(
                  {
                    hostId,
                    label: `Host ${cmd.hostKey}`,
                    baseUrl: "http://127.0.0.1:4310",
                    token: "tok",
                    isLocal: true,
                  },
                  cmd.focus === undefined ? undefined : { focus: cmd.focus }
                );
              } else if (cmd.type === "focus") {
                pool.setActiveHost(
                  cmd.hostKey === null ? null : HostIdSchema.parse(cmd.hostKey)
                );
              } else {
                pool.removeHost(HostIdSchema.parse(cmd.hostKey));
              }

              const snapshot = pool.getSnapshot();
              const mapKeys = Object.keys(snapshot.byHostId);
              const activeInvariant =
                snapshot.hosts.length === 0
                  ? snapshot.activeHostId === null
                  : snapshot.activeHostId === null ||
                    snapshot.activeHostId in snapshot.byHostId;
              const focusedCount = snapshot.hosts.filter(
                (host) => host.isFocused
              ).length;

              expect(snapshot.hosts).toHaveLength(mapKeys.length);
              expect(activeInvariant).toBeTruthy();
              expect(focusedCount).toBeLessThanOrEqual(1);
            }
          } finally {
            expect(() => {
              pool.dispose();
            }).not.toThrow();
          }

          const afterDispose = pool.getSnapshot();
          expect(afterDispose).toStrictEqual({
            activeHostId: null,
            hosts: [],
            byHostId: {},
          });
        }
      ),
      { numRuns: NUM_RUNS }
    );
  });
});
