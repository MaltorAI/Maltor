"use client";

import {
  Add01Icon,
  ArrowUp02Icon,
  Attachment01Icon,
  Cancel01Icon,
  HelpCircleIcon,
  ImageOffIcon,
  Mic01Icon,
  StopIcon,
  Tick02Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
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
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@maltor/ui/components/ui/dropdown-menu";
import { Kbd, KbdGroup } from "@maltor/ui/components/ui/kbd";
import { NumberFlow } from "@maltor/ui/components/ui/number-flow";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@maltor/ui/components/ui/popover";
import { Switch } from "@maltor/ui/components/ui/switch";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@maltor/ui/components/ui/tooltip";
import {
  prefersReducedMotion,
  SIZE_MORPH_EASE_OUT,
  useSizeMorph,
} from "@maltor/ui/hooks/use-size-morph";
import { cn } from "cn";
import type { ComponentProps, ReactNode, Ref, RefObject } from "react";
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import { EffortFill } from "./effort-fill";
import { haptic } from "./haptics";
import {
  keyLabel,
  matchesHotkey,
  parseHotkeyChord,
  useIsMacPlatform,
} from "./text";
import { useComposer } from "./use-composer-files";

const noop = (): void => {
  // No cleanup needed for inactive effect branches.
};

const isEditableTarget = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement &&
  (target.isContentEditable ||
    ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));

const DEFAULT_EFFORT_CAPTIONS: readonly [string, string] = [
  "Faster",
  "Smarter",
];
const EMPTY_RATE_LIMITS: readonly ComposerRateLimit[] = [];

const refocus = (field: HTMLElement | null): void => {
  requestAnimationFrame(() => {
    field?.focus();
  });
};

const splitGraphemes = (value: string): string[] => {
  if (typeof Intl !== "undefined" && typeof Intl.Segmenter === "function") {
    const segmenter = new Intl.Segmenter(undefined, {
      granularity: "grapheme",
    });
    return Array.from(segmenter.segment(value), (part) => part.segment);
  }
  return value.split("");
};

const shareAt = (track: HTMLElement, clientX: number): number => {
  const box = track.getBoundingClientRect();
  let share = (clientX - box.left - 16) / Math.max(1, box.width - 32);
  if (getComputedStyle(track).direction === "rtl") {
    share = 1 - share;
  }
  return Math.min(1, Math.max(0, share));
};

/** Renders a single-platform OS-appropriate keyboard shortcut chord using `<KbdGroup>` + `<Kbd>`. */
export const HotkeyKbd = ({
  keys,
  className,
}: {
  readonly keys: string;
  readonly className?: string;
}) => {
  const isMac = useIsMacPlatform();
  const parts = parseHotkeyChord(keys);
  if (parts.length === 0) {
    return null;
  }
  return (
    <KbdGroup className={className}>
      {parts.map((part) => (
        <Kbd key={part}>{keyLabel(part, isMac)}</Kbd>
      ))}
    </KbdGroup>
  );
};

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
          <HugeiconsIcon aria-hidden="true" icon={Add01Icon} strokeWidth={2} />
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
          <HugeiconsIcon
            aria-hidden="true"
            icon={Attachment01Icon}
            strokeWidth={1.8}
          />
          {imagesSupported ? fileLabel : fileOnlyLabel}
        </DropdownMenuItem>
        {imagesSupported ? null : (
          <DropdownMenuItem
            className="text-muted-foreground rounded-xl text-xs"
            data-slot="composer-images-unsupported"
            disabled
          >
            <HugeiconsIcon
              aria-hidden="true"
              className="text-muted-foreground"
              icon={ImageOffIcon}
              strokeWidth={1.8}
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
        <HugeiconsIcon
          aria-hidden="true"
          className="invisible group-hover/tool:visible group-focus-visible/tool:visible"
          icon={Cancel01Icon}
          strokeWidth={2}
        />
      </span>
      <span className="max-sm:sr-only">{children}</span>
    </button>
  );
};

export interface ComposerModelOption {
  readonly value: string;
  readonly label: string;
}

