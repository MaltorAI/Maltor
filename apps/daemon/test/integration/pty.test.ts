import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import {
  ensureDarwinSpawnHelperExecutable,
  PtyPool,
  resolveDarwinSpawnHelperPath,
} from "#infrastructure/pty/pty-pool";

const pools: PtyPool[] = [];
const tempDirs: string[] = [];

const makeTempDir = (): string => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "maltor-pty-test-"));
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

describe("node-pty PtyPool", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    while (pools.length > 0) {
      const pool = pools.pop();
      pool?.destroyAll();
    }
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir !== undefined) {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
  });

  it("spawns a real PTY, handles write/resize/output, and cleanly destroys", async () => {
    const pool = new PtyPool({ maxPtys: 4 });
    pools.push(pool);

    let output = "";
    const unsubscribe = pool.onData(({ data }) => {
      output += data;
    });

    const shell = process.platform === "win32" ? "cmd.exe" : "/bin/sh";
    const session = pool.create({
      cols: 80,
      rows: 24,
      shell,
    });

    pool.resize(session.ptyId, 100, 30);
    expect(pool.list()[0]).toMatchObject({
      ptyId: session.ptyId,
      cols: 100,
      rows: 30,
    });

    const newline = process.platform === "win32" ? "\r\n" : "\n";
    pool.write(session.ptyId, `echo MALTOR_PTY_OK${newline}`);

    await vi.waitFor(
      () => {
        expect(output).toContain("MALTOR_PTY_OK");
      },
      { timeout: 5000 }
    );

    unsubscribe();
    expect(pool.destroy(session.ptyId)).toBeTruthy();
    expect(pool.list()).toHaveLength(0);

    await vi.waitFor(
      () => {
        expect(isPidAlive(session.pid)).toBeFalsy();
      },
      { timeout: 5000 }
    );
  });

  it("rewrites ASAR paths and preserves 0555 execute bit without unnecessary chmod", () => {
    expect(
      resolveDarwinSpawnHelperPath(
        "/Applications/Maltor.app/Contents/Resources/app.asar/node_modules/node-pty/package.json",
        "arm64"
      )
    ).toBe(
      "/Applications/Maltor.app/Contents/Resources/app.asar.unpacked/node_modules/node-pty/prebuilds/darwin-arm64/spawn-helper"
    );

    expect(
      resolveDarwinSpawnHelperPath(
        "/Applications/Maltor.app/Contents/Resources/app.asar.unpacked/node_modules/node-pty/package.json",
        "arm64"
      )
    ).toBe(
      "/Applications/Maltor.app/Contents/Resources/app.asar.unpacked/node_modules/node-pty/prebuilds/darwin-arm64/spawn-helper"
    );

    if (process.platform === "win32") {
      return;
    }

    const dir = makeTempDir();
    const readonlyExecHelper = path.join(dir, "spawn-helper-555");
    fs.writeFileSync(readonlyExecHelper, "#!/bin/sh\n", { mode: 0o555 });
    fs.chmodSync(readonlyExecHelper, 0o555);

    const chmodSpy = vi.spyOn(fs, "chmodSync");
    expect(
      ensureDarwinSpawnHelperExecutable({
        helperPath: readonlyExecHelper,
        forceCheck: true,
      })
    ).toBeTruthy();
    expect(chmodSpy).not.toHaveBeenCalled();
  });

  it("chmods 0644 darwin spawn-helper and logs structured warning on read-only chmod failure", () => {
    if (process.platform === "win32") {
      return;
    }

    const dir = makeTempDir();
    const nonExecHelper = path.join(dir, "spawn-helper-644");
    fs.writeFileSync(nonExecHelper, "#!/bin/sh\n", { mode: 0o644 });
    fs.chmodSync(nonExecHelper, 0o644);

    const chmodSpy = vi.spyOn(fs, "chmodSync");
    expect(
      ensureDarwinSpawnHelperExecutable({
        helperPath: nonExecHelper,
        forceCheck: true,
      })
    ).toBeTruthy();
    expect(chmodSpy).toHaveBeenCalledOnce();
    expect(fs.statSync(nonExecHelper).mode % 0o1000).toBe(0o755);

    const failingHelper = path.join(dir, "spawn-helper-ro");
    fs.writeFileSync(failingHelper, "#!/bin/sh\n", { mode: 0o644 });
    chmodSpy.mockImplementationOnce(() => {
      throw Object.assign(new Error("read-only file system"), {
        code: "EROFS",
      });
    });

    const warnings: { payload: Record<string, unknown>; message?: string }[] =
      [];
    const ok = ensureDarwinSpawnHelperExecutable({
      helperPath: failingHelper,
      forceCheck: true,
      logger: {
        warn: (payload, message) => {
          warnings.push(
            message === undefined ? { payload } : { payload, message }
          );
        },
      },
    });
    expect(ok).toBeFalsy();
    expect(warnings).toMatchObject([
      { payload: { helperPath: failingHelper } },
    ]);
  });
});
