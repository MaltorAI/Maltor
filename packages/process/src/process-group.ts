import type { ChildProcess, SpawnOptions } from "node:child_process";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";

export interface ManagedSpawnOptions {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  stdio?: SpawnOptions["stdio"];
}

/**
 * Minimal process lifecycle capability injected into downstream runtime packages
 * so they never import `node:child_process` spawning directly.
 */
export interface ProcessSpawner {
  spawn: (
    command: string,
    args: readonly string[],
    options?: ManagedSpawnOptions
  ) => ChildProcess;
  kill: (child: ChildProcess, graceMs?: number) => Promise<void>;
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

const isProcessGroupAlive = (pgid: number): boolean => {
  if (!Number.isInteger(pgid) || pgid <= 0) {
    return false;
  }
  try {
    // Signal 0 probes process-group existence without delivering a signal.
    process.kill(-pgid, 0);
    return true;
  } catch (error) {
    // Treat ONLY ESRCH as definitively dead; EPERM means at least one group member still exists.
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
    // Negative PID targets the entire detached POSIX process group; fall back to the
    // leader PID on non-ESRCH errors (e.g. EPERM) if the child never formed a group.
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
  // Escalate SIGTERM -> SIGKILL because descendants may trap or ignore SIGTERM.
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
  // Windows lacks POSIX process groups; `taskkill /T /F` forcefully reaps the entire tree.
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

/**
 * Terminates a spawned child process and all of its descendants across POSIX and Windows.
 * On POSIX, signals the detached process group with SIGTERM and escalates to SIGKILL after `graceMs`.
 */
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

/**
 * Tracks spawned child processes and their POSIX PGIDs so descendant trees
 * can still be reaped after the group leader exits.
 */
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
      // Disabling the shell prevents command injection and avoids an intermediate wrapper PID.
      shell: false,
      // On POSIX, detached mode allocates a dedicated PGID (= child.pid) for group-wide reaping.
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
      // Retain the PGID if descendants outlive the leader so `reapAll()` can reap orphans.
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

    // Reap surviving POSIX PGIDs whose leader already exited and was untracked from `#children`.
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

/**
 * Spawns a child process registered in `registry` with process-tree reaping enabled.
 */
export const spawnManagedProcess = (
  registry: ProcessRegistry,
  command: string,
  args: readonly string[],
  options: ManagedSpawnOptions = {}
): ChildProcess => registry.spawn(command, args, options);

/**
 * Adapts a `ProcessRegistry` into a `ProcessSpawner` for injection into `@maltor/agents`.
 */
export const createProcessSpawner = (
  registry: ProcessRegistry
): ProcessSpawner => ({
  spawn: (command, args, options) => registry.spawn(command, args, options),
  kill: async (child, graceMs) => {
    await registry.kill(child, graceMs);
  },
});