export const ComposerModelSelect = ({
  models,
  value,
  onValueChange,
  label = "Model",
  noneLabel = "none",
}: {
  readonly models: readonly ComposerModelOption[];
  readonly value: string;
  readonly onValueChange: (value: string) => void;
  readonly label?: string;
  readonly noneLabel?: string;
}) => {
  const context = useComposer("ComposerModelSelect");
  const [open, setOpen] = useState(false);
  const current = models.find((model) => model.value === value) ?? models[0];

  const choose = (next: string): void => {
    if (next !== value) {
      haptic("tick");
    }
    onValueChange(next);
    refocus(context.textareaRef.current);
  };

  return (
    <DropdownMenu onOpenChange={setOpen} open={open}>
      <DropdownMenuTrigger
        render={
          <Button
            aria-label={`${label}: ${current?.label ?? noneLabel}`}
            disabled={context.disabled}
            shape="pill"
            size="sm"
            type="button"
            variant="ghost"
          />
        }
      >
        {current?.label}
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="rounded-2xl p-1.5"
        finalFocus={context.textareaRef}
        onKeyDown={(event) => {
          const position = Number(event.key);
          if (
            !Number.isInteger(position) ||
            position < 1 ||
            position > models.length ||
            event.metaKey ||
            event.ctrlKey ||
            event.altKey
          ) {
            return;
          }
          event.preventDefault();
          const chosen = models[position - 1];
          if (chosen !== undefined) {
            choose(chosen.value);
            setOpen(false);
          }
        }}
        side="top"
        sideOffset={8}
      >
        <DropdownMenuRadioGroup
          onValueChange={(next) => {
            choose(String(next));
          }}
          value={value}
        >
          {models.map((model, index) => (
            <DropdownMenuRadioItem
              className="rounded-xl"
              closeOnClick
              key={model.value}
              value={model.value}
            >
              {model.label}
              {index < 9 ? (
                <DropdownMenuShortcut>
                  <Kbd>{String(index + 1)}</Kbd>
                </DropdownMenuShortcut>
              ) : null}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

export interface ComposerEffortLevel {
  readonly value: string;
  readonly label: string;
}

const EffortTrack = ({
  levels,
  index,
  recommended,
  onIndexChange,
  sliderRef,
  label = "Effort",
  recommendedLabel = "Recommended",
}: {
  readonly levels: readonly ComposerEffortLevel[];
  readonly index: number;
  readonly recommended?: number | undefined;
  readonly onIndexChange: (index: number) => void;
  readonly sliderRef?: Ref<HTMLDivElement> | undefined;
  readonly label?: string;
  readonly recommendedLabel?: string;
}) => {
  const rootRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);
  const [popped, setPopped] = useState<number | null>(null);
  const last = Math.max(0, levels.length - 1);
  const level = last > 0 ? index / last : 0;
  const max = last > 0 && index === last;

  const place = useCallback((share: number) => {
    const root = rootRef.current;
    if (root === null) {
      return;
    }
    root.style.setProperty(
      "--effort-thumb",
      `calc((100% - 2rem) * ${share} + 0.125rem)`
    );
    root.style.setProperty(
      "--effort-fill",
      `calc((100% - 2rem) * ${share} + 2rem)`
    );
  }, []);

  useLayoutEffect(() => {
    if (!dragging) {
      place(last > 0 ? index / last : 0);
    }
  }, [index, last, dragging, place]);

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (root === null || recommended === undefined) {
      return;
    }
    root.style.setProperty(
      "--effort-recommended",
      `calc((100% - 2rem) * ${last > 0 ? recommended / last : 0} + 1rem)`
    );
  }, [recommended, last]);

  useEffect(() => {
    if (popped === null) {
      return noop;
    }
    const timer = setTimeout(() => {
      setPopped(null);
    }, 240);
    return () => {
      clearTimeout(timer);
    };
  }, [popped]);

  const commit = (next: number): void => {
    if (next === index) {
      return;
    }
    onIndexChange(next);
    setPopped(next);
    const strength = last > 0 ? next / last : 0;
    haptic(next === last && last > 0 ? "success" : "tick", strength);
  };

  const follow = (track: HTMLElement, clientX: number): void => {
    const share = shareAt(track, clientX);
    place(share);
    commit(Math.round(share * last));
  };

  return (
    <div className="flex flex-col gap-1.5" ref={rootRef}>
      <div
        aria-label={label}
        aria-valuemax={last}
        aria-valuemin={0}
        aria-valuenow={index}
        aria-valuetext={levels[index]?.label}
        className="group/effort bg-foreground/8 relative h-7 w-full cursor-grab touch-none overflow-hidden rounded-full outline-none select-none data-dragging:cursor-grabbing pointer-coarse:h-11"
        data-dragging={dragging ? "" : undefined}
        onKeyDown={(event) => {
          const rtl = getComputedStyle(event.currentTarget).direction === "rtl";
          const forward = rtl ? "ArrowLeft" : "ArrowRight";
          const backward = rtl ? "ArrowRight" : "ArrowLeft";
          let next = index;
          if (event.key === forward || event.key === "ArrowUp") {
            next = index + 1;
          } else if (event.key === backward || event.key === "ArrowDown") {
            next = index - 1;
          } else if (event.key === "Home") {
            next = 0;
          } else if (event.key === "End") {
            next = last;
          } else {
            return;
          }
          event.preventDefault();
          commit(Math.min(last, Math.max(0, next)));
        }}
        onLostPointerCapture={() => {
          setDragging(false);
        }}
        onPointerCancel={() => {
          setDragging(false);
        }}
        onPointerDown={(event) => {
          if (event.button !== 0) {
            return;
          }
          event.currentTarget.setPointerCapture(event.pointerId);
          setDragging(true);
          follow(event.currentTarget, event.clientX);
        }}
        onPointerMove={(event) => {
          if (dragging) {
            follow(event.currentTarget, event.clientX);
          }
        }}
        onPointerUp={() => {
          setDragging(false);
        }}
        ref={sliderRef}
        // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- Custom WebGL effort slider track with pointer capture and discrete dot markers.
        role="slider"
        tabIndex={0}
      >
        <div className="ease-spring absolute inset-y-0 start-0 w-(--effort-fill) overflow-hidden rounded-full transition-all duration-500 group-data-dragging/effort:duration-0 motion-reduce:transition-none">
          <EffortFill level={level} />
        </div>
        <div
          aria-hidden="true"
          className={cn(
            "pointer-events-none absolute inset-0 flex items-center justify-between px-4 transition-opacity duration-300",
            max && "opacity-0"
          )}
        >
          {levels.map((item, position) => (
            <span className="flex w-0 justify-center" key={item.value}>
              <span
                className={cn(
                  "ease-spring size-1 shrink-0 rounded-full transition-all duration-200",
                  position <= index
                    ? "bg-background/70"
                    : "bg-muted-foreground/45",
                  popped === position && "scale-200"
                )}
              />
            </span>
          ))}
        </div>
        <div className="bg-primary-foreground ring-foreground/15 ease-spring group-hover/effort:ring-foreground/25 pointer-events-none absolute inset-y-0.5 start-(--effort-thumb) w-7 rounded-full shadow-sm ring-1 transition-all duration-500 group-data-dragging/effort:scale-95 group-data-dragging/effort:shadow-md group-data-dragging/effort:duration-0 motion-reduce:transition-none" />
      </div>
      {recommended === undefined ? null : (
        <div className="text-muted-foreground/80 relative h-4 text-xs">
          <span className="absolute start-(--effort-recommended) -translate-x-1/2 whitespace-nowrap rtl:translate-x-1/2">
            {recommendedLabel}
          </span>
        </div>
      )}
    </div>
  );
};

interface FlowState {
  readonly current: string;
  readonly previous: string | null;
  readonly direction: 1 | -1;
  readonly key: number;
}

const FlowText = ({
  value,
  direction,
  className,
}: {
  readonly value: string;
  readonly direction: 1 | -1;
  readonly className?: string;
}) => {
  const [state, setState] = useState<FlowState>({
    current: value,
    previous: null,
    direction,
    key: 0,
  });
  const incomingRef = useRef<HTMLSpanElement>(null);
  const outgoingRef = useRef<HTMLSpanElement>(null);
  const morphRef = useSizeMorph<HTMLSpanElement>({
    axis: "width",
    duration: 260,
  });

  if (value !== state.current) {
    setState({
      current: value,
      previous: state.current,
      direction,
      key: state.key + 1,
    });
  }

  useLayoutEffect(() => {
    if (state.previous === null) {
      return noop;
    }
    const incoming = [...(incomingRef.current?.children ?? [])].filter(
      (node): node is HTMLElement => node instanceof HTMLElement
    );
    const outgoing = [...(outgoingRef.current?.children ?? [])].filter(
      (node): node is HTMLElement => node instanceof HTMLElement
    );
    if (prefersReducedMotion() || typeof incoming[0]?.animate !== "function") {
      setState((last) => ({ ...last, previous: null }));
      return noop;
    }
    const shift = `${state.direction * 100}%`;
    const back = `${state.direction * -100}%`;
    const transitionId = `flow-${state.key}`;
    // Skip blur filter animations on Linux WebKitGTK to avoid software readback stalls (WQ-02).
    const disableBlurFilter =
      typeof document !== "undefined" &&
      document.documentElement.dataset.platform === "linux";
    const animations = [
      ...outgoing.map((char, index) =>
        char.animate(
          disableBlurFilter
            ? [
                { translate: "0 0", opacity: 1 },
                { translate: `0 ${back}`, opacity: 0 },
              ]
            : [
                { translate: "0 0", opacity: 1, filter: "blur(0)" },
                { translate: `0 ${back}`, opacity: 0, filter: "blur(2px)" },
              ],
          {
            id: `${transitionId}-out-${index}`,
            duration: 220,
            delay: index * 18,
            easing: SIZE_MORPH_EASE_OUT,
            fill: "both",
          }
        )
      ),
      ...incoming.map((char, index) =>
        char.animate(
          disableBlurFilter
            ? [
                { translate: `0 ${shift}`, opacity: 0 },
                { translate: "0 0", opacity: 1 },
              ]
            : [
                { translate: `0 ${shift}`, opacity: 0, filter: "blur(2px)" },
                { translate: "0 0", opacity: 1, filter: "blur(0)" },
              ],
          {
            id: `${transitionId}-in-${index}`,
            duration: 360,
            delay: index * 22,
            easing: SIZE_MORPH_EASE_OUT,
            fill: "backwards",
          }
        )
      ),
    ];
    let active = true;
    const waitForAnimations = async () => {
      try {
        await Promise.all(
          animations.map(async (animation) => await animation.finished)
        );
        if (active) {
          setState((last) => ({ ...last, previous: null }));
        }
      } catch {
        // Cancelled mid-transition when a newer level change supersedes this animation.
      }
    };
    void waitForAnimations();
    return () => {
      active = false;
    };
  }, [state.direction, state.key, state.previous]);

  const currentChars = splitGraphemes(state.current);
  const previousChars =
    state.previous === null ? null : splitGraphemes(state.previous);

  return (
    <span
      className={cn(
        "relative inline-flex overflow-hidden whitespace-pre",
        className
      )}
      ref={morphRef}
    >
      <span className="sr-only">{state.current}</span>
      <span
        aria-hidden="true"
        className="inline-flex"
        key={`in-${state.key}`}
        ref={incomingRef}
      >
        {currentChars.map((char, index) => (
          // oxlint-disable-next-line react/no-array-index-key -- Static per-character glyph slots keyed by transition generation.
          <span className="inline-block" key={`${state.key}-in-${index}`}>
            {char}
          </span>
        ))}
      </span>
      {previousChars === null ? null : (
        <span
          aria-hidden="true"
          className="absolute inset-y-0 start-0 inline-flex"
          key={`out-${state.key}`}
          ref={outgoingRef}
        >
          {previousChars.map((char, index) => (
            // oxlint-disable-next-line react/no-array-index-key -- Static per-character glyph slots keyed by transition generation.
            <span className="inline-block" key={`${state.key}-out-${index}`}>
              {char}
            </span>
          ))}
        </span>
      )}
    </span>
  );
};

interface EffortProps {
  readonly levels: readonly ComposerEffortLevel[];
  readonly value: string;
  readonly onValueChange: (value: string) => void;
  readonly recommended?: string;
  readonly thinking?: boolean;
  readonly onThinkingChange?: (thinking: boolean) => void;
  readonly thinkingLabel?: string;
  readonly description?: string;
  readonly label?: string;
  readonly aboutLabel?: string;
  readonly captions?: readonly [string, string];
  readonly recommendedLabel?: string;
}

const useEffortLevel = (
  levels: readonly ComposerEffortLevel[],
  value: string
) => {
  const index = Math.max(
    0,
    levels.findIndex((level) => level.value === value)
  );
  const [track, setTrack] = useState<{
    readonly index: number;
    readonly direction: 1 | -1;
  }>({ index, direction: 1 });
  if (index !== track.index) {
    setTrack({ index, direction: index >= track.index ? 1 : -1 });
  }
  return { index, current: levels[index], direction: track.direction };
};

const EffortWidth = ({
  levels,
}: {
  readonly levels: readonly ComposerEffortLevel[];
}) => (
  <>
    {levels.map((level) => (
      <span aria-hidden="true" className="invisible" key={level.value}>
        {level.label}
      </span>
    ))}
  </>
);

const EffortPanel = ({
  levels,
  value,
  onValueChange,
  recommended,
  thinking,
  onThinkingChange,
  thinkingLabel = "Extended thinking",
  description = "How long the model thinks before it answers. Higher is smarter but slower.",
  label = "Effort",
  aboutLabel = "About effort",
  captions = DEFAULT_EFFORT_CAPTIONS,
  recommendedLabel = "Recommended",
  sliderRef,
}: EffortProps & { readonly sliderRef?: Ref<HTMLDivElement> | undefined }) => {
  const switchId = useId();
  const { index, current, direction } = useEffortLevel(levels, value);
  const recommendedIndex =
    recommended === undefined
      ? -1
      : levels.findIndex((level) => level.value === recommended);

  return (
    <div className="flex flex-col gap-2.5 p-0.5">
      <div className="flex items-center gap-1.5 text-sm">
        <span className="text-muted-foreground">{label}</span>
        <FlowText
          className={cn(
            "font-medium transition-colors duration-300",
            index === levels.length - 1 && levels.length > 1 && "text-chart-4"
          )}
          direction={direction}
          value={current?.label ?? ""}
        />
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                aria-label={aboutLabel}
                className="ms-auto"
                shape="pill"
                size="icon-xs"
                type="button"
                variant="ghost"
              />
            }
          >
            <HugeiconsIcon
              aria-hidden="true"
              icon={HelpCircleIcon}
              strokeWidth={1.8}
            />
          </TooltipTrigger>
          <TooltipContent>{description}</TooltipContent>
        </Tooltip>
      </div>
      <div className="text-muted-foreground -mb-1 flex justify-between text-xs">
        <span>{captions[0]}</span>
        <span>{captions[1]}</span>
      </div>
      <EffortTrack
        index={index}
        label={label}
        levels={levels}
        onIndexChange={(next) => {
          const level = levels[next];
          if (level !== undefined) {
            onValueChange(level.value);
          }
        }}
        recommended={recommendedIndex >= 0 ? recommendedIndex : undefined}
        recommendedLabel={recommendedLabel}
        sliderRef={sliderRef}
      />
      {onThinkingChange === undefined ? null : (
        <div className="flex items-center justify-between gap-3 border-t pt-2.5">
          <label className="text-sm" htmlFor={switchId}>
            {thinkingLabel}
          </label>
          <Switch
            checked={Boolean(thinking)}
            id={switchId}
            onCheckedChange={(next) => {
              haptic("tick");
              onThinkingChange(next);
            }}
            size="sm"
          />
        </div>
      )}
    </div>
  );
};

export const ComposerEffortSlider = ({
  levels,
  value,
  onValueChange,
  recommended,
  label = "Effort",
  captions = DEFAULT_EFFORT_CAPTIONS,
  recommendedLabel = "Recommended",
}: {
  readonly levels: readonly ComposerEffortLevel[];
  readonly value: string;
  readonly onValueChange: (value: string) => void;
  readonly recommended?: string;
  readonly label?: string;
  readonly captions?: readonly [string, string];
  readonly recommendedLabel?: string;
}) => {
  const { index, current, direction } = useEffortLevel(levels, value);
  const recommendedIndex =
    recommended === undefined
      ? -1
      : levels.findIndex((level) => level.value === recommended);

  return (
    <div className="flex w-full flex-col gap-1.5">
      <div className="text-muted-foreground flex items-baseline justify-between gap-3 text-xs">
        <span>{captions[0]}</span>
        <FlowText
          className={cn(
            "text-foreground text-sm font-medium transition-colors duration-300",
            index === levels.length - 1 && levels.length > 1 && "text-chart-4"
          )}
          direction={direction}
          value={current?.label ?? ""}
        />
        <span>{captions[1]}</span>
      </div>
      <EffortTrack
        index={index}
        label={label}
        levels={levels}
        onIndexChange={(next) => {
          const level = levels[next];
          if (level !== undefined) {
            onValueChange(level.value);
          }
        }}
        recommended={recommendedIndex >= 0 ? recommendedIndex : undefined}
        recommendedLabel={recommendedLabel}
      />
    </div>
  );
};

export const ComposerEffort = (props: EffortProps) => {
  const context = useComposer("ComposerEffort");
  const sliderRef = useRef<HTMLDivElement>(null);
  const { current, direction } = useEffortLevel(props.levels, props.value);
  const effortLabel = props.label ?? "Effort";

  return (
    <Popover
      onOpenChange={(open) => {
        if (!open) {
          refocus(context.textareaRef.current);
        }
      }}
    >
      <PopoverTrigger
        render={
          <Button
            aria-label={`${effortLabel}: ${current?.label ?? ""}`}
            disabled={context.disabled}
            shape="pill"
            size="sm"
            type="button"
            variant="ghost"
          />
        }
      >
        <span className="grid justify-items-center *:col-start-1 *:row-start-1">
          <EffortWidth levels={props.levels} />
          <FlowText direction={direction} value={current?.label ?? ""} />
        </span>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="rounded-2xl p-2"
        finalFocus={context.textareaRef}
        initialFocus={sliderRef}
        side="top"
        sideOffset={8}
      >
        <EffortPanel {...props} sliderRef={sliderRef} />
      </PopoverContent>
    </Popover>
  );
};

const renderModelBadge = (selected: boolean, index: number): ReactNode => {
  if (selected) {
    return (
      <HugeiconsIcon
        aria-hidden="true"
        className="size-4 shrink-0"
        icon={Tick02Icon}
        strokeWidth={2}
      />
    );
  }
  if (index < 9) {
    return <Kbd>{String(index + 1)}</Kbd>;
  }
  return null;
};

export const ComposerModel = ({
  models,
  model,
  onModelChange,
  effort,
  onEffortChange,
  modelLabel = "Model",
  ...props
}: Omit<EffortProps, "value" | "onValueChange"> & {
  readonly models: readonly ComposerModelOption[];
  readonly model: string;
  readonly onModelChange: (value: string) => void;
  readonly effort: string;
  readonly onEffortChange: (value: string) => void;
  readonly modelLabel?: string;
}) => {
  const context = useComposer("ComposerModel");
  const listRef = useRef<HTMLDivElement>(null);
  const selectedRef = useRef<HTMLButtonElement>(null);
  const current = models.find((item) => item.value === model) ?? models[0];
  const { current: level, direction } = useEffortLevel(props.levels, effort);

  const choose = (next: string): void => {
    if (next !== model) {
      haptic("tick");
    }
    onModelChange(next);
  };

  // Preserve WCAG 2.5.3 label-in-name parity by leading aria-label with the visible trigger text.
  const visibleTriggerText = [current?.label, level?.label]
    .filter((part): part is string => Boolean(part))
    .join(" ");
  const triggerAriaLabel = visibleTriggerText
    ? `${visibleTriggerText} — ${modelLabel}, ${props.label ?? "effort"}`
    : `${modelLabel}: none, ${props.label ?? "effort"}: none`;

  return (
    <Popover
      onOpenChange={(open) => {
        if (!open) {
          refocus(context.textareaRef.current);
        }
      }}
    >
      <PopoverTrigger
        render={
          <Button
            aria-label={triggerAriaLabel}
            className="max-w-40 min-w-0 shrink sm:max-w-52"
            disabled={context.disabled}
            shape="pill"
            size="sm"
            type="button"
            variant="ghost"
          />
        }
      >
        <span className="min-w-0 truncate">{current?.label}</span>{" "}
        <FlowText
          className="text-muted-foreground shrink-0"
          direction={direction}
          value={level?.label ?? ""}
        />
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="rounded-2xl p-2"
        finalFocus={context.textareaRef}
        initialFocus={selectedRef}
        onKeyDown={(event) => {
          const position = Number(event.key);
          if (
            !Number.isInteger(position) ||
            position < 1 ||
            position > Math.min(9, models.length) ||
            event.metaKey ||
            event.ctrlKey ||
            event.altKey
          ) {
            return;
          }
          event.preventDefault();
          const chosen = models[position - 1];
          if (chosen !== undefined) {
            choose(chosen.value);
          }
        }}
        side="top"
        sideOffset={8}
      >
        <div
          aria-label={modelLabel}
          className="flex flex-col gap-0.5"
          onKeyDown={(event) => {
            let step = 0;
            if (event.key === "ArrowDown") {
              step = 1;
            } else if (event.key === "ArrowUp") {
              step = -1;
            }
            if (step === 0 || models.length === 0) {
              return;
            }
            event.preventDefault();
            const index = models.findIndex(
              (item) => item.value === current?.value
            );
            const next = models[(index + step + models.length) % models.length];
            if (next !== undefined) {
              choose(next.value);
              requestAnimationFrame(() => {
                listRef.current
                  ?.querySelector<HTMLElement>("[aria-checked=true]")
                  ?.focus();
              });
            }
          }}
          ref={listRef}
          role="radiogroup"
          tabIndex={-1}
        >
          {models.map((item, index) => {
            const selected = item.value === current?.value;
            return (
              <button
                aria-checked={selected}
                className={cn(
                  "hover:bg-foreground/[0.06] focus-visible:bg-foreground/[0.06] flex min-h-8 cursor-default items-center gap-2 rounded-xl px-2.5 py-1.5 text-start text-sm outline-none select-none pointer-coarse:min-h-11",
                  selected && "bg-foreground/[0.08] font-medium"
                )}
                key={item.value}
                onClick={() => {
                  choose(item.value);
                }}
                ref={selected ? selectedRef : undefined}
                // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- Popover roving-tabindex model radio buttons with shortcut keycaps.
                role="radio"
                tabIndex={selected ? 0 : -1}
                type="button"
              >
                <span className="min-w-0 flex-1 truncate">{item.label}</span>
                {renderModelBadge(selected, index)}
              </button>
            );
          })}
        </div>
        <div className="border-t pt-2.5">
          <EffortPanel
            {...props}
            onValueChange={onEffortChange}
            value={effort}
          />
        </div>
      </PopoverContent>
    </Popover>
  );
};

/** Formats token counts using compact `k` and `M` suffixes. */
export const formatTokens = (tokens: number): string => {
  if (tokens < 1000) {
    return String(tokens);
  }
  if (tokens < 1_000_000) {
    const value = tokens / 1000;
    const formatted =
      value < 100
        ? value.toFixed(1).replace(/\.0$/u, "")
        : String(Math.round(value));
    return `${formatted}k`;
  }
  return `${(tokens / 1_000_000).toFixed(1).replace(/\.0$/u, "")}M`;
};

export interface ComposerRateLimit {
  readonly label: string;
  readonly used: number;
  readonly detail?: string;
}

export interface ComposerTokenUsage {
  readonly inputTokens?: number;
  readonly outputTokens?: number;
  readonly totalTokens?: number;
  readonly reasoningTokens?: number;
  readonly cachedInputTokens?: number;
  readonly inputTokenDetails?: {
    readonly noCacheTokens?: number;
    readonly cacheReadTokens?: number;
    readonly cacheWriteTokens?: number;
  };
  readonly outputTokenDetails?: {
    readonly textTokens?: number;
    readonly reasoningTokens?: number;
  };
}

export interface ComposerTokenPricing {
  readonly input: number;
  readonly output: number;
  readonly cachedInput?: number;
  readonly reasoning?: number;
}

type ComposerTokenKind = "input" | "cached" | "output" | "reasoning";

const TOKEN_KINDS: readonly {
  readonly kind: ComposerTokenKind;
  readonly label: string;
  readonly className: string;
}[] = [
  { kind: "input", label: "Input", className: "bg-chart-1" },
  { kind: "cached", label: "Cached input", className: "bg-chart-2" },
  { kind: "output", label: "Output", className: "bg-chart-4" },
  { kind: "reasoning", label: "Reasoning", className: "bg-chart-5" },
];

const tokenCount = (value: number | undefined): number =>
  typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0;

/** Normalizes input, cached input, output, and reasoning token buckets from usage telemetry. */
export const getTokenBreakdown = (
  usage: ComposerTokenUsage
): Record<ComposerTokenKind, number> => {
  const cached = tokenCount(
    usage.inputTokenDetails?.cacheReadTokens ?? usage.cachedInputTokens
  );
  const reasoning = tokenCount(
    usage.outputTokenDetails?.reasoningTokens ?? usage.reasoningTokens
  );
  const inputTokens = tokenCount(usage.inputTokens);
  const outputTokens = tokenCount(usage.outputTokens);
  const noCache = usage.inputTokenDetails?.noCacheTokens;
  const text = usage.outputTokenDetails?.textTokens;
  let input: number;
  if (noCache !== undefined) {
    input = tokenCount(noCache);
  } else if (inputTokens >= cached) {
    input = inputTokens - cached;
  } else {
    input = inputTokens;
  }
  return {
    input,
    cached,
    output:
      text === undefined
        ? Math.max(0, outputTokens - reasoning)
        : tokenCount(text),
    reasoning,
  };
};

const tokenRate = (
  kind: ComposerTokenKind,
  pricing: ComposerTokenPricing
): number => {
  if (kind === "cached") {
    return pricing.cachedInput ?? pricing.input;
  }
  if (kind === "reasoning") {
    return pricing.reasoning ?? pricing.output;
  }
  return pricing[kind];
};

/** Formats USD token cost values with precision-scaled or table-aligned decimals. */
export const formatCost = (value: number, decimals?: 2 | 4): string => {
  if (!Number.isFinite(value) || value <= 0) {
    return decimals === 4 ? "$0.0000" : "$0.00";
  }
  if (value < 0.0001) {
    return "<$0.0001";
  }
  const precision = decimals ?? (value < 0.01 ? 4 : 2);
  return `$${value.toLocaleString("en-US", {
    minimumFractionDigits: precision,
    maximumFractionDigits: precision,
  })}`;
};

const toPercent = (value: number): string =>
  `${Math.max(0, Math.min(100, value * 100))}%`;

const UsageBar = ({
  value,
  className,
}: {
  readonly value: number;
  readonly className?: string;
}) => (
  <div className="bg-muted h-1 w-full overflow-hidden rounded-full forced-colors:border">
    <span
      className={cn(
        "block h-full w-(--share) rounded-full forced-colors:bg-[Highlight]",
        className
      )}
      ref={(element) => {
        element?.style.setProperty("--share", toPercent(value));
      }}
    />
  </div>
);

interface ContextSegment {
  readonly key: string;
  readonly share: number;
  readonly className: string;
}

const ContextBar = ({
  segments,
}: {
  readonly segments: readonly ContextSegment[];
}) => {
  const placed: (ContextSegment & { readonly start: number })[] = [];
  let cursor = 0;
  for (const segment of segments) {
    placed.push({ ...segment, start: cursor });
    cursor += segment.share;
  }

  return (
    <div
      aria-hidden="true"
      className="relative h-1.5 w-full overflow-hidden rounded-full"
      data-slot="composer-context-bar"
    >
      {placed.map((segment) => (
        <span
          className={cn(
            "ease-out-quint absolute inset-y-0 start-(--start) w-(--share) transition-all duration-300 motion-reduce:transition-none motion-safe:starting:start-0 motion-safe:starting:w-0 forced-colors:bg-[Highlight]",
            segment.className
          )}
          data-kind={segment.key}
          key={segment.key}
          ref={(element) => {
            element?.style.setProperty("--start", toPercent(segment.start));
            element?.style.setProperty(
              "--share",
              `calc(${toPercent(segment.share)} - 2px)`
            );
          }}
        />
      ))}
      <span
        className="bg-muted ease-out-quint absolute inset-y-0 start-(--start) end-0 transition-all duration-300 motion-reduce:transition-none motion-safe:starting:start-0 forced-colors:border"
        ref={(element) => {
          element?.style.setProperty("--start", toPercent(cursor));
        }}
      />
    </div>
  );
};

export interface ComposerContextUsageLabels {
  readonly contextWindow?: string;
  readonly usedSuffix?: string;
  readonly leftLabel?: (formatted: string) => string;
  readonly ariaLabel?: (percent: number) => string;
  readonly breakdownCaption?: string;
  readonly totalCost?: string;
  readonly cost?: string;
  readonly compactDescription?: string;
  readonly compactAction?: string;
  readonly compactingAction?: string;
}

interface BreakdownRow {
  readonly kind: ComposerTokenKind;
  readonly label: string;
  readonly className: string;
  readonly tokens: number;
  readonly cost?: number | undefined;
}

const computeContextMetrics = ({
  usedProp,
  limit,
  usage,
  cost,
  pricing,
}: {
  readonly usedProp?: number | undefined;
  readonly limit: number;
  readonly usage?: ComposerTokenUsage | undefined;
  readonly cost?: number | undefined;
  readonly pricing?: ComposerTokenPricing | undefined;
}) => {
  const breakdown = usage === undefined ? null : getTokenBreakdown(usage);
  const counted =
    breakdown === null
      ? 0
      : breakdown.input +
        breakdown.cached +
        breakdown.output +
        breakdown.reasoning;
  const used = Math.max(
    0,
    usedProp ?? (counted > 0 ? counted : tokenCount(usage?.totalTokens))
  );
  const ratio = limit > 0 ? used / limit : 0;
  const percent = Math.min(100, Math.round(ratio * 100));
  const filled = Math.min(ratio, 1);

  let tone = "text-foreground/90";
  let fill = "bg-chart-1";
  if (ratio >= 0.95) {
    tone = "text-destructive";
    fill = "bg-destructive";
  } else if (ratio >= 0.8) {
    tone = "text-warning";
    fill = "bg-warning";
  }

  const rows: BreakdownRow[] =
    breakdown !== null && counted > 0
      ? TOKEN_KINDS.filter(
          (item) =>
            item.kind === "input" ||
            item.kind === "output" ||
            breakdown[item.kind] > 0
        ).map((item) => ({
          ...item,
          tokens: breakdown[item.kind],
          cost:
            pricing === undefined
              ? undefined
              : (breakdown[item.kind] * tokenRate(item.kind, pricing)) /
                1_000_000,
        }))
      : [];

  const segments: ContextSegment[] =
    breakdown !== null && counted > 0
      ? TOKEN_KINDS.map((item) => ({
          key: item.kind,
          share: (breakdown[item.kind] / counted) * filled,
          className: item.className,
        }))
      : [{ key: "used", share: filled, className: fill }];

  const priced = rows.length > 0 && pricing !== undefined;
  const costDecimals: 2 | 4 =
    priced &&
    rows.some(
      (row) => row.cost !== undefined && row.cost > 0 && row.cost < 0.01
    )
      ? 4
      : 2;
  let total = cost;
  if (total === undefined && priced) {
    let sum = 0;
    for (const row of rows) {
      sum += row.cost ?? 0;
    }
    total = sum;
  }

  return {
    used,
    ratio,
    percent,
    filled,
    tone,
    rows,
    segments,
    priced,
    costDecimals,
    total,
  };
};

const ContextBreakdownTable = ({
  rows,
  priced,
  costDecimals,
  caption,
}: {
  readonly rows: readonly BreakdownRow[];
  readonly priced: boolean;
  readonly costDecimals: 2 | 4;
  readonly caption: string;
}) => (
  <table
    className="mt-1 w-full border-separate border-spacing-0 tabular-nums"
    data-slot="composer-context-breakdown"
  >
    <caption className="sr-only">{caption}</caption>
    <tbody>
      {rows.map((row) => (
        <tr data-kind={row.kind} key={row.kind}>
          <th
            aria-label={row.label}
            className="py-0.5 text-start font-normal"
            scope="row"
          >
            <span className="flex min-w-0 items-center gap-2">
              <span
                aria-hidden="true"
                className={cn(
                  "size-2 shrink-0 rounded-full forced-colors:bg-[CanvasText]",
                  row.className
                )}
              />
              <span className="truncate">{row.label}</span>
            </span>
          </th>
          <td className="text-muted-foreground py-0.5 ps-3 text-end">
            {row.tokens.toLocaleString()}
          </td>
          {priced ? (
            <td className="text-muted-foreground w-0 py-0.5 ps-4 text-end">
              {formatCost(row.cost ?? 0, costDecimals)}
            </td>
          ) : null}
        </tr>
      ))}
    </tbody>
  </table>
);

const UsageLimitsSection = ({
  limits,
  limitsLabel,
}: {
  readonly limits: readonly ComposerRateLimit[];
  readonly limitsLabel: string;
}) => (
  <div className="mt-1.5 flex flex-col gap-2 border-t pt-2.5">
    <span className="text-muted-foreground">{limitsLabel}</span>
    {limits.map((item) => {
      let limitClass = "bg-chart-1";
      if (item.used >= 0.95) {
        limitClass = "bg-destructive";
      } else if (item.used >= 0.8) {
        limitClass = "bg-warning";
      }
      return (
        <div className="flex flex-col gap-1.5" key={item.label}>
          <div className="flex items-baseline justify-between gap-3">
            <span className="min-w-0 truncate">{item.label}</span>
            <span className="flex shrink-0 items-baseline gap-1.5">
              {item.detail === undefined ? null : (
                <>
                  <span
                    className="text-muted-foreground"
                    data-slot="composer-usage-detail"
                  >
                    {item.detail}
                  </span>
                  <span aria-hidden="true" className="text-muted-foreground/50">
                    ·
                  </span>
                </>
              )}
              <span
                className="text-foreground font-medium tabular-nums"
                data-slot="composer-usage-percent"
              >
                {Math.round(item.used * 100)}%
              </span>
            </span>
          </div>
          <UsageBar className={limitClass} value={item.used} />
        </div>
      );
    })}
  </div>
);

const ContextGaugeSvg = ({
  ratio,
  filled,
  tone,
}: {
  readonly ratio: number;
  readonly filled: number;
  readonly tone: string;
}) => {
  const radius = 7;
  const circumference = 2 * Math.PI * radius;
  return (
    <svg
      aria-hidden="true"
      className={cn("size-4 -rotate-90", tone)}
      viewBox="0 0 18 18"
    >
      <circle
        className="stroke-foreground/20"
        cx="9"
        cy="9"
        fill="none"
        r={radius}
        strokeWidth="2"
      />
      {ratio >= 0.01 ? (
        <circle
          className="ease-out-quint stroke-current transition-all duration-300 motion-reduce:transition-none"
          cx="9"
          cy="9"
          fill="none"
          r={radius}
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - filled)}
          strokeLinecap="butt"
          strokeWidth="2"
        />
      ) : null}
    </svg>
  );
};

