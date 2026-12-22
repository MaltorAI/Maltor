import {
  ArrowDown01Icon,
  ArrowRight01Icon,
  Clock01Icon,
  CommandIcon,
  File01Icon,
  Folder01Icon,
  GitBranchIcon,
  Home01Icon,
  Layers01Icon,
  MoreHorizontalIcon,
  RulerIcon,
  Settings01Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { SegmentedControl } from "@maltor/ui/components/segmented-control";
import { Badge } from "@maltor/ui/components/ui/badge";
import { Button } from "@maltor/ui/components/ui/button";
import { Label } from "@maltor/ui/components/ui/label";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@maltor/ui/components/ui/select";
import { Switch } from "@maltor/ui/components/ui/switch";
import { toast } from "@maltor/ui/components/ui/toast";
import type { ResolvedSidebarDensity } from "@maltor/ui/layouts/sidebar-rail";
import {
  SidebarBranch,
  SidebarChildItem,
  SidebarGroup,
  SidebarItem,
  SidebarRail,
} from "@maltor/ui/layouts/sidebar-rail";
import { cn } from "cn";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";

import type { CatalogEntry } from "../../catalog/schema";
import { DocPage } from "../../doc/page";
import { DocSection, SpecTable } from "../../doc/section";
import { ViewportSandbox } from "../../preview/sandbox";
import { navigateTo } from "../../routing/navigation";
import type { PreviewQueryState } from "../../routing/query";
import { serializePreviewQuery } from "../../routing/query";

type SidebarRailScenarioState = "default" | "redlines" | "short-window";

const RAIL_SCENARIOS: readonly SidebarRailScenarioState[] = [
  "default",
  "redlines",
  "short-window",
];

const RAIL_DENSITIES: readonly ResolvedSidebarDensity[] = ["desktop", "touch"];

const SCENARIO_LABEL_KEYS: Record<
  SidebarRailScenarioState,
  | "sidebarRailDoc.states.default"
  | "sidebarRailDoc.states.redlines"
  | "sidebarRailDoc.states.shortWindow"
> = {
  default: "sidebarRailDoc.states.default",
  redlines: "sidebarRailDoc.states.redlines",
  "short-window": "sidebarRailDoc.states.shortWindow",
};

const DENSITY_LABEL_KEYS: Record<
  ResolvedSidebarDensity,
  "sidebarRailDoc.densities.desktop" | "sidebarRailDoc.densities.touch"
> = {
  desktop: "sidebarRailDoc.densities.desktop",
  touch: "sidebarRailDoc.densities.touch",
};

const REDLINE_GUIDES = [
  { coordinate: "8", leftClass: "left-2" },
  { coordinate: "16", leftClass: "left-4" },
  { coordinate: "24", leftClass: "left-6" },
  { coordinate: "40", leftClass: "left-10" },
  { coordinate: "64", leftClass: "left-16" },
] as const;

const isSidebarRailScenarioState = (
  value: string | null | undefined
): value is SidebarRailScenarioState =>
  value === "default" || value === "redlines" || value === "short-window";

const isSidebarDensity = (
  value: string | null | undefined
): value is ResolvedSidebarDensity => value === "desktop" || value === "touch";

interface SidebarRailPreviewProps {
  readonly initialState?: string | null;
  readonly variant?: string | null;
  readonly breakMode?: boolean;
}

/**
 * Isolated `SidebarRail` specimen inside a realistic `240px` frame (`216px` under `?__break=1`)
 * showcasing 3-zone structure, scroll edge fades, `x=8/16/24/40/64` redline axis overlay,
 * density switching (`32px / 44px`), and short-window (`<= 600px`) top-zone compaction.
 */
export const SidebarRailPreview = ({
  initialState = "default",
  variant = "desktop",
  breakMode = false,
}: SidebarRailPreviewProps) => {
  const { t } = useTranslation();
  const resolvedState: SidebarRailScenarioState = isSidebarRailScenarioState(
    initialState
  )
    ? initialState
    : "default";
  const resolvedDensity: ResolvedSidebarDensity = isSidebarDensity(variant)
    ? variant
    : "desktop";

  const [density, setDensity] =
    useState<ResolvedSidebarDensity>(resolvedDensity);
  const [shortWindow, setShortWindow] = useState(
    resolvedState === "short-window"
  );
  const [showRedlines, setShowRedlines] = useState(
    resolvedState === "redlines"
  );
  const [branchExpanded, setBranchExpanded] = useState(true);
  const [activeId, setActiveId] = useState("primary-active");

  const overflowItems = Array.from({ length: 16 }, (_, idx) => {
    const num = idx + 1;
    return {
      id: `overflow-${num}`,
      label: breakMode
        ? `${t("sidebarRailSpecimen.breakLongPrefix")} ${num} — uninterrupted-truncation-guard-token`
        : `${t("sidebarRailSpecimen.overflowItemPrefix")} ${num}`,
    };
  });

  return (
    <div className="bg-background flex h-dvh min-h-0 flex-col overflow-hidden">
      <div className="border-hairline bg-muted/40 flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2">
        <div className="flex flex-wrap items-center gap-2">
          <SegmentedControl<ResolvedSidebarDensity>
            ariaLabel={t("preview.densityLabel")}
            layoutId="sidebar-rail-density"
            onValueChange={setDensity}
            options={[
              {
                label: t("sidebarRailSpecimen.densityDesktop"),
                value: "desktop",
              },
              {
                label: t("sidebarRailSpecimen.densityTouch"),
                value: "touch",
              },
            ]}
            size="sm"
            value={density}
          />

          <Button
            aria-pressed={shortWindow}
            onClick={() => {
              setShortWindow((prev) => !prev);
            }}
            size="sm"
            type="button"
            variant={shortWindow ? "secondary" : "outline"}
          >
            {t("sidebarRailSpecimen.shortWindowToggle")}
          </Button>

          <Button
            aria-pressed={showRedlines}
            data-testid="sidebar-redlines-toggle"
            onClick={() => {
              setShowRedlines((prev) => !prev);
            }}
            size="sm"
            type="button"
            variant={showRedlines ? "secondary" : "outline"}
          >
            <HugeiconsIcon
              aria-hidden="true"
              data-icon="inline-start"
              icon={RulerIcon}
              strokeWidth={1.75}
            />
            {t("sidebarRailSpecimen.redlinesToggle")}
          </Button>
        </div>

        <div className="flex items-center gap-1.5">
          <Badge variant="outline">
            <span className="font-mono tabular-nums">
              {t("sidebarRailSpecimen.railWidthLabel")}:{" "}
              {breakMode ? "216px" : "240px"}
            </span>
          </Badge>
          <Badge variant="outline">
            <span className="font-mono tabular-nums">
              {t("sidebarRailSpecimen.railHeightLabel")}:{" "}
              {shortWindow ? "448px" : "544px"}
            </span>
          </Badge>
        </div>
      </div>

      <div className="bg-muted/20 flex min-h-0 flex-1 flex-wrap items-start justify-center gap-6 overflow-auto p-4 md:p-6">
        <div
          className={cn(
            "border-hairline bg-sidebar flex shrink-0 flex-col overflow-hidden rounded-xl border shadow-xs transition-none",
            breakMode ? "w-54" : "w-60"
          )}
        >
          {showRedlines ? (
            <div
              aria-hidden="true"
              className="border-hairline bg-muted/60 relative shrink-0 border-b px-2 pt-1 pb-2"
              data-testid="sidebar-redlines-header"
            >
              <div className="flex items-center justify-between gap-1">
                {REDLINE_GUIDES.map((guide) => (
                  <span
                    className="bg-destructive/10 text-destructive rounded-xs px-1 font-mono text-xs leading-tight tabular-nums"
                    key={guide.coordinate}
                  >
                    {guide.coordinate}
                  </span>
                ))}
              </div>
              {REDLINE_GUIDES.map((guide) => (
                <span
                  className={cn(
                    "border-destructive/70 absolute bottom-0 h-1.5 border-l",
                    guide.leftClass
                  )}
                  key={guide.coordinate}
                />
              ))}
            </div>
          ) : null}

          <div
            className={cn(
              "relative shrink-0 overflow-hidden",
              shortWindow ? "h-112" : "h-136"
            )}
            data-testid="sidebar-rail-frame"
          >
            <SidebarRail
              bottom={
                <div className="flex w-full min-w-0 items-center justify-between gap-2">
                  <Button
                    onClick={() => {
                      toast.add({
                        title: t("sidebarRailSpecimen.footerSettings"),
                        type: "info",
                      });
                    }}
                    size="sm"
                    type="button"
                    variant="ghost"
                  >
                    <HugeiconsIcon
                      aria-hidden="true"
                      data-icon="inline-start"
                      icon={Settings01Icon}
                      strokeWidth={1.75}
                    />
                    {t("sidebarRailSpecimen.footerSettings")}
                  </Button>
                  <Badge variant="outline">
                    {t("sidebarRailSpecimen.footerHostStatus")}
                  </Badge>
                </div>
              }
              density={density}
              shortWindow={shortWindow}
              top={
                <SidebarGroup label={t("sidebarRailSpecimen.topGroupLabel")}>
                  <SidebarItem
                    active={activeId === "quick-overview"}
                    icon={
                      <HugeiconsIcon
                        aria-hidden="true"
                        className="size-4"
                        icon={Home01Icon}
                        strokeWidth={1.75}
                      />
                    }
                    onClick={() => {
                      setActiveId("quick-overview");
                    }}
                  >
                    {t("sidebarRailSpecimen.quickOverview")}
                  </SidebarItem>
                  <SidebarItem
                    active={activeId === "quick-command"}
                    icon={
                      <HugeiconsIcon
                        aria-hidden="true"
                        className="size-4"
                        icon={CommandIcon}
                        strokeWidth={1.75}
                      />
                    }
                    onClick={() => {
                      setActiveId("quick-command");
                    }}
                  >
                    {t("sidebarRailSpecimen.quickCommand")}
                  </SidebarItem>
                  <SidebarItem
                    active={activeId === "quick-activity"}
                    icon={
                      <HugeiconsIcon
                        aria-hidden="true"
                        className="size-4"
                        icon={Clock01Icon}
                        strokeWidth={1.75}
                      />
                    }
                    onClick={() => {
                      setActiveId("quick-activity");
                    }}
                  >
                    {t("sidebarRailSpecimen.quickActivity")}
                  </SidebarItem>
                </SidebarGroup>
              }
            >
              <SidebarGroup label={t("sidebarRailSpecimen.primaryGroupLabel")}>
                <SidebarItem
                  active={activeId === "primary-active"}
                  icon={
                    <HugeiconsIcon
                      aria-hidden="true"
                      className="size-4"
                      icon={Layers01Icon}
                      strokeWidth={1.75}
                    />
                  }
                  onClick={() => {
                    setActiveId("primary-active");
                  }}
                  trailingAction={
                    <Button
                      aria-label={t("sidebarRailSpecimen.moreActionLabel")}
                      onClick={() => {
                        toast.add({
                          title: t("sidebarRailSpecimen.moreActionLabel"),
                          type: "info",
                        });
                      }}
                      size="icon-xs"
                      type="button"
                      variant="ghost"
                    >
                      <HugeiconsIcon
                        aria-hidden="true"
                        icon={MoreHorizontalIcon}
                        strokeWidth={1.75}
                      />
                    </Button>
                  }
                >
                  {breakMode
                    ? `${t("sidebarRailSpecimen.activeRowLabel")} — long-nonbreaking-truncation-segment`
                    : t("sidebarRailSpecimen.activeRowLabel")}
                </SidebarItem>

                <SidebarItem
                  active={activeId === "branch-parent"}
                  aria-expanded={branchExpanded}
                  badge={
                    branchExpanded ? null : (
                      <Badge variant="secondary">+3</Badge>
                    )
                  }
                  icon={
                    <HugeiconsIcon
                      aria-hidden="true"
                      className="size-4"
                      icon={Folder01Icon}
                      strokeWidth={1.75}
                    />
                  }
                  onClick={() => {
                    setActiveId("branch-parent");
                    setBranchExpanded((prev) => !prev);
                  }}
                  trailing={
                    <HugeiconsIcon
                      aria-hidden="true"
                      className="size-3.5"
                      icon={branchExpanded ? ArrowDown01Icon : ArrowRight01Icon}
                      strokeWidth={1.75}
                    />
                  }
                >
                  {t("sidebarRailSpecimen.branchParentLabel")}
                </SidebarItem>

                {branchExpanded ? (
                  <SidebarBranch>
                    <SidebarChildItem
                      active={activeId === "child-1"}
                      icon={
                        <HugeiconsIcon
                          aria-hidden="true"
                          className="size-4"
                          icon={GitBranchIcon}
                          strokeWidth={1.75}
                        />
                      }
                      onClick={() => {
                        setActiveId("child-1");
                      }}
                    >
                      {t("sidebarRailSpecimen.branchChildOne")}
                    </SidebarChildItem>
                    <SidebarChildItem
                      active={activeId === "child-2"}
                      icon={
                        <HugeiconsIcon
                          aria-hidden="true"
                          className="size-4"
                          icon={GitBranchIcon}
                          strokeWidth={1.75}
                        />
                      }
                      onClick={() => {
                        setActiveId("child-2");
                      }}
                      trailing={t("sidebarRailSpecimen.trailingMeta")}
                    >
                      {t("sidebarRailSpecimen.branchChildTwo")}
                    </SidebarChildItem>
                    <SidebarChildItem
                      active={activeId === "child-3"}
                      icon={
                        <HugeiconsIcon
                          aria-hidden="true"
                          className="size-4"
                          icon={GitBranchIcon}
                          strokeWidth={1.75}
                        />
                      }
                      isLast
                      onClick={() => {
                        setActiveId("child-3");
                      }}
                    >
                      {t("sidebarRailSpecimen.branchChildThree")}
                    </SidebarChildItem>
                  </SidebarBranch>
                ) : null}

                <SidebarItem
                  active={activeId === "link-row"}
                  href="#sidebar-rail-link"
                  icon={
                    <HugeiconsIcon
                      aria-hidden="true"
                      className="size-4"
                      icon={File01Icon}
                      strokeWidth={1.75}
                    />
                  }
                  onClick={(event) => {
                    event.preventDefault();
                    setActiveId("link-row");
                  }}
                >
                  {t("sidebarRailSpecimen.linkRowLabel")}
                </SidebarItem>
              </SidebarGroup>

              <SidebarGroup label={t("sidebarRailSpecimen.overflowGroupLabel")}>
                {overflowItems.map((item) => (
                  <SidebarItem
                    active={activeId === item.id}
                    icon={
                      <HugeiconsIcon
                        aria-hidden="true"
                        className="size-4"
                        icon={File01Icon}
                        strokeWidth={1.75}
                      />
                    }
                    key={item.id}
                    onClick={() => {
                      setActiveId(item.id);
                    }}
                  >
                    {item.label}
                  </SidebarItem>
                ))}
              </SidebarGroup>
            </SidebarRail>

            {showRedlines ? (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 z-20"
                data-testid="sidebar-redlines-overlay"
              >
                {REDLINE_GUIDES.map((guide) => (
                  <div
                    className={cn(
                      "border-destructive/60 absolute inset-y-0 border-l border-dashed",
                      guide.leftClass
                    )}
                    key={guide.coordinate}
                  />
                ))}
              </div>
            ) : null}
          </div>
        </div>

        <div className="border-hairline bg-card flex w-full max-w-xs flex-col gap-3 rounded-xl border p-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-foreground text-sm font-semibold">
              {t("sidebarRailSpecimen.legendTitle")}
            </h3>
            <Badge variant={showRedlines ? "destructive" : "secondary"}>
              x = 8 / 16 / 24 / 40 / 64
            </Badge>
          </div>
          <p className="text-muted-foreground text-xs leading-relaxed">
            {t("sidebarRailSpecimen.legendHint")}
          </p>
          <ul className="flex flex-col gap-1.5 text-xs">
            <li className="flex items-center justify-between gap-2">
              <code className="text-destructive font-mono">x = 8px</code>
              <span className="text-muted-foreground text-right">
                {t("sidebarRailDoc.table.pillAxis")}
              </span>
            </li>
            <li className="flex items-center justify-between gap-2">
              <code className="text-destructive font-mono">x = 16px</code>
              <span className="text-muted-foreground text-right">
                {t("sidebarRailDoc.table.iconAxis")}
              </span>
            </li>
            <li className="flex items-center justify-between gap-2">
              <code className="text-destructive font-mono">x = 24px</code>
              <span className="text-muted-foreground text-right">
                {t("sidebarRailDoc.table.trunkAxis")}
              </span>
            </li>
            <li className="flex items-center justify-between gap-2">
              <code className="text-destructive font-mono">x = 40px</code>
              <span className="text-muted-foreground text-right">
                {t("sidebarRailDoc.table.labelAxis")}
              </span>
            </li>
            <li className="flex items-center justify-between gap-2">
              <code className="text-destructive font-mono">x = 64px</code>
              <span className="text-muted-foreground text-right">
                {t("sidebarRailDoc.table.childLabelAxis")}
              </span>
            </li>
          </ul>
          <p className="border-hairline text-muted-foreground border-t pt-2.5 text-xs leading-relaxed">
            {t("sidebarRailSpecimen.scrollFadeHint")}
          </p>
        </div>
      </div>
    </div>
  );
};

interface SidebarRailEntryProps {
  readonly entry: CatalogEntry;
  readonly query: PreviewQueryState;
}

export const SidebarRailEntry = ({ entry, query }: SidebarRailEntryProps) => {
  const { t } = useTranslation();
  const breakSwitchId = useId();
  const initialScenario: SidebarRailScenarioState = isSidebarRailScenarioState(
    query.state
  )
    ? query.state
    : "default";
  const initialDensity: ResolvedSidebarDensity = isSidebarDensity(query.variant)
    ? query.variant
    : "desktop";

  const [scenario, setScenario] =
    useState<SidebarRailScenarioState>(initialScenario);
  const [density, setDensity] =
    useState<ResolvedSidebarDensity>(initialDensity);
  const [breakMode, setBreakMode] = useState(query.breakMode);

  const syncUrl = (
    nextState: SidebarRailScenarioState,
    nextDensity: ResolvedSidebarDensity,
    nextBreak: boolean
  ) => {
    const search = serializePreviewQuery({
      breakMode: nextBreak,
      state: nextState === "default" ? null : nextState,
      variant: nextDensity === "desktop" ? null : nextDensity,
      viewport: query.viewport,
    });
    navigateTo(`${entry.path}${search}`, { replace: true });
  };

  return (
    <DocPage entry={entry}>
      <DocSection
        description={t("sidebarRailDoc.sandboxDesc")}
        title={t("sidebarRailDoc.sandboxTitle")}
      >
        <ViewportSandbox
          breakMode={breakMode}
          controls={
            <div className="flex flex-wrap items-center gap-2.5">
              <Select
                onValueChange={(nextValue) => {
                  if (isSidebarRailScenarioState(nextValue)) {
                    setScenario(nextValue);
                    syncUrl(nextValue, density, breakMode);
                  }
                }}
                value={scenario}
              >
                <SelectTrigger
                  aria-label={t("preview.scenarioLabel")}
                  className="w-36"
                  size="sm"
                >
                  <SelectValue>{t(SCENARIO_LABEL_KEYS[scenario])}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {RAIL_SCENARIOS.map((item) => (
                      <SelectItem key={item} value={item}>
                        {t(SCENARIO_LABEL_KEYS[item])}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>

              <Select
                onValueChange={(nextValue) => {
                  if (isSidebarDensity(nextValue)) {
                    setDensity(nextValue);
                    syncUrl(scenario, nextValue, breakMode);
                  }
                }}
                value={density}
              >
                <SelectTrigger
                  aria-label={t("preview.densityLabel")}
                  className="w-36"
                  size="sm"
                >
                  <SelectValue>{t(DENSITY_LABEL_KEYS[density])}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {RAIL_DENSITIES.map((item) => (
                      <SelectItem key={item} value={item}>
                        {t(DENSITY_LABEL_KEYS[item])}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>

              <div className="flex items-center gap-1.5">
                <Switch
                  checked={breakMode}
                  id={breakSwitchId}
                  onCheckedChange={(checked) => {
                    setBreakMode(checked);
                    syncUrl(scenario, density, checked);
                  }}
                  size="sm"
                />
                <Label htmlFor={breakSwitchId}>
                  {t("preview.breakModeLabel")}
                </Label>
              </div>
            </div>
          }
          entry={entry}
          initialViewport={query.viewport}
          state={scenario}
          variant={density}
        />
      </DocSection>

      <DocSection
        description={t("sidebarRailDoc.redlinesDesc")}
        title={t("sidebarRailDoc.redlinesTitle")}
      >
        <SpecTable
          headers={[
            t("sidebarRailDoc.table.axis"),
            t("sidebarRailDoc.table.coordinate"),
            t("sidebarRailDoc.table.anchor"),
          ]}
          rows={[
            {
              key: "x8",
              cells: [
                t("sidebarRailDoc.table.pillAxis"),
                <code className="font-mono" key="c">
                  x = 8px
                </code>,
                t("sidebarRailDoc.table.pillAnchor"),
              ],
            },
            {
              key: "x16",
              cells: [
                t("sidebarRailDoc.table.iconAxis"),
                <code className="font-mono" key="c">
                  x = 16px
                </code>,
                t("sidebarRailDoc.table.iconAnchor"),
              ],
            },
            {
              key: "x24",
              cells: [
                t("sidebarRailDoc.table.trunkAxis"),
                <code className="font-mono" key="c">
                  x = 24px
                </code>,
                t("sidebarRailDoc.table.trunkAnchor"),
              ],
            },
            {
              key: "x40",
              cells: [
                t("sidebarRailDoc.table.labelAxis"),
                <code className="font-mono" key="c">
                  x = 40px
                </code>,
                t("sidebarRailDoc.table.labelAnchor"),
              ],
            },
            {
              key: "x64",
              cells: [
                t("sidebarRailDoc.table.childLabelAxis"),
                <code className="font-mono" key="c">
                  x = 64px
                </code>,
                t("sidebarRailDoc.table.childLabelAnchor"),
              ],
            },
          ]}
        />
      </DocSection>
    </DocPage>
  );
};
