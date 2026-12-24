import {
  Alert02Icon,
  ArrowUp02Icon,
  CheckmarkCircle02Icon,
  InformationCircleIcon,
  MultiplicationSignCircleIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Button } from "@maltor/ui/components/ui/button";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@maltor/ui/components/ui/select";
import {
  ACCENT_PRESETS,
  BUILTIN_THEME_PACKS,
  themeStore,
} from "@maltor/ui/theme";
import { cn } from "cn";
import { useState, useSyncExternalStore } from "react";

import { TokenTable } from "../shared/token-table";

type AnatomyTokenId =
  | "background"
  | "card"
  | "popover"
  | "muted"
  | "secondary"
  | "foreground"
  | "card-foreground"
  | "popover-foreground"
  | "muted-foreground"
  | "primary"
  | "primary-foreground"
  | "accent"
  | "accent-foreground"
  | "border"
  | "input"
  | "ring"
  | "focus-ring"
  | "hairline"
  | "info"
  | "info-foreground"
  | "success"
  | "success-foreground"
  | "warning"
  | "warning-foreground"
  | "destructive"
  | "destructive-foreground"
  | "sidebar"
  | "sidebar-foreground"
  | "sidebar-accent"
  | "sidebar-accent-foreground"
  | "sidebar-primary"
  | "sidebar-border"
  | "chart-1"
  | "chart-2"
  | "chart-3"
  | "chart-4"
  | "chart-5";

interface AnatomyTokenSpec {
  readonly id: AnatomyTokenId;
  readonly cssVar: string;
  readonly classes: string;
  readonly swatchClass: string;
  readonly role: string;
}

interface AnatomyTokenGroup {
  readonly label: string;
  readonly tokens: readonly AnatomyTokenSpec[];
}

