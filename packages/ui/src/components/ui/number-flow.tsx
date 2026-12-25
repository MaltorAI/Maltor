"use client";

import NumberFlowPrimitive, {
  NumberFlowGroup,
  type NumberFlowProps as PrimitiveNumberFlowProps,
} from "@number-flow/react";
import { cn } from "cn";

type NumberFlowProps = Omit<
  PrimitiveNumberFlowProps,
  "respectMotionPreference"
> & {
  readonly respectMotionPreference?: boolean;
};

/**
 * Animated tabular-numeric readout powered by `@number-flow/react` with
 * `prefers-reduced-motion` respected by default.
 */
function NumberFlow({
  className,
  respectMotionPreference = true,
  ...props
}: NumberFlowProps) {
  return (
    <NumberFlowPrimitive
      className={cn("tabular-nums", className)}
      data-slot="number-flow"
      respectMotionPreference={respectMotionPreference}
      {...props}
    />
  );
}

export { NumberFlow, NumberFlowGroup, type NumberFlowProps };