const ContextCompactSection = ({
  compacting,
  labels,
  onCompact,
}: {
  readonly compacting: boolean;
  readonly labels?: ComposerContextUsageLabels | undefined;
  readonly onCompact: () => void;
}) => (
  <div className="mt-0.5 flex flex-col gap-2 border-t pt-2.5">
    <p className="text-muted-foreground text-xs text-pretty">
      {labels?.compactDescription ??
        "Summarizes earlier messages to free up space. Recent messages stay as they are."}
    </p>
    <Button
      disabled={compacting}
      onClick={onCompact}
      shape="pill"
      size="sm"
      type="button"
      variant="secondary"
    >
      {compacting
        ? (labels?.compactingAction ?? "Compacting…")
        : (labels?.compactAction ?? "Compact conversation")}
    </Button>
  </div>
);

const resolveContextCopy = ({
  labels,
  model,
  priced,
  remainingFormatted,
}: {
  readonly labels?: ComposerContextUsageLabels | undefined;
  readonly model?: string | undefined;
  readonly priced: boolean;
  readonly remainingFormatted: string;
}) => ({
  heading: model ?? labels?.contextWindow ?? "Context window",
  usedSuffix: labels?.usedSuffix ?? "% used",
  remaining:
    labels?.leftLabel?.(remainingFormatted) ?? `${remainingFormatted} left`,
  breakdownCaption: labels?.breakdownCaption ?? "Token breakdown",
  costHeading: priced
    ? (labels?.totalCost ?? "Total cost")
    : (labels?.cost ?? "Cost"),
});

