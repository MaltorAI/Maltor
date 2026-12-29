export type HapticKind = "tick" | "tap" | "success";

export type HapticHandler = (kind: HapticKind, intensity: number) => void;

let handler: HapticHandler | null = null;

/** Registers an optional custom haptic handler (for example a native desktop bridge). */
export const setHapticHandler = (next: HapticHandler | null): void => {
  handler = next;
};

/** Triggers a lightweight tactile cue via the registered handler or `navigator.vibrate`. */
export const haptic = (kind: HapticKind = "tick", intensity = 0.5): void => {
  const strength = Math.min(1, Math.max(0, intensity));
  if (handler !== null) {
    handler(kind, strength);
    return;
  }
  if (
    typeof navigator === "undefined" ||
    typeof navigator.vibrate !== "function"
  ) {
    return;
  }
  let pattern: number | number[];
  if (kind === "success") {
    pattern = [
      8 + Math.round(strength * 8),
      45,
      12 + Math.round(strength * 10),
    ];
  } else if (kind === "tap") {
    pattern = 10;
  } else {
    pattern = 3 + Math.round(strength * 11);
  }
  try {
    navigator.vibrate(pattern);
  } catch {
    // Vibration can be blocked when no user gesture is active.
  }
};
