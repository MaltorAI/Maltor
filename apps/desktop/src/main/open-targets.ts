import fs from "node:fs";
import path from "node:path";

import type { DesktopOpenTarget } from "@maltor/contract/desktop-bridge";
import { DesktopOpenTargetSchema } from "@maltor/contract/desktop-bridge";

import { sanitizeOpenPathTarget, sanitizeOpenUrlTarget } from "./security";

export const MAX_PENDING_OPEN_TARGETS = 32;
export const OPEN_TARGET_DEDUPE_MS = 500;

const URL_SCHEME_PATTERN = /^[a-zA-Z][a-zA-Z0-9+.-]*:/u;

export interface ExtractOpenTargetsOptions {
  readonly isPackaged: boolean;
  readonly workingDirectory?: string;
  readonly mainScriptPath?: string;
  readonly existsSync?: (targetPath: string) => boolean;
}

const normalizeComparisonPath = (targetPath: string): string =>
  path.resolve(targetPath);

const sanitizeTarget = (
  target: DesktopOpenTarget
): DesktopOpenTarget | null => {
  const parsed = DesktopOpenTargetSchema.safeParse(target);
  if (!parsed.success) {
    return null;
  }
  if (parsed.data.kind === "url") {
    const sanitizedUrl = sanitizeOpenUrlTarget(parsed.data.url);
    return sanitizedUrl === null ? null : { kind: "url", url: sanitizedUrl };
  }
  const sanitizedPath = sanitizeOpenPathTarget(parsed.data.filePath);
  return sanitizedPath === null
    ? null
    : { kind: "path", filePath: sanitizedPath };
};

const targetKey = (target: DesktopOpenTarget): string =>
  target.kind === "url" ? `url:${target.url}` : `path:${target.filePath}`;

/**
 * Extracts validated `maltor:` deep-link URLs and existing file/directory paths from process argv.
 * Skips Electron flags (`-*`), the executable (`argv[0]`), and in unpackaged builds the entry script.
 */
export const extractOpenTargetsFromArgv = (
  argv: readonly string[],
  options: ExtractOpenTargetsOptions
): DesktopOpenTarget[] => {
  const existsSync = options.existsSync ?? fs.existsSync;
  const normalizedMainScript =
    options.mainScriptPath === undefined
      ? null
      : normalizeComparisonPath(options.mainScriptPath);
  const targets: DesktopOpenTarget[] = [];
  let skippedUnpackagedEntry = options.isPackaged;

  for (const rawArg of argv.slice(1)) {
    const trimmed = rawArg.trim();
    if (trimmed.length === 0 || trimmed.startsWith("-")) {
      continue;
    }

    const sanitizedUrl = sanitizeOpenUrlTarget(trimmed);
    if (sanitizedUrl !== null) {
      const parsed = DesktopOpenTargetSchema.safeParse({
        kind: "url",
        url: sanitizedUrl,
      });
      if (parsed.success) {
        targets.push(parsed.data);
      }
      continue;
    }

    // In unpackaged/dev launches, the first positional argument is Electron's entry script or app dir.
    if (!skippedUnpackagedEntry) {
      skippedUnpackagedEntry = true;
      continue;
    }

    // Reject unknown URI schemes (e.g. file://, javascript:, http://) as file-path candidates.
    if (URL_SCHEME_PATTERN.test(trimmed) && !path.isAbsolute(trimmed)) {
      continue;
    }

    const resolvedPath =
      options.workingDirectory !== undefined && !path.isAbsolute(trimmed)
        ? path.resolve(options.workingDirectory, trimmed)
        : path.resolve(trimmed);

    if (
      normalizedMainScript !== null &&
      normalizeComparisonPath(resolvedPath) === normalizedMainScript
    ) {
      continue;
    }

    const sanitizedPath = sanitizeOpenPathTarget(resolvedPath);
    if (sanitizedPath === null || !existsSync(sanitizedPath)) {
      continue;
    }

    const parsed = DesktopOpenTargetSchema.safeParse({
      kind: "path",
      filePath: sanitizedPath,
    });
    if (parsed.success) {
      targets.push(parsed.data);
    }
  }

  return targets;
};

export interface OpenTargetQueueOptions {
  readonly now?: () => number;
  readonly dedupeWindowMs?: number;
}

export interface OpenTargetQueue {
  readonly enqueue: (target: DesktopOpenTarget) => void;
  readonly markRendererReady: (
    deliver: (target: DesktopOpenTarget) => void
  ) => void;
  readonly markRendererNotReady: () => void;
  readonly pendingCount: () => number;
}

/**
 * Buffers deep-link and file-open targets arriving before the renderer subscribes to `onOpenTarget`,
 * applies a 500ms duplicate-target suppression window, and flushes in FIFO order (capped at 32).
 */
export const createOpenTargetQueue = (
  options: OpenTargetQueueOptions = {}
): OpenTargetQueue => {
  const now = options.now ?? (() => Date.now());
  const dedupeWindowMs = options.dedupeWindowMs ?? OPEN_TARGET_DEDUPE_MS;
  const pending: DesktopOpenTarget[] = [];
  const recentTargets = new Map<string, number>();
  let activeDeliver: ((target: DesktopOpenTarget) => void) | null = null;

  const isDuplicateWithinWindow = (key: string, timestamp: number): boolean => {
    for (const [entryKey, seenAt] of recentTargets) {
      if (timestamp - seenAt >= dedupeWindowMs) {
        recentTargets.delete(entryKey);
      }
    }
    const previous = recentTargets.get(key);
    if (previous !== undefined && timestamp - previous < dedupeWindowMs) {
      return true;
    }
    recentTargets.set(key, timestamp);
    return false;
  };

  const enqueue = (target: DesktopOpenTarget): void => {
    const sanitized = sanitizeTarget(target);
    if (sanitized === null) {
      return;
    }
    if (isDuplicateWithinWindow(targetKey(sanitized), now())) {
      return;
    }
    if (activeDeliver !== null) {
      activeDeliver(sanitized);
      return;
    }
    if (pending.length >= MAX_PENDING_OPEN_TARGETS) {
      pending.shift();
    }
    pending.push(sanitized);
  };

  const markRendererReady = (
    deliver: (target: DesktopOpenTarget) => void
  ): void => {
    activeDeliver = deliver;
    while (pending.length > 0) {
      const next = pending.shift();
      if (next !== undefined) {
        deliver(next);
      }
    }
  };

  const markRendererNotReady = (): void => {
    activeDeliver = null;
  };

  return {
    enqueue,
    markRendererReady,
    markRendererNotReady,
    pendingCount: () => pending.length,
  };
};
