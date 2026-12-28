import {
  ToggleGroup,
  ToggleGroupItem,
} from "@maltor/ui/components/ui/toggle-group";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@maltor/ui/components/ui/tooltip";
import { MOTION_SPRING_TAB } from "@maltor/ui/motion/presets";
import { cn } from "cn";
import { LayoutGroup, m } from "motion/react";
import type { ReactNode } from "react";

export interface SegmentedOption<T extends string = string> {
  readonly value: T;
  readonly label: string;
  readonly icon?: ReactNode;
  readonly testId?: string;
  readonly disabled?: boolean;
}

export interface SegmentedControlProps<T extends string = string> {
  readonly value: T;
  readonly onValueChange: (value: T) => void;
  readonly options: readonly SegmentedOption<T>[];
  readonly ariaLabel: string;
  /** Unique Motion `layoutId` per group to avoid cross-group indicator jumps. */
  readonly layoutId: string;
  readonly size?: "sm" | "default";
  readonly iconOnly?: boolean;
  readonly className?: string;
  readonly testId?: string;
}

/**
 * Pill-track single-select segmented control composed from Base UI `ToggleGroup`
 * with a zero-bounce spring sliding thumb. Use `Tabs` when switching content panels.
 */
export const SegmentedControl = <T extends string = string>({
  value,
  onValueChange,
  options,
  ariaLabel,
  layoutId,
  size = "sm",
  iconOnly = false,
  className,
  testId,
}: SegmentedControlProps<T>) => (
  <div
    className={cn(
      "bg-muted/85 inline-flex w-fit items-center rounded-lg p-0.5 select-none",
      size === "sm" ? "h-7" : "h-8",
      className
    )}
    data-slot="segmented-control"
    data-window-drag="false"
  >
    <LayoutGroup id={layoutId}>
      <ToggleGroup
        aria-label={ariaLabel}
        className="h-full"
        data-testid={testId}
        onValueChange={(values) => {
          const [picked] = values;
          if (picked !== undefined) {
            const matched = options.find((item) => item.value === picked);
            if (matched !== undefined) {
              onValueChange(matched.value);
            }
          }
        }}
        size={size}
        spacing={0.5}
        value={[value]}
        variant="default"
      >
        {options.map((option) => {
          const isActive = option.value === value;
          const itemElement = (
            <ToggleGroupItem
              aria-label={iconOnly ? option.label : undefined}
              className={cn(
                "relative rounded-md bg-transparent text-xs hover:bg-transparent aria-pressed:bg-transparent data-[state=on]:bg-transparent",
                size === "sm" ? "h-6 min-w-6" : "h-7 min-w-7",
                iconOnly && (size === "sm" ? "w-6" : "w-7")
              )}
              data-active={isActive || undefined}
              data-testid={option.testId}
              disabled={option.disabled}
              key={option.value}
              value={option.value}
            >
              {isActive ? (
                <m.span
                  aria-hidden="true"
                  className="bg-background ring-border/45 pointer-events-none absolute inset-0 rounded-md shadow-2xs ring-1"
                  layoutDependency={value}
                  layoutId={layoutId}
                  transition={MOTION_SPRING_TAB}
                />
              ) : null}
              <span
                className={cn(
                  "relative z-10 inline-flex items-center justify-center gap-1.5",
                  isActive
                    ? "text-foreground"
                    : "text-muted-foreground group-hover/toggle:text-foreground transition-colors"
                )}
              >
                {option.icon}
                {iconOnly ? null : <span>{option.label}</span>}
              </span>
            </ToggleGroupItem>
          );

          if (iconOnly) {
            return (
              <Tooltip key={option.value}>
                <TooltipTrigger render={itemElement} />
                <TooltipContent>{option.label}</TooltipContent>
              </Tooltip>
            );
          }

          return itemElement;
        })}
      </ToggleGroup>
    </LayoutGroup>
  </div>
);