const ContextPopoverBody = ({
  metrics,
  limit,
  model,
  limits,
  limitsLabel,
  labels,
  showCompact,
  compacting,
  onCompact,
}: {
  readonly metrics: ReturnType<typeof computeContextMetrics>;
  readonly limit: number;
  readonly model?: string | undefined;
  readonly limits: readonly ComposerRateLimit[];
  readonly limitsLabel: string;
  readonly labels?: ComposerContextUsageLabels | undefined;
  readonly showCompact: boolean;
  readonly compacting: boolean;
  readonly onCompact: () => void;
}) => {
  const remainingFormatted = formatTokens(Math.max(0, limit - metrics.used));
  const copy = resolveContextCopy({
    labels,
    model,
    priced: metrics.priced,
    remainingFormatted,
  });

  return (
    <div
      className="flex flex-col gap-2 p-0.5 text-sm"
      data-slot="composer-context"
    >
      <div className="flex items-baseline justify-between gap-3">
        <span
          className={cn(
            "min-w-0 truncate",
            model === undefined ? "text-muted-foreground" : "font-medium"
          )}
        >
          {copy.heading}
        </span>
        <span className="text-muted-foreground shrink-0 tabular-nums">
          {formatTokens(metrics.used)} / {formatTokens(limit)}
        </span>
      </div>
      <ContextBar segments={metrics.segments} />
      <div className="text-muted-foreground flex items-baseline justify-between gap-3 text-xs tabular-nums">
        <NumberFlow suffix={copy.usedSuffix} value={metrics.percent} />
        <span>{copy.remaining}</span>
      </div>
      {metrics.rows.length > 0 ? (
        <ContextBreakdownTable
          caption={copy.breakdownCaption}
          costDecimals={metrics.costDecimals}
          priced={metrics.priced}
          rows={metrics.rows}
        />
      ) : null}
      {metrics.total === undefined ? null : (
        <div
          className="flex items-baseline justify-between gap-3 border-t pt-2"
          data-slot="composer-context-cost"
        >
          <span className="text-muted-foreground">{copy.costHeading}</span>
          <span className="font-medium tabular-nums">
            {formatCost(
              metrics.total,
              metrics.priced ? metrics.costDecimals : undefined
            )}
          </span>
        </div>
      )}
      {showCompact ? (
        <ContextCompactSection
          compacting={compacting}
          labels={labels}
          onCompact={onCompact}
        />
      ) : null}
      {limits.length > 0 ? (
        <UsageLimitsSection limits={limits} limitsLabel={limitsLabel} />
      ) : null}
    </div>
  );
};

