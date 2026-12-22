import { domMax, LazyMotion, MotionConfig } from "motion/react";
import type { ReactNode } from "react";

export interface MotionProviderProps {
  readonly children: ReactNode;
}

/**
 * Root motion boundary loading `domMax` (required for shared `layoutId` pill indicators)
 * and honoring OS `prefers-reduced-motion` via `MotionConfig reducedMotion="user"`.
 */
export const MotionProvider = ({ children }: MotionProviderProps) => (
  <LazyMotion features={domMax} strict>
    <MotionConfig reducedMotion="user">{children}</MotionConfig>
  </LazyMotion>
);
