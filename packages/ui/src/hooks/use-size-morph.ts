import type { RefCallback } from "react";
import { useCallback } from "react";

/** Standard desktop ease-out curve for Web Animations API size and character morphs. */
export const SIZE_MORPH_EASE_OUT = "cubic-bezier(0.22, 1, 0.36, 1)";

/** Default duration (ms) for adaptive container size morphs. */
export const SIZE_MORPH_DURATION_MS = 240;

/** Returns true when motion should be suppressed (SSR or OS reduced-motion preference). */
export const prefersReducedMotion = (): boolean =>
  typeof window === "undefined" ||
  typeof window.matchMedia !== "function" ||
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export type SizeAxis = "width" | "height";

export interface SizeMorphOptions {
  readonly axis: SizeAxis;
  readonly enabled?: boolean;
  readonly duration?: number;
  readonly easing?: string;
}

const noop = (): void => {
  // No observers attached when morphing is disabled or unsupported.
};

const parsePx = (value: string): number => Number(value.replace(/px$/u, ""));

const readSize = (element: HTMLElement, axis: SizeAxis): number => {
  const computed = parsePx(getComputedStyle(element)[axis]);
  if (Number.isFinite(computed)) {
    return computed;
  }
  const rect = element.getBoundingClientRect();
  return axis === "width" ? rect.width : rect.height;
};

const attachSizeMorph = (
  element: HTMLElement,
  axis: SizeAxis,
  durationMs: number,
  easing: string
): (() => void) => {
  if (
    typeof MutationObserver === "undefined" ||
    typeof element.animate !== "function"
  ) {
    return noop;
  }

  let settled = readSize(element, axis);
  let animation: Animation | null = null;

  const morph = () => {
    const from = animation === null ? settled : readSize(element, axis);
    animation?.cancel();
    animation = null;
    const to = readSize(element, axis);
    settled = to;

    if (
      Math.abs(from - to) < 0.5 ||
      prefersReducedMotion() ||
      !element.isConnected ||
      element.getClientRects().length === 0
    ) {
      delete element.dataset.morphing;
      return;
    }

    element.dataset.morphing = "";
    const running = element.animate(
      [{ [axis]: `${from}px` }, { [axis]: `${to}px` }],
      { duration: durationMs, easing }
    );
    animation = running;
    running.addEventListener("finish", () => {
      if (animation === running) {
        animation = null;
        delete element.dataset.morphing;
        settled = readSize(element, axis);
      }
    });
  };

  const mutations = new MutationObserver(morph);
  mutations.observe(element, {
    childList: true,
    subtree: true,
    characterData: true,
  });

  const resize =
    typeof ResizeObserver === "undefined"
      ? null
      : new ResizeObserver(() => {
          if (animation === null) {
            settled = readSize(element, axis);
          }
        });
  resize?.observe(element);

  return () => {
    mutations.disconnect();
    resize?.disconnect();
    animation?.cancel();
    delete element.dataset.morphing;
  };
};

/**
 * Animates width or height transitions with the Web Animations API whenever
 * DOM mutations change an element's intrinsic dimensions, setting `data-morphing`
 * while the transition is active so callers can clip overflow cleanly.
 */
export const useSizeMorph = <T extends HTMLElement>({
  axis,
  enabled = true,
  duration = SIZE_MORPH_DURATION_MS,
  easing = SIZE_MORPH_EASE_OUT,
}: SizeMorphOptions): RefCallback<T> =>
  useCallback(
    (element: T | null) => {
      if (element === null || !enabled) {
        return noop;
      }
      return attachSizeMorph(element, axis, duration, easing);
    },
    [axis, enabled, duration, easing]
  );
