import { SegmentedControl } from "@maltor/ui/components/segmented-control";
import { Badge } from "@maltor/ui/components/ui/badge";
import { Button } from "@maltor/ui/components/ui/button";
import {
  MOTION_EASE_DRAWER,
  MOTION_EASE_OUT,
  MOTION_SPRING_DRAWER,
  MOTION_TIERS,
} from "@maltor/ui/motion/presets";
import { AnimatePresence, m, useReducedMotion } from "motion/react";
import { useState } from "react";

import { TokenTable } from "../shared/token-table";

const formatTierMs = (tier: { in: number; out: number }) =>
  `${Math.round(tier.in * 1000)} / ${Math.round(tier.out * 1000)}ms`;

const resolveRaceDuration = (
  prefersReduced: boolean,
  raced: boolean,
  tier: { in: number; out: number }
) => {
  if (prefersReduced) {
    return 0.01;
  }
  return raced ? tier.in : tier.out;
};

const DURATION_TRACKS = [
  {
    id: "instant",
    label: "L0 instant",
    tier: MOTION_TIERS.instant,
    ease: MOTION_EASE_OUT,
    tokens: "--motion-instant-in / --motion-instant-out",
    usage: "Buttons, inputs, and hover/focus color feedback.",
  },
  {
    id: "tooltip",
    label: "L1 tooltip",
    tier: MOTION_TIERS.tooltip,
    ease: MOTION_EASE_OUT,
    tokens: "--motion-tooltip-in / --motion-tooltip-out",
    usage: "Tooltips after 500ms hover-intent delay (instant across siblings).",
  },
  {
    id: "popover",
    label: "L1 popover",
    tier: MOTION_TIERS.popover,
    ease: MOTION_EASE_OUT,
    tokens: "--motion-popover-in / --motion-popover-out",
    usage: "Popovers, selects, and dropdown menus from trigger origin.",
  },
  {
    id: "dialog",
    label: "L2 dialog",
    tier: MOTION_TIERS.dialog,
    ease: MOTION_EASE_OUT,
    tokens: "--motion-dialog-in / --motion-dialog-out",
    usage: "Centered modals (Dialog, AlertDialog, Settings).",
  },
  {
    id: "panel",
    label: "L3 panel",
    tier: MOTION_TIERS.panel,
    ease: MOTION_EASE_DRAWER,
    tokens: "--motion-panel-in / --motion-panel-out",
    usage: "Docked sidebar, inspect, and terminal panels (--ease-drawer).",
  },
  {
    id: "sheet",
    label: "L3 sheet",
    tier: MOTION_TIERS.sheet,
    ease: MOTION_EASE_DRAWER,
    tokens: "--motion-sheet-in / --motion-sheet-out",
    usage: "Overlay edge drawers (--ease-drawer, pure edge slide).",
  },
] as const;

type DemoSegment = "overview" | "diff" | "logs";

