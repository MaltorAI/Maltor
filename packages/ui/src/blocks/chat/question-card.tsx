import {
  CheckmarkCircle02Icon,
  HelpCircleIcon,
  Tick02Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Badge } from "@maltor/ui/components/ui/badge";
import { Button } from "@maltor/ui/components/ui/button";
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
} from "@maltor/ui/components/ui/card";
import { Input } from "@maltor/ui/components/ui/input";
import { cn } from "cn";
import type { KeyboardEventHandler } from "react";
import { useId, useRef, useState } from "react";

import type {
  ChatQuestionAnswer,
  ChatQuestionItem,
  ChatQuestionOption,
} from "./types";

export type {
  ChatQuestionAnswer,
  ChatQuestionItem,
  ChatQuestionOption,
} from "./types";

/** Localized copy for `QuestionCard` (all fields have clean English defaults). */
export interface QuestionCardLabels {
  readonly heading: string;
  readonly singleHint: string;
  readonly multipleHint: string;
  readonly recommended: string;
  readonly customInputLabel: string;
  readonly customPlaceholder: string;
  readonly submit: string;
  readonly submitting: string;
  readonly answered: string;
}

const DEFAULT_QUESTION_LABELS: QuestionCardLabels = {
  heading: "Clarification",
  singleHint: "Select one",
  multipleHint: "Select one or more",
  recommended: "Recommended",
  customInputLabel: "Additional note or custom reply",
  customPlaceholder: "Add a custom reply or note…",
  submit: "Submit answer",
  submitting: "Submitting…",
  answered: "Answered",
};

/** Pure-UI props for `QuestionCard`. */
export interface QuestionCardProps {
  readonly item: ChatQuestionItem;
  readonly onSubmit?:
    | ((answer: ChatQuestionAnswer, questionId: string) => void)
    | undefined;
  readonly isSubmitting?: boolean | undefined;
  readonly disabled?: boolean | undefined;
  readonly labels?: Partial<QuestionCardLabels> | undefined;
  readonly className?: string | undefined;
}

interface QuestionDraft {
  readonly itemId: string;
  readonly selectedOptionIds: readonly string[];
  readonly customText: string;
}

const toggleSelection = (
  current: readonly string[],
  optionId: string,
  selectionMode: "single" | "multiple",
  options: readonly ChatQuestionOption[]
): readonly string[] => {
  if (selectionMode === "single") {
    return current.length === 1 && current[0] === optionId ? [] : [optionId];
  }
  const nextSet = new Set(current);
  if (nextSet.has(optionId)) {
    nextSet.delete(optionId);
  } else {
    nextSet.add(optionId);
  }
  return options.map((option) => option.id).filter((id) => nextSet.has(id));
};

interface QuestionOptionRowProps {
  readonly option: ChatQuestionOption;
  readonly isSelected: boolean;
  readonly selectionMode: "single" | "multiple";
  readonly disabled: boolean;
  readonly recommendedLabel: string;
  readonly onToggle: (optionId: string) => void;
}

const handleOptionKeyDown: KeyboardEventHandler<HTMLButtonElement> = (
  event
) => {
  if (
    event.key !== "ArrowDown" &&
    event.key !== "ArrowUp" &&
    event.key !== "Home" &&
    event.key !== "End"
  ) {
    return;
  }
  const listRoot = event.currentTarget.closest(
    '[data-slot="question-options"]'
  );
  if (listRoot === null) {
    return;
  }
  const optionButtons = [
    ...listRoot.querySelectorAll<HTMLElement>(
      '[data-slot="question-option"]:not([disabled])'
    ),
  ];
  const index = optionButtons.indexOf(event.currentTarget);
  if (index === -1 || optionButtons.length === 0) {
    return;
  }
  event.preventDefault();
  let next = index;
  if (event.key === "ArrowDown") {
    next = (index + 1) % optionButtons.length;
  } else if (event.key === "ArrowUp") {
    next = (index - 1 + optionButtons.length) % optionButtons.length;
  } else if (event.key === "Home") {
    next = 0;
  } else if (event.key === "End") {
    next = optionButtons.length - 1;
  }
  optionButtons[next]?.focus();
};

