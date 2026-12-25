import fs from "node:fs";
import path from "node:path";

import type { DesktopThemeSource } from "@maltor/contract/desktop-bridge";
import {
  DESKTOP_WINDOW_BACKGROUND,
  DesktopHexColorSchema,
  DesktopThemeSourceSchema,
} from "@maltor/contract/desktop-bridge";

import type { DesktopLogger } from "./logger";

export const SHELL_PREFS_FILENAME = "shell-prefs.json";

export type ShellBackgroundPolarity = "light" | "dark";

export interface ShellPrefs {
  readonly themeSource: DesktopThemeSource;
  readonly backgroundColor?: string;
  readonly backgroundPolarity?: ShellBackgroundPolarity;
}

const DEFAULT_SHELL_PREFS: ShellPrefs = {
  themeSource: "system",
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export const resolveShellPrefsPath = (userDataPath: string): string =>
  path.join(userDataPath, SHELL_PREFS_FILENAME);

/**
 * Synchronously loads persisted shell theme preferences (`shell-prefs.json`)
 * before creating the main `BrowserWindow` so startup matches the saved theme with zero flash.
 */
export const loadShellPrefs = (
  userDataPath: string,
  logger?: Pick<DesktopLogger, "warn">
): ShellPrefs => {
  const filePath = resolveShellPrefsPath(userDataPath);
  if (!fs.existsSync(filePath)) {
    return DEFAULT_SHELL_PREFS;
  }

  let rawJson: unknown;
  try {
    rawJson = JSON.parse(fs.readFileSync(filePath, "utf-8"));
  } catch (error) {
    logger?.warn(
      "Ignoring corrupt shell-prefs.json; falling back to default shell preferences",
      error
    );
    return DEFAULT_SHELL_PREFS;
  }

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
  const backgroundPolarity: ShellBackgroundPolarity | undefined =
    rawJson.backgroundPolarity === "dark" ||
    rawJson.backgroundPolarity === "light"
      ? rawJson.backgroundPolarity
      : undefined;

  return {
    themeSource: parsedTheme.data,
    ...(parsedBackground?.success === true
      ? { backgroundColor: parsedBackground.data }
      : {}),
    ...(parsedBackground?.success === true && backgroundPolarity !== undefined
      ? { backgroundPolarity }
      : {}),
  };
};

/** Atomically persists validated shell theme preferences to `shell-prefs.json`. */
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

  const normalized: ShellPrefs = {
    themeSource,
    ...(backgroundColor === undefined ? {} : { backgroundColor }),
    ...(backgroundColor !== undefined && prefs.backgroundPolarity !== undefined
      ? { backgroundPolarity: prefs.backgroundPolarity }
      : {}),
  };

  const filePath = resolveShellPrefsPath(userDataPath);
  const tempPath = `${filePath}.tmp`;
  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(tempPath, `${JSON.stringify(normalized, null, 2)}\n`);
    fs.renameSync(tempPath, filePath);
  } catch (error) {
    logger?.warn("Failed to persist desktop shell preferences", error);
  }
};

/**
 * Resolves the native window background color for the active dark/light polarity,
 * honoring persisted custom ThemePack backgrounds only when their polarity still matches.
 */
export const resolveShellBackgroundColor = (
  prefs: ShellPrefs,
  shouldUseDarkColors: boolean
): string => {
  const activePolarity: ShellBackgroundPolarity = shouldUseDarkColors
    ? "dark"
    : "light";
  if (
    prefs.backgroundColor !== undefined &&
    (prefs.backgroundPolarity === undefined ||
      prefs.backgroundPolarity === activePolarity)
  ) {
    return prefs.backgroundColor;
  }
  return shouldUseDarkColors
    ? DESKTOP_WINDOW_BACKGROUND.dark
    : DESKTOP_WINDOW_BACKGROUND.light;
};
