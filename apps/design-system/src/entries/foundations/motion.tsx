import { SegmentedControl } from "@maltor/ui/components/segmented-control";
import { Badge } from "@maltor/ui/components/ui/badge";
import { Button } from "@maltor/ui/components/ui/button";
import {
  MOTION_DURATIONS,
  MOTION_EASE_OUT,
  MOTION_PRESS_SCALE,
  MOTION_SPRING_DRAWER,
  MOTION_SPRING_SNAP,
  MOTION_SPRING_TAB,
} from "@maltor/ui/motion/presets";
import { AnimatePresence, m, useReducedMotion } from "motion/react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import type { CatalogEntry } from "../../catalog/schema";
import { DocPage } from "../../doc/page";
import { DocSection, LiveCanvas, SpecTable } from "../../doc/section";

const RACER_TRACKS = [
  {
    id: "instant",
    label: "instant",
    ms: "100ms",
    duration: MOTION_DURATIONS.instant,
  },
  {
    id: "fast",
    label: "fast",
    ms: "150ms",
    duration: MOTION_DURATIONS.fast,
  },
  {
    id: "base",
    label: "base",
    ms: "250ms",
    duration: MOTION_DURATIONS.base,
  },
  {
    id: "slow",
    label: "slow",
    ms: "350ms",
    duration: MOTION_DURATIONS.slow,
  },
] as const;

type DemoSegment = "overview" | "diff" | "logs";

interface MotionEntryProps {
  readonly entry: CatalogEntry;
}

