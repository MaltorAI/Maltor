/** Canonical asymmetric desktop motion durations (seconds): faster exit than enter. */
export const MOTION_TIERS = {
  instant: { in: 0.12, out: 0.1 },
  tooltip: { in: 0.125, out: 0.1 },
  popover: { in: 0.2, out: 0.15 },
  dialog: { in: 0.25, out: 0.19 },
  panel: { in: 0.24, out: 0.21 },
  sheet: { in: 0.36, out: 0.26 },
} as const;

/** Standard ease-out quint curve paired with CSS `--ease-out-quint`. */
export const MOTION_EASE_OUT = [0.22, 1, 0.36, 1] as const;

/** Drawer deceleration curve paired with CSS `--ease-drawer`. */
export const MOTION_EASE_DRAWER = [0.32, 0.72, 0, 1] as const;

/** Compact zero-bounce spring for contextual icon swaps and small control states. */
export const MOTION_SPRING_SNAP = {
  type: "spring",
  duration: 0.2,
  bounce: 0,
} as const;

/** Zero-bounce spring for sliding pill indicators (SegmentedControl). */
export const MOTION_SPRING_TAB = {
  type: "spring",
  duration: 0.22,
  bounce: 0,
} as const;

/** Zero-bounce spring for larger drawers and collapsible disclosures. */
export const MOTION_SPRING_DRAWER = {
  type: "spring",
  duration: 0.28,
  bounce: 0,
} as const;