const TOKEN_GROUPS: readonly AnatomyTokenGroup[] = [
  {
    label: "Surfaces",
    tokens: [
      {
        id: "background",
        cssVar: "--background",
        classes: "bg-background",
        swatchClass: "bg-background border-border border",
        role: "Main application canvas and page backdrop.",
      },
      {
        id: "card",
        cssVar: "--card",
        classes: "bg-card",
        swatchClass: "bg-card border-border border",
        role: "Elevated cards, chat containers, and composer input well.",
      },
      {
        id: "popover",
        cssVar: "--popover",
        classes: "bg-popover",
        swatchClass: "bg-popover border-border border shadow-2xs",
        role: "Floating menus, dropdown lists, tooltips, and toast overlays.",
      },
      {
        id: "muted",
        cssVar: "--muted",
        classes: "bg-muted",
        swatchClass: "bg-muted border-border border",
        role: "Subtle recessed fills like composer outer tray and pill tracks.",
      },
      {
        id: "secondary",
        cssVar: "--secondary",
        classes: "bg-secondary / text-secondary-foreground",
        swatchClass: "bg-secondary border-border border",
        role: "Neutral secondary buttons and supporting chips.",
      },
    ],
  },
  {
    label: "Text",
    tokens: [
      {
        id: "foreground",
        cssVar: "--foreground",
        classes: "text-foreground",
        swatchClass: "bg-foreground",
        role: "Primary body text, headings, and crisp icons on canvas.",
      },
      {
        id: "card-foreground",
        cssVar: "--card-foreground",
        classes: "text-card-foreground",
        swatchClass: "bg-card-foreground",
        role: "Primary readable text inside cards and chat messages.",
      },
      {
        id: "popover-foreground",
        cssVar: "--popover-foreground",
        classes: "text-popover-foreground",
        swatchClass: "bg-popover-foreground",
        role: "Primary text inside floating menus and popovers.",
      },
      {
        id: "muted-foreground",
        cssVar: "--muted-foreground",
        classes: "text-muted-foreground",
        swatchClass: "bg-muted-foreground",
        role: "Timestamps, metadata, placeholders, and helper copy (>= 4.5:1).",
      },
    ],
  },
  {
    label: "Primary & Accent",
    tokens: [
      {
        id: "primary",
        cssVar: "--primary",
        classes: "bg-primary",
        swatchClass: "bg-primary",
        role: "Main action color (send, confirm, active switch) — overridden by Accent picker.",
      },
      {
        id: "primary-foreground",
        cssVar: "--primary-foreground",
        classes: "text-primary-foreground",
        swatchClass: "bg-primary-foreground border-border border",
        role: "High-contrast label text rendered on top of --primary fills.",
      },
      {
        id: "accent",
        cssVar: "--accent",
        classes: "bg-accent",
        swatchClass: "bg-accent border-border border",
        role: "Hover and selected subtle fill for rows/menus — NOT the brand accent color.",
      },
      {
        id: "accent-foreground",
        cssVar: "--accent-foreground",
        classes: "text-accent-foreground",
        swatchClass: "bg-accent-foreground",
        role: "Text rendered on top of --accent hover/selected surfaces.",
      },
    ],
  },
  {
    label: "Borders & Focus",
    tokens: [
      {
        id: "border",
        cssVar: "--border",
        classes: "border-border",
        swatchClass: "bg-border",
        role: "Default structural divider and card perimeter color.",
      },
      {
        id: "input",
        cssVar: "--input",
        classes: "border-input",
        swatchClass: "bg-input",
        role: "Resting boundary for text inputs, textareas, and select triggers.",
      },
      {
        id: "ring",
        cssVar: "--ring",
        classes: "ring-ring / border-ring",
        swatchClass: "bg-ring",
        role: "Neutral focus outline base token for resizable handles and controls.",
      },
      {
        id: "focus-ring",
        cssVar: "--color-focus-ring",
        classes: "focus-ring / outline-focus-ring",
        swatchClass: "bg-focus-ring",
        role: "Refined 40% foreground mix for crisp keyboard focus rings.",
      },
      {
        id: "hairline",
        cssVar: "--hairline",
        classes: "border-hairline (--default-border-width)",
        swatchClass: "border-foreground/40 bg-background border-2",
        role: "True Retina subpixel border width (1px @ 1x, 0.5px @ 2x, 0.333px @ 3x).",
      },
    ],
  },
  {
    label: "Statuses",
    tokens: [
      {
        id: "info",
        cssVar: "--info",
        classes: "bg-info / text-info / bg-info/10",
        swatchClass: "bg-info",
        role: "Informational icons, progress dots, and /10 or /25 tinted fills/borders.",
      },
      {
        id: "info-foreground",
        cssVar: "--info-foreground",
        classes: "text-info-foreground",
        swatchClass: "bg-info-foreground",
        role: "Accessible (>= 4.5:1) blue status text on cards and bg-info/10.",
      },
      {
        id: "success",
        cssVar: "--success",
        classes: "bg-success / text-success / bg-success/10",
        swatchClass: "bg-success",
        role: "Healthy/completed icons, status dots, and subtle tint base.",
      },
      {
        id: "success-foreground",
        cssVar: "--success-foreground",
        classes: "text-success-foreground",
        swatchClass: "bg-success-foreground",
        role: "Accessible (>= 4.5:1) green text for diffs, checks, and badges.",
      },
      {
        id: "warning",
        cssVar: "--warning",
        classes: "bg-warning / text-warning / bg-warning/10",
        swatchClass: "bg-warning",
        role: "Approval-needed icons, dots, and subtle amber tint base.",
      },
      {
        id: "warning-foreground",
        cssVar: "--warning-foreground",
        classes: "text-warning-foreground",
        swatchClass: "bg-warning-foreground",
        role: "Accessible (>= 4.5:1) amber text on cards and bg-warning/10.",
      },
      {
        id: "destructive",
        cssVar: "--destructive",
        classes: "bg-destructive/10 / text-destructive",
        swatchClass: "bg-destructive",
        role: "Error icons, invalid fields, and destructive action triggers.",
      },
      {
        id: "destructive-foreground",
        cssVar: "--destructive-foreground",
        classes: "text-destructive-foreground",
        swatchClass: "bg-destructive-foreground",
        role: "Accessible (>= 4.5:1) red text on banners, diffs, and bg-destructive/10.",
      },
    ],
  },
  {
    label: "Sidebar",
    tokens: [
      {
        id: "sidebar",
        cssVar: "--sidebar",
        classes: "bg-sidebar",
        swatchClass: "bg-sidebar border-border border",
        role: "Docked navigation rail backdrop subtly offset from main canvas.",
      },
      {
        id: "sidebar-foreground",
        cssVar: "--sidebar-foreground",
        classes: "text-sidebar-foreground",
        swatchClass: "bg-sidebar-foreground",
        role: "Navigation labels and icons inside the sidebar rail.",
      },
      {
        id: "sidebar-accent",
        cssVar: "--sidebar-accent",
        classes: "bg-sidebar-accent",
        swatchClass: "bg-sidebar-accent border-border border",
        role: "Active and hovered navigation row fill inside the sidebar.",
      },
      {
        id: "sidebar-accent-foreground",
        cssVar: "--sidebar-accent-foreground",
        classes: "text-sidebar-accent-foreground",
        swatchClass: "bg-sidebar-accent-foreground",
        role: "Text and icon color for the selected sidebar item.",
      },
      {
        id: "sidebar-primary",
        cssVar: "--sidebar-primary",
        classes: "bg-sidebar-primary (aliases --primary)",
        swatchClass: "bg-sidebar-primary",
        role: "Primary badge/action inside sidebar; inherits --primary unless overridden.",
      },
      {
        id: "sidebar-border",
        cssVar: "--sidebar-border",
        classes: "border-sidebar-border (aliases --border)",
        swatchClass: "bg-sidebar-border",
        role: "Sidebar divider line; inherits --border unless overridden.",
      },
    ],
  },
  {
    label: "Charts",
    tokens: [
      {
        id: "chart-1",
        cssVar: "--chart-1",
        classes: "bg-chart-1",
        swatchClass: "bg-chart-1",
        role: "Series 1 (blue) for token usage and latency analytics.",
      },
      {
        id: "chart-2",
        cssVar: "--chart-2",
        classes: "bg-chart-2",
        swatchClass: "bg-chart-2",
        role: "Series 2 (emerald) for completed runs and cache hits.",
      },
      {
        id: "chart-3",
        cssVar: "--chart-3",
        classes: "bg-chart-3",
        swatchClass: "bg-chart-3",
        role: "Series 3 (amber) for queued work and wait latency.",
      },
      {
        id: "chart-4",
        cssVar: "--chart-4",
        classes: "bg-chart-4",
        swatchClass: "bg-chart-4",
        role: "Series 4 (violet) for reasoning and tool-call share.",
      },
      {
        id: "chart-5",
        cssVar: "--chart-5",
        classes: "bg-chart-5",
        swatchClass: "bg-chart-5",
        role: "Series 5 (rose) for retries and error rate.",
      },
    ],
  },
];