export const ComposerContextUsage = ({
  used: usedProp,
  limit,
  usage,
  model,
  cost,
  pricing,
  onCompact,
  limits = EMPTY_RATE_LIMITS,
  limitsLabel = "Usage limits",
  labels,
  className,
}: {
  readonly used?: number | undefined;
  readonly limit: number;
  readonly usage?: ComposerTokenUsage | undefined;
  readonly model?: string | undefined;
  readonly cost?: number | undefined;
  readonly pricing?: ComposerTokenPricing | undefined;
  readonly onCompact?: (() => unknown) | undefined;
  readonly limits?: readonly ComposerRateLimit[] | undefined;
  readonly limitsLabel?: string | undefined;
  readonly labels?: ComposerContextUsageLabels | undefined;
  readonly className?: string | undefined;
}) => {
  const [open, setOpen] = useState(false);
  const [compacting, setCompacting] = useState(false);
  const popupRef = useRef<HTMLDivElement>(null);
  const metrics = computeContextMetrics({
    usedProp,
    limit,
    usage,
    cost,
    pricing,
  });
  const showCompact =
    onCompact !== undefined && (metrics.ratio >= 0.8 || compacting);

  const compact = async (): Promise<void> => {
    if (onCompact === undefined || compacting) {
      return;
    }
    setCompacting(true);
    try {
      await onCompact();
      setCompacting(false);
      setOpen(false);
    } catch {
      setCompacting(false);
    }
  };

  return (
    <Popover onOpenChange={setOpen} open={open}>
      <PopoverTrigger
        delay={300}
        openOnHover
        render={
          <Button
            aria-label={
              labels?.ariaLabel?.(metrics.percent) ??
              `${metrics.percent}% of context used`
            }
            className={className}
            shape="pill"
            size="icon-sm"
            type="button"
            variant="ghost"
          />
        }
      >
        <ContextGaugeSvg
          filled={metrics.filled}
          ratio={metrics.ratio}
          tone={metrics.tone}
        />
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="w-80 rounded-2xl p-2"
        initialFocus={popupRef}
        ref={popupRef}
        side="top"
        sideOffset={8}
      >
        <ContextPopoverBody
          compacting={compacting}
          labels={labels}
          limit={limit}
          limits={limits}
          limitsLabel={limitsLabel}
          metrics={metrics}
          model={model}
          onCompact={() => {
            void compact();
          }}
          showCompact={showCompact}
        />
      </PopoverContent>
    </Popover>
  );
};

