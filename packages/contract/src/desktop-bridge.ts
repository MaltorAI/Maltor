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

export interface MaltorDesktopBridge {
  getLocalDaemonCredentials: () => Promise<LocalDaemonCredentials>;
  pickDirectory: () => Promise<string | null>;
  openExternal: (url: string) => Promise<void>;
}

declare global {
  interface Window {
    __MALTOR_DESKTOP__?: MaltorDesktopBridge;
  }
}
