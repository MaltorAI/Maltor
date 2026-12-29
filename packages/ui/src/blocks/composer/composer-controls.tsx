"use client";

import { Button } from "@maltor/ui/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@maltor/ui/components/ui/dropdown-menu";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@maltor/ui/components/ui/tooltip";
import {
  IconPaperclip,
  IconPhotoOff,
  IconPlus,
  IconX,
} from "@tabler/icons-react";
import { cn } from "cn";
import type { ComponentProps, ReactNode } from "react";
import { useEffect, useLayoutEffect, useRef } from "react";

import { haptic } from "./haptics";
import { HotkeyKbd, isEditableTarget, noop, refocus } from "./hotkey";
import { matchesHotkey } from "./text";
import { useComposer } from "./use-composer-files";

export {
  ComposerContextUsage,
  formatCost,
  formatTokens,
  getTokenBreakdown,
  type ComposerContextUsageLabels,
  type ComposerRateLimit,
  type ComposerTokenPricing,
  type ComposerTokenUsage,
} from "./context-usage";
export { ComposerDictation } from "./dictation";
export {
  ComposerEffort,
  ComposerEffortSlider,
  ComposerModel,
  ComposerModelSelect,
  type ComposerEffortLevel,
  type ComposerModelOption,
} from "./effort";
export { HotkeyKbd } from "./hotkey";