interface SpeechRecognitionAlternative {
  readonly transcript: string;
}

interface SpeechRecognitionResult {
  readonly isFinal: boolean;
  readonly 0: SpeechRecognitionAlternative;
}

interface SpeechRecognitionEventLike extends Event {
  readonly resultIndex: number;
  readonly results: ArrayLike<SpeechRecognitionResult>;
}

interface SpeechRecognitionErrorEventLike extends Event {
  readonly error: string;
}

interface SpeechRecognitionInstance {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  start: () => void;
  stop: () => void;
  abort: () => void;
  addEventListener: {
    (
      type: "result",
      listener: (event: SpeechRecognitionEventLike) => void
    ): void;
    (
      type: "error",
      listener: (event: SpeechRecognitionErrorEventLike) => void
    ): void;
    (type: "end", listener: () => void): void;
  };
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionInstance;

const isSpeechRecognitionConstructor = (
  value: unknown
): value is SpeechRecognitionConstructor => typeof value === "function";

const getRecognition = (): SpeechRecognitionConstructor | null => {
  if (typeof window === "undefined") {
    return null;
  }
  const standard: unknown = Reflect.get(window, "SpeechRecognition");
  if (isSpeechRecognitionConstructor(standard)) {
    return standard;
  }
  const prefixed: unknown = Reflect.get(window, "webkitSpeechRecognition");
  if (isSpeechRecognitionConstructor(prefixed)) {
    return prefixed;
  }
  return null;
};

const subscribeNothing = (): (() => void) => () => {
  // Feature support does not change during a runtime session.
};

const canRecord = (): boolean =>
  typeof navigator !== "undefined" &&
  typeof navigator.mediaDevices?.getUserMedia === "function";

const SAMPLE_EVERY_MS = 50;

const Waveform = ({
  levelsRef,
  sampledRef,
}: {
  readonly levelsRef: RefObject<number[]>;
  readonly sampledRef: RefObject<number>;
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d") ?? null;
    if (canvas === null || context === null) {
      return noop;
    }
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    const styles = getComputedStyle(canvas);
    const bar = styles.color;
    const dot = styles.borderTopColor || bar;
    const still = prefersReducedMotion();
    let frame = 0;

    const draw = () => {
      const width = Math.max(1, Math.round(canvas.clientWidth * ratio));
      const height = Math.max(1, Math.round(canvas.clientHeight * ratio));
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      context.clearRect(0, 0, width, height);
      const step = 5 * ratio;
      const thickness = 2.5 * ratio;
      const slots = Math.floor(width / step) + 1;
      const levels = levelsRef.current;
      const start = Math.max(0, levels.length - slots);
      const filled = levels.length - start;
      const middle = height / 2;
      const progress = still
        ? 0
        : Math.min(
            1,
            (performance.now() - sampledRef.current) / SAMPLE_EVERY_MS
          );
      const shift = levels.length > 0 ? progress * step : 0;
      for (let slot = 0; slot < slots; slot += 1) {
        const x =
          width - (slots - slot) * step + (step - thickness) / 2 - shift + step;
        const index = slot - (slots - filled);
        if (index < 0) {
          context.fillStyle = dot;
          context.globalAlpha = 0.5;
          context.beginPath();
          context.arc(x + thickness / 2, middle, ratio, 0, Math.PI * 2);
          context.fill();
          continue;
        }
        const level = levels[start + index] ?? 0;
        const size = Math.max(thickness, level * height * 0.9);
        context.globalAlpha = 0.85;
        context.fillStyle = bar;
        context.beginPath();
        context.roundRect(x, middle - size / 2, thickness, size, thickness / 2);
        context.fill();
      }
      context.globalAlpha = 1;
      if (!still) {
        frame = requestAnimationFrame(draw);
      }
    };

    frame = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [levelsRef, sampledRef]);

  return (
    <canvas
      aria-hidden="true"
      className="border-muted-foreground text-foreground/70 h-8 min-w-0 flex-1 rtl:-scale-x-100"
      ref={canvasRef}
    />
  );
};

type DictationStatus = "idle" | "recording" | "transcribing";

interface DictationSession {
  stream: MediaStream | null;
  audio: AudioContext | null;
  timer: ReturnType<typeof setInterval> | undefined;
  recorder: MediaRecorder | null;
  chunks: Blob[];
  recognition: SpeechRecognitionInstance | null;
  customAbort: AbortController | null;
  customPromise: Promise<string> | null;
  heard: string;
  pending: string;
  ended: Promise<void>;
  stopped: boolean;
  failed: boolean;
}

const releaseDictationSession = (session: DictationSession): void => {
  if (session.timer !== undefined) {
    clearInterval(session.timer);
  }
  for (const track of session.stream?.getTracks() ?? []) {
    track.stop();
  }
  if (session.audio !== null) {
    void session.audio.close().catch(() => {
      // Ignore already-closed AudioContext handles.
    });
  }
};

const createBaseDictationSession = (
  ended: Promise<void>
): DictationSession => ({
  stream: null,
  audio: null,
  timer: undefined,
  recorder: null,
  chunks: [],
  recognition: null,
  customAbort: null,
  customPromise: null,
  heard: "",
  pending: "",
  ended,
  stopped: false,
  failed: false,
});

const startSyntheticWaveform = (
  levelsRef: RefObject<number[]>,
  sampledRef: RefObject<number>
): ReturnType<typeof setInterval> => {
  let step = 0;
  return setInterval(() => {
    step += 1;
    const wave =
      0.32 +
      0.24 * Math.sin(step * 0.45) +
      0.16 * Math.sin(step * 1.15 + 0.7) +
      0.1 * Math.cos(step * 0.22);
    levelsRef.current.push(Math.min(0.92, Math.max(0.12, wave)));
    if (levelsRef.current.length > 400) {
      levelsRef.current.shift();
    }
    sampledRef.current = performance.now();
  }, SAMPLE_EVERY_MS);
};

const attachSpeechRecognition = (
  session: DictationSession,
  announce: (message: string) => void,
  finish: () => void
): void => {
  const Recognition = getRecognition();
  if (Recognition === null) {
    finish();
    return;
  }
  const recognition = new Recognition();
  recognition.continuous = true;
  recognition.interimResults = true;
  recognition.lang = document.documentElement.lang || navigator.language;
  recognition.addEventListener("result", (event) => {
    let pending = "";
    for (
      let index = event.resultIndex;
      index < event.results.length;
      index += 1
    ) {
      const result = event.results[index];
      if (result !== undefined) {
        if (result.isFinal) {
          session.heard += ` ${result[0].transcript}`;
        } else {
          pending += result[0].transcript;
        }
      }
    }
    session.pending = pending;
  });
  recognition.addEventListener("error", (event) => {
    if (event.error === "no-speech" || event.error === "aborted") {
      return;
    }
    session.failed = true;
    announce(
      event.error === "not-allowed" || event.error === "service-not-allowed"
        ? "Speech recognition is blocked"
        : "Speech recognition stopped"
    );
  });
  recognition.addEventListener("end", () => {
    if (!session.stopped && !session.failed) {
      try {
        recognition.start();
        return;
      } catch {
        // Fall through to finish when restart is rejected.
      }
    }
    finish();
  });
  recognition.start();
  session.recognition = recognition;
};

const resolveStoppedTranscript = async ({
  session,
  transcribe,
  announce,
  setStatus,
}: {
  readonly session: DictationSession;
  readonly transcribe?: ((audio: Blob) => Promise<string>) | undefined;
  readonly announce: (message: string) => void;
  readonly setStatus: (status: DictationStatus) => void;
}): Promise<string> => {
  if (session.customPromise !== null) {
    setStatus("transcribing");
    try {
      return await session.customPromise;
    } catch {
      announce("Couldn’t transcribe that. Try again.");
      return "";
    }
  }
  if (session.recorder !== null && transcribe !== undefined) {
    session.recorder.stop();
    setStatus("transcribing");
    await session.ended;
    try {
      return await transcribe(
        new Blob(session.chunks, { type: session.recorder.mimeType })
      );
    } catch {
      announce("Couldn’t transcribe that. Try again.");
      return "";
    }
  }
  if (session.recognition !== null) {
    setStatus("transcribing");
    session.recognition.stop();
    await Promise.race([
      session.ended,
      // oxlint-disable-next-line promise/avoid-new -- Caps stalled Web Speech API finalization before inserting heard text.
      new Promise<void>((resolve) => {
        setTimeout(resolve, 1500);
      }),
    ]);
    return `${session.heard} ${session.pending}`;
  }
  return "";
};

const DictationActiveBar = ({
  status,
  shortcut,
  levelsRef,
  sampledRef,
  onStop,
}: {
  readonly status: DictationStatus;
  readonly shortcut: string | false;
  readonly levelsRef: RefObject<number[]>;
  readonly sampledRef: RefObject<number>;
  readonly onStop: (action: "insert" | "send" | "cancel") => void;
}) => (
  <fieldset
    aria-label="Dictation"
    className="bg-background absolute inset-px z-20 m-0 flex items-center gap-2 rounded-(--composer-radius-inner) border-0 p-1.5"
  >
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            aria-label="Cancel dictation"
            disabled={status !== "recording"}
            onClick={() => {
              onStop("cancel");
            }}
            shape="pill"
            size="icon"
            type="button"
            variant="outline"
          />
        }
      >
        <HugeiconsIcon aria-hidden="true" icon={Cancel01Icon} strokeWidth={2} />
      </TooltipTrigger>
      <TooltipContent>
        Cancel <HotkeyKbd keys="escape" />
      </TooltipContent>
    </Tooltip>
    <div className="relative flex min-w-0 flex-1 items-center px-2">
      {status === "transcribing" ? (
        <span className="text-shimmer motion-safe:animate-in motion-safe:fade-in-0 flex h-8 flex-1 items-center justify-center text-sm duration-200">
          Transcribing…
        </span>
      ) : (
        <Waveform levelsRef={levelsRef} sampledRef={sampledRef} />
      )}
    </div>
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            aria-label="Stop and insert text"
            className="relative"
            disabled={status !== "recording"}
            onClick={() => {
              onStop("insert");
            }}
            shape="pill"
            size="icon"
            type="button"
            variant="secondary"
          />
        }
      >
        {status === "recording" ? (
          <span
            aria-hidden="true"
            className="border-foreground/15 absolute -inset-1 rounded-full border motion-safe:animate-pulse"
          />
        ) : null}
        <HugeiconsIcon aria-hidden="true" icon={StopIcon} strokeWidth={2} />
      </TooltipTrigger>
      <TooltipContent>
        Stop <HotkeyKbd keys={shortcut === false ? "alt+d" : shortcut} />
      </TooltipContent>
    </Tooltip>
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            aria-label="Send now"
            disabled={status !== "recording"}
            onClick={() => {
              onStop("send");
            }}
            shape="pill"
            size="icon"
            type="button"
          />
        }
      >
        <HugeiconsIcon
          aria-hidden="true"
          icon={ArrowUp02Icon}
          strokeWidth={2}
        />
      </TooltipTrigger>
      <TooltipContent>Send</TooltipContent>
    </Tooltip>
  </fieldset>
);

