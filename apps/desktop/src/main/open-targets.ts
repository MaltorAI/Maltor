import fs from "node:fs";
import path from "node:path";

import type { DesktopOpenTarget } from "@maltor/contract/desktop-bridge";
import { DesktopOpenTargetSchema } from "@maltor/contract/desktop-bridge";

import { isAllowedDeepLinkUrl } from "./security";

const MAX_PENDING_OPEN_TARGETS = 32;
const URL_SCHEME_PATTERN = /^[a-zA-Z][a-zA-Z0-9+.-]*:/u;

export interface ExtractOpenTargetsOptions {
  readonly isPackaged: boolean;
  readonly workingDirectory?: string;
  readonly mainScriptPath?: string;
  readonly existsSync?: (targetPath: string) => boolean;
}

const normalizeComparisonPath = (targetPath: string): string =>
  path.resolve(targetPath);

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

    if (isAllowedDeepLinkUrl(trimmed)) {
      const parsed = DesktopOpenTargetSchema.safeParse({
        kind: "url",
        url: trimmed,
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

    if (!existsSync(resolvedPath)) {
      continue;
    }

    const parsed = DesktopOpenTargetSchema.safeParse({
      kind: "path",
      filePath: resolvedPath,
    });
    if (parsed.success) {
      targets.push(parsed.data);
    }
  }

  return targets;
};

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
 * then flushes them in FIFO order once the renderer registers its listener.
 */
export const createOpenTargetQueue = (): OpenTargetQueue => {
  const pending: DesktopOpenTarget[] = [];
  let activeDeliver: ((target: DesktopOpenTarget) => void) | null = null;

  const enqueue = (target: DesktopOpenTarget): void => {
    const parsed = DesktopOpenTargetSchema.safeParse(target);
    if (!parsed.success) {
      return;
    }
    if (parsed.data.kind === "url" && !isAllowedDeepLinkUrl(parsed.data.url)) {
      return;
    }
    if (activeDeliver !== null) {
      activeDeliver(parsed.data);
      return;
    }
    if (pending.length >= MAX_PENDING_OPEN_TARGETS) {
      pending.shift();
    }
    pending.push(parsed.data);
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
