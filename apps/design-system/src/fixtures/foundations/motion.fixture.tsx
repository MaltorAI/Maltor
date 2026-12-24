import { SegmentedControl } from "@maltor/ui/components/segmented-control";
import { Badge } from "@maltor/ui/components/ui/badge";
import { Button } from "@maltor/ui/components/ui/button";
import {
  MOTION_DURATIONS,
  MOTION_EASE_OUT,
  MOTION_PRESS_SCALE,
  MOTION_SPRING_DRAWER,
  MOTION_SPRING_SNAP,
} from "@maltor/ui/motion/presets";
import { AnimatePresence, m, useReducedMotion } from "motion/react";
import { useState } from "react";

import { TokenTable } from "../shared/token-table";

const DURATION_TRACKS = [
  {
    id: "instant",
    label: "instant",
    ms: "100ms",
    duration: MOTION_DURATIONS.instant,
    usage: "Hover color shifts, press release, and quick popover exits.",
  },
  {
    id: "fast",
    label: "fast",
    ms: "150ms",
    duration: MOTION_DURATIONS.fast,
    usage: "Tooltips, popovers, selects, and compact disclosures.",
  },
  {
    id: "base",
    label: "base",
    ms: "250ms",
    duration: MOTION_DURATIONS.base,
    usage: "Dialogs and medium-sized layout transitions.",
  },
  {
    id: "slow",
    label: "slow",
    ms: "350ms",
    duration: MOTION_DURATIONS.slow,
    usage: "Edge sheets and full-height drawer slides.",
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
        </div>
        <code className="text-muted-foreground font-mono text-xs">
          --ease-out-quint · cubic-bezier(0.22, 1, 0.36, 1)
        </code>
      </div>

      <div className="flex flex-col gap-2.5">
        {DURATION_TRACKS.map((track) => (
          <div className="flex flex-col gap-1" key={track.id}>
            <div className="flex items-center justify-between text-xs">
              <span className="text-foreground font-mono font-medium">
                {track.label} ({track.ms})
              </span>
              <span className="text-muted-foreground hidden sm:inline">
                {track.usage}
              </span>
            </div>
            <div className="bg-muted relative h-2.5 overflow-hidden rounded-full">
              <m.div
                animate={{ scaleX: raced ? 1 : 0.14 }}
                className="bg-primary h-full origin-left rounded-full"
                initial={false}
                transition={{
                  duration: prefersReduced ? 0.01 : track.duration,
                  ease: MOTION_EASE_OUT,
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
            Press Scale & Shimmer
          </p>
          <p className="text-muted-foreground font-mono text-xs">
            active:scale-[0.97] · taps: {tapCount}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <m.div
            className="inline-block"
            transition={
              prefersReduced ? { duration: 0.01 } : MOTION_SPRING_SNAP
            }
            whileTap={{ scale: prefersReduced ? 1 : MOTION_PRESS_SCALE }}
          >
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
          </m.div>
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
              transform / opacity only
            </code>,
            "Avoids width/height/top/left layout thrashing during transitions.",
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
