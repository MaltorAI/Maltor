import type { IconSvgElement } from "@hugeicons/react";
import { HugeiconsIcon } from "@hugeicons/react";
import type { ComponentProps } from "react";

import { cn } from "../lib/utils";
import { Button } from "./ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "./ui/tooltip";

export type IconButtonSize = "icon-xs" | "icon-sm" | "icon";

export type IconButtonTooltipSide = "top" | "right" | "bottom" | "left";

export interface IconButtonProps extends Omit<
  ComponentProps<typeof Button>,
  "aria-label" | "children" | "size" | "variant"
> {
  /** Hugeicons vector glyph definition rendered inside the button. */
  readonly icon: IconSvgElement;
  /** Required accessible name, always mirrored in the attached tooltip. */
  readonly label: string;
  /** Optional formatted keyboard shortcut displayed beside `label` inside the tooltip. */
  readonly shortcut?: string | undefined;
  /**
   * Optional toggle state communicated via ink prominence (`text-foreground` when active,
   * `text-muted-foreground hover:text-foreground` when inactive) — never a stuck filled box.
   */
  readonly active?: boolean | undefined;
  /** Square button size (default `"icon-sm"` = `28px`, centered inside `38px` titlebars). */
  readonly size?: IconButtonSize | undefined;
  /** Applies `shell-titlebar-no-drag` and defaults tooltip placement to `"bottom"`. */
  readonly titlebar?: boolean | undefined;
  /** Tooltip side (defaults to `"bottom"` when `titlebar` is true, else `"top"`). */
  readonly tooltipSide?: IconButtonTooltipSide | undefined;
  /** Stroke width forwarded to `HugeiconsIcon` (default `1.75`). */
  readonly strokeWidth?: number | undefined;
  readonly "data-slot"?: string | undefined;
  readonly "data-testid"?: string | undefined;
}

/**
 * Pit-of-success icon-only button pairing `Button` (`variant="ghost"`) with a required accessible
 * `label` and `Tooltip` (with optional formatted `shortcut` badge).
 */
export const IconButton = ({
  icon,
  label,
  shortcut,
  active,
  size = "icon-sm",
  titlebar = false,
  tooltipSide,
  strokeWidth = 1.75,
  className,
  nativeButton,
  type,
  "aria-pressed": ariaPressed,
  "data-slot": dataSlot = "icon-button",
  ...buttonProps
}: IconButtonProps) => {
  const resolvedTooltipSide: IconButtonTooltipSide =
    tooltipSide ?? (titlebar ? "bottom" : "top");
  const resolvedType = nativeButton === false ? type : (type ?? "button");

  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            {...buttonProps}
            aria-label={label}
            aria-pressed={active ?? ariaPressed}
            className={cn(
              "aria-expanded:hover:bg-accent aria-expanded:bg-transparent",
              active === true
                ? "text-foreground"
                : "text-muted-foreground hover:text-foreground",
              titlebar ? "shell-titlebar-no-drag" : undefined,
              className
            )}
            data-active={active === undefined ? undefined : String(active)}
            data-slot={dataSlot}
            nativeButton={nativeButton}
            size={size}
            type={resolvedType}
            variant="ghost"
          />
        }
      >
        <HugeiconsIcon
          aria-hidden="true"
          icon={icon}
          strokeWidth={strokeWidth}
        />
      </TooltipTrigger>
      <TooltipContent side={resolvedTooltipSide}>
        <span>{label}</span>
        {shortcut !== undefined && shortcut.length > 0 ? (
          <kbd
            className="bg-background/15 text-background/90 inline-flex h-4 min-w-4 items-center justify-center rounded-sm px-1 font-mono text-[10px] leading-none font-medium"
            data-slot="kbd"
          >
            {shortcut}
          </kbd>
        ) : null}
      </TooltipContent>
    </Tooltip>
  );
};
