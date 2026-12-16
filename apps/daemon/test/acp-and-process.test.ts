import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { DaemonInstanceIdSchema } from "@maltor/contract";
import { afterEach, describe, expect, it, vi } from "vitest";

import type {
  AgentConnection,
  AgentDriver,
  CanonicalAgentEvent,
} from "#infrastructure/acp/driver";
import { createAcpV1Driver } from "#infrastructure/acp/v1/driver";
import { ProcessRegistry } from "#infrastructure/process/process-group";
import { createLogger } from "#infrastructure/telemetry/logger";

const TEST_DIR = import.meta.dirname;
const FAKE_AGENT_PATH = path.resolve(TEST_DIR, "fixtures/fake-acp-agent.mjs");
const TEST_INSTANCE_ID = DaemonInstanceIdSchema.parse(
  "00000000-0000-4000-8000-0000000000a1"
);

const activeConnections: AgentConnection[] = [];
const registries: ProcessRegistry[] = [];
const tempDirs: string[] = [];

const makeTempDir = (): string => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "maltor-acp-test-"));
  tempDirs.push(dir);
  return dir;
};

const isPidAlive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "ESRCH"
    ) {
      return false;
    }
    return true;
  }
};

const createV1TestDriver = (
  registry: ProcessRegistry,
  dataDir: string
): AgentDriver => {
  const managedLogger = createLogger({
    mode: "test",
    dataDir,
    daemonInstanceId: TEST_INSTANCE_ID,
  });
  return createAcpV1Driver({
    daemonInstanceId: TEST_INSTANCE_ID,
    processRegistry: registry,
    logger: managedLogger.logger,
  });
};

describe("ACP v1 driver conformance & process tree reaping", () => {
  afterEach(async () => {
    const conns = activeConnections.splice(0);
    await Promise.all(
      conns.map(async (conn) => {
        await conn.close();
      })
    );
    const regs = registries.splice(0);
    await Promise.all(
      regs.map(async (reg) => {
        await reg.reapAll();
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
    const registry = new ProcessRegistry();
    registries.push(registry);
    const driver = createV1TestDriver(registry, dataDir);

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
    const registry = new ProcessRegistry();
    registries.push(registry);
    const driver = createV1TestDriver(registry, dataDir);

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

  it("reaps both the ACP agent process and its grandchild process on connection.close()", async () => {
    const dataDir = makeTempDir();
    const grandchildPidFile = path.join(dataDir, "grandchild.pid");
    const registry = new ProcessRegistry();
    registries.push(registry);
    const driver = createV1TestDriver(registry, dataDir);

    const connection = await driver.connect({
      command: process.execPath,
      args: [FAKE_AGENT_PATH],
      env: {
        ...process.env,
        FAKE_ACP_SPAWN_GRANDCHILD_FILE: grandchildPidFile,
      },
    });
    activeConnections.push(connection);

    const parentPid = connection.pid ?? -1;
    await vi.waitFor(
      () => {
        expect(fs.existsSync(grandchildPidFile)).toBeTruthy();
      },
      { timeout: 3000 }
    );

    const grandchildPid = Number(
      fs.readFileSync(grandchildPidFile, "utf-8").trim()
    );
    expect(isPidAlive(parentPid)).toBeTruthy();
    expect(isPidAlive(grandchildPid)).toBeTruthy();

    await connection.close();

    await vi.waitFor(
      () => {
        expect(isPidAlive(parentPid)).toBeFalsy();
        expect(isPidAlive(grandchildPid)).toBeFalsy();
      },
      { timeout: 5000 }
    );
  });

  it("escalates to SIGKILL for a SIGTERM-ignoring grandchild after the ACP leader exits", async () => {
    if (process.platform === "win32") {
      return;
    }

    const dataDir = makeTempDir();
    const grandchildPidFile = path.join(dataDir, "sigterm-grandchild.pid");
    const registry = new ProcessRegistry();
    registries.push(registry);
    const driver = createV1TestDriver(registry, dataDir);

    const connection = await driver.connect({
      command: process.execPath,
      args: [FAKE_AGENT_PATH],
      env: {
        ...process.env,
        FAKE_ACP_SPAWN_GRANDCHILD_FILE: grandchildPidFile,
        FAKE_ACP_IGNORE_SIGTERM: "1",
      },
    });
    activeConnections.push(connection);

    const parentPid = connection.pid ?? -1;
    await vi.waitFor(
      () => {
        expect(fs.existsSync(grandchildPidFile)).toBeTruthy();
      },
      { timeout: 3000 }
    );

    const grandchildPid = Number(
      fs.readFileSync(grandchildPidFile, "utf-8").trim()
    );
    expect(isPidAlive(parentPid)).toBeTruthy();
    expect(isPidAlive(grandchildPid)).toBeTruthy();

    await connection.close(200);

    await vi.waitFor(
      () => {
        expect(isPidAlive(parentPid)).toBeFalsy();
        expect(isPidAlive(grandchildPid)).toBeFalsy();
      },
      { timeout: 3000 }
    );
  });

  it("reaps orphan SIGTERM-ignoring grandchildren via ProcessRegistry.reapAll() after leader exits", async () => {
    if (process.platform === "win32") {
      return;
    }

    const dataDir = makeTempDir();
    const orphanPidFile = path.join(dataDir, "orphan-grandchild.pid");
    const registry = new ProcessRegistry();
    registries.push(registry);

    const leaderScript = [
      "const { spawn } = require('node:child_process');",
      "const gc = spawn(process.execPath, ['-e', \"const fs = require('node:fs'); process.on('SIGTERM', () => {}); fs.writeFileSync(process.env.ORPHAN_PID_FILE, String(process.pid), 'utf8'); setInterval(() => {}, 10000);\"], { stdio: 'ignore', env: process.env });",
      "gc.unref();",
      "const fs = require('node:fs');",
      "const wait = setInterval(() => { if (fs.existsSync(process.env.ORPHAN_PID_FILE)) { clearInterval(wait); process.exit(0); } }, 15);",
    ].join(" ");

    const leader = registry.spawn(process.execPath, ["-e", leaderScript], {
      stdio: "ignore",
      env: {
        ...process.env,
        ORPHAN_PID_FILE: orphanPidFile,
      },
    });

    await vi.waitFor(
      () => {
        expect(fs.existsSync(orphanPidFile)).toBeTruthy();
        expect(leader.exitCode).toBe(0);
      },
      { timeout: 5000 }
    );

    const orphanPid = Number(fs.readFileSync(orphanPidFile, "utf-8").trim());
    expect(isPidAlive(orphanPid)).toBeTruthy();

    await registry.reapAll(200);

    await vi.waitFor(
      () => {
        expect(isPidAlive(orphanPid)).toBeFalsy();
      },
      { timeout: 3000 }
    );
  });
});
