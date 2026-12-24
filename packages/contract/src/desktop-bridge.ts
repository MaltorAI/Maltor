import { z } from "zod";

import { DaemonInstanceIdSchema } from "./ids";

/** Canonical titlebar height in CSS pixels shared by Electron chrome and the web shell. */
export const DESKTOP_TITLEBAR_HEIGHT = 38;

/** Canonical native window background colors shared across startup and browser chrome. */
export const DESKTOP_WINDOW_BACKGROUND = {
  light: "#ffffff",
  dark: "#0a0a0a",
} as const;

export const DESKTOP_PLATFORMS = ["darwin", "win32", "linux"] as const;

export const DesktopPlatformSchema = z.enum(DESKTOP_PLATFORMS);

export type DesktopPlatform = z.infer<typeof DesktopPlatformSchema>;

export const DESKTOP_ZOOM_FACTOR_MIN = 0.75;
export const DESKTOP_ZOOM_FACTOR_MAX = 1.75;
export const DESKTOP_ZOOM_FACTOR_DEFAULT = 1;

/** Clamps a desktop renderer zoom factor into the safe `0.75..1.75` window range. */
export const clampDesktopZoomFactor = (factor: number): number => {
  if (!Number.isFinite(factor)) {
    return DESKTOP_ZOOM_FACTOR_DEFAULT;
  }
  const clamped = Math.min(
    DESKTOP_ZOOM_FACTOR_MAX,
    Math.max(DESKTOP_ZOOM_FACTOR_MIN, factor)
  );
  return Math.round(clamped * 100) / 100;
};

export const DesktopNotificationPayloadSchema = z.object({
  title: z.string().trim().min(1).max(120),
  body: z.string().trim().max(500),
});

export type DesktopNotificationPayload = z.infer<
  typeof DesktopNotificationPayloadSchema
>;

export const LocalDaemonCredentialsSchema = z.object({
  baseUrl: z.url(),
  token: z.string().min(1),
  daemonInstanceId: DaemonInstanceIdSchema.optional(),
});

export type LocalDaemonCredentials = z.infer<
  typeof LocalDaemonCredentialsSchema
>;

export const DesktopThemeSourceSchema = z.enum(["system", "light", "dark"]);

export type DesktopThemeSource = z.infer<typeof DesktopThemeSourceSchema>;

export const DesktopShellCommandSchema = z.enum(["open-settings"]);

export type DesktopShellCommand = z.infer<typeof DesktopShellCommandSchema>;

export const DesktopWindowStateSchema = z.object({
  x: z.number(),
  y: z.number(),
  width: z.number().positive(),
  height: z.number().positive(),
  isMaximized: z.boolean(),
});

export type DesktopWindowState = z.infer<typeof DesktopWindowStateSchema>;

export interface MaltorDesktopBridge {
  readonly platform: DesktopPlatform;
  getLocalDaemonCredentials: () => Promise<LocalDaemonCredentials>;
  pickDirectory: () => Promise<string | null>;
  openExternal: (url: string) => Promise<void>;
  setThemeSource: (theme: DesktopThemeSource) => Promise<void>;
  getFullscreenState: () => Promise<boolean>;
  onFullscreenChange: (listener: (isFullscreen: boolean) => void) => () => void;
  onShellCommand: (
    listener: (command: DesktopShellCommand) => void
  ) => () => void;
  onZoomChange: (listener: (factor: number) => void) => () => void;
  showNotification: (payload: DesktopNotificationPayload) => Promise<void>;
  getZoomFactor: () => number;
  setZoomFactor: (factor: number) => number;
}

declare global {
  interface Window {
    __MALTOR_DESKTOP__?: MaltorDesktopBridge;
  }
}
