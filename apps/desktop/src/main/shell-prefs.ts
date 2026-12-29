import path from "node:path";

import {
  clampDesktopZoomFactor,
  DESKTOP_ZOOM_FACTOR_DEFAULT,
} from "@maltor/contract/desktop-bridge";
import { z } from "zod";

import { readBoundedJsonFile, writeAtomicJsonFile } from "./atomic-json";
import type { DesktopLogger } from "./logger";

export const SHELL_PREFS_FILENAME = "shell-prefs.json";
export const MAX_SHELL_PREFS_BYTES = 64 * 1024;

const ShellPrefsSchema = z.object({
  zoomFactor: z.number().optional(),
});

export type ShellPrefs = z.infer<typeof ShellPrefsSchema>;

export const resolveShellPrefsPath = (userDataPath: string): string =>
  path.join(userDataPath, SHELL_PREFS_FILENAME);

/**
 * Synchronously loads persisted shell preferences (`shell-prefs.json`)
 * before creating the main `BrowserWindow` so startup matches saved zoom.
 */
export const loadShellPrefs = (
  userDataPath: string,
  logger?: Pick<DesktopLogger, "warn">
): ShellPrefs => {
  const result = readBoundedJsonFile(
    resolveShellPrefsPath(userDataPath),
    MAX_SHELL_PREFS_BYTES
  );
  if (!result.ok) {
    if (result.reason === "oversized") {
      logger?.warn(
        "Ignoring oversized shell-prefs.json; falling back to default shell preferences"
      );
    } else if (result.reason === "invalid-file") {
      logger?.warn(
        "Ignoring non-regular shell-prefs.json; falling back to default shell preferences"
      );
    } else if (result.reason === "corrupt") {
      logger?.warn(
        "Ignoring corrupt shell-prefs.json; falling back to default shell preferences",
        { error: result.error }
      );
    }
    return {};
  }

  const parsed = ShellPrefsSchema.safeParse(result.data);
  if (!parsed.success) {
    logger?.warn(
      "Ignoring invalid shell-prefs.json payload; falling back to default shell preferences"
    );
    return {};
  }

  return parsed.data.zoomFactor === undefined
    ? {}
    : { zoomFactor: clampDesktopZoomFactor(parsed.data.zoomFactor) };
};

/** Atomically persists validated shell preferences with 0700 dir and 0600 file permissions. */
export const saveShellPrefs = (
  userDataPath: string,
  prefs: ShellPrefs,
  logger?: Pick<DesktopLogger, "warn">
): void => {
  const parsed = ShellPrefsSchema.parse(prefs);
  const normalized: ShellPrefs =
    parsed.zoomFactor === undefined
      ? {}
      : { zoomFactor: clampDesktopZoomFactor(parsed.zoomFactor) };

  try {
    writeAtomicJsonFile(
      resolveShellPrefsPath(userDataPath),
      normalized,
      MAX_SHELL_PREFS_BYTES
    );
  } catch (error) {
    logger?.warn("Failed to persist desktop shell preferences", { error });
  }
};

/** Returns the persisted zoomFactor clamped to `0.75..1.75`, or `1` when unset. */
export const resolveShellZoomFactor = (prefs: ShellPrefs): number =>
  prefs.zoomFactor === undefined
    ? DESKTOP_ZOOM_FACTOR_DEFAULT
    : clampDesktopZoomFactor(prefs.zoomFactor);