const TOKEN_LOOKUP = new Map<AnatomyTokenId, AnatomyTokenSpec>(
  TOKEN_GROUPS.flatMap((group) => group.tokens.map((spec) => [spec.id, spec]))
);

const CONTRAST_GUARDRAILS = [
  {
    key: "body",
    pair: "foreground / background · card-foreground / card · popover-foreground / popover",
    minimum: "4.5:1",
    rule: "All body copy and primary labels across main canvas and floating layers.",
  },
  {
    key: "muted",
    pair: "muted-foreground / background, card, popover, muted, sidebar, accent, secondary",
    minimum: "4.5:1",
    rule: "Secondary metadata, timestamps, and helper copy stay legible on every surface.",
  },
  {
    key: "primary",
    pair: "primary-foreground / primary (including every Accent preset)",
    minimum: "4.5:1",
    rule: "Primary action button text maintains AA readability across light and dark accents.",
  },
  {
    key: "status",
    pair: "info / success / warning / destructive-foreground on surfaces & /10 tints",
    minimum: "4.5:1",
    rule: "Status banner and badge text stays readable; subtle borders & surface fills are exempt.",
  },
] as const;

interface PreviewRegionSelection {
  readonly label: string;
  readonly tokens: readonly AnatomyTokenId[];
}

