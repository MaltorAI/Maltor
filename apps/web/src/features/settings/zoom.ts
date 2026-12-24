import type { MaltorDesktopBridge } from "@maltor/contract";
import {
  clampDesktopZoomFactor,
  DESKTOP_ZOOM_FACTOR_DEFAULT,
} from "@maltor/contract";
import { toast } from "@maltor/ui/components/ui/toast";

import { i18n } from "@/i18n";

const DESKTOP_ZOOM_STORAGE_KEY = "maltor.desktop.zoomFactor";
const DESKTOP_ZOOM_CSS_VAR = "--desktop-zoom";
const DESKTOP_ZOOM_TOAST_ID = "maltor-desktop-zoom";
const DESKTOP_ZOOM_TOAST_TIMEOUT_MS = 1800;

export const DESKTOP_ZOOM_STEP = 0.1;
export {
  DESKTOP_ZOOM_FACTOR_MAX as DESKTOP_ZOOM_MAX,
  DESKTOP_ZOOM_FACTOR_MIN as DESKTOP_ZOOM_MIN,
} from "@maltor/contract";

let currentZoomFactor = DESKTOP_ZOOM_FACTOR_DEFAULT;
const listeners = new Set<() => void>();
let boundBridge: MaltorDesktopBridge | null = null;
let unsubscribeBridgeZoom: (() => void) | null = null;

const syncCssZoomVariable = (factor: number): void => {
  if (globalThis.document !== undefined) {
    globalThis.document.documentElement.style.setProperty(
      DESKTOP_ZOOM_CSS_VAR,
      String(factor)
    );
  }
};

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

const notifyListeners = (): void => {
  for (const listener of listeners) {
    listener();
  }
};

const showZoomToast = (factor: number): void => {
  const percent = Math.round(factor * 100);
  // Upsert by fixed toast ID so rapid Cmd+/-/0 presses update in place without stacking.
  toast.add({
    id: DESKTOP_ZOOM_TOAST_ID,
    title: i18n.t("zoom.level", { percent }),
    timeout: DESKTOP_ZOOM_TOAST_TIMEOUT_MS,
  });
};

const commitZoomState = (
  nextFactor: number,
  options: { readonly persist: boolean; readonly announce: boolean }
): number => {
  const clamped = clampDesktopZoomFactor(nextFactor);
  const changed = clamped !== currentZoomFactor;
  currentZoomFactor = clamped;
  syncCssZoomVariable(clamped);
  if (options.persist) {
    writeStoredZoomFactor(clamped);
  }
  if (changed) {
    notifyListeners();
  }
  if (options.announce && changed) {
    showZoomToast(clamped);
  }
  return clamped;
};

/** Idempotently binds `window.__MALTOR_DESKTOP__.onZoomChange` to the reactive zoom store and CSS var. */
export const initDesktopZoomSync = (): void => {
  const bridge = globalThis.window?.__MALTOR_DESKTOP__;
  if (bridge === undefined) {
    if (unsubscribeBridgeZoom !== null) {
      unsubscribeBridgeZoom();
      unsubscribeBridgeZoom = null;
      boundBridge = null;
    }
    syncCssZoomVariable(currentZoomFactor);
    return;
  }
  if (boundBridge === bridge && unsubscribeBridgeZoom !== null) {
    return;
  }
  unsubscribeBridgeZoom?.();
  boundBridge = bridge;
  unsubscribeBridgeZoom = bridge.onZoomChange((nextFactor) => {
    commitZoomState(nextFactor, { persist: true, announce: true });
  });
};

/** Subscribes to live desktop zoom factor updates (`useSyncExternalStore` compatible). */
export const subscribeDesktopZoom = (listener: () => void): (() => void) => {
  initDesktopZoomSync();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** Reads the reactive desktop zoom factor snapshot (`useSyncExternalStore` compatible). */
export const getDesktopZoomSnapshot = (): number => currentZoomFactor;

/** Returns `true` when running inside the Electron desktop shell with zoom control. */
export const hasDesktopZoomBridge = (): boolean =>
  globalThis.window?.__MALTOR_DESKTOP__ !== undefined;

/** Applies, persists, and announces a clamped desktop zoom factor via `window.__MALTOR_DESKTOP__`. */
export const applyDesktopZoomFactor = (factor: number): number => {
  const clamped = clampDesktopZoomFactor(factor);
  const bridge = globalThis.window?.__MALTOR_DESKTOP__;
  if (bridge === undefined) {
    return commitZoomState(clamped, { persist: false, announce: false });
  }
  initDesktopZoomSync();
  const applied = bridge.setZoomFactor(clamped);
  return commitZoomState(applied, { persist: true, announce: true });
};

/**
 * Restores any persisted desktop zoom factor into `webFrame` and `--desktop-zoom` on startup
 * silently (without firing a toast), and binds the live main-process zoom listener.
 */
export const restoreDesktopZoomFactor = (): void => {
  initDesktopZoomSync();
  const bridge = globalThis.window?.__MALTOR_DESKTOP__;
  if (bridge === undefined) {
    commitZoomState(DESKTOP_ZOOM_FACTOR_DEFAULT, {
      persist: false,
      announce: false,
    });
    return;
  }
  const stored = readStoredZoomFactor();
  if (stored !== null) {
    // Commit before calling setZoomFactor so the async main-process echo matches currentZoomFactor (no startup toast).
    commitZoomState(stored, { persist: false, announce: false });
    const applied = bridge.setZoomFactor(stored);
    commitZoomState(applied, { persist: false, announce: false });
    return;
  }
  commitZoomState(bridge.getZoomFactor(), { persist: false, announce: false });
};
