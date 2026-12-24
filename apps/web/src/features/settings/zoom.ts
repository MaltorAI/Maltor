import {
  clampDesktopZoomFactor,
  DESKTOP_ZOOM_FACTOR_DEFAULT,
} from "@maltor/contract";

const DESKTOP_ZOOM_STORAGE_KEY = "maltor.desktop.zoomFactor";

export const DESKTOP_ZOOM_STEP = 0.1;
export {
  DESKTOP_ZOOM_FACTOR_MAX as DESKTOP_ZOOM_MAX,
  DESKTOP_ZOOM_FACTOR_MIN as DESKTOP_ZOOM_MIN,
} from "@maltor/contract";

const readStoredZoomFactor = (): number | null => {
  if (globalThis.localStorage === undefined) {
    return null;
  }
  try {
    const raw = globalThis.localStorage.getItem(DESKTOP_ZOOM_STORAGE_KEY);
    if (raw === null) {
      return null;
    }
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? clampDesktopZoomFactor(parsed) : null;
  } catch {
    return null;
  }
};

const writeStoredZoomFactor = (factor: number): void => {
  if (globalThis.localStorage === undefined) {
    return;
  }
  try {
    globalThis.localStorage.setItem(DESKTOP_ZOOM_STORAGE_KEY, String(factor));
  } catch {
    // Ignore storage quota or private-mode errors.
  }
};

/** Returns `true` when running inside the Electron desktop shell with zoom control. */
export const hasDesktopZoomBridge = (): boolean =>
  globalThis.window?.__MALTOR_DESKTOP__ !== undefined;

/** Reads the current clamped zoom factor from the Electron bridge (or default `1`). */
export const readDesktopZoomFactor = (): number => {
  const bridge = globalThis.window?.__MALTOR_DESKTOP__;
  if (bridge === undefined) {
    return DESKTOP_ZOOM_FACTOR_DEFAULT;
  }
  return clampDesktopZoomFactor(bridge.getZoomFactor());
};

/** Applies and persists a clamped desktop zoom factor via `window.__MALTOR_DESKTOP__`. */
export const applyDesktopZoomFactor = (factor: number): number => {
  const clamped = clampDesktopZoomFactor(factor);
  const bridge = globalThis.window?.__MALTOR_DESKTOP__;
  if (bridge === undefined) {
    return clamped;
  }
  const applied = bridge.setZoomFactor(clamped);
  writeStoredZoomFactor(applied);
  return applied;
};

/** Restores any persisted desktop zoom factor into `webFrame` on app startup. */
export const restoreDesktopZoomFactor = (): void => {
  const bridge = globalThis.window?.__MALTOR_DESKTOP__;
  if (bridge === undefined) {
    return;
  }
  const stored = readStoredZoomFactor();
  if (stored !== null) {
    bridge.setZoomFactor(stored);
  }
};
