import crypto from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

import type { IDisposable, IPty } from "node-pty";
import * as pty from "node-pty";
import { shellEnvSync } from "shell-env";

const MIN_COLS = 2;
const MAX_COLS = 500;
const MIN_ROWS = 1;
const MAX_ROWS = 200;
const DEFAULT_COLS = 80;
const DEFAULT_ROWS = 24;
const DEFAULT_MAX_PTYS = 32;

export interface PtyCreateOptions {
  cols?: number;
  rows?: number;
  cwd?: string;
  shell?: string;
  args?: readonly string[];
  env?: Record<string, string | undefined>;
  inheritLoginShellEnv?: boolean;
}

export interface PtySessionInfo {
  ptyId: string;
  pid: number;
  cols: number;
  rows: number;
  shell: string;
  cwd: string;
}

export interface PtyDataEvent {
  ptyId: string;
  data: string;
}

export interface PtyExitEvent {
  ptyId: string;
  exitCode: number;
  signal?: number;
}

export interface PtyPoolLogger {
  warn: (obj: Record<string, unknown>, msg?: string) => void;
}

export interface PtyPoolOptions {
  maxPtys?: number;
  logger?: PtyPoolLogger;
}

interface ManagedPty {
  info: PtySessionInfo;
  instance: IPty;
  dataDisposable: IDisposable;
  exitDisposable: IDisposable;
}

let cachedLoginShellEnv: Record<string, string> | null = null;
let checkedDarwinSpawnHelper = false;

const hasAnyExecuteBit = (mode: number): boolean => {
  const perms = mode % 0o1000;
  const ownerPerm = Math.floor(perms / 0o100);
  const groupPerm = Math.floor((perms % 0o100) / 0o10);
  const otherPerm = perms % 0o10;
  return ownerPerm % 2 === 1 || groupPerm % 2 === 1 || otherPerm % 2 === 1;
};

const orWithReadExec = (digit: number): number =>
  Math.floor(digit / 2) % 2 === 1 ? 7 : 5;

const addExecuteBitsMode = (mode: number): number => {
  const perms = mode % 0o1000;
  const specialBits = (mode - perms) % 0o1_0000;
  const groupPerm = Math.floor((perms % 0o100) / 0o10);
  const otherPerm = perms % 0o10;
  return (
    specialBits +
    7 * 0o100 +
    orWithReadExec(groupPerm) * 0o10 +
    orWithReadExec(otherPerm)
  );
};

const rewriteAsarUnpackedPath = (targetPath: string): string =>
  targetPath
    .replace(/app\.asar(?!\.unpacked)(?=[/\\]|$)/u, "app.asar.unpacked")
    .replace(
      /node_modules\.asar(?!\.unpacked)(?=[/\\]|$)/u,
      "node_modules.asar.unpacked"
    );

export const resolveDarwinSpawnHelperPath = (
  pkgJsonPath: string,
  arch: string = process.arch
): string =>
  rewriteAsarUnpackedPath(
    path.posix.join(
      path.posix.dirname(pkgJsonPath),
      "prebuilds",
      `darwin-${arch}`,
      "spawn-helper"
    )
  );

const resolveInstalledDarwinSpawnHelperPath = (): string => {
  const req = createRequire(import.meta.url);
  const pkgPath = req.resolve("node-pty/package.json");
  return resolveDarwinSpawnHelperPath(pkgPath, process.arch);
};

export interface EnsureDarwinSpawnHelperOptions {
  helperPath?: string;
  logger?: PtyPoolLogger | undefined;
  forceCheck?: boolean;
}

export const ensureDarwinSpawnHelperExecutable = (
  options: EnsureDarwinSpawnHelperOptions = {}
): boolean => {
  const forceCheck = options.forceCheck === true;
  if (
    !forceCheck &&
    (checkedDarwinSpawnHelper || process.platform !== "darwin")
  ) {
    return true;
  }

  let helperPath: string | undefined = options.helperPath;
  try {
    helperPath ??= resolveInstalledDarwinSpawnHelperPath();
    if (!fs.existsSync(helperPath)) {
      return false;
    }
    const stat = fs.statSync(helperPath);
    // node-pty@1.1.0 ships darwin prebuild spawn-helper as 0644; ensure execute bit.
    if (!hasAnyExecuteBit(stat.mode)) {
      fs.chmodSync(helperPath, addExecuteBitsMode(stat.mode));
    }
    if (!forceCheck) {
      checkedDarwinSpawnHelper = true;
    }
    return true;
  } catch (error) {
    options.logger?.warn(
      { helperPath, err: error },
      "failed to ensure node-pty darwin spawn-helper is executable"
    );
    return false;
  }
};

const getSafeLoginShellEnv = (): Record<string, string> => {
  if (cachedLoginShellEnv !== null) {
    return cachedLoginShellEnv;
  }
  try {
    cachedLoginShellEnv = shellEnvSync();
    return cachedLoginShellEnv;
  } catch {
    cachedLoginShellEnv = {};
    return cachedLoginShellEnv;
  }
};

