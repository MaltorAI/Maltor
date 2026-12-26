import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import type { DaemonInstanceId } from "@maltor/contract";

export interface DaemonLockPayload {
  pid: number;
  startedAt: string;
  daemonInstanceId: DaemonInstanceId;
}

export class DaemonLockError extends Error {
  readonly code = "DAEMON_ALREADY_RUNNING" as const;
  readonly lockPath: string;
  readonly existingPid: number | undefined;

  constructor(message: string, lockPath: string, existingPid?: number) {
    super(message);
    this.name = "DaemonLockError";
    this.lockPath = lockPath;
    this.existingPid = existingPid;
  }
}

export interface DaemonLockHandle {
  readonly lockPath: string;
  readonly daemonInstanceId: DaemonInstanceId;
  release: () => boolean;
}

const MAX_LOCK_ATTEMPTS = 6;
const RECLAIM_LOCK_STALE_MS = 5000;
const CORRUPT_LOCK_GRACE_MS = 2000;
const MAX_RECLAIM_WAIT_ATTEMPTS = 25;
const RECLAIM_WAIT_INTERVAL_MS = 15;
const SYNC_SLEEP_BUFFER = new Int32Array(new SharedArrayBuffer(4));

const sleepSync = (ms: number): void => {
  Atomics.wait(SYNC_SLEEP_BUFFER, 0, 0, ms);
};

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

const safeUnlink = (filePath: string): void => {
  try {
    fs.unlinkSync(filePath);
  } catch (error) {
    if (getErrnoCode(error) !== "ENOENT") {
      throw error;
    }
  }
};

const isPidAlive = (pid: number): boolean => {
  if (!Number.isInteger(pid) || pid <= 0) {
    return false;
  }
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // Treat ONLY ESRCH as definitively dead; EPERM means process exists under another user.
    return getErrnoCode(error) !== "ESRCH";
  }
};

const parseLockPayload = (raw: string): Partial<DaemonLockPayload> | null => {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
};

const writeFsyncedExclusiveFile = (filePath: string, content: string): void => {
  const fd = fs.openSync(filePath, "wx", 0o600);
  try {
    fs.writeSync(fd, content, 0, "utf-8");
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
};

const isWin32ContentionCode = (code: string | undefined): boolean =>
  process.platform === "win32" &&
  (code === "EPERM" || code === "EACCES" || code === "EBUSY");

const inspectAndReclaimLock = (lockPath: string): void => {
  let stat: fs.Stats;
  let raw: string;
  try {
    stat = fs.statSync(lockPath);
    raw = fs.readFileSync(lockPath, "utf-8");
  } catch (error) {
    const code = getErrnoCode(error);
    if (code === "ENOENT" || isWin32ContentionCode(code)) {
      return;
    }
    throw error;
  }

  const parsed = parseLockPayload(raw);
  const existingPid = typeof parsed?.pid === "number" ? parsed.pid : undefined;

  if (existingPid !== undefined) {
    if (isPidAlive(existingPid)) {
      throw new DaemonLockError(
        `Another maltord instance is already running (pid=${existingPid})`,
        lockPath,
        existingPid
      );
    }
    safeUnlink(lockPath);
    return;
  }

  // Unparseable/corrupt lock: only unlink if older than grace window so transient anomalies cannot be clobbered.
  if (Date.now() - stat.mtimeMs < CORRUPT_LOCK_GRACE_MS) {
    throw new DaemonLockError(
      "Existing maltord lock file is unparseable within grace window",
      lockPath
    );
  }

  safeUnlink(lockPath);
};

const tryReclaimStaleLock = (lockPath: string): void => {
  const reclaimLockPath = `${lockPath}.reclaim`;

  for (
    let waitAttempt = 0;
    waitAttempt < MAX_RECLAIM_WAIT_ATTEMPTS;
    waitAttempt += 1
  ) {
    let acquired = false;
    try {
      const fd = fs.openSync(reclaimLockPath, "wx", 0o600);
      acquired = true;
      try {
        fs.writeSync(fd, `${process.pid}\n`, 0, "utf-8");
      } finally {
        fs.closeSync(fd);
      }
    } catch (error) {
      const code = getErrnoCode(error);
      if (code !== "EEXIST" && !isWin32ContentionCode(code)) {
        throw error;
      }
      let reclaimStat: fs.Stats;
      try {
        reclaimStat = fs.statSync(reclaimLockPath);
      } catch (statError) {
        const statCode = getErrnoCode(statError);
        if (statCode === "ENOENT" || isWin32ContentionCode(statCode)) {
          sleepSync(RECLAIM_WAIT_INTERVAL_MS);
          continue;
        }
        throw statError;
      }

      if (Date.now() - reclaimStat.mtimeMs >= RECLAIM_LOCK_STALE_MS) {
        safeUnlink(reclaimLockPath);
        continue;
      }
      sleepSync(RECLAIM_WAIT_INTERVAL_MS);
      continue;
    }

    if (acquired) {
      try {
        inspectAndReclaimLock(lockPath);
        return;
      } finally {
        safeUnlink(reclaimLockPath);
      }
    }
  }
};

export const getDaemonLockPath = (dataDir: string): string =>
  path.join(dataDir, "maltord.lock");

export const acquireDaemonLock = (
  dataDir: string,
  daemonInstanceId: DaemonInstanceId
): DaemonLockHandle => {
  fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const lockPath = getDaemonLockPath(dataDir);

  const payload: DaemonLockPayload = {
    pid: process.pid,
    startedAt: new Date().toISOString(),
    daemonInstanceId,
  };
  const serialized = `${JSON.stringify(payload, null, 2)}\n`;
  const tempPath = path.join(
    dataDir,
    `.maltord.lock.${process.pid}.${crypto.randomUUID().slice(0, 8)}.tmp`
  );

  writeFsyncedExclusiveFile(tempPath, serialized);

  try {
    for (let attempt = 0; attempt < MAX_LOCK_ATTEMPTS; attempt += 1) {
      try {
        fs.linkSync(tempPath, lockPath);

        let released = false;
        return {
          lockPath,
          daemonInstanceId,
          release: (): boolean => {
            if (released) {
              return false;
            }
            released = true;
            try {
              const raw = fs.readFileSync(lockPath, "utf-8");
              const current = parseLockPayload(raw);
              if (current?.daemonInstanceId !== daemonInstanceId) {
                return false;
              }
              fs.unlinkSync(lockPath);
              return true;
            } catch {
              return false;
            }
          },
        };
      } catch (error) {
        const code = getErrnoCode(error);
        if (code !== "EEXIST" && !isWin32ContentionCode(code)) {
          throw error;
        }
        tryReclaimStaleLock(lockPath);
      }
    }
  } finally {
    safeUnlink(tempPath);
  }

  throw new DaemonLockError(
    `Failed to acquire maltord lock after ${MAX_LOCK_ATTEMPTS} attempts`,
    lockPath
  );
};
