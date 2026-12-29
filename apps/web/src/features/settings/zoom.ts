import type { MaltorDesktopBridge } from "@maltor/contract";
import {
  clampDesktopZoomFactor,
  DESKTOP_ZOOM_FACTOR_DEFAULT,
} from "@maltor/contract";
import { toast } from "@maltor/ui/components/ui/toast";

import { i18n } from "@/i18n";
import { getDesktopBridge } from "@/lib/platform";

const DESKTOP_ZOOM_CSS_VAR = "--desktop-zoom";
const DESKTOP_ZOOM_TOAST_ID = "maltor-desktop-zoom";
const DESKTOP_ZOOM_TOAST_TIMEOUT_MS = 1800;

export {
  DESKTOP_ZOOM_FACTOR_MAX as DESKTOP_ZOOM_MAX,
  DESKTOP_ZOOM_FACTOR_MIN as DESKTOP_ZOOM_MIN,
  DESKTOP_ZOOM_STEP,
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
  options: { readonly announce: boolean }
): number => {
  const clamped = clampDesktopZoomFactor(nextFactor);
  const changed = clamped !== currentZoomFactor;
  currentZoomFactor = clamped;
  syncCssZoomVariable(clamped);
  if (changed) {
    notifyListeners();
  }
  if (options.announce && changed) {
    showZoomToast(clamped);
  }
  return clamped;
};

/** Idempotently binds the desktop bridge zoom listener to the reactive zoom store and CSS var. */
export const initDesktopZoomSync = (): void => {
  const bridge = getDesktopBridge();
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
    commitZoomState(nextFactor, { announce: true });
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

/** Returns `true` when running inside the native desktop shell with zoom control. */
export const hasDesktopZoomBridge = (): boolean =>
  getDesktopBridge() !== undefined;

/** Requests a clamped desktop zoom factor from main process (single zoom authority). */
export const applyDesktopZoomFactor = (factor: number): number => {
  const clamped = clampDesktopZoomFactor(factor);
  const bridge = getDesktopBridge();
  if (bridge === undefined) {
    return commitZoomState(clamped, { announce: false });
  }
  initDesktopZoomSync();
  const applied = bridge.setZoomFactor(clamped);
  return commitZoomState(applied, { announce: true });
};

/**
 * Reads the current main-process-owned zoom factor into `--desktop-zoom` silently
 * (no toast, no `localStorage`, no startup push) and binds the live zoom listener.
 */
export const restoreDesktopZoomFactor = (): void => {
  initDesktopZoomSync();
  const bridge = getDesktopBridge();
  const initialFactor =
    bridge === undefined ? DESKTOP_ZOOM_FACTOR_DEFAULT : bridge.getZoomFactor();
  commitZoomState(initialFactor, { announce: false });
};
