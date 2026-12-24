import { z } from "zod";

import { DaemonInstanceIdSchema } from "./ids";

/** Canonical titlebar height in CSS pixels shared by Electron chrome and the web shell. */
export const DESKTOP_TITLEBAR_HEIGHT = 38;

/** Canonical native window background colors shared across startup and browser chrome. */
export const DESKTOP_WINDOW_BACKGROUND = {
  light: "#ffffff",
  dark: "#0a0a0a",
} as const;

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

export interface MaltorDesktopBridge {
  getLocalDaemonCredentials: () => Promise<LocalDaemonCredentials>;
  pickDirectory: () => Promise<string | null>;
  openExternal: (url: string) => Promise<void>;
  setThemeSource: (theme: DesktopThemeSource) => Promise<void>;
}

declare global {
  interface Window {
    __MALTOR_DESKTOP__?: MaltorDesktopBridge;
  }
}