export const ComposerAddMenu = ({
  children,
  label = "Add files and more",
  fileLabel = "Add photos and files",
  fileOnlyLabel = "Add files",
}: {
  readonly children?: ReactNode;
  readonly label?: string;
  readonly fileLabel?: string;
  readonly fileOnlyLabel?: string;
}) => {
  const context = useComposer("ComposerAddMenu");
  const imagesSupported = context.capabilities.image !== false;

  return (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger
          render={
            <DropdownMenuTrigger
              render={
                <Button
                  aria-label={label}
                  disabled={context.disabled}
                  shape="pill"
                  size="icon"
                  type="button"
                  variant="ghost"
                />
              }
            />
          }
        >
          <IconPlus aria-hidden="true" stroke={2} />
        </TooltipTrigger>
        <TooltipContent>{label}</TooltipContent>
      </Tooltip>
      <DropdownMenuContent
        align="start"
        className="rounded-2xl p-1.5"
        finalFocus={context.textareaRef}
        side="top"
        sideOffset={8}
      >
        <DropdownMenuItem
          className="rounded-xl"
          onClick={() => {
            context.openFileDialog();
          }}
        >
          <IconPaperclip aria-hidden="true" stroke={1.8} />
          {imagesSupported ? fileLabel : fileOnlyLabel}
        </DropdownMenuItem>
        {imagesSupported ? null : (
          <DropdownMenuItem
            className="text-muted-foreground rounded-xl text-xs"
            data-slot="composer-images-unsupported"
            disabled
          >
            <IconPhotoOff
              aria-hidden="true"
              className="text-muted-foreground"
              stroke={1.8}
            />
            {context.labels.imagesUnsupported}
          </DropdownMenuItem>
        )}
        {children === undefined ||
        children === null ||
        children === false ? null : (
          <>
            <DropdownMenuSeparator />
            {children}
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

const TOOL_TONES = {
  blue: "text-chart-1 hover:bg-chart-1/10 focus-visible:bg-chart-1/10",
  green: "text-chart-2 hover:bg-chart-2/10 focus-visible:bg-chart-2/10",
  amber: "text-chart-3 hover:bg-chart-3/10 focus-visible:bg-chart-3/10",
  violet: "text-chart-4 hover:bg-chart-4/10 focus-visible:bg-chart-4/10",
  pink: "text-chart-5 hover:bg-chart-5/10 focus-visible:bg-chart-5/10",
} as const;

export type ComposerToolTone = keyof typeof TOOL_TONES;

export const ComposerTool = ({
  icon,
  children,
  tone = "blue",
  onRemove,
  removeAriaLabel,
}: {
  readonly icon: ReactNode;
  readonly children: string;
  readonly tone?: ComposerToolTone;
  readonly onRemove: () => void;
  readonly removeAriaLabel?: string;
}) => {
  const context = useComposer("ComposerTool");
  const { registerTool } = context;

  useLayoutEffect(registerTool, [registerTool]);

  return (
    <button
      aria-label={removeAriaLabel ?? `${children}, on. Turn off`}
      className={cn(
        "group/tool motion-safe:animate-in motion-safe:fade-in-0 motion-safe:zoom-in-95 inline-flex h-8 shrink-0 cursor-default items-center gap-1.5 rounded-full px-2 text-sm font-medium transition-colors duration-150 outline-none select-none disabled:pointer-events-none disabled:opacity-50 motion-reduce:transition-none [&_svg]:size-4 [&_svg]:shrink-0",
        TOOL_TONES[tone]
      )}
      data-slot="composer-tool"
      disabled={context.disabled}
      onClick={() => {
        haptic("tick");
        onRemove();
        refocus(context.textareaRef.current);
      }}
      type="button"
    >
      <span className="grid *:col-start-1 *:row-start-1">
        <span className="flex group-hover/tool:invisible group-focus-visible/tool:invisible">
          {icon}
        </span>
        <IconX
          aria-hidden="true"
          className="invisible group-hover/tool:visible group-focus-visible/tool:visible"
          stroke={2}
        />
      </span>
      <span className="max-sm:sr-only">{children}</span>
    </button>
  );
};

export type ComposerOptionTone = "default" | "warning" | "destructive";

const SELECT_TRIGGER_TONES: Readonly<Record<ComposerOptionTone, string>> = {
  default: "",
  warning:
    "text-warning-foreground hover:bg-warning/15 hover:text-warning-foreground aria-expanded:bg-warning/20 aria-expanded:text-warning-foreground",
  destructive:
    "text-destructive-foreground hover:bg-destructive/15 hover:text-destructive-foreground aria-expanded:bg-destructive/20 aria-expanded:text-destructive-foreground",
};

export interface ComposerOption {
  readonly value: string;
  readonly label: string;
  readonly icon?: ReactNode;
  readonly description?: string;
  readonly tone?: ComposerOptionTone;
}

const SELECT_ITEM_TONES: Readonly<Record<ComposerOptionTone, string>> = {
  default: "",
  warning: "text-warning-foreground",
  destructive: "text-destructive-foreground",
};

const useSelectCycleShortcut = ({
  shortcut,
  options,
  value,
  onValueChange,
  label,
  announce,
  disabled,
}: {
  readonly shortcut?: string | undefined;
  readonly options: readonly ComposerOption[];
  readonly value?: string | undefined;
  readonly onValueChange: (value: string) => void;
  readonly label: string;
  readonly announce: (message: string) => void;
  readonly disabled: boolean;
}): void => {
  useEffect(() => {
    if (shortcut === undefined || options.length < 2) {
      return noop;
    }
    const onKey = (event: KeyboardEvent) => {
      if (
        disabled ||
        isEditableTarget(event.target) ||
        !matchesHotkey(event, shortcut)
      ) {
        return;
      }
      event.preventDefault();
      const index = options.findIndex((option) => option.value === value);
      const next = options[(index + 1) % options.length];
      if (next !== undefined) {
        haptic("tick");
        onValueChange(next.value);
        announce(`${label}: ${next.label}`);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
    };
  }, [shortcut, options, value, onValueChange, label, announce, disabled]);
};

export const ComposerSelect = ({
  options,
  value,
  onValueChange,
  label,
  placeholder,
  icon,
  heading,
  shortcut,
  tone,
  side = "top",
  align = "start",
  className,
  children,
}: {
  readonly options: readonly ComposerOption[];
  readonly value?: string;
  readonly onValueChange: (value: string) => void;
  readonly label: string;
  readonly placeholder?: string;
  readonly icon?: ReactNode;
  readonly heading?: string;
  readonly shortcut?: string;
  readonly tone?: ComposerOptionTone;
  readonly side?: "top" | "bottom";
  readonly align?: "start" | "end";
  readonly className?: string;
  readonly children?: ReactNode;
}) => {
  const context = useComposer("ComposerSelect");
  const { announce, disabled } = context;
  const current = options.find((option) => option.value === value);
  const shown = current?.label ?? placeholder ?? label;
  const resolvedTone: ComposerOptionTone = current?.tone ?? tone ?? "default";
  const triggerIcon = current?.icon ?? icon;

  const choose = (next: string): void => {
    if (next !== value) {
      haptic("tick");
    }
    onValueChange(next);
    refocus(context.textareaRef.current);
  };

  useSelectCycleShortcut({
    shortcut,
    options,
    value,
    onValueChange,
    label,
    announce,
    disabled,
  });

  const radioItems = (
    <DropdownMenuRadioGroup
      onValueChange={(next) => {
        choose(String(next));
      }}
      value={value ?? ""}
    >
      {options.map((option) => (
        <DropdownMenuRadioItem
          className={cn(
            "rounded-xl",
            option.description !== undefined && "items-start",
            SELECT_ITEM_TONES[option.tone ?? "default"]
          )}
          closeOnClick
          key={option.value}
          value={option.value}
        >
          {option.icon}
          {option.description === undefined ? (
            option.label
          ) : (
            <span className="flex min-w-0 flex-col">
              <span>{option.label}</span>
              <span className="text-muted-foreground text-xs">
                {option.description}
              </span>
            </span>
          )}
        </DropdownMenuRadioItem>
      ))}
    </DropdownMenuRadioGroup>
  );

  return (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger
          render={
            <DropdownMenuTrigger
              render={
                <Button
                  aria-label={`${label}: ${shown}`}
                  className={cn(
                    "max-w-44 min-w-0",
                    SELECT_TRIGGER_TONES[resolvedTone],
                    className
                  )}
                  data-tone={
                    resolvedTone === "default" ? undefined : resolvedTone
                  }
                  disabled={disabled}
                  shape="pill"
                  size="sm"
                  type="button"
                  variant="ghost"
                />
              }
            />
          }
        >
          {triggerIcon === undefined ? null : (
            <span className="flex" data-icon="inline-start">
              {triggerIcon}
            </span>
          )}
          <span className="truncate">{shown}</span>
        </TooltipTrigger>
        <TooltipContent>
          {label}{" "}
          {shortcut === undefined ? null : <HotkeyKbd keys={shortcut} />}
        </TooltipContent>
      </Tooltip>
      <DropdownMenuContent
        align={align}
        className="min-w-48 rounded-2xl p-1.5"
        finalFocus={context.textareaRef}
        side={side}
        sideOffset={8}
      >
        {heading === undefined ? (
          radioItems
        ) : (
          <DropdownMenuGroup>
            <DropdownMenuLabel>{heading}</DropdownMenuLabel>
            {radioItems}
          </DropdownMenuGroup>
        )}
        {children === undefined ||
        children === null ||
        children === false ? null : (
          <>
            <DropdownMenuSeparator />
            {children}
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

export const ComposerInset = ({
  className,
  ...props
}: ComponentProps<"div">) => (
  <div
    className={cn(
      "bg-muted flex min-w-0 flex-col rounded-(--composer-radius-outer) p-1.5 forced-colors:border",
      className
    )}
    data-slot="composer-inset"
    {...props}
  />
);

export const ComposerFooter = ({
  className,
  ...props
}: ComponentProps<"div">) => (
  <div
    className={cn(
      "text-muted-foreground flex min-h-9 min-w-0 flex-wrap items-center gap-1.5 px-2 pt-1.5 pb-0.5",
      className
    )}
    data-slot="composer-footer"
    {...props}
  />
);

export const ComposerMeter = ({
  showAt = 0.8,
}: {
  readonly showAt?: number;
}) => {
  const context = useComposer("ComposerMeter");
  const limit = context.maxLength;
  const used = context.text.length;
  const ratio = limit === undefined || limit === 0 ? 0 : used / limit;
  let level = 0;
  if (ratio > 1) {
    level = 2;
  } else if (ratio >= showAt) {
    level = 1;
  }
  const previous = useRef(level);
  const { announce } = context;

  useEffect(() => {
    if (limit === undefined || limit === 0) {
      return;
    }
    if (level > previous.current) {
      announce(
        level === 2
          ? `Over the ${limit.toLocaleString()} character limit`
          : `${(limit - used).toLocaleString()} characters left`
      );
    }
    previous.current = level;
  }, [announce, level, limit, used]);

  if (limit === undefined || limit === 0 || level === 0) {
    return null;
  }
  const left = limit - used;

  return (
    <span
      className={cn(
        "motion-safe:animate-in motion-safe:fade-in-0 px-1 text-xs tabular-nums duration-150",
        ratio > 1 ? "text-destructive" : "text-muted-foreground"
      )}
      data-slot="composer-meter"
    >
      <span aria-hidden="true">{left.toLocaleString()}</span>
      <span className="sr-only">
        {left >= 0
          ? `${left.toLocaleString()} characters left`
          : `${(-left).toLocaleString()} characters over the limit`}
      </span>
    </span>
  );
};

export const ComposerMeta = ({
  className,
  ...props
}: ComponentProps<"div">) => (
  <div
    className={cn(
      "flex min-h-8 items-center justify-end gap-1 px-1",
      className
    )}
    data-slot="composer-meta"
    {...props}
  />
);