const QuestionOptionRow = ({
  option,
  isSelected,
  selectionMode,
  disabled,
  recommendedLabel,
  onToggle,
}: QuestionOptionRowProps) => (
  <button
    aria-pressed={isSelected}
    className={cn(
      "relative flex min-h-8 w-full min-w-0 items-start gap-2.5 rounded-lg border px-3 py-2 text-left transition-colors disabled:pointer-events-none disabled:opacity-50 pointer-coarse:min-h-11",
      isSelected
        ? "border-primary/25 bg-accent text-foreground"
        : "bg-muted/45 text-foreground hover:bg-muted border-transparent"
    )}
    data-option-id={option.id}
    data-selected={isSelected || undefined}
    data-slot="question-option"
    disabled={disabled}
    onClick={() => {
      onToggle(option.id);
    }}
    onKeyDown={handleOptionKeyDown}
    type="button"
  >
    <span
      aria-hidden="true"
      className={cn(
        "mt-0.5 flex size-4 shrink-0 items-center justify-center border transition-colors",
        selectionMode === "single" ? "rounded-full" : "rounded-sm",
        isSelected
          ? "border-primary bg-primary text-primary-foreground"
          : "border-input bg-background"
      )}
    >
      {isSelected ? (
        <HugeiconsIcon
          aria-hidden="true"
          className="size-2.5"
          icon={Tick02Icon}
          strokeWidth={2.5}
        />
      ) : null}
    </span>

    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
      <span className="flex min-w-0 flex-wrap items-center gap-1.5">
        <span className="min-w-0 text-sm leading-snug font-medium wrap-break-word">
          {option.label}
        </span>
        {option.recommended === true ? (
          <Badge variant="secondary">{recommendedLabel}</Badge>
        ) : null}
      </span>
      {option.description !== undefined && option.description.length > 0 ? (
        <span className="text-muted-foreground min-w-0 text-xs leading-relaxed wrap-break-word">
          {option.description}
        </span>
      ) : null}
    </span>
  </button>
);

interface QuestionResolvedSummaryProps {
  readonly item: ChatQuestionItem;
}

const QuestionResolvedSummary = ({ item }: QuestionResolvedSummaryProps) => {
  const optionLabelById = new Map(
    item.options.map((option) => [option.id, option.label])
  );
  const resolvedSelectedIds = item.answer?.selectedOptionIds ?? [];
  const resolvedCustomText = item.answer?.customText?.trim() ?? "";

  return (
    <CardContent
      className="flex min-w-0 flex-col gap-2"
      data-slot="question-resolved-summary"
    >
      {resolvedSelectedIds.length > 0 ? (
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          {resolvedSelectedIds.map((selectedId) => (
            <Badge key={selectedId} variant="secondary">
              {optionLabelById.get(selectedId) ?? selectedId}
            </Badge>
          ))}
        </div>
      ) : null}

      {resolvedCustomText.length > 0 ? (
        <p className="text-muted-foreground border-border border-l-2 pl-2.5 text-xs leading-relaxed wrap-break-word">
          {resolvedCustomText}
        </p>
      ) : null}
    </CardContent>
  );
};

interface QuestionPendingBodyProps {
  readonly item: ChatQuestionItem;
  readonly activeSelectedIds: readonly string[];
  readonly activeCustomText: string;
  readonly controlsDisabled: boolean;
  readonly canSubmit: boolean;
  readonly isSubmitting: boolean;
  readonly labels: QuestionCardLabels;
  readonly onToggleOption: (optionId: string) => void;
  readonly onCustomTextChange: (value: string) => void;
  readonly onSubmit: () => void;
}

const QuestionPendingBody = ({
  item,
  activeSelectedIds,
  activeCustomText,
  controlsDisabled,
  canSubmit,
  isSubmitting,
  labels,
  onToggleOption,
  onCustomTextChange,
  onSubmit,
}: QuestionPendingBodyProps) => {
  const customInputId = useId();
  const composingRef = useRef(false);
  const allowCustom = item.allowCustomText !== false;

  return (
    <>
      <CardContent className="flex min-w-0 flex-col gap-2.5">
        {item.options.length > 0 ? (
          <div
            className="flex min-w-0 flex-col gap-1.5"
            data-slot="question-options"
          >
            {item.options.map((option) => (
              <QuestionOptionRow
                disabled={controlsDisabled}
                isSelected={activeSelectedIds.includes(option.id)}
                key={option.id}
                onToggle={onToggleOption}
                option={option}
                recommendedLabel={labels.recommended}
                selectionMode={item.selectionMode}
              />
            ))}
          </div>
        ) : null}

        {allowCustom ? (
          <Input
            aria-label={labels.customInputLabel}
            className="text-[1rem] md:text-sm"
            data-slot="question-custom-input"
            disabled={controlsDisabled}
            id={customInputId}
            onChange={(event) => {
              onCustomTextChange(event.target.value);
            }}
            onCompositionEnd={() => {
              composingRef.current = false;
            }}
            onCompositionStart={() => {
              composingRef.current = true;
            }}
            onKeyDown={(event) => {
              // WebKit may dispatch Enter immediately after compositionend.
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
                onSubmit();
              }
            }}
            placeholder={item.customPlaceholder ?? labels.customPlaceholder}
            type="text"
            value={activeCustomText}
          />
        ) : null}
      </CardContent>

      <CardFooter className="flex flex-wrap items-center justify-end gap-2">
        <Button
          data-slot="question-submit"
          disabled={controlsDisabled || !canSubmit}
          onClick={onSubmit}
          size="sm"
          type="button"
          variant="default"
        >
          {isSubmitting ? labels.submitting : labels.submit}
        </Button>
      </CardFooter>
    </>
  );
};

