import {
  ArrowLeftRightIcon,
  ComputerTerminal01Icon,
  RefreshIcon,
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
import type {
  WorkspacePanesHandle,
  WorkspaceSideState,
} from "@maltor/ui/layouts/workspace-panes";
import { WorkspacePanes } from "@maltor/ui/layouts/workspace-panes";
import { cn } from "cn";
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useTranslation } from "react-i18next";

import type { CatalogEntry } from "../../catalog/schema";
import { DocPage } from "../../doc/page";
import { DocSection, SpecTable } from "../../doc/section";
import { ViewportSandbox } from "../../preview/sandbox";
import { navigateTo } from "../../routing/navigation";
import type { PreviewQueryState } from "../../routing/query";
import { serializePreviewQuery } from "../../routing/query";

type WorkspaceScenarioState = "split" | "swapped" | "expanded" | "terminal";
type PaneKey = "main" | "side" | "terminal";

const WORKSPACE_SCENARIOS: readonly WorkspaceScenarioState[] = [
  "split",
  "swapped",
  "expanded",
  "terminal",
];

const SCENARIO_LABEL_KEYS: Record<
  WorkspaceScenarioState,
  | "workspacePanesDoc.states.split"
  | "workspacePanesDoc.states.swapped"
  | "workspacePanesDoc.states.expanded"
  | "workspacePanesDoc.states.terminal"
> = {
  split: "workspacePanesDoc.states.split",
  swapped: "workspacePanesDoc.states.swapped",
  expanded: "workspacePanesDoc.states.expanded",
  terminal: "workspacePanesDoc.states.terminal",
};

const isWorkspaceScenarioState = (
  value: string | null | undefined
): value is WorkspaceScenarioState =>
  value === "split" ||
  value === "swapped" ||
  value === "expanded" ||
  value === "terminal";

interface PaneMountTracker {
  readonly getSnapshot: () => number;
  readonly increment: () => void;
  readonly subscribe: (listener: () => void) => () => void;
}

