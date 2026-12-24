/** Semantic motion durations (seconds) for `motion/react` transitions. */
export const MOTION_DURATIONS = {
  instant: 0.1,
  fast: 0.15,
  base: 0.25,
  slow: 0.35,
} as const;

/** Standard ease-out quint curve paired with CSS `--ease-out-quint`. */
export const MOTION_EASE_OUT = [0.22, 1, 0.36, 1] as const;

/** Compact zero-bounce spring for contextual icon swaps and small control states. */
export const MOTION_SPRING_SNAP = {
  type: "spring",
  duration: 0.3,
  bounce: 0,
} as const;

/** Zero-bounce spring for sliding pill indicators (SegmentedControl). */
export const MOTION_SPRING_TAB = {
  type: "spring",
  duration: 0.38,
  bounce: 0,
} as const;

/** Zero-bounce spring for larger drawers and collapsible disclosures. */
export const MOTION_SPRING_DRAWER = {
  type: "spring",
  duration: 0.45,
  bounce: 0,
} as const;

/** Standard pressed button scale factor (opt-in on tactile interactive targets). */
export const MOTION_PRESS_SCALE = 0.96;
