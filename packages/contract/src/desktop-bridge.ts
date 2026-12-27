import { z } from "zod";

import { DaemonInstanceIdSchema } from "./ids";

/** Canonical titlebar height in CSS pixels shared by desktop chrome and the web shell. */
export const DESKTOP_TITLEBAR_HEIGHT = 44;

export const DESKTOP_TITLEBAR_INSETS = ["none", "leading", "trailing"] as const;

export const DesktopTitlebarInsetSchema = z.enum(DESKTOP_TITLEBAR_INSETS);

export type DesktopTitlebarInset = z.infer<typeof DesktopTitlebarInsetSchema>;

/** Canonical native window background colors shared across startup and browser chrome (matches default `--background` OKLCH). */
export const DESKTOP_WINDOW_BACKGROUND = {
  light: "#ffffff",
  dark: "#121215",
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
  route: z.string().trim().min(1).max(512).optional(),
});

export type DesktopNotificationPayload = z.infer<
  typeof DesktopNotificationPayloadSchema
>;

export const DesktopNotificationClickPayloadSchema = z.object({
  route: z.string().trim().min(1).max(512).optional(),
});

export type DesktopNotificationClickPayload = z.infer<
  typeof DesktopNotificationClickPayloadSchema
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

export const DesktopHexColorSchema = z
  .string()
  .regex(/^#[0-9a-fA-F]{6}$/u, "Expected 6-digit #rrggbb hex color");

export const DesktopShellCommandSchema = z.enum([
  "open-settings",
  "toggle-sidebar",
  "toggle-inspect",
  "toggle-terminal",
  "swap-panes",
  "new-thread",
]);

export type DesktopShellCommand = z.infer<typeof DesktopShellCommandSchema>;

export const DesktopWindowStateSchema = z.object({
  x: z.number(),
  y: z.number(),
  width: z.number().positive(),
  height: z.number().positive(),
  isMaximized: z.boolean(),
  isFullScreen: z.boolean().optional(),
});

export type DesktopWindowState = z.infer<typeof DesktopWindowStateSchema>;

export const DesktopConfirmDialogOptionsSchema = z.object({
  type: z.enum(["none", "info", "warning", "error", "question"]).optional(),
  title: z.string().trim().min(1).max(120),
  message: z.string().trim().min(1).max(300),
  detail: z.string().trim().max(1000).optional(),
  confirmLabel: z.string().trim().min(1).max(60),
  cancelLabel: z.string().trim().min(1).max(60),
  destructive: z.boolean().optional(),
});

export type DesktopConfirmDialogOptions = z.infer<
  typeof DesktopConfirmDialogOptionsSchema
>;

export const DesktopProgressBarStateSchema = z.object({
  mode: z.enum(["none", "normal", "indeterminate", "error", "paused"]),
  progress: z.number().min(0).max(1).optional(),
});

export type DesktopProgressBarState = z.infer<
  typeof DesktopProgressBarStateSchema
>;

export const DesktopLoginItemStateSchema = z.object({
  supported: z.boolean(),
  openAtLogin: z.boolean(),
});

export type DesktopLoginItemState = z.infer<typeof DesktopLoginItemStateSchema>;

export const DesktopDocumentStateSchema = z.object({
  representedFilename: z.string().max(4096).optional(),
  documentEdited: z.boolean().optional(),
});

export type DesktopDocumentState = z.infer<typeof DesktopDocumentStateSchema>;

export const DesktopBeforeQuitStatusSchema = z.object({
  hasBlockingWork: z.boolean(),
  reason: z.string().trim().max(300).optional(),
});

export type DesktopBeforeQuitStatus = z.infer<
  typeof DesktopBeforeQuitStatusSchema
>;

export const DesktopOpenTargetSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("url"), url: z.string().min(1).max(4096) }),
  z.object({ kind: z.literal("path"), filePath: z.string().min(1).max(4096) }),
]);

export type DesktopOpenTarget = z.infer<typeof DesktopOpenTargetSchema>;

export interface MaltorDesktopBridge {
  readonly platform: DesktopPlatform;
  /** True only when running inside a packaged desktop release (`!cfg!(debug_assertions)`). */
  readonly isPackaged: boolean;
  /** Semantic titlebar window-control inset reported by the native shell (`"leading"` on macOS Overlay, `"none"` for native OS decorations, `"trailing"` for future right-side caption overlay). */
  readonly titlebarInset?: DesktopTitlebarInset;
  /** True when the native window relies on web titlebar drag regions (e.g. macOS Overlay); false for native OS titlebars. */
  readonly draggableTitlebar?: boolean;
  /** Synchronous initial fullscreen state injected before first paint to avoid chrome gutter flash (WC-05 / WQ-11). */
  readonly initialFullscreen?: boolean;
  /** Synchronous initial window focus state injected before first paint (DN-18 / WQ-11). */
  readonly initialWindowFocused?: boolean;
  /** True when native menu bar accelerators own workspace shortcuts (NM-05 / DK-07). */
  readonly menuOwnsWorkspaceShortcuts?: boolean;
  /** Signals to the native shell that the renderer has completed its first paint so a hidden window can reveal cleanly (DN-13). */
  notifyReady?: () => void;
  getLocalDaemonCredentials: () => Promise<LocalDaemonCredentials>;
  pickDirectory: () => Promise<string | null>;
  openExternal: (url: string) => Promise<void>;
  setThemeSource: (
    theme: DesktopThemeSource,
    backgroundColor?: string
  ) => Promise<void>;
  getNativeThemeShouldUseDark: () => Promise<boolean>;
  onNativeThemeChange: (
    listener: (shouldUseDarkColors: boolean) => void
  ) => () => void;
  getFullscreenState: () => Promise<boolean>;
  onFullscreenChange: (listener: (isFullscreen: boolean) => void) => () => void;
  isWindowFocused: () => Promise<boolean>;
  onWindowFocusChange: (listener: (isFocused: boolean) => void) => () => void;
  onShellCommand: (
    listener: (command: DesktopShellCommand) => void
  ) => () => void;
  onZoomChange: (listener: (factor: number) => void) => () => void;
  onNotificationClick: (
    listener: (payload: DesktopNotificationClickPayload) => void
  ) => () => void;
  onOpenTarget: (listener: (target: DesktopOpenTarget) => void) => () => void;
  showNotification: (payload: DesktopNotificationPayload) => Promise<void>;
  setBadgeCount: (count: number) => Promise<void>;
  setProgressBar: (state: DesktopProgressBarState) => Promise<void>;
  confirmDialog: (options: DesktopConfirmDialogOptions) => Promise<boolean>;
  getLoginItemSettings: () => Promise<DesktopLoginItemState>;
  setLoginItemSettings: (
    openAtLogin: boolean
  ) => Promise<DesktopLoginItemState>;
  setDocumentState: (state: DesktopDocumentState) => Promise<void>;
  reportBeforeQuitStatus: (status: DesktopBeforeQuitStatus) => void;
  getZoomFactor: () => number;
  setZoomFactor: (factor: number) => number;
}

declare global {
  interface Window {
    __MALTOR_DESKTOP__?: MaltorDesktopBridge;
  }
}
