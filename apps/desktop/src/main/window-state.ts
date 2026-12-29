import path from "node:path";

import type { BrowserWindow } from "electron";
import { z } from "zod";

import { readBoundedJsonFile, writeAtomicJsonFile } from "./atomic-json";
import type { DesktopLogger } from "./logger";

export const DesktopWindowStateSchema = z.object({
  x: z.number(),
  y: z.number(),
  width: z.number().positive(),
  height: z.number().positive(),
  isMaximized: z.boolean(),
  isFullScreen: z.boolean().optional(),
});

export type DesktopWindowState = z.infer<typeof DesktopWindowStateSchema>;

export const DEFAULT_WINDOW_WIDTH = 1280;
export const DEFAULT_WINDOW_HEIGHT = 820;
export const MIN_WINDOW_WIDTH = 640;
export const MIN_WINDOW_HEIGHT = 480;
export const WINDOW_STATE_FILENAME = "window-state.json";

const WINDOW_STATE_SAVE_DEBOUNCE_MS = 250;
const MAX_WINDOW_STATE_BYTES = 64 * 1024;

export interface DisplayRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface ResolvedWindowState {
  readonly x?: number;
  readonly y?: number;
  readonly width: number;
  readonly height: number;
  readonly isMaximized: boolean;
  readonly isFullScreen: boolean;
}

export interface LoadWindowStateOptions {
  readonly userDataPath: string;
  readonly getWorkArea: (bounds: DisplayRect) => DisplayRect;
  readonly logger?: Pick<DesktopLogger, "warn">;
}

export interface WindowStatePersistenceHandle {
  readonly flush: () => void;
  readonly detach: () => void;
}

const DEFAULT_WINDOW_STATE: ResolvedWindowState = {
  width: DEFAULT_WINDOW_WIDTH,
  height: DEFAULT_WINDOW_HEIGHT,
  isMaximized: false,
  isFullScreen: false,
};

export const resolveWindowStatePath = (userDataPath: string): string =>
  path.join(userDataPath, WINDOW_STATE_FILENAME);

/** Clamps saved window bounds inside the target display workArea so unplugged monitors never orphan windows. */
export const clampWindowBoundsToWorkArea = (
  state: DesktopWindowState,
  workArea: DisplayRect
): DesktopWindowState & { readonly isFullScreen: boolean } => {
  const safeWorkWidth = Math.max(1, Math.round(workArea.width));
  const safeWorkHeight = Math.max(1, Math.round(workArea.height));
  const minWidth = Math.min(MIN_WINDOW_WIDTH, safeWorkWidth);
  const minHeight = Math.min(MIN_WINDOW_HEIGHT, safeWorkHeight);

  const width = Math.min(
    safeWorkWidth,
    Math.max(minWidth, Math.round(state.width))
  );
  const height = Math.min(
    safeWorkHeight,
    Math.max(minHeight, Math.round(state.height))
  );

  const minX = Math.round(workArea.x);
  const minY = Math.round(workArea.y);
  const maxX = Math.max(minX, minX + safeWorkWidth - width);
  const maxY = Math.max(minY, minY + safeWorkHeight - height);

  const x = Math.min(maxX, Math.max(minX, Math.round(state.x)));
  const y = Math.min(maxY, Math.max(minY, Math.round(state.y)));

  return {
    x,
    y,
    width,
    height,
    isMaximized: state.isMaximized,
    isFullScreen: state.isFullScreen ?? false,
  };
};

