import {
  Add01Icon,
  ArrowUp02Icon,
  GitBranchIcon,
  LaptopIcon,
  Shield01Icon,
  StopIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { cn } from "cn";
import { useRef } from "react";

import { Badge } from "../../components/ui/badge";
import { Button } from "../../components/ui/button";

/** Supported presentation scenarios for the composer block. */
export type ComposerScenarioState =
  | "ready"
  | "streaming"
  | "approval"
  | "longPrompt"
  | "error";
/** Localized labels supplied by the consuming application. */
export interface TrayWellComposerLabels {
  textareaAriaLabel: string;
  attachLabel: string;
  modeLabel: string;
  modelLabel: string;
  sendLabel: string;
  stopLabel: string;
  hostBadgeLabel: string;
  contextLabel: string;
  approvalBanner: string;
  errorBanner: string;
  streamingBanner: string;
}
/** Controlled draft and actions for the pure presentational composer. */
export interface TrayWellComposerProps {
  value: string;
  placeholder: string;
  state: ComposerScenarioState;
  contextPercent: number;
  directory: string;
  branch: string;
  labels: TrayWellComposerLabels;
  onChange: (value: string) => void;
  onSubmit: () => void;
  onStop: () => void;
  onAttach?: () => void;
}
/** Renders a recessed tray, editable well, and execution context footer. */
export const TrayWellComposer = ({
  value,
  placeholder,
  state,
  contextPercent,
  directory,
  branch,
  labels,
  onChange,
  onSubmit,
  onStop,
  onAttach,
}: TrayWellComposerProps) => {
  const composingRef = useRef(false);
  const streaming = state === "streaming";
  let banner: string | null = null;
  if (state === "approval") {
    banner = labels.approvalBanner;
  } else if (state === "error") {
    banner = labels.errorBanner;
  } else if (streaming) {
    banner = labels.streamingBanner;
  }
  return (
    <div className="bg-muted/85 flex flex-col rounded-[28px] p-1.5">
      <div aria-live="polite">
        {banner !== null && (
          <p
            className={cn(
              "px-3.5 py-1.5 text-xs",
              state === "error"
                ? "text-destructive-foreground"
                : "text-muted-foreground"
            )}
          >
            {banner}
          </p>
        )}
      </div>
      <div className="bg-card border-border has-[>textarea:focus]:border-foreground/20 rounded-[22px] border px-3 pt-2.5 pb-2 transition-colors">
        <textarea
          aria-label={labels.textareaAriaLabel}
          className="text-foreground placeholder:text-muted-foreground min-h-14 w-full resize-none bg-transparent px-1 pt-0.5 pb-1 text-[1rem] leading-relaxed outline-none md:text-sm"
          onChange={(event) => {
            onChange(event.target.value);
          }}
          onCompositionEnd={() => {
            composingRef.current = false;
          }}
          onCompositionStart={() => {
            composingRef.current = true;
          }}
          onKeyDown={(event) => {
            // WebKit can end composition before dispatching the IME confirmation Enter.
            if (
              composingRef.current ||
              event.nativeEvent.isComposing ||
              event.key === "Process" ||
              Reflect.get(event.nativeEvent, "keyCode") === 229
            ) {
              return;
            }
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              if (!streaming && value.trim().length > 0) {
                onSubmit();
              }
            }
          }}
          placeholder={placeholder}
          value={value}
        />
        <div className="flex items-center justify-between gap-2 pt-1">
          <div className="flex min-w-0 items-center gap-1.5">
            <Button
              aria-label={labels.attachLabel}
              className="text-muted-foreground hover:text-foreground"
              onClick={onAttach}
              size="icon-sm"
              type="button"
              variant="ghost"
            >
              <HugeiconsIcon
                aria-hidden="true"
                icon={Add01Icon}
                strokeWidth={2}
              />
            </Button>
            <Badge className="rounded-md" variant="secondary">
              <HugeiconsIcon
                aria-hidden="true"
                icon={Shield01Icon}
                strokeWidth={2}
              />
              {labels.modeLabel}
            </Badge>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <span className="text-muted-foreground text-xs">
              {labels.modelLabel}
            </span>
            <Button
              aria-label={streaming ? labels.stopLabel : labels.sendLabel}
              className="rounded-full"
              disabled={!streaming && value.trim().length === 0}
              onClick={streaming ? onStop : onSubmit}
              size="icon-sm"
              type="button"
            >
              <HugeiconsIcon
                aria-hidden="true"
                icon={streaming ? StopIcon : ArrowUp02Icon}
                strokeWidth={2}
              />
            </Button>
          </div>
        </div>
      </div>
      <div className="text-muted-foreground flex min-h-7 min-w-0 items-center gap-2 px-3.5 pt-1 pb-0.5 text-xs">
        <span className="flex shrink-0 items-center gap-1">
          <HugeiconsIcon
            aria-hidden="true"
            className="size-3.5"
            icon={LaptopIcon}
            strokeWidth={1.75}
          />
          {labels.hostBadgeLabel}
        </span>
        <span className="min-w-0 truncate font-mono">{directory}</span>
        <span className="hidden shrink-0 items-center gap-1 sm:flex">
          <HugeiconsIcon
            aria-hidden="true"
            className="size-3.5"
            icon={GitBranchIcon}
            strokeWidth={1.75}
          />
          {branch}
        </span>
        <span className="ml-auto shrink-0 font-mono tabular-nums">
          {labels.contextLabel}: {contextPercent}%
        </span>
      </div>
    </div>
  );
};