const ThemePackToolbar = () => {
  const snapshot = useSyncExternalStore(
    themeStore.subscribe,
    themeStore.getSnapshot
  );

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Select
        onValueChange={(nextValue) => {
          if (typeof nextValue === "string") {
            themeStore.setActivePack(nextValue);
          }
        }}
        value={snapshot.activePack.id}
      >
        <SelectTrigger
          aria-label="Theme pack"
          className="w-48"
          data-testid="local-theme-pack-select"
          size="sm"
        >
          <SelectValue>{snapshot.activePack.name}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            {BUILTIN_THEME_PACKS.map((pack) => (
              <SelectItem key={pack.id} value={pack.id}>
                {pack.name}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>

      <Select
        onValueChange={(nextValue) => {
          if (typeof nextValue === "string") {
            themeStore.setAccent(nextValue);
          }
        }}
        value={snapshot.accentId}
      >
        <SelectTrigger
          aria-label="Accent color preset"
          className="w-34"
          data-testid="local-accent-select"
          size="sm"
        >
          <SelectValue>
            {ACCENT_PRESETS.find((item) => item.id === snapshot.accentId)
              ?.name ?? snapshot.accentId}
          </SelectValue>
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            {ACCENT_PRESETS.map((preset) => (
              <SelectItem key={preset.id} value={preset.id}>
                {preset.id === "theme" ? "Accent: Theme" : preset.name}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
    </div>
  );
};

const resolveActiveTokens = (
  hoveredToken: AnatomyTokenId | null,
  hoveredRegion: PreviewRegionSelection | null,
  lockedToken: AnatomyTokenId | null,
  lockedRegion: PreviewRegionSelection | null
): ReadonlySet<AnatomyTokenId> => {
  if (hoveredToken !== null) {
    return new Set([hoveredToken]);
  }
  if (hoveredRegion !== null) {
    return new Set(hoveredRegion.tokens);
  }
  if (lockedToken !== null) {
    return new Set([lockedToken]);
  }
  if (lockedRegion === null) {
    return new Set();
  }
  return new Set(lockedRegion.tokens);
};

const getTokenRowTone = (isActive: boolean, hasSelection: boolean): string => {
  if (isActive) {
    return "bg-accent text-accent-foreground";
  }
  if (hasSelection) {
    return "bg-card/60 text-foreground/80 hover:bg-muted/50";
  }
  return "bg-card text-foreground hover:bg-muted/50";
};

interface AnatomyInspectorCaptionProps {
  readonly inspectedTokenSpec: AnatomyTokenSpec | undefined;
  readonly activeRegionSummary: PreviewRegionSelection | null;
  readonly onPinToken: (tokenId: AnatomyTokenId) => void;
}

const AnatomyInspectorCaption = ({
  inspectedTokenSpec,
  activeRegionSummary,
  onPinToken,
}: AnatomyInspectorCaptionProps) => {
  if (inspectedTokenSpec !== undefined) {
    return (
      <>
        <div className="flex flex-wrap items-center gap-2">
          <span
            aria-hidden="true"
            className={cn(
              "size-3 shrink-0 rounded-full",
              inspectedTokenSpec.swatchClass
            )}
          />
          <code className="text-foreground font-mono font-semibold">
            {inspectedTokenSpec.cssVar}
          </code>
          <span className="text-muted-foreground font-mono">
            {inspectedTokenSpec.classes}
          </span>
        </div>
        <p className="text-muted-foreground">{inspectedTokenSpec.role}</p>
      </>
    );
  }
  if (activeRegionSummary !== null) {
    return (
      <>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-foreground font-medium">
            {activeRegionSummary.label}:
          </span>
          {activeRegionSummary.tokens.map((tokenId) => {
            const spec = TOKEN_LOOKUP.get(tokenId);
            return (
              <button
                className="focus-ring bg-card border-border text-foreground hover:bg-accent inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 font-mono text-xs"
                key={tokenId}
                onClick={() => {
                  onPinToken(tokenId);
                }}
                type="button"
              >
                {spec === undefined ? null : (
                  <span
                    aria-hidden="true"
                    className={cn(
                      "size-2 shrink-0 rounded-full",
                      spec.swatchClass
                    )}
                  />
                )}
                {`--${tokenId}`}
              </button>
            );
          })}
        </div>
        <p className="text-muted-foreground">
          Click any token chip to pin its usage across the whole preview.
        </p>
      </>
    );
  }
  return (
    <p className="text-muted-foreground">
      Hover a token on the right or an element in the mini-workspace to
      highlight every consumer bidirectionally.
    </p>
  );
};

const InteractiveTokenAnatomyMap = () => {
  const [lockedToken, setLockedToken] = useState<AnatomyTokenId | null>(null);
  const [hoveredToken, setHoveredToken] = useState<AnatomyTokenId | null>(null);
  const [hoveredRegion, setHoveredRegion] =
    useState<PreviewRegionSelection | null>(null);
  const [lockedRegion, setLockedRegion] =
    useState<PreviewRegionSelection | null>(null);

  const activeTokens = resolveActiveTokens(
    hoveredToken,
    hoveredRegion,
    lockedToken,
    lockedRegion
  );

  const hasSelection = activeTokens.size > 0;

  const isHighlighted = (tokens: readonly AnatomyTokenId[]): boolean =>
    tokens.some((token) => activeTokens.has(token));

  const ringClassFor = (tokens: readonly AnatomyTokenId[]): string =>
    isHighlighted(tokens)
      ? "ring-2 ring-primary ring-offset-2 ring-offset-background z-10"
      : "";

  const bindRegion = (label: string, tokens: readonly AnatomyTokenId[]) => ({
    onMouseEnter: () => {
      setHoveredRegion({ label, tokens });
    },
    onMouseLeave: () => {
      setHoveredRegion((current) =>
        current?.label === label ? null : current
      );
    },
    onFocus: () => {
      setHoveredRegion({ label, tokens });
    },
    onBlur: () => {
      setHoveredRegion((current) =>
        current?.label === label ? null : current
      );
    },
    onClick: () => {
      setLockedToken(null);
      setLockedRegion((current) =>
        current?.label === label ? null : { label, tokens }
      );
    },
  });

  const activeSingleToken =
    hoveredToken ?? (hoveredRegion === null ? lockedToken : null);
  const activeRegionSummary =
    hoveredToken === null ? (hoveredRegion ?? lockedRegion) : null;
  const inspectedTokenSpec =
    activeSingleToken === null
      ? undefined
      : TOKEN_LOOKUP.get(activeSingleToken);

  return (
    <div
      className="grid grid-cols-1 items-start gap-8 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]"
      data-testid="token-anatomy-map"
    >
      {/* Left: Live Mini-Maltor Workspace Preview */}
      <div className="flex min-w-0 flex-col gap-3 xl:sticky xl:top-6">
        <div className="flex items-center justify-between gap-2">
          <p className="text-muted-foreground text-xs">
            Hover or click any surface or control to inspect its tokens.
          </p>
          {lockedToken !== null || lockedRegion !== null ? (
            <Button
              onClick={() => {
                setLockedToken(null);
                setLockedRegion(null);
              }}
              size="xs"
              type="button"
              variant="ghost"
            >
              Clear pin
            </Button>
          ) : null}
        </div>

        {/* Mini Workspace Frame */}
        <div
          className={cn(
            "border-border bg-background relative grid min-h-112 grid-cols-1 overflow-hidden rounded-2xl border shadow-2xs transition-shadow sm:grid-cols-[172px_minmax(0,1fr)]",
            ringClassFor(["background", "border", "hairline"])
          )}
        >
          {/* Mini Sidebar */}
          <div
            className={cn(
              "bg-sidebar text-sidebar-foreground border-sidebar-border flex flex-col justify-between gap-3 border-b p-2.5 sm:border-r sm:border-b-0",
              ringClassFor(["sidebar", "sidebar-border"])
            )}
          >
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-1 px-1 py-0.5">
                <button
                  className={cn(
                    "focus-ring text-sidebar-foreground rounded px-1 py-0.5 text-left text-xs font-semibold transition-shadow",
                    ringClassFor(["sidebar", "sidebar-foreground"])
                  )}
                  type="button"
                  {...bindRegion("Sidebar Surface & Header", [
                    "sidebar",
                    "sidebar-foreground",
                    "sidebar-border",
                  ])}
                >
                  Maltor
                </button>
                <button
                  className={cn(
                    "focus-ring bg-sidebar-primary text-sidebar-primary-foreground rounded-md px-1.5 py-0.5 text-xs font-medium transition-shadow",
                    ringClassFor([
                      "sidebar-primary",
                      "primary",
                      "primary-foreground",
                    ])
                  )}
                  type="button"
                  {...bindRegion("Sidebar Primary Badge", [
                    "sidebar-primary",
                    "primary",
                    "primary-foreground",
                  ])}
                >
                  New
                </button>
              </div>

              <button
                className={cn(
                  "focus-ring bg-sidebar-accent text-sidebar-accent-foreground flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-xs font-medium transition-shadow",
                  ringClassFor(["sidebar-accent", "sidebar-accent-foreground"])
                )}
                type="button"
                {...bindRegion("Active Sidebar Item", [
                  "sidebar-accent",
                  "sidebar-accent-foreground",
                ])}
              >
                <span className="truncate">Visual Tokens</span>
                <span className="bg-info size-1.5 shrink-0 rounded-full" />
              </button>

              <button
                className={cn(
                  "focus-ring text-sidebar-foreground hover:bg-sidebar-accent flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-xs transition-shadow",
                  ringClassFor(["sidebar", "sidebar-foreground"])
                )}
                type="button"
                {...bindRegion("Idle Sidebar Row", [
                  "sidebar",
                  "sidebar-foreground",
                ])}
              >
                <span className="truncate">Worktree Pool</span>
                <span className="text-muted-foreground font-mono text-xs tabular-nums">
                  2m
                </span>
              </button>
            </div>

            {/* Mini Chart Summary inside Sidebar Footer */}
            <div className="border-sidebar-border border-t pt-2.5">
              <p className="text-muted-foreground mb-1.5 px-1 text-xs">
                Token Mix
              </p>
              <div className="flex h-10 items-end gap-1.5 px-1">
                {(
                  [
                    { id: "chart-1", height: "h-9", cls: "bg-chart-1" },
                    { id: "chart-2", height: "h-7", cls: "bg-chart-2" },
                    { id: "chart-3", height: "h-5", cls: "bg-chart-3" },
                    { id: "chart-4", height: "h-8", cls: "bg-chart-4" },
                    { id: "chart-5", height: "h-4", cls: "bg-chart-5" },
                  ] as const
                ).map((bar) => (
                  <button
                    aria-label={`Inspect --${bar.id}`}
                    className={cn(
                      "focus-ring flex-1 rounded-xs transition-shadow",
                      bar.height,
                      bar.cls,
                      ringClassFor([bar.id])
                    )}
                    key={bar.id}
                    type="button"
                    {...bindRegion(`Chart Series (${bar.id})`, [bar.id])}
                  />
                ))}
              </div>
            </div>
          </div>

          {/* Mini Main Workspace */}
          <div className="bg-background flex min-w-0 flex-col justify-between gap-3 p-3.5">
            {/* Header + Subpixel Divider */}
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <button
                  className={cn(
                    "focus-ring text-foreground rounded px-1 py-0.5 text-left text-sm font-semibold transition-shadow",
                    ringClassFor(["background", "foreground"])
                  )}
                  type="button"
                  {...bindRegion("Canvas Header", ["background", "foreground"])}
                >
                  Session #42
                </button>
                <button
                  className={cn(
                    "focus-ring text-muted-foreground rounded px-1 py-0.5 font-mono text-xs transition-shadow",
                    ringClassFor(["muted-foreground"])
                  )}
                  type="button"
                  {...bindRegion("Muted Metadata", ["muted-foreground"])}
                >
                  feat/ui-tokens
                </button>
              </div>
              <button
                className={cn(
                  "focus-ring border-border border-hairline w-full border-t py-1 text-left transition-shadow",
                  ringClassFor(["border", "hairline"])
                )}
                type="button"
                {...bindRegion("Subpixel Hairline Divider", [
                  "border",
                  "hairline",
                ])}
              >
                <span className="text-muted-foreground font-mono text-xs">
                  border-border · --hairline
                </span>
              </button>
            </div>

            {/* Chat Card + Status Badges + Popover Preview */}
            <div
              className={cn(
                "bg-card text-card-foreground border-border flex flex-col gap-3 rounded-xl border p-3 transition-shadow",
                ringClassFor(["card", "card-foreground", "border"])
              )}
            >
              <div className="flex items-start justify-between gap-2">
                <button
                  className={cn(
                    "focus-ring text-card-foreground rounded text-left text-xs leading-relaxed transition-shadow",
                    ringClassFor(["card", "card-foreground"])
                  )}
                  type="button"
                  {...bindRegion("Chat Card Message", [
                    "card",
                    "card-foreground",
                  ])}
                >
                  Updated neutral surfaces, consolidated status tokens to 8
                  primitives, and layered Accent after ThemePack.
                </button>
                <button
                  className={cn(
                    "focus-ring bg-popover text-popover-foreground border-border shrink-0 rounded-md border px-2 py-1 text-xs shadow-xs transition-shadow",
                    ringClassFor(["popover", "popover-foreground", "border"])
                  )}
                  type="button"
                  {...bindRegion("Floating Popover / Menu", [
                    "popover",
                    "popover-foreground",
                    "border",
                  ])}
                >
                  Menu
                </button>
              </div>

              {/* 4 Status Badges */}
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  className={cn(
                    "focus-ring border-info/25 bg-info/10 text-info-foreground inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium transition-shadow",
                    ringClassFor(["info", "info-foreground"])
                  )}
                  type="button"
                  {...bindRegion("Info Badge", ["info", "info-foreground"])}
                >
                  <HugeiconsIcon
                    aria-hidden="true"
                    className="text-info size-3"
                    icon={InformationCircleIcon}
                    strokeWidth={2}
                  />
                  Syncing
                </button>

                <button
                  className={cn(
                    "focus-ring border-success/25 bg-success/10 text-success-foreground inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium transition-shadow",
                    ringClassFor(["success", "success-foreground"])
                  )}
                  type="button"
                  {...bindRegion("Success Badge", [
                    "success",
                    "success-foreground",
                  ])}
                >
                  <HugeiconsIcon
                    aria-hidden="true"
                    className="text-success size-3"
                    icon={CheckmarkCircle02Icon}
                    strokeWidth={2}
                  />
                  Passed
                </button>

                <button
                  className={cn(
                    "focus-ring border-warning/25 bg-warning/10 text-warning-foreground inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium transition-shadow",
                    ringClassFor(["warning", "warning-foreground"])
                  )}
                  type="button"
                  {...bindRegion("Warning Badge", [
                    "warning",
                    "warning-foreground",
                  ])}
                >
                  <HugeiconsIcon
                    aria-hidden="true"
                    className="text-warning size-3"
                    icon={Alert02Icon}
                    strokeWidth={2}
                  />
                  Approve
                </button>

                <button
                  className={cn(
                    "focus-ring border-destructive/25 bg-destructive/10 text-destructive-foreground inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium transition-shadow",
                    ringClassFor(["destructive", "destructive-foreground"])
                  )}
                  type="button"
                  {...bindRegion("Destructive Badge", [
                    "destructive",
                    "destructive-foreground",
                  ])}
                >
                  <HugeiconsIcon
                    aria-hidden="true"
                    className="text-destructive size-3"
                    icon={MultiplicationSignCircleIcon}
                    strokeWidth={2}
                  />
                  Failed
                </button>
              </div>
            </div>

            {/* Action Buttons + Focus Ring Demo */}
            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                className={ringClassFor(["primary", "primary-foreground"])}
                size="xs"
                type="button"
                {...bindRegion("Primary Action Button", [
                  "primary",
                  "primary-foreground",
                ])}
              >
                Primary
              </Button>
              <Button
                className={ringClassFor(["secondary"])}
                size="xs"
                type="button"
                variant="secondary"
                {...bindRegion("Secondary Button", ["secondary"])}
              >
                Secondary
              </Button>
              <button
                className={cn(
                  "focus-ring bg-accent text-accent-foreground border-border inline-flex h-6 items-center rounded-md border px-2 text-xs font-medium transition-shadow",
                  ringClassFor(["accent", "accent-foreground", "border"])
                )}
                type="button"
                {...bindRegion("Hover / Selected Accent Fill", [
                  "accent",
                  "accent-foreground",
                  "border",
                ])}
              >
                Hover / Selected
              </button>
              <Button
                className={ringClassFor(["destructive"])}
                size="xs"
                type="button"
                variant="destructive"
                {...bindRegion("Destructive Button", ["destructive"])}
              >
                Delete
              </Button>
              <button
                className={cn(
                  "bg-card text-foreground border-ring outline-focus-ring ring-focus-ring/45 inline-flex h-6 items-center rounded-md border px-2 text-xs font-medium ring-2 outline-1 outline-offset-0 transition-shadow outline-solid",
                  ringClassFor(["ring", "focus-ring"])
                )}
                type="button"
                {...bindRegion("Keyboard Focus Ring", ["ring", "focus-ring"])}
              >
                Focus Ring
              </button>
            </div>

            {/* Mini Composer Tray + Input Well */}
            <div
              className={cn(
                "bg-muted rounded-xl p-1 transition-shadow",
                ringClassFor(["muted"])
              )}
            >
              <div
                className={cn(
                  "bg-card border-input flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2 transition-shadow",
                  ringClassFor(["card", "input"])
                )}
              >
                <button
                  className={cn(
                    "focus-ring text-muted-foreground min-w-0 flex-1 truncate rounded text-left text-xs transition-shadow",
                    ringClassFor(["input", "card", "muted-foreground", "muted"])
                  )}
                  type="button"
                  {...bindRegion("Composer Input Well", [
                    "muted",
                    "card",
                    "input",
                    "muted-foreground",
                  ])}
                >
                  Ask Maltor to plan or inspect…
                </button>
                <Button
                  aria-label="Inspect primary send button"
                  className={ringClassFor(["primary", "primary-foreground"])}
                  size="icon-xs"
                  type="button"
                  {...bindRegion("Composer Send (Primary)", [
                    "primary",
                    "primary-foreground",
                  ])}
                >
                  <HugeiconsIcon
                    aria-hidden="true"
                    className="size-3.5"
                    icon={ArrowUp02Icon}
                    strokeWidth={2}
                  />
                </Button>
              </div>
            </div>
          </div>
        </div>

        {/* Live Inspector Caption Bar */}
        <div
          className="border-border bg-muted/30 flex min-h-14 flex-col justify-center gap-1 rounded-xl border px-3.5 py-2.5 text-xs"
          data-testid="anatomy-inspector-caption"
        >
          <AnatomyInspectorCaption
            activeRegionSummary={activeRegionSummary}
            inspectedTokenSpec={inspectedTokenSpec}
            onPinToken={(tokenId) => {
              setLockedRegion(null);
              setLockedToken(tokenId);
            }}
          />
        </div>
      </div>

      {/* Right: Grouped Interactive Token Directory */}
      <div className="flex min-w-0 flex-col gap-5">
        {TOKEN_GROUPS.map((group) => (
          <div className="flex flex-col gap-1.5" key={group.label}>
            <h3 className="text-muted-foreground px-1 text-xs font-medium tracking-wide uppercase">
              {group.label}
            </h3>
            <div className="border-border divide-border divide-y overflow-hidden rounded-xl border">
              {group.tokens.map((spec) => {
                const isActive = activeTokens.has(spec.id);
                const isPinned = lockedToken === spec.id;
                return (
                  <button
                    aria-labelledby={`token-row-label-${spec.id}`}
                    aria-pressed={isPinned}
                    className={cn(
                      "focus-ring flex w-full items-start gap-3 px-3 py-2 text-left transition-colors",
                      getTokenRowTone(isActive, hasSelection)
                    )}
                    data-token-row={spec.id}
                    key={spec.id}
                    onBlur={() => {
                      setHoveredToken((current) =>
                        current === spec.id ? null : current
                      );
                    }}
                    onClick={() => {
                      setLockedRegion(null);
                      setLockedToken((current) =>
                        current === spec.id ? null : spec.id
                      );
                    }}
                    onFocus={() => {
                      setHoveredToken(spec.id);
                    }}
                    onMouseEnter={() => {
                      setHoveredToken(spec.id);
                    }}
                    onMouseLeave={() => {
                      setHoveredToken((current) =>
                        current === spec.id ? null : current
                      );
                    }}
                    type="button"
                  >
                    <span
                      aria-hidden="true"
                      className={cn(
                        "mt-0.5 size-4 shrink-0 rounded-md",
                        spec.swatchClass
                      )}
                    />
                    <span
                      className="flex min-w-0 flex-1 flex-col gap-0.5"
                      id={`token-row-label-${spec.id}`}
                    >
                      <span className="flex flex-wrap items-baseline justify-between gap-x-2">
                        <code className="font-mono text-xs font-semibold">
                          {spec.cssVar}
                        </code>
                        <span className="text-muted-foreground truncate font-mono text-xs">
                          {spec.classes}
                        </span>
                      </span>
                      <span className="text-muted-foreground text-xs leading-snug">
                        {spec.role}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

export const toolbar = () => <ThemePackToolbar />;

export default {
  "Token Anatomy Map": () => <InteractiveTokenAnatomyMap />,

  "Contrast Baseline": () => (
    <TokenTable
      headers={["Text Pairing", "Minimum", "Guardrail"]}
      rows={CONTRAST_GUARDRAILS.map((item) => ({
        key: item.key,
        cells: [
          <code className="text-foreground font-mono" key="pair">
            {item.pair}
          </code>,
          <span className="text-foreground font-mono font-medium" key="min">
            {item.minimum}
          </span>,
          item.rule,
        ],
      }))}
    />
  ),
};
