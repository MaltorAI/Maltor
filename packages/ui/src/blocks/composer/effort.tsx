"use client";

import { Button } from "@maltor/ui/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@maltor/ui/components/ui/dropdown-menu";
import { Kbd } from "@maltor/ui/components/ui/kbd";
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
import { IconCheck, IconHelpCircle } from "@tabler/icons-react";
import { cn } from "cn";
import type { ReactNode, Ref } from "react";
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import { EffortFill } from "./effort-fill";
import { haptic } from "./haptics";
import { noop, refocus } from "./hotkey";
import { useComposer } from "./use-composer-files";

const DEFAULT_EFFORT_CAPTIONS: readonly [string, string] = [
  "Faster",
  "Smarter",
];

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
    const animations = [
      ...outgoing.map((char, index) =>
        char.animate(
          [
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
          [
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
            <IconHelpCircle aria-hidden="true" stroke={1.8} />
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
      <IconCheck aria-hidden="true" className="size-4 shrink-0" stroke={2} />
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