/** Loads and validates persisted window bounds from `window-state.json`, falling back cleanly on corrupt files. */
export const loadWindowState = (
  options: LoadWindowStateOptions
): ResolvedWindowState => {
  const result = readBoundedJsonFile(
    resolveWindowStatePath(options.userDataPath),
    MAX_WINDOW_STATE_BYTES
  );
  if (!result.ok) {
    if (result.reason === "oversized") {
      options.logger?.warn(
        "Ignoring oversized window-state.json; falling back to default window bounds"
      );
    } else if (result.reason === "invalid-file") {
      options.logger?.warn(
        "Ignoring non-regular window-state.json; falling back to default window bounds"
      );
    } else if (result.reason === "corrupt") {
      options.logger?.warn(
        "Ignoring corrupt window-state.json; falling back to default window bounds",
        { error: result.error }
      );
    }
    return DEFAULT_WINDOW_STATE;
  }

  const parsed = DesktopWindowStateSchema.safeParse(result.data);
  if (!parsed.success) {
    options.logger?.warn(
      "Ignoring invalid window-state.json schema; falling back to default window bounds"
    );
    return DEFAULT_WINDOW_STATE;
  }

  const candidate = parsed.data;
  const workArea = options.getWorkArea({
    x: Math.round(candidate.x),
    y: Math.round(candidate.y),
    width: Math.round(candidate.width),
    height: Math.round(candidate.height),
  });

  return clampWindowBoundsToWorkArea(candidate, workArea);
};

/** Atomically persists validated window bounds to `window-state.json` with 0700 dir / 0600 file permissions. */
export const saveWindowState = (
  userDataPath: string,
  state: DesktopWindowState,
  logger?: Pick<DesktopLogger, "warn">
): void => {
  const validated = DesktopWindowStateSchema.parse({
    x: Math.round(state.x),
    y: Math.round(state.y),
    width: Math.round(state.width),
    height: Math.round(state.height),
    isMaximized: state.isMaximized,
    isFullScreen: state.isFullScreen ?? false,
  });

  try {
    writeAtomicJsonFile(
      resolveWindowStatePath(userDataPath),
      validated,
      MAX_WINDOW_STATE_BYTES
    );
  } catch (error) {
    logger?.warn("Failed to persist desktop window bounds", { error });
  }
};

/** Persists debounced window bounds on move/resize/fullscreen and exposes synchronous `flush()` for hide/quit. */
export const attachWindowStatePersistence = (
  window: BrowserWindow,
  userDataPath: string,
  logger?: Pick<DesktopLogger, "warn">
): WindowStatePersistenceHandle => {
  let saveTimer: NodeJS.Timeout | null = null;
  let lastNormalBounds = window.getNormalBounds();

  const captureCurrentState = (): DesktopWindowState => {
    const isMaximized = window.isMaximized();
    const isFullScreen = window.isFullScreen();
    if (!isMaximized && !isFullScreen && !window.isMinimized()) {
      lastNormalBounds = window.getNormalBounds();
    }
    return {
      x: lastNormalBounds.x,
      y: lastNormalBounds.y,
      width: lastNormalBounds.width,
      height: lastNormalBounds.height,
      isMaximized,
      isFullScreen,
    };
  };

  const clearPendingTimer = (): void => {
    if (saveTimer !== null) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
  };

  const flush = (): void => {
    clearPendingTimer();
    if (window.isDestroyed()) {
      return;
    }
    saveWindowState(userDataPath, captureCurrentState(), logger);
  };

  const scheduleSave = (): void => {
    if (window.isDestroyed()) {
      return;
    }
    captureCurrentState();
    clearPendingTimer();
    saveTimer = setTimeout(() => {
      saveTimer = null;
      flush();
    }, WINDOW_STATE_SAVE_DEBOUNCE_MS);
  };

  window.on("resize", scheduleSave);
  window.on("move", scheduleSave);
  window.on("maximize", scheduleSave);
  window.on("unmaximize", scheduleSave);
  window.on("enter-full-screen", scheduleSave);
  window.on("leave-full-screen", scheduleSave);
  window.on("close", flush);

  const detach = (): void => {
    clearPendingTimer();
    if (!window.isDestroyed()) {
      window.off("resize", scheduleSave);
      window.off("move", scheduleSave);
      window.off("maximize", scheduleSave);
      window.off("unmaximize", scheduleSave);
      window.off("enter-full-screen", scheduleSave);
      window.off("leave-full-screen", scheduleSave);
      window.off("close", flush);
    }
  };

  return { flush, detach };
};
