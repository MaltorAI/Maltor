import type { LabelHTMLAttributes } from "react";

import { cn } from "@/lib/utils";

export type LabelProps = LabelHTMLAttributes<HTMLLabelElement>;

export const Label = ({ className, ...props }: LabelProps) => (
  // oxlint-disable-next-line jsx-a11y/label-has-associated-control -- Reusable primitive; htmlFor is supplied by consumers.
  <label
    className={cn(
      "text-foreground text-xs leading-none font-medium peer-disabled:cursor-not-allowed peer-disabled:opacity-70",
      className
    )}
    {...props}
  />
);