/**
 * Structured agent clarification card supporting single-select, multi-select,
 * optional mobile-safe (`16px` floor) custom text replies, and a concise answered summary.
 */
export const QuestionCard = ({
  item,
  onSubmit,
  isSubmitting = false,
  disabled = false,
  labels: customLabels,
  className,
}: QuestionCardProps) => {
  const labels: QuestionCardLabels = {
    ...DEFAULT_QUESTION_LABELS,
    ...customLabels,
  };
  const [draft, setDraft] = useState<QuestionDraft>({
    itemId: item.id,
    selectedOptionIds: [],
    customText: "",
  });

  const activeSelectedIds =
    draft.itemId === item.id ? draft.selectedOptionIds : [];
  const activeCustomText = draft.itemId === item.id ? draft.customText : "";
  const isPending = item.status === "pending";
  const controlsDisabled = disabled || isSubmitting;
  const trimmedCustom = activeCustomText.trim();
  const canSubmit = activeSelectedIds.length > 0 || trimmedCustom.length > 0;

  const handleToggleOption = (optionId: string) => {
    if (controlsDisabled) {
      return;
    }
    setDraft((prev) => {
      const currentSelected =
        prev.itemId === item.id ? prev.selectedOptionIds : [];
      const currentCustom = prev.itemId === item.id ? prev.customText : "";
      return {
        itemId: item.id,
        selectedOptionIds: toggleSelection(
          currentSelected,
          optionId,
          item.selectionMode,
          item.options
        ),
        customText: currentCustom,
      };
    });
  };

  const handleCustomTextChange = (nextValue: string) => {
    setDraft((prev) => ({
      itemId: item.id,
      selectedOptionIds: prev.itemId === item.id ? prev.selectedOptionIds : [],
      customText: nextValue,
    }));
  };

  const handleSubmit = () => {
    if (controlsDisabled || !canSubmit) {
      return;
    }
    const answer: ChatQuestionAnswer =
      trimmedCustom.length > 0
        ? {
            selectedOptionIds: activeSelectedIds,
            customText: trimmedCustom,
          }
        : {
            selectedOptionIds: activeSelectedIds,
          };
    onSubmit?.(answer, item.id);
  };

  return (
    <Card
      aria-busy={isSubmitting || undefined}
      className={cn(
        "min-w-0",
        isPending ? "border-info/30" : "border-border",
        className
      )}
      data-question-id={item.id}
      data-selection-mode={item.selectionMode}
      data-slot="question-card"
      data-status={item.status}
      size="sm"
    >
      <CardHeader className="gap-1.5">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="text-info-foreground inline-flex shrink-0 items-center gap-1 text-xs font-medium">
            <HugeiconsIcon
              aria-hidden="true"
              className="text-info size-3.5 shrink-0"
              icon={HelpCircleIcon}
              strokeWidth={1.75}
            />
            {labels.heading}
          </span>

          {isPending ? (
            <span className="text-muted-foreground text-xs">
              {item.selectionMode === "multiple"
                ? labels.multipleHint
                : labels.singleHint}
            </span>
          ) : (
            <span
              className="border-success/25 bg-success/10 text-success-foreground ms-auto inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium"
              data-slot="question-answered-badge"
            >
              <HugeiconsIcon
                aria-hidden="true"
                className="text-success size-3.5 shrink-0"
                icon={CheckmarkCircle02Icon}
                strokeWidth={1.75}
              />
              {labels.answered}
            </span>
          )}
        </div>

        <p className="text-foreground min-w-0 text-sm leading-snug font-medium wrap-break-word">
          {item.prompt}
        </p>

        {item.description !== undefined && item.description.length > 0 ? (
          <p className="text-muted-foreground min-w-0 text-xs leading-relaxed wrap-break-word">
            {item.description}
          </p>
        ) : null}
      </CardHeader>

      {isPending ? (
        <QuestionPendingBody
          activeCustomText={activeCustomText}
          activeSelectedIds={activeSelectedIds}
          canSubmit={canSubmit}
          controlsDisabled={controlsDisabled}
          isSubmitting={isSubmitting}
          item={item}
          labels={labels}
          onCustomTextChange={handleCustomTextChange}
          onSubmit={handleSubmit}
          onToggleOption={handleToggleOption}
        />
      ) : (
        <QuestionResolvedSummary item={item} />
      )}
    </Card>
  );
};