export const ComposerDictation = ({
  onDictate,
  transcribe,
  shortcut = "alt+d",
  autoSend = false,
  unavailableMode = "hide",
  label = "Voice input",
  unavailableLabel = "Voice dictation is unavailable in this environment",
}: {
  readonly onDictate?: (signal: AbortSignal) => Promise<string>;
  readonly transcribe?: (audio: Blob) => Promise<string>;
  readonly shortcut?: string | false;
  readonly autoSend?: boolean;
  readonly unavailableMode?: "hide" | "disable";
  readonly label?: string;
  readonly unavailableLabel?: string;
}) => {
  const context = useComposer("ComposerDictation");
  const browserSupported = useSyncExternalStore(
    subscribeNothing,
    () =>
      canRecord() && (transcribe !== undefined || getRecognition() !== null),
    () => false
  );
  const supported = onDictate !== undefined || browserSupported;
  const [status, setStatus] = useState<DictationStatus>("idle");
  const pendingInsertRef = useRef<{
    readonly text: string;
    readonly sendNow: boolean;
  } | null>(null);
  const sessionRef = useRef<DictationSession | null>(null);
  const autoSendTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef = useRef(true);
  const levelsRef = useRef<number[]>([]);
  const sampledRef = useRef(0);
  const latest = useRef(context);
  const {
    announce,
    editorRef,
    setDictating,
    text: contextText,
    textareaRef,
  } = context;

  const clearAutoSendTimer = useCallback(() => {
    if (autoSendTimerRef.current !== null) {
      clearTimeout(autoSendTimerRef.current);
      autoSendTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    latest.current = context;
  }, [context]);

  const restoreFocus = useCallback(() => {
    const editor = editorRef.current;
    if (editor === null) {
      textareaRef.current?.focus();
    } else {
      editor.focus();
    }
  }, [editorRef, textareaRef]);

  const scheduleFocus = useCallback(() => {
    requestAnimationFrame(() => {
      if (editorRef.current === null) {
        textareaRef.current?.focus();
      } else {
        editorRef.current.focus();
      }
    });
  }, [editorRef, textareaRef]);

  const insert = useCallback(
    (text: string): boolean => {
      const editor = editorRef.current;
      const clean = text.replaceAll(/\s+/gu, " ").trim();
      if (editor === null || clean.length === 0) {
        return false;
      }
      const formattedText =
        contextText.length > 0 && !/\s$/u.test(contextText)
          ? ` ${clean}`
          : clean;
      editor.insertText(formattedText);
      return true;
    },
    [contextText, editorRef]
  );

  // Flush transcript insertion after `data-dictating` is removed from the DOM so
  // the editor is visible again when `.focus()` and `insertText()` execute.
  useLayoutEffect(() => {
    const pending = pendingInsertRef.current;
    if (pending === null || status !== "idle") {
      return;
    }
    pendingInsertRef.current = null;
    const added = insert(pending.text);
    if (!added) {
      announce("Didn’t catch anything");
      restoreFocus();
      return;
    }
    if (pending.sendNow || autoSend) {
      clearAutoSendTimer();
      autoSendTimerRef.current = setTimeout(() => {
        autoSendTimerRef.current = null;
        if (mountedRef.current) {
          latest.current.submit();
        }
      }, 350);
    }
  }, [announce, autoSend, clearAutoSendTimer, insert, restoreFocus, status]);

  const startCustomDictation = useCallback(
    (handler: (signal: AbortSignal) => Promise<string>) => {
      clearAutoSendTimer();
      const controller = new AbortController();
      const session = createBaseDictationSession(Promise.resolve());
      session.customAbort = controller;
      sessionRef.current = session;
      levelsRef.current = [];
      sampledRef.current = performance.now();

      // Invoke handler before starting the synthetic waveform interval so a
      // synchronous throw never leaks timers or surfaces an unhandled rejection.
      let promise: Promise<string>;
      try {
        promise = Promise.resolve(handler(controller.signal));
      } catch {
        if (sessionRef.current === session) {
          sessionRef.current = null;
        }
        session.stopped = true;
        releaseDictationSession(session);
        setDictating(false);
        setStatus("idle");
        announce("Couldn’t transcribe that. Try again.");
        scheduleFocus();
        return;
      }

      session.customPromise = promise;
      session.timer = startSyntheticWaveform(levelsRef, sampledRef);
      setDictating(true);
      setStatus("recording");
      haptic("tap");
      announce("Recording. Press Escape to cancel.");

      const settle = async () => {
        try {
          const transcript = await promise;
          if (session.stopped || sessionRef.current !== session) {
            return;
          }
          sessionRef.current = null;
          session.stopped = true;
          releaseDictationSession(session);
          pendingInsertRef.current = { text: transcript, sendNow: false };
          setDictating(false);
          setStatus("idle");
        } catch {
          if (session.stopped || sessionRef.current !== session) {
            return;
          }
          sessionRef.current = null;
          session.stopped = true;
          releaseDictationSession(session);
          setDictating(false);
          setStatus("idle");
          announce("Couldn’t transcribe that. Try again.");
          scheduleFocus();
        }
      };
      void settle();
    },
    [announce, clearAutoSendTimer, scheduleFocus, setDictating]
  );

  const start = useCallback(async () => {
    if (sessionRef.current !== null) {
      return;
    }
    if (onDictate !== undefined) {
      startCustomDictation(onDictate);
      return;
    }
    if (!canRecord()) {
      return;
    }
    clearAutoSendTimer();
    let finish: () => void = () => {
      // Overwritten synchronously inside the Promise executor.
    };
    // oxlint-disable-next-line promise/avoid-new -- Bridges MediaRecorder/SpeechRecognition event completion to an awaitable stop lifecycle.
    const ended = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const session = createBaseDictationSession(ended);
    sessionRef.current = session;
    levelsRef.current = [];
    sampledRef.current = performance.now();
    setDictating(true);
    setStatus("recording");
    haptic("tap");

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      // Guard against stale rejections after cancel + restart clobbering a new session.
      if (session.stopped || sessionRef.current !== session) {
        return;
      }
      sessionRef.current = null;
      session.stopped = true;
      releaseDictationSession(session);
      setDictating(false);
      setStatus("idle");
      announce("Microphone access is blocked");
      scheduleFocus();
      return;
    }
    if (session.stopped || sessionRef.current !== session) {
      for (const track of stream.getTracks()) {
        track.stop();
      }
      return;
    }
    session.stream = stream;
    try {
      const audio = new AudioContext();
      session.audio = audio;
      const analyser = audio.createAnalyser();
      analyser.fftSize = 1024;
      audio.createMediaStreamSource(stream).connect(analyser);
      const samples = new Float32Array(analyser.fftSize);
      let smooth = 0;
      session.timer = setInterval(() => {
        analyser.getFloatTimeDomainData(samples);
        let sum = 0;
        for (const sample of samples) {
          sum += sample * sample;
        }
        const level = Math.min(1, Math.sqrt(sum / samples.length) * 6);
        smooth += (level - smooth) * (level > smooth ? 0.65 : 0.3);
        levelsRef.current.push(smooth);
        if (levelsRef.current.length > 400) {
          levelsRef.current.shift();
        }
        sampledRef.current = performance.now();
      }, SAMPLE_EVERY_MS);

      if (transcribe === undefined) {
        attachSpeechRecognition(session, announce, finish);
      } else {
        const recorder = new MediaRecorder(stream);
        recorder.addEventListener("dataavailable", (event) => {
          if (event.data.size > 0) {
            session.chunks.push(event.data);
          }
        });
        recorder.addEventListener("stop", () => {
          finish();
        });
        recorder.start();
        session.recorder = recorder;
      }
      announce("Recording. Press Escape to cancel.");
    } catch {
      if (sessionRef.current === session) {
        sessionRef.current = null;
      }
      session.stopped = true;
      releaseDictationSession(session);
      setDictating(false);
      setStatus("idle");
      announce("Couldn’t start recording. Try again.");
      scheduleFocus();
    }
  }, [
    announce,
    clearAutoSendTimer,
    onDictate,
    scheduleFocus,
    setDictating,
    startCustomDictation,
    transcribe,
  ]);

  const stop = useCallback(
    async (action: "insert" | "send" | "cancel") => {
      const session = sessionRef.current;
      if (session === null) {
        return;
      }
      sessionRef.current = null;
      session.stopped = true;
      releaseDictationSession(session);
      haptic("tick");
      if (action === "cancel") {
        clearAutoSendTimer();
        session.customAbort?.abort();
        session.recorder?.stop();
        session.recognition?.abort();
        setDictating(false);
        setStatus("idle");
        announce("Recording discarded");
        scheduleFocus();
        return;
      }
      const text = await resolveStoppedTranscript({
        session,
        transcribe,
        announce,
        setStatus,
      });
      if (!mountedRef.current) {
        return;
      }
      pendingInsertRef.current = { text, sendNow: action === "send" };
      setDictating(false);
      setStatus("idle");
    },
    [announce, clearAutoSendTimer, scheduleFocus, setDictating, transcribe]
  );

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      clearAutoSendTimer();
      const session = sessionRef.current;
      if (session === null) {
        return;
      }
      sessionRef.current = null;
      session.stopped = true;
      session.customAbort?.abort();
      releaseDictationSession(session);
      session.recorder?.stop();
      session.recognition?.abort();
    };
  }, [clearAutoSendTimer]);

  useEffect(() => {
    if (!supported) {
      return noop;
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && sessionRef.current !== null) {
        event.preventDefault();
        void stop("cancel");
        return;
      }
      if (isEditableTarget(event.target)) {
        return;
      }
      if (shortcut !== false && matchesHotkey(event, shortcut)) {
        event.preventDefault();
        if (sessionRef.current !== null) {
          void stop("insert");
        } else if (status === "idle") {
          void start();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
    };
  }, [shortcut, start, stop, status, supported]);

  useEffect(() => {
    setDictating(status !== "idle");
    return () => {
      setDictating(false);
    };
  }, [setDictating, status]);

  if (!supported) {
    if (unavailableMode === "disable") {
      return (
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                aria-label={unavailableLabel}
                disabled
                shape="pill"
                size="icon"
                type="button"
                variant="ghost"
              />
            }
          >
            <HugeiconsIcon
              aria-hidden="true"
              icon={Mic01Icon}
              strokeWidth={1.8}
            />
          </TooltipTrigger>
          <TooltipContent>{unavailableLabel}</TooltipContent>
        </Tooltip>
      );
    }
    return null;
  }

  return (
    <>
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              aria-label={label}
              disabled={context.disabled || status !== "idle"}
              onClick={() => {
                void start();
              }}
              shape="pill"
              size="icon"
              type="button"
              variant="ghost"
            />
          }
        >
          <HugeiconsIcon
            aria-hidden="true"
            icon={Mic01Icon}
            strokeWidth={1.8}
          />
        </TooltipTrigger>
        <TooltipContent>
          {label} {shortcut === false ? null : <HotkeyKbd keys={shortcut} />}
        </TooltipContent>
      </Tooltip>
      {status === "idle" ? null : (
        <DictationActiveBar
          levelsRef={levelsRef}
          onStop={(action) => {
            void stop(action);
          }}
          sampledRef={sampledRef}
          shortcut={shortcut}
          status={status}
        />
      )}
    </>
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
