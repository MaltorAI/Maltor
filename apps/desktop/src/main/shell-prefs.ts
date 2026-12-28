import path from "node:path";

import type { DesktopThemeSource } from "@maltor/contract/desktop-bridge";
import {
  clampDesktopZoomFactor,
  DESKTOP_WINDOW_BACKGROUND,
  DESKTOP_ZOOM_FACTOR_DEFAULT,
  DesktopHexColorSchema,
  DesktopThemeSourceSchema,
} from "@maltor/contract/desktop-bridge";

import { readBoundedJsonFile, writeAtomicJsonFile } from "./atomic-json";
import type { DesktopLogger } from "./logger";
import { isDarkHexColor } from "./window-chrome";

export const SHELL_PREFS_FILENAME = "shell-prefs.json";
export const MAX_SHELL_PREFS_BYTES = 64 * 1024;

export interface ShellPrefs {
  readonly themeSource: DesktopThemeSource;
  readonly backgroundColor?: string;
  readonly zoomFactor?: number;
}

const DEFAULT_SHELL_PREFS: ShellPrefs = {
  themeSource: "system",
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export const resolveShellPrefsPath = (userDataPath: string): string =>
  path.join(userDataPath, SHELL_PREFS_FILENAME);

/**
 * Synchronously loads persisted shell preferences (`shell-prefs.json`)
 * before creating the main `BrowserWindow` so startup matches saved theme, background, and zoom.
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
    return DEFAULT_SHELL_PREFS;
  }

  const rawJson = result.data;

  if (!isRecord(rawJson)) {
    logger?.warn(
      "Ignoring invalid shell-prefs.json payload; falling back to default shell preferences"
    );
    return DEFAULT_SHELL_PREFS;
  }

  const parsedTheme = DesktopThemeSourceSchema.safeParse(rawJson.themeSource);
  if (!parsedTheme.success) {
    logger?.warn(
      "Ignoring invalid themeSource in shell-prefs.json; falling back to default shell preferences"
    );
    return DEFAULT_SHELL_PREFS;
  }

  const parsedBackground =
    rawJson.backgroundColor === undefined
      ? null
      : DesktopHexColorSchema.safeParse(rawJson.backgroundColor);
  const zoomFactor =
    typeof rawJson.zoomFactor === "number" &&
    Number.isFinite(rawJson.zoomFactor)
      ? clampDesktopZoomFactor(rawJson.zoomFactor)
      : undefined;

  return {
    themeSource: parsedTheme.data,
    ...(parsedBackground?.success === true
      ? { backgroundColor: parsedBackground.data }
      : {}),
    ...(zoomFactor === undefined ? {} : { zoomFactor }),
  };
};

/** Atomically persists validated shell preferences with 0700 dir and 0600 file permissions. */
export const saveShellPrefs = (
  userDataPath: string,
  prefs: ShellPrefs,
  logger?: Pick<DesktopLogger, "warn">
): void => {
  const themeSource = DesktopThemeSourceSchema.parse(prefs.themeSource);
  const backgroundColor =
    prefs.backgroundColor === undefined
      ? undefined
      : DesktopHexColorSchema.parse(prefs.backgroundColor);
  const zoomFactor =
    prefs.zoomFactor === undefined
      ? undefined
      : clampDesktopZoomFactor(prefs.zoomFactor);

  const normalized: ShellPrefs = {
    themeSource,
    ...(backgroundColor === undefined ? {} : { backgroundColor }),
    ...(zoomFactor === undefined ? {} : { zoomFactor }),
  };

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

/**
 * Returns the persisted custom backgroundColor when compatible with current polarity.
 * Under `themeSource === "system"`, falls back to the OS polarity default when a stored
 * backgroundColor has the opposite luminance polarity (e.g. after an OS light/dark flip).
 */
export const resolveShellBackgroundColor = (
  prefs: ShellPrefs,
  shouldUseDarkColors: boolean
): string => {
  const fallback = shouldUseDarkColors
    ? DESKTOP_WINDOW_BACKGROUND.dark
    : DESKTOP_WINDOW_BACKGROUND.light;
  if (prefs.backgroundColor === undefined) {
    return fallback;
  }
  if (
    prefs.themeSource === "system" &&
    isDarkHexColor(prefs.backgroundColor) !== shouldUseDarkColors
  ) {
    return fallback;
  }
  return prefs.backgroundColor;
};

/** Returns the persisted zoomFactor clamped to `0.75..1.75`, or `1` when unset. */
export const resolveShellZoomFactor = (prefs: ShellPrefs): number =>
  prefs.zoomFactor === undefined
    ? DESKTOP_ZOOM_FACTOR_DEFAULT
    : clampDesktopZoomFactor(prefs.zoomFactor);
