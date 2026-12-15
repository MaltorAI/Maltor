import type { InputHTMLAttributes } from "react";

import { cn } from "@/lib/utils";

export type InputProps = InputHTMLAttributes<HTMLInputElement>;

export const Input = ({ className, type = "text", ...props }: InputProps) => (
  <input
    className={cn(
      "border-input bg-card text-foreground placeholder:text-muted-foreground focus-visible:outline-ring flex h-9 w-full rounded-md border px-3 py-1.5 text-base transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-solid disabled:cursor-not-allowed disabled:opacity-50 md:text-sm",
      className
    )}
    type={type}
    {...props}
  />
);
