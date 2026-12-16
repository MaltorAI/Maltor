import { z } from "zod";

import { DaemonInstanceIdSchema } from "./ids";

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