const assertDimension = (
  label: string,
  value: number,
  min: number,
  max: number
): number => {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new RangeError(
      `${label} must be an integer between ${min} and ${max}, received ${value}`
    );
  }
  return value;
};

const resolveDefaultShell = (): string => {
  if (process.platform === "win32") {
    return process.env.COMSPEC ?? "powershell.exe";
  }
  return process.env.SHELL ?? "/bin/sh";
};

export class PtyPool {
  readonly #maxPtys: number;
  readonly #logger: PtyPoolLogger | undefined;
  readonly #sessions = new Map<string, ManagedPty>();
  readonly #dataListeners = new Set<(event: PtyDataEvent) => void>();
  readonly #exitListeners = new Set<(event: PtyExitEvent) => void>();

  constructor(options: PtyPoolOptions = {}) {
    this.#maxPtys = options.maxPtys ?? DEFAULT_MAX_PTYS;
    this.#logger = options.logger;
  }

  create(options: PtyCreateOptions = {}): PtySessionInfo {
    if (this.#sessions.size >= this.#maxPtys) {
      throw new Error(
        `Maximum concurrent PTY limit (${this.#maxPtys}) reached`
      );
    }

    ensureDarwinSpawnHelperExecutable({ logger: this.#logger });

    const cols = assertDimension(
      "cols",
      options.cols ?? DEFAULT_COLS,
      MIN_COLS,
      MAX_COLS
    );
    const rows = assertDimension(
      "rows",
      options.rows ?? DEFAULT_ROWS,
      MIN_ROWS,
      MAX_ROWS
    );
    const shell = options.shell ?? resolveDefaultShell();
    const cwd = options.cwd ?? process.cwd();
    const args = options.args ? [...options.args] : [];

    const loginEnv =
      options.inheritLoginShellEnv === true ? getSafeLoginShellEnv() : {};
    const mergedEnv: Record<string, string | undefined> = {
      ...process.env,
      ...loginEnv,
      ...options.env,
    };

    const instance = pty.spawn(shell, args, {
      name: "xterm-256color",
      cols,
      rows,
      cwd,
      env: mergedEnv,
    });

    const ptyId = crypto.randomUUID();
    const info: PtySessionInfo = {
      ptyId,
      pid: instance.pid,
      cols,
      rows,
      shell,
      cwd,
    };

    const dataDisposable = instance.onData((data) => {
      for (const listener of this.#dataListeners) {
        listener({ ptyId, data });
      }
    });

    const exitDisposable = instance.onExit(({ exitCode, signal }) => {
      this.#cleanupEntry(ptyId);
      const event: PtyExitEvent =
        signal === undefined
          ? { ptyId, exitCode }
          : { ptyId, exitCode, signal };
      for (const listener of this.#exitListeners) {
        listener(event);
      }
    });

    this.#sessions.set(ptyId, {
      info,
      instance,
      dataDisposable,
      exitDisposable,
    });

    return { ...info };
  }

  write(ptyId: string, data: string): void {
    const entry = this.#sessions.get(ptyId);
    if (!entry) {
      throw new Error(`PTY session not found: ${ptyId}`);
    }
    entry.instance.write(data);
  }

  resize(ptyId: string, cols: number, rows: number): void {
    const entry = this.#sessions.get(ptyId);
    if (!entry) {
      throw new Error(`PTY session not found: ${ptyId}`);
    }
    const validCols = assertDimension("cols", cols, MIN_COLS, MAX_COLS);
    const validRows = assertDimension("rows", rows, MIN_ROWS, MAX_ROWS);
    entry.instance.resize(validCols, validRows);
    entry.info.cols = validCols;
    entry.info.rows = validRows;
  }

  destroy(ptyId: string): boolean {
    const entry = this.#sessions.get(ptyId);
    if (!entry) {
      return false;
    }
    this.#cleanupEntry(ptyId);
    try {
      entry.instance.kill();
    } catch {
      // Process may have already exited.
    }
    return true;
  }

  destroyAll(): void {
    const ids = [...this.#sessions.keys()];
    for (const ptyId of ids) {
      this.destroy(ptyId);
    }
  }

  onData(listener: (event: PtyDataEvent) => void): () => void {
    this.#dataListeners.add(listener);
    return () => {
      this.#dataListeners.delete(listener);
    };
  }

  onExit(listener: (event: PtyExitEvent) => void): () => void {
    this.#exitListeners.add(listener);
    return () => {
      this.#exitListeners.delete(listener);
    };
  }

  list(): PtySessionInfo[] {
    return [...this.#sessions.values()].map((entry) => ({ ...entry.info }));
  }

  #cleanupEntry(ptyId: string): void {
    const entry = this.#sessions.get(ptyId);
    if (!entry) {
      return;
    }
    this.#sessions.delete(ptyId);
    entry.dataDisposable.dispose();
    entry.exitDisposable.dispose();
  }
}
