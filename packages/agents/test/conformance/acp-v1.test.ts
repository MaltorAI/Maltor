import { spawn } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import type {
  AgentConnection,
  AgentDriver,
  CanonicalAgentEvent,
} from "../../src/driver";
import { createAcpV1Driver } from "../../src/drivers/acp-v1/driver";

const FAKE_AGENT_PATH = path.resolve(import.meta.dirname, "fake-acp-agent.mjs");
const TEST_INSTANCE_ID = "00000000-0000-4000-8000-0000000000a1";

const activeConnections: AgentConnection[] = [];
const tempDirs: string[] = [];

const makeTempDir = (): string => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "maltor-acp-test-"));
  tempDirs.push(dir);
  return dir;
};

const createV1TestDriver = (): AgentDriver =>
  createAcpV1Driver({
    daemonInstanceId: TEST_INSTANCE_ID,
    processSpawner: {
      spawn: (command, args, options) =>
        spawn(command, [...args], {
          detached: false,
          ...(options?.stdio === undefined ? {} : { stdio: options.stdio }),
          ...(options?.cwd === undefined ? {} : { cwd: options.cwd }),
          ...(options?.env === undefined ? {} : { env: options.env }),
        }),
      kill: async (child) => {
        child.kill("SIGTERM");
        await once(child, "close");
      },
    },
    logger: { debug: () => {} },
  });

describe("ACP v1 driver conformance", () => {
  afterEach(async () => {
    const conns = activeConnections.splice(0);
    await Promise.all(
      conns.map(async (conn) => {
        await conn.close();
      })
    );
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir !== undefined) {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
  });

  it("normalizes initialize capabilities and streams canonical events with monotonic seq", async () => {
    const dataDir = makeTempDir();
    const driver = createV1TestDriver();

    const connection = await driver.connect({
      command: process.execPath,
      args: [FAKE_AGENT_PATH],
    });
    activeConnections.push(connection);

    expect(connection.protocolVersion).toBe(1);
    expect(connection.capabilities).toStrictEqual({
      loadSession: true,
      resumeSession: true,
      listSessions: true,
      forkSession: false,
      imageInput: true,
      audioInput: false,
      embeddedContext: true,
      mcpHttp: true,
      mcpSse: false,
      systemPrompt: true,
    });

    const session = await connection.createSession({ cwd: dataDir });
    const events: CanonicalAgentEvent[] = [];
    session.onEvent((event) => {
      events.push(event);
    });

    const turn = session.startTurn("ping-acp");
    const result = await turn.done;
    expect(result.stopReason).toBe("end_turn");

    const seqs = events.map((event) => event.seq);
    expect(seqs).toStrictEqual(events.map((_, idx) => idx + 1));

    const joinedText = events
      .filter(
        (
          event
        ): event is Extract<CanonicalAgentEvent, { kind: "text_delta" }> =>
          event.kind === "text_delta"
      )
      .map((event) => event.text)
      .join("");
    expect(joinedText).toBe("Hello echo:ping-acp");
  });

  it("handles permission requests and session cancellation", async () => {
    const dataDir = makeTempDir();
    const driver = createV1TestDriver();

    let permissionToolCallId: string | null = null;
    const connection = await driver.connect({
      command: process.execPath,
      args: [FAKE_AGENT_PATH],
      onPermissionRequest: (request) => {
        permissionToolCallId = request.toolCallId;
        return { outcome: "selected", optionId: "allow_once" };
      },
    });
    activeConnections.push(connection);

    const session = await connection.createSession({ cwd: dataDir });
    const events: CanonicalAgentEvent[] = [];
    session.onEvent((event) => {
      events.push(event);
    });

    const permTurn = session.startTurn("NEED_PERMISSION");
    const permResult = await permTurn.done;
    expect(permResult.stopReason).toBe("end_turn");
    expect(permissionToolCallId).toBe("tc-perm-1");

    const permText = events
      .filter(
        (
          event
        ): event is Extract<CanonicalAgentEvent, { kind: "text_delta" }> =>
          event.runId === permTurn.runId && event.kind === "text_delta"
      )
      .map((event) => event.text)
      .join("");
    expect(permText).toContain("permission:selected:allow_once");

    const cancelTurn = session.startTurn("CANCEL_ME");
    await vi.waitFor(
      () => {
        expect(
          events.some(
            (event) =>
              event.runId === cancelTurn.runId && event.kind === "text_delta"
          )
        ).toBeTruthy();
      },
      { timeout: 3000 }
    );
    await session.cancelTurn();
    const cancelResult = await cancelTurn.done;
    expect(cancelResult.stopReason).toBe("cancelled");
  });
});
