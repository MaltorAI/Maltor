import { LazyMotion, MotionConfig } from "motion/react";
import type { ReactNode } from "react";

const loadMotionFeatures = async () => {
  const module = await import("./features");
  return module.motionFeatures;
};

export interface MotionProviderProps {
  readonly children: ReactNode;
}

/**
 * Root motion boundary lazily loading `domMax` (required for shared `layoutId` pill indicators)
 * outside first-paint entry chunks and honoring OS `prefers-reduced-motion` via `MotionConfig`.
 */
export const MotionProvider = ({ children }: MotionProviderProps) => (
  <LazyMotion features={loadMotionFeatures} strict>
    <MotionConfig reducedMotion="user">{children}</MotionConfig>
  </LazyMotion>
);