const DurationRaceCase = () => {
  const prefersReduced = useReducedMotion() ?? false;
  const [raced, setRaced] = useState(false);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Button
            onClick={() => {
              setRaced((prev) => !prev);
            }}
            size="xs"
            type="button"
            variant="outline"
          >
            Replay Race
          </Button>
          <Badge variant="outline">
            {prefersReduced ? "Reduced motion: on" : "Reduced motion: off"}
          </Badge>
          <Badge variant="secondary">
            {raced ? "Enter (in)" : "Exit (out)"}
          </Badge>
        </div>
        <code className="text-muted-foreground font-mono text-xs">
          --ease-out-quint · cubic-bezier(0.22, 1, 0.36, 1)
        </code>
      </div>

      <div className="flex flex-col gap-2.5">
        {DURATION_TRACKS.map((track) => (
          <div className="flex flex-col gap-1" key={track.id}>
            <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-xs">
              <span className="text-foreground font-mono font-medium">
                {track.label} ({formatTierMs(track.tier)})
              </span>
              <span className="text-muted-foreground font-mono text-[11px]">
                {track.tokens}
              </span>
            </div>
            <span className="text-muted-foreground hidden text-xs sm:inline">
              {track.usage}
            </span>
            <div className="bg-muted relative h-2.5 overflow-hidden rounded-full">
              <m.div
                animate={{ scaleX: raced ? 1 : 0.14 }}
                className="bg-primary h-full origin-left rounded-full"
                initial={false}
                transition={{
                  duration: resolveRaceDuration(
                    prefersReduced,
                    raced,
                    track.tier
                  ),
                  ease: track.ease,
                }}
              />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

const SpringsAndPressCase = () => {
  const prefersReduced = useReducedMotion() ?? false;
  const [segment, setSegment] = useState<DemoSegment>("overview");
  const [panelOpen, setPanelOpen] = useState(true);
  const [tapCount, setTapCount] = useState(0);

  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
      <div className="border-border bg-card flex flex-col gap-3 rounded-xl border p-3.5">
        <div>
          <p className="text-foreground text-xs font-medium">
            Zero-Bounce Tab Spring
          </p>
          <p className="text-muted-foreground font-mono text-xs">
            MOTION_SPRING_TAB (bounce: 0)
          </p>
        </div>
        <SegmentedControl<DemoSegment>
          ariaLabel="Spring demo"
          layoutId="motion-foundation-spring-tab"
          onValueChange={setSegment}
          options={[
            { value: "overview", label: "Overview" },
            { value: "diff", label: "Diff" },
            { value: "logs", label: "Logs" },
          ]}
          size="sm"
          value={segment}
        />
      </div>

      <div className="border-border bg-card flex flex-col gap-3 rounded-xl border p-3.5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="text-foreground text-xs font-medium">Drawer Spring</p>
            <p className="text-muted-foreground font-mono text-xs">
              MOTION_SPRING_DRAWER / --ease-drawer
            </p>
          </div>
          <Button
            onClick={() => {
              setPanelOpen((prev) => !prev);
            }}
            size="xs"
            type="button"
            variant="outline"
          >
            {panelOpen ? "Hide" : "Show"}
          </Button>
        </div>
        <AnimatePresence initial={false}>
          {panelOpen ? (
            <m.div
              animate={{ opacity: 1, y: 0 }}
              className="border-border bg-muted/40 text-muted-foreground rounded-lg border px-3 py-2 text-xs"
              exit={{ opacity: 0, y: -6 }}
              initial={{ opacity: 0, y: -6 }}
              transition={
                prefersReduced ? { duration: 0.01 } : MOTION_SPRING_DRAWER
              }
            >
              Critically damped enter/exit with zero overshoot.
            </m.div>
          ) : null}
        </AnimatePresence>
      </div>

      <div className="border-border bg-card flex flex-col gap-3 rounded-xl border p-3.5">
        <div>
          <p className="text-foreground text-xs font-medium">
            Press Color & Shimmer
          </p>
          <p className="text-muted-foreground font-mono text-xs">
            {`L0 color feedback · ${formatTierMs(MOTION_TIERS.instant)} · taps: ${tapCount}`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button
            onClick={() => {
              setTapCount((prev) => prev + 1);
            }}
            size="sm"
            type="button"
            variant="secondary"
          >
            Press & Hold
          </Button>
          <span className="text-shimmer text-xs font-medium">
            Thinking across worktrees…
          </span>
        </div>
      </div>
    </div>
  );
};

export default {
  "Duration Race": () => <DurationRaceCase />,
  "Springs & Press Feedback": () => <SpringsAndPressCase />,
  "Motion Guardrails": () => (
    <TokenTable
      headers={["Surface", "Policy", "Reason"]}
      rows={[
        {
          key: "theme-switch",
          cells: [
            <span className="text-foreground font-medium" key="s">
              Theme Switching
            </span>,
            <code className="text-foreground font-mono" key="p">
              html[data-theme-switching=&quot;true&quot;]
            </code>,
            "Suppresses CSS transitions for 1 frame so surfaces flip cleanly without smear.",
          ],
        },
        {
          key: "resizing",
          cells: [
            <span className="text-foreground font-medium" key="s">
              Splitter Dragging
            </span>,
            <code className="text-foreground font-mono" key="p">
              html[data-resizing=&quot;true&quot;]
            </code>,
            "Suppresses layout transitions to 0ms so dragged splitters track the pointer 1:1.",
          ],
        },
        {
          key: "swapping",
          cells: [
            <span className="text-foreground font-medium" key="s">
              Pane Swapping
            </span>,
            <code className="text-foreground font-mono" key="p">
              [data-slot=&quot;workspace-panes&quot;][data-swapping=&quot;true&quot;]
            </code>,
            "Suppresses column transitions for one synchronous layout flush so swapped panes snap at 0ms before paint.",
          ],
        },
        {
          key: "terminal",
          cells: [
            <span className="text-foreground font-medium" key="s">
              Terminal PTY Streams
            </span>,
            <code className="text-foreground font-mono" key="p">
              Zero animation
            </code>,
            "High-throughput log output stays instantaneous and jitter-free.",
          ],
        },
        {
          key: "compositor",
          cells: [
            <span className="text-foreground font-medium" key="s">
              Animated Properties
            </span>,
            <code className="text-foreground font-mono" key="p">
              opacity / scale / translate
            </code>,
            "Overlays composite opacity, scale, and translate; docked panels lock inner width/height to avoid text reflow.",
          ],
        },
        {
          key: "reduced",
          cells: [
            <span className="text-foreground font-medium" key="s">
              Accessibility
            </span>,
            <code className="text-foreground font-mono" key="p">
              MotionConfig reducedMotion=&quot;user&quot;
            </code>,
            "Globally honors prefers-reduced-motion: reduce across CSS and springs.",
          ],
        },
      ]}
    />
  ),
};