const createPaneMountTracker = (): PaneMountTracker => {
  let count = 0;
  const listeners = new Set<() => void>();
  return {
    getSnapshot: () => count,
    increment: () => {
      count += 1;
      for (const listener of listeners) {
        listener();
      }
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
};

interface PanePersistenceProbeProps {
  readonly breakMode: boolean;
  readonly defaultDraft: string;
  readonly isTerminal?: boolean;
  readonly mountTracker: PaneMountTracker;
  readonly paneKey: PaneKey;
  readonly subtitle: string;
  readonly title: string;
  readonly topAction?: React.ReactNode;
}

const PanePersistenceProbe = ({
  breakMode,
  defaultDraft,
  isTerminal = false,
  mountTracker,
  paneKey,
  subtitle,
  title,
  topAction,
}: PanePersistenceProbeProps) => {
  const { t } = useTranslation();
  const draftId = useId();
  const countedRef = useRef(false);
  const recordedMounts = useSyncExternalStore(
    mountTracker.subscribe,
    mountTracker.getSnapshot,
    mountTracker.getSnapshot
  );
  const mountNumber = Math.max(1, recordedMounts);
  const [scrollTop, setScrollTop] = useState(0);

  useEffect(() => {
    if (countedRef.current) {
      return;
    }
    countedRef.current = true;
    mountTracker.increment();
  }, [mountTracker]);

  const rowCount = breakMode ? 36 : 24;
  const rows = Array.from({ length: rowCount }, (_, idx) => {
    const num = idx + 1;
    if (isTerminal) {
      return breakMode
        ? `[${String(num).padStart(2, "0")}] $ ${t("workspacePanesSpecimen.terminalRowPrefix")} --segment=unbroken-horizontal-stress-token-${num}`
        : `[${String(num).padStart(2, "0")}] $ ${t("workspacePanesSpecimen.terminalRowPrefix")} #${num}`;
    }
    return breakMode
      ? `${t("workspacePanesSpecimen.rowPrefix")} #${num} — continuous-stress-label-guard-${num}`
      : `${t("workspacePanesSpecimen.rowPrefix")} #${num}`;
  });

  return (
    <div
      className={cn(
        "flex h-full min-h-0 flex-col gap-2.5 p-3.5",
        isTerminal ? "bg-muted/30" : "bg-card"
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-col">
          <h3 className="text-foreground truncate text-sm font-semibold">
            {breakMode ? `${title} — extended-header-truncation-probe` : title}
          </h3>
          <p className="text-muted-foreground truncate text-xs">{subtitle}</p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
          {topAction}
          <Badge
            data-testid={`probe-mount-${paneKey}`}
            variant={mountNumber === 1 ? "secondary" : "destructive"}
          >
            <span className="font-mono tabular-nums">
              {t("workspacePanesSpecimen.mountBadge", { count: mountNumber })}
            </span>
          </Badge>
          <Badge data-testid={`probe-scroll-${paneKey}`} variant="outline">
            <span className="font-mono tabular-nums">
              {t("workspacePanesSpecimen.scrollLabel")}: {scrollTop}px
            </span>
          </Badge>
        </div>
      </div>

      <div className="flex shrink-0 flex-col gap-1">
        <Label htmlFor={draftId}>
          {t("workspacePanesSpecimen.draftLabel")}
        </Label>
        <textarea
          className={cn(
            "border-hairline bg-background text-foreground placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-ring/50 h-16 w-full resize-none rounded-lg border px-2.5 py-1.5 text-base outline-none focus-visible:ring-3 sm:text-xs",
            isTerminal && "font-mono"
          )}
          data-testid={`probe-draft-${paneKey}`}
          defaultValue={defaultDraft}
          id={draftId}
        />
      </div>

      <div
        className="border-hairline bg-background/70 min-h-0 flex-1 overflow-y-auto overscroll-contain rounded-lg border"
        data-testid={`probe-list-${paneKey}`}
        onScroll={(event) => {
          setScrollTop(Math.round(event.currentTarget.scrollTop));
        }}
      >
        <div className="divide-hairline flex flex-col divide-y">
          {rows.map((row) => (
            <div
              className={cn(
                "text-muted-foreground truncate px-3 py-1.5 text-xs",
                isTerminal && "font-mono"
              )}
              key={row}
            >
              {row}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

interface WorkspacePanesPreviewProps {
  readonly initialState?: string | null;
  readonly variant?: string | null;
  readonly breakMode?: boolean;
}

const resolveInitialPreset = (
  state: WorkspaceScenarioState
): {
  sideState: WorkspaceSideState;
  swapped: boolean;
  terminalOpen: boolean;
} => {
  if (state === "swapped") {
    return { sideState: "split", swapped: true, terminalOpen: false };
  }
  if (state === "expanded") {
    return { sideState: "expanded", swapped: false, terminalOpen: false };
  }
  if (state === "terminal") {
    return { sideState: "split", swapped: false, terminalOpen: true };
  }
  return { sideState: "split", swapped: false, terminalOpen: false };
};

/**
 * Isolated `WorkspacePanes` stage preview with live zero-unmount probes (`Mount #N`,
 * uncontrolled draft `<textarea>`, and live `scrollTop`) inside Main, Side, and Terminal panes.
 */
export const WorkspacePanesPreview = ({
  initialState = "split",
  breakMode = false,
}: WorkspacePanesPreviewProps) => {
  const { t } = useTranslation();
  const resolvedScenario: WorkspaceScenarioState = isWorkspaceScenarioState(
    initialState
  )
    ? initialState
    : "split";
  const preset = resolveInitialPreset(resolvedScenario);

  const [sideState, setSideState] = useState<WorkspaceSideState>(
    preset.sideState
  );
  const [swapped, setSwapped] = useState(preset.swapped);
  const [terminalOpen, setTerminalOpen] = useState(preset.terminalOpen);
  const workspaceRef = useRef<WorkspacePanesHandle | null>(null);

  const mountTrackers = useMemo<Record<PaneKey, PaneMountTracker>>(
    () => ({
      main: createPaneMountTracker(),
      side: createPaneMountTracker(),
      terminal: createPaneMountTracker(),
    }),
    []
  );

  const handleReset = useCallback(() => {
    setSideState(preset.sideState);
    setSwapped(preset.swapped);
    setTerminalOpen(preset.terminalOpen);
    workspaceRef.current?.resetSideWidth();
    workspaceRef.current?.resetTerminalHeight();
  }, [preset.sideState, preset.swapped, preset.terminalOpen]);

  return (
    <div className="bg-background flex h-dvh min-h-0 flex-col overflow-hidden">
      <div className="border-hairline bg-muted/40 flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2">
        <div className="flex flex-wrap items-center gap-2">
          <SegmentedControl<WorkspaceSideState>
            ariaLabel={t("workspacePanesSpecimen.sideGroupLabel")}
            layoutId="workspace-panes-side-state"
            onValueChange={setSideState}
            options={[
              {
                label: t("workspacePanesSpecimen.sideHidden"),
                value: "hidden",
              },
              {
                label: t("workspacePanesSpecimen.sideSplit"),
                value: "split",
              },
              {
                label: t("workspacePanesSpecimen.sideExpanded"),
                value: "expanded",
              },
            ]}
            size="sm"
            value={sideState}
          />

          <Button
            aria-pressed={swapped}
            disabled={sideState === "hidden"}
            onClick={() => {
              setSideState("split");
              setSwapped((prev) => !prev);
            }}
            size="sm"
            type="button"
            variant={swapped ? "secondary" : "outline"}
          >
            <HugeiconsIcon
              aria-hidden="true"
              data-icon="inline-start"
              icon={ArrowLeftRightIcon}
              strokeWidth={1.75}
            />
            {t("workspacePanesSpecimen.swapButton")}
          </Button>

          <Button
            aria-pressed={terminalOpen}
            onClick={() => {
              setTerminalOpen((prev) => !prev);
            }}
            size="sm"
            type="button"
            variant={terminalOpen ? "secondary" : "outline"}
          >
            <HugeiconsIcon
              aria-hidden="true"
              data-icon="inline-start"
              icon={ComputerTerminal01Icon}
              strokeWidth={1.75}
            />
            {t("workspacePanesSpecimen.terminalButton")}
          </Button>
        </div>

        <Button onClick={handleReset} size="sm" type="button" variant="ghost">
          <HugeiconsIcon
            aria-hidden="true"
            data-icon="inline-start"
            icon={RefreshIcon}
            strokeWidth={1.75}
          />
          {t("workspacePanesSpecimen.resetButton")}
        </Button>
      </div>

      <div className="min-h-0 flex-1 overflow-hidden">
        <WorkspacePanes
          main={
            <PanePersistenceProbe
              breakMode={breakMode}
              defaultDraft={t("workspacePanesSpecimen.draftDefaultMain")}
              mountTracker={mountTrackers.main}
              paneKey="main"
              subtitle={t("workspacePanesSpecimen.mainSubtitle")}
              title={t("workspacePanesSpecimen.mainTitle")}
            />
          }
          onSideStateChange={setSideState}
          onSwappedChange={setSwapped}
          onTerminalOpenChange={setTerminalOpen}
          resizeHandleLabels={{
            horizontal: t("workspacePanesSpecimen.handleHorizontalLabel"),
            vertical: t("workspacePanesSpecimen.handleVerticalLabel"),
          }}
          side={
            <PanePersistenceProbe
              breakMode={breakMode}
              defaultDraft={t("workspacePanesSpecimen.draftDefaultSide")}
              mountTracker={mountTrackers.side}
              paneKey="side"
              subtitle={t("workspacePanesSpecimen.sideSubtitle")}
              title={t("workspacePanesSpecimen.sideTitle")}
            />
          }
          sideState={sideState}
          swapped={swapped}
          terminal={
            <PanePersistenceProbe
              breakMode={breakMode}
              defaultDraft={t("workspacePanesSpecimen.draftDefaultTerminal")}
              isTerminal
              mountTracker={mountTrackers.terminal}
              paneKey="terminal"
              subtitle={t("workspacePanesSpecimen.terminalSubtitle")}
              title={t("workspacePanesSpecimen.terminalTitle")}
              topAction={
                <Button
                  onClick={() => {
                    setTerminalOpen(false);
                  }}
                  size="xs"
                  type="button"
                  variant="outline"
                >
                  {t("workspacePanesSpecimen.returnFromTerminal")}
                </Button>
              }
            />
          }
          terminalOpen={terminalOpen}
          workspaceRef={workspaceRef}
        />
      </div>

      <div className="border-hairline bg-muted/25 border-t px-3 py-1.5">
        <p className="text-muted-foreground truncate text-xs">
          {t("workspacePanesSpecimen.probeHint")}
        </p>
      </div>
    </div>
  );
};

interface WorkspacePanesEntryProps {
  readonly entry: CatalogEntry;
  readonly query: PreviewQueryState;
}

export const WorkspacePanesEntry = ({
  entry,
  query,
}: WorkspacePanesEntryProps) => {
  const { t } = useTranslation();
  const breakSwitchId = useId();
  const initialScenario: WorkspaceScenarioState = isWorkspaceScenarioState(
    query.state
  )
    ? query.state
    : "split";
  const [scenario, setScenario] =
    useState<WorkspaceScenarioState>(initialScenario);
  const [breakMode, setBreakMode] = useState(query.breakMode);

  const syncUrl = (nextState: WorkspaceScenarioState, nextBreak: boolean) => {
    const search = serializePreviewQuery({
      breakMode: nextBreak,
      state: nextState === "split" ? null : nextState,
      variant: query.variant,
      viewport: query.viewport,
    });
    navigateTo(`${entry.path}${search}`, { replace: true });
  };

  return (
    <DocPage entry={entry}>
      <DocSection
        description={t("workspacePanesDoc.sandboxDesc")}
        title={t("workspacePanesDoc.sandboxTitle")}
      >
        <ViewportSandbox
          breakMode={breakMode}
          controls={
            <div className="flex flex-wrap items-center gap-2.5">
              <Select
                onValueChange={(nextValue) => {
                  if (isWorkspaceScenarioState(nextValue)) {
                    setScenario(nextValue);
                    syncUrl(nextValue, breakMode);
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
                    {WORKSPACE_SCENARIOS.map((item) => (
                      <SelectItem key={item} value={item}>
                        {t(SCENARIO_LABEL_KEYS[item])}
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
                    syncUrl(scenario, checked);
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
          variant={query.variant}
        />
      </DocSection>

      <DocSection
        description={t("workspacePanesDoc.contractDesc")}
        title={t("workspacePanesDoc.contractTitle")}
      >
        <SpecTable
          headers={[
            t("workspacePanesDoc.table.mechanism"),
            t("workspacePanesDoc.table.guarantee"),
          ]}
          rows={[
            {
              key: "dual-layer",
              cells: [
                t("workspacePanesDoc.table.layerMechanism"),
                t("workspacePanesDoc.table.layerGuarantee"),
              ],
            },
            {
              key: "side-states",
              cells: [
                t("workspacePanesDoc.table.sideMechanism"),
                t("workspacePanesDoc.table.sideGuarantee"),
              ],
            },
            {
              key: "terminal-plan-a",
              cells: [
                t("workspacePanesDoc.table.terminalMechanism"),
                t("workspacePanesDoc.table.terminalGuarantee"),
              ],
            },
          ]}
        />
      </DocSection>
    </DocPage>
  );
};