export const MotionEntry = ({ entry }: MotionEntryProps) => {
  const { t } = useTranslation();
  const prefersReduced = useReducedMotion() ?? false;
  const [raced, setRaced] = useState(false);
  const [segment, setSegment] = useState<DemoSegment>("overview");
  const [panelOpen, setPanelOpen] = useState(true);
  const [tapCount, setTapCount] = useState(0);

  return (
    <DocPage entry={entry}>
      <DocSection
        description={t("motionDoc.racerDesc")}
        title={t("motionDoc.racerTitle")}
      >
        <LiveCanvas>
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Button
                  onClick={() => {
                    setRaced((prev) => !prev);
                  }}
                  size="sm"
                  type="button"
                >
                  {t("motionDoc.replayRace")}
                </Button>
                <Badge variant="outline">
                  {prefersReduced
                    ? t("motionDoc.reducedMotionOn")
                    : t("motionDoc.reducedMotionOff")}
                </Badge>
              </div>
              <code className="text-muted-foreground font-mono text-xs">
                cubic-bezier(0.2, 0, 0, 1)
              </code>
            </div>

            <div className="flex flex-col gap-2.5">
              {RACER_TRACKS.map((track) => (
                <div
                  className="grid grid-cols-[120px_minmax(0,1fr)] items-center gap-3"
                  key={track.id}
                >
                  <div className="flex items-baseline justify-between gap-2 font-mono text-xs">
                    <span className="text-foreground font-medium">
                      {track.label}
                    </span>
                    <span className="text-muted-foreground tabular-nums">
                      {track.ms}
                    </span>
                  </div>
                  <div className="bg-muted border-hairline relative h-7 overflow-hidden rounded-full border p-1">
                    <m.div
                      animate={{ x: raced ? "calc(100% - 2.5rem)" : "0%" }}
                      className="flex size-full items-center"
                      data-testid={`motion-racer-${track.id}`}
                      initial={false}
                      transition={{
                        duration: prefersReduced ? 0 : track.duration,
                        ease: MOTION_EASE_OUT,
                      }}
                    >
                      <span
                        aria-hidden="true"
                        className="bg-primary block h-full w-10 shrink-0 rounded-full"
                      />
                    </m.div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </LiveCanvas>
      </DocSection>

      <DocSection
        description={t("motionDoc.springDesc")}
        title={t("motionDoc.springTitle")}
      >
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <LiveCanvas>
            <div className="flex flex-col gap-3">
              <p className="text-foreground text-sm font-medium">
                {t("motionDoc.slidingPillLabel")}
              </p>
              <SegmentedControl
                ariaLabel={t("motionDoc.slidingPillLabel")}
                layoutId="motion-doc-demo-pill"
                onValueChange={setSegment}
                options={[
                  { value: "overview", label: t("motionDoc.segmentOverview") },
                  { value: "diff", label: t("motionDoc.segmentDiff") },
                  { value: "logs", label: t("motionDoc.segmentLogs") },
                ]}
                value={segment}
              />
              <p className="text-muted-foreground text-xs leading-relaxed">
                {t("motionDoc.slidingPillHint")}
              </p>
            </div>
          </LiveCanvas>

          <LiveCanvas>
            <div className="flex flex-col gap-3">
              <p className="text-foreground text-sm font-medium">
                {t("motionDoc.tactileLabel")}
              </p>
              <div className="flex flex-wrap items-center gap-3">
                <m.div
                  className="inline-flex"
                  transition={MOTION_SPRING_SNAP}
                  {...(prefersReduced
                    ? {}
                    : { whileTap: { scale: MOTION_PRESS_SCALE } })}
                >
                  <Button
                    onClick={() => {
                      setTapCount((prev) => prev + 1);
                    }}
                    type="button"
                  >
                    {t("motionDoc.pressMeButton")} ({tapCount})
                  </Button>
                </m.div>
                <Button
                  onClick={() => {
                    setPanelOpen((prev) => !prev);
                  }}
                  size="sm"
                  type="button"
                  variant="outline"
                >
                  {panelOpen
                    ? t("motionDoc.hideDisclosure")
                    : t("motionDoc.showDisclosure")}
                </Button>
              </div>
              <div className="min-h-14">
                <AnimatePresence initial={false}>
                  {panelOpen ? (
                    <m.div
                      animate={{ opacity: 1, y: 0 }}
                      className="bg-muted border-hairline text-foreground rounded-xl border px-3 py-2.5 text-xs leading-relaxed"
                      exit={
                        prefersReduced
                          ? { opacity: 0 }
                          : {
                              opacity: 0,
                              y: -2,
                              transition: {
                                duration: MOTION_DURATIONS.instant,
                                ease: MOTION_EASE_OUT,
                              },
                            }
                      }
                      initial={
                        prefersReduced ? { opacity: 0 } : { opacity: 0, y: 4 }
                      }
                      key="motion-disclosure"
                      transition={{
                        duration: prefersReduced ? 0 : MOTION_DURATIONS.fast,
                        ease: MOTION_EASE_OUT,
                      }}
                    >
                      {t("motionDoc.disclosureBody")}
                    </m.div>
                  ) : null}
                </AnimatePresence>
              </div>
            </div>
          </LiveCanvas>
        </div>
      </DocSection>

      <DocSection
        description={t("motionDoc.tokensDesc")}
        title={t("motionDoc.tokensTitle")}
      >
        <SpecTable
          headers={[
            t("doc.tableHeaders.example"),
            t("doc.tableHeaders.token"),
            t("doc.tableHeaders.usage"),
          ]}
          rows={[
            {
              key: "instant",
              cells: [
                <Badge key="v" variant="outline">
                  100ms
                </Badge>,
                <code className="font-mono" key="t">
                  --duration-instant / MOTION_DURATIONS.instant
                </code>,
                t("motionDoc.tokenUsage.instant"),
              ],
            },
            {
              key: "fast",
              cells: [
                <Badge key="v" variant="outline">
                  150ms
                </Badge>,
                <code className="font-mono" key="t">
                  --duration-fast / MOTION_DURATIONS.fast
                </code>,
                t("motionDoc.tokenUsage.fast"),
              ],
            },
            {
              key: "base",
              cells: [
                <Badge key="v" variant="outline">
                  250ms
                </Badge>,
                <code className="font-mono" key="t">
                  --duration-base / MOTION_DURATIONS.base
                </code>,
                t("motionDoc.tokenUsage.base"),
              ],
            },
            {
              key: "slow",
              cells: [
                <Badge key="v" variant="outline">
                  350ms
                </Badge>,
                <code className="font-mono" key="t">
                  --duration-slow / MOTION_DURATIONS.slow
                </code>,
                t("motionDoc.tokenUsage.slow"),
              ],
            },
            {
              key: "spring-tab",
              cells: [
                <Badge key="v" variant="secondary">
                  {`spring ${MOTION_SPRING_TAB.duration}s · bounce ${MOTION_SPRING_TAB.bounce}`}
                </Badge>,
                <code className="font-mono" key="t">
                  MOTION_SPRING_TAB
                </code>,
                t("motionDoc.tokenUsage.springTab"),
              ],
            },
            {
              key: "spring-drawer",
              cells: [
                <Badge key="v" variant="secondary">
                  {`spring ${MOTION_SPRING_DRAWER.duration}s · bounce ${MOTION_SPRING_DRAWER.bounce}`}
                </Badge>,
                <code className="font-mono" key="t">
                  MOTION_SPRING_DRAWER
                </code>,
                t("motionDoc.tokenUsage.springDrawer"),
              ],
            },
            {
              key: "press-scale",
              cells: [
                <Badge key="v" variant="secondary">
                  {`scale ${MOTION_PRESS_SCALE}`}
                </Badge>,
                <code className="font-mono" key="t">
                  MOTION_PRESS_SCALE
                </code>,
                t("motionDoc.tokenUsage.pressScale"),
              ],
            },
          ]}
        />
      </DocSection>

      <DocSection
        description={t("motionDoc.antiPatternsDesc")}
        title={t("motionDoc.antiPatternsTitle")}
      >
        <SpecTable
          headers={[
            t("motionDoc.antiTable.surface"),
            t("motionDoc.antiTable.policy"),
            t("motionDoc.antiTable.rationale"),
          ]}
          rows={[
            {
              key: "theme-switch",
              cells: [
                t("motionDoc.antiTable.themeSwitchSurface"),
                <code className="font-mono" key="p">
                  html[data-theme-switching=&quot;true&quot;]
                </code>,
                t("motionDoc.antiTable.themeSwitchReason"),
              ],
            },
            {
              key: "streaming",
              cells: [
                t("motionDoc.antiTable.streamingSurface"),
                t("motionDoc.antiTable.noTransition"),
                t("motionDoc.antiTable.streamingReason"),
              ],
            },
            {
              key: "layout-props",
              cells: [
                t("motionDoc.antiTable.layoutSurface"),
                <code className="font-mono" key="p">
                  transform / translate / opacity only
                </code>,
                t("motionDoc.antiTable.layoutReason"),
              ],
            },
            {
              key: "reduced-motion",
              cells: [
                t("motionDoc.antiTable.reducedSurface"),
                <code className="font-mono" key="p">
                  MotionConfig reducedMotion=&quot;user&quot;
                </code>,
                t("motionDoc.antiTable.reducedReason"),
              ],
            },
          ]}
        />
      </DocSection>
    </DocPage>
  );
};
