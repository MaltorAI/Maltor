"use client";

import { Button } from "@maltor/ui/components/ui/button";
import { NumberFlow } from "@maltor/ui/components/ui/number-flow";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@maltor/ui/components/ui/popover";
import { cn } from "cn";
import { useRef, useState } from "react";

const EMPTY_RATE_LIMITS: readonly ComposerRateLimit[] = [];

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
