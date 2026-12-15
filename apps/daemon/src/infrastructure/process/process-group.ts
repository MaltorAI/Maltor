import type { ChildProcess, SpawnOptions } from "node:child_process";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";

export interface ManagedSpawnOptions {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  stdio?: SpawnOptions["stdio"];
}

const getErrnoCode = (error: unknown): string | undefined => {
  if (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    typeof error.code === "string"
  ) {
    return error.code;
  }
  return undefined;
};

const POLL_INTERVAL_MS = 25;

const isProcessExited = (child: ChildProcess): boolean =>
  child.exitCode !== null || child.signalCode !== null;

export const isProcessGroupAlive = (pgid: number): boolean => {
  if (!Number.isInteger(pgid) || pgid <= 0) {
    return false;
  }
  try {
    process.kill(-pgid, 0);
    return true;
  } catch (error) {
    // Treat ONLY ESRCH as definitively dead; EPERM means at least one member exists.
    return getErrnoCode(error) !== "ESRCH";
  }
};

const waitForChildExit = async (
  child: ChildProcess,
  timeoutMs: number
): Promise<boolean> => {
  if (isProcessExited(child)) {
    return true;
  }
  const controller = new AbortController();
  const exitPromise = once(child, "exit", { signal: controller.signal })
    .then(() => true)
    .catch(() => isProcessExited(child));
  const closePromise = once(child, "close", { signal: controller.signal })
    .then(() => true)
    .catch(() => isProcessExited(child));
  const timeoutPromise = delay(timeoutMs, false, {
    signal: controller.signal,
    ref: false,
  }).catch(() => false);

  const exited = await Promise.race([
    exitPromise,
    closePromise,
    timeoutPromise,
  ]);
  controller.abort();
  return exited || isProcessExited(child);
};

const waitForPosixGroupExit = async (
  pgid: number,
  timeoutMs: number,
  child?: ChildProcess
): Promise<boolean> => {
  const isDone = (): boolean =>
    (child === undefined || isProcessExited(child)) &&
    !isProcessGroupAlive(pgid);

  if (isDone()) {
    return true;
  }

  const deadline = Date.now() + Math.max(0, timeoutMs);
  const poll = async (): Promise<boolean> => {
    if (isDone()) {
      return true;
    }
    const remaining = deadline - Date.now();
    if (remaining <= 0) {
      return isDone();
    }
    await delay(Math.min(POLL_INTERVAL_MS, remaining), undefined, {
      ref: false,
    });
    return await poll();
  };
  return await poll();
};

const signalPosixProcessGroup = (pid: number, signal: NodeJS.Signals): void => {
  try {
    process.kill(-pid, signal);
  } catch (error) {
    if (getErrnoCode(error) === "ESRCH") {
      return;
    }
    try {
      process.kill(pid, signal);
    } catch (innerError) {
      if (getErrnoCode(innerError) !== "ESRCH") {
        throw innerError;
      }
    }
  }
};

const killPosixProcessGroup = async (
  pgid: number,
  graceMs = 2000,
  child?: ChildProcess
): Promise<void> => {
  signalPosixProcessGroup(pgid, "SIGTERM");
  const exitedGracefully = await waitForPosixGroupExit(pgid, graceMs, child);
  if (!exitedGracefully && isProcessGroupAlive(pgid)) {
    signalPosixProcessGroup(pgid, "SIGKILL");
    await waitForPosixGroupExit(
      pgid,
      Math.min(Math.max(graceMs, 500), 1000),
      child
    );
  } else if (
    !exitedGracefully &&
    child !== undefined &&
    !isProcessExited(child)
  ) {
    signalPosixProcessGroup(pgid, "SIGKILL");
    await waitForChildExit(child, Math.min(Math.max(graceMs, 500), 1000));
  }
};

const killWindowsTree = async (pid: number): Promise<void> => {
  const killer = spawn("taskkill", ["/PID", String(pid), "/T", "/F"], {
    shell: false,
    windowsHide: true,
    stdio: "ignore",
  });
  await Promise.race([
    once(killer, "exit").catch(() => {
      // Ignore already exited killer process.
    }),
    once(killer, "error").catch(() => {
      // Ignore missing taskkill error.
    }),
  ]);
};

export const killProcessTree = async (
  child: ChildProcess,
  graceMs = 2000
): Promise<void> => {
  const { pid } = child;
  if (pid === undefined) {
    return;
  }

  if (process.platform === "win32") {
    await killWindowsTree(pid);
    await waitForChildExit(child, graceMs);
    return;
  }

  await killPosixProcessGroup(pid, graceMs, child);
};

export class ProcessRegistry {
  readonly #children = new Set<ChildProcess>();
  readonly #posixPgids = new Set<number>();

  spawn(
    command: string,
    args: readonly string[],
    options: ManagedSpawnOptions = {}
  ): ChildProcess {
    const isWindows = process.platform === "win32";
    const spawnOptions: SpawnOptions = {
      shell: false,
      detached: !isWindows,
      windowsHide: isWindows,
      stdio: options.stdio ?? ["pipe", "pipe", "pipe"],
      ...(options.cwd === undefined ? {} : { cwd: options.cwd }),
      ...(options.env === undefined ? {} : { env: options.env }),
    };

    const child = spawn(command, [...args], spawnOptions);
    this.#children.add(child);
    if (!isWindows && child.pid !== undefined) {
      this.#posixPgids.add(child.pid);
    }

    const untrack = () => {
      this.#children.delete(child);
      if (
        !isWindows &&
        child.pid !== undefined &&
        !isProcessGroupAlive(child.pid)
      ) {
        this.#posixPgids.delete(child.pid);
      }
    };
    child.once("exit", untrack);
    child.once("close", untrack);
    child.once("error", untrack);

    return child;
  }

  activeCount(): number {
    return this.#children.size;
  }

  async kill(child: ChildProcess, graceMs = 2000): Promise<void> {
    const pgid = child.pid;
    try {
      await killProcessTree(child, graceMs);
    } finally {
      this.#children.delete(child);
      if (
        process.platform !== "win32" &&
        pgid !== undefined &&
        !isProcessGroupAlive(pgid)
      ) {
        this.#posixPgids.delete(pgid);
      }
    }
  }

  async reapAll(graceMs = 2000): Promise<void> {
    const snapshot = [...this.#children];
    const trackedChildPids = new Set<number>();
    for (const child of snapshot) {
      if (child.pid !== undefined) {
        trackedChildPids.add(child.pid);
      }
    }

    const orphanPgids =
      process.platform === "win32"
        ? []
        : [...this.#posixPgids].filter((pgid) => !trackedChildPids.has(pgid));

    await Promise.allSettled([
      ...snapshot.map(async (child) => {
        await this.kill(child, graceMs);
      }),
      ...orphanPgids.map(async (pgid) => {
        try {
          if (isProcessGroupAlive(pgid)) {
            await killPosixProcessGroup(pgid, graceMs);
          }
        } finally {
          if (!isProcessGroupAlive(pgid)) {
            this.#posixPgids.delete(pgid);
          }
        }
      }),
    ]);
  }
}

export const spawnManagedProcess = (
  registry: ProcessRegistry,
  command: string,
  args: readonly string[],
  options: ManagedSpawnOptions = {}
): ChildProcess => registry.spawn(command, args, options);
