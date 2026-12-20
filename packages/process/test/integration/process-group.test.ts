import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { ProcessRegistry, createProcessSpawner } from "../../src/index";

const registries: ProcessRegistry[] = [];
const tempDirs: string[] = [];

const makeTempDir = (): string => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "maltor-process-test-"));
  tempDirs.push(dir);
  return dir;
};

const isPidAlive = (pid: number): boolean => {
  if (!Number.isInteger(pid) || pid <= 0) {
    return false;
  }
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

describe("managed process lifecycle and process-tree reaping", () => {
  afterEach(async () => {
    const tracked = registries.splice(0);
    await Promise.all(
      tracked.map(async (registry) => {
        await registry.reapAll(200);
      })
    );
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir !== undefined) {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
  });

  it("spawns child processes through an injectable spawner and reaps them", async () => {
    const registry = new ProcessRegistry();
    registries.push(registry);
    const spawner = createProcessSpawner(registry);
    const child = spawner.spawn(
      process.execPath,
      ["-e", "setInterval(() => {}, 1000)"],
      {
        stdio: "ignore",
      }
    );

    expect(registry.activeCount()).toBe(1);
    await spawner.kill(child, 100);
    expect(registry.activeCount()).toBe(0);
  });

  it("kills both the managed leader process and its spawned grandchild", async () => {
    const dataDir = makeTempDir();
    const grandchildPidFile = path.join(dataDir, "grandchild.pid");
    const registry = new ProcessRegistry();
    registries.push(registry);
    const spawner = createProcessSpawner(registry);

    const leaderScript = [
      "const { spawn } = require('node:child_process');",
      "const fs = require('node:fs');",
      "const gc = spawn(process.execPath, ['-e', 'setInterval(() => {}, 10000);'], { stdio: 'ignore' });",
      "if (gc.pid !== undefined) {",
      "  const tmp = process.env.GRANDCHILD_PID_FILE + '.tmp';",
      "  fs.writeFileSync(tmp, String(gc.pid) + '\\n', 'utf8');",
      "  fs.renameSync(tmp, process.env.GRANDCHILD_PID_FILE);",
      "}",
      "setInterval(() => {}, 10000);",
    ].join(" ");

    const leader = spawner.spawn(process.execPath, ["-e", leaderScript], {
      stdio: "ignore",
      env: {
        ...process.env,
        GRANDCHILD_PID_FILE: grandchildPidFile,
      },
    });
    const leaderPid = leader.pid ?? -1;

    await vi.waitFor(
      () => {
        expect(fs.existsSync(grandchildPidFile)).toBeTruthy();
      },
      { timeout: 5000 }
    );

    const grandchildPid = Number(
      fs.readFileSync(grandchildPidFile, "utf-8").trim()
    );
    expect(isPidAlive(leaderPid)).toBeTruthy();
    expect(isPidAlive(grandchildPid)).toBeTruthy();

    await spawner.kill(leader);

    await vi.waitFor(
      () => {
        expect(isPidAlive(leaderPid)).toBeFalsy();
        expect(isPidAlive(grandchildPid)).toBeFalsy();
      },
      { timeout: 5000 }
    );
    expect(registry.activeCount()).toBe(0);
  });

  it("escalates to SIGKILL for a SIGTERM-ignoring grandchild after grace period", async () => {
    if (process.platform === "win32") {
      return;
    }

    const dataDir = makeTempDir();
    const grandchildPidFile = path.join(dataDir, "sigterm-grandchild.pid");
    const registry = new ProcessRegistry();
    registries.push(registry);

    const grandchildScript = [
      "const fs = require('node:fs');",
      "process.on('SIGTERM', () => {});",
      "const tmp = process.env.GRANDCHILD_PID_FILE + '.tmp';",
      "fs.writeFileSync(tmp, String(process.pid) + '\\n', 'utf8');",
      "fs.renameSync(tmp, process.env.GRANDCHILD_PID_FILE);",
      "setInterval(() => {}, 10000);",
    ].join(" ");
    const leaderScript = [
      "const { spawn } = require('node:child_process');",
      "spawn(process.execPath, ['-e', process.env.GRANDCHILD_SCRIPT], { stdio: 'ignore', env: process.env });",
      "setInterval(() => {}, 10000);",
    ].join(" ");

    const leader = registry.spawn(process.execPath, ["-e", leaderScript], {
      stdio: "ignore",
      env: {
        ...process.env,
        GRANDCHILD_PID_FILE: grandchildPidFile,
        GRANDCHILD_SCRIPT: grandchildScript,
      },
    });
    const leaderPid = leader.pid ?? -1;

    await vi.waitFor(
      () => {
        expect(fs.existsSync(grandchildPidFile)).toBeTruthy();
      },
      { timeout: 5000 }
    );

    const grandchildPid = Number(
      fs.readFileSync(grandchildPidFile, "utf-8").trim()
    );
    expect(isPidAlive(leaderPid)).toBeTruthy();
    expect(isPidAlive(grandchildPid)).toBeTruthy();

    await registry.kill(leader, 200);

    await vi.waitFor(
      () => {
        expect(isPidAlive(leaderPid)).toBeFalsy();
        expect(isPidAlive(grandchildPid)).toBeFalsy();
      },
      { timeout: 3000 }
    );
    expect(registry.activeCount()).toBe(0);
  });

  it("reaps orphan SIGTERM-ignoring grandchildren via ProcessRegistry.reapAll() after leader exits", async () => {
    if (process.platform === "win32") {
      return;
    }

    const dataDir = makeTempDir();
    const orphanPidFile = path.join(dataDir, "orphan-grandchild.pid");
    const registry = new ProcessRegistry();
    registries.push(registry);

    const grandchildScript = [
      "const fs = require('node:fs');",
      "process.on('SIGTERM', () => {});",
      "const tmp = process.env.ORPHAN_PID_FILE + '.tmp';",
      "fs.writeFileSync(tmp, String(process.pid) + '\\n', 'utf8');",
      "fs.renameSync(tmp, process.env.ORPHAN_PID_FILE);",
      "setInterval(() => {}, 10000);",
    ].join(" ");
    const leaderScript = [
      "const { spawn } = require('node:child_process');",
      "const fs = require('node:fs');",
      "const gc = spawn(process.execPath, ['-e', process.env.GRANDCHILD_SCRIPT], { stdio: 'ignore', env: process.env });",
      "gc.unref();",
      "const wait = setInterval(() => { if (fs.existsSync(process.env.ORPHAN_PID_FILE)) { clearInterval(wait); process.exit(0); } }, 15);",
    ].join(" ");

    const leader = registry.spawn(process.execPath, ["-e", leaderScript], {
      stdio: "ignore",
      env: {
        ...process.env,
        ORPHAN_PID_FILE: orphanPidFile,
        GRANDCHILD_SCRIPT: grandchildScript,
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
    expect(registry.activeCount()).toBe(0);
  });
});
