import {
  ArrowUpRight01Icon,
  ComputerIcon,
  GridViewIcon,
  MaximizeScreenIcon,
  Moon02Icon,
  SmartPhone01Icon,
  SquareIcon,
  Sun03Icon,
  Tablet01Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { SegmentedControl } from "@maltor/ui/components/segmented-control";
import { Button } from "@maltor/ui/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardHeader,
  CardTitle,
} from "@maltor/ui/components/ui/card";
import { Input } from "@maltor/ui/components/ui/input";
import { ScrollArea } from "@maltor/ui/components/ui/scroll-area";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@maltor/ui/components/ui/tooltip";
import {
  AppShell,
  AppShellSidebarTrigger,
  AppShellTitlebar,
  AppShellTitlebarMain,
  AppShellTitlebarSidebar,
} from "@maltor/ui/layouts/app-shell";
import {
  SidebarGroup,
  SidebarItem,
  SidebarRail,
} from "@maltor/ui/layouts/sidebar-rail";
import { themeStore } from "@maltor/ui/theme";
import { useState, useSyncExternalStore } from "react";

import type { DiscoveredFixture } from "./fixtures";
import { FIXTURE_GROUPS, resolveFixture, resolveFixtureCase } from "./fixtures";
import { FocusStage } from "./focus-stage";
import type {
  WorkbenchRoute,
  WorkbenchViewMode,
  WorkbenchViewport,
} from "./routing";
import { buildPreviewHref, buildWorkbenchHref, navigateTo } from "./routing";

interface GridStageProps {
  readonly fixture: DiscoveredFixture;
  readonly onFocusCase: (caseName: string) => void;
}

const GridStage = ({ fixture, onFocusCase }: GridStageProps) => {
  const isFullscreen = fixture.layout === "fullscreen";

  return (
    <ScrollArea
      className="min-h-0 flex-1"
      data-testid="grid-stage"
      edgeFade="vertical"
      viewportClassName="p-4 md:p-5"
    >
      <div className="flex flex-col gap-4">
        {fixture.cases.map((item) => {
          const standaloneHref = buildPreviewHref(fixture.id, item.name);
          return (
            <Card data-case-card={item.name} key={item.name} size="sm">
              <CardHeader className="items-center">
                <CardTitle className="min-w-0">{item.name}</CardTitle>

                <CardAction className="flex shrink-0 items-center gap-0.5 self-center">
                  <Tooltip>
                    <TooltipTrigger
                      render={
                        <Button
                          aria-label={`Focus: ${item.name}`}
                          onClick={() => {
                            onFocusCase(item.name);
                          }}
                          size="icon-xs"
                          type="button"
                          variant="ghost"
                        />
                      }
                    >
                      <HugeiconsIcon
                        aria-hidden="true"
                        className="size-3.5"
                        icon={MaximizeScreenIcon}
                        strokeWidth={1.75}
                      />
                    </TooltipTrigger>
                    <TooltipContent>Focus</TooltipContent>
                  </Tooltip>

                  <Tooltip>
                    <TooltipTrigger
                      render={
                        <Button
                          aria-label={`Open standalone: ${item.name}`}
                          nativeButton={false}
                          render={
                            <a
                              aria-label={`Open standalone: ${item.name}`}
                              href={standaloneHref}
                              rel="noreferrer"
                              target="_blank"
                            />
                          }
                          size="icon-xs"
                          variant="ghost"
                        />
                      }
                    >
                      <HugeiconsIcon
                        aria-hidden="true"
                        className="size-3.5"
                        icon={ArrowUpRight01Icon}
                        strokeWidth={1.75}
                      />
                    </TooltipTrigger>
                    <TooltipContent>Open standalone</TooltipContent>
                  </Tooltip>
                </CardAction>
              </CardHeader>

              <CardContent className="min-w-0">
                {isFullscreen ? (
                  <div className="border-hairline relative h-135 overflow-hidden rounded-lg border">
                    {item.render({ isolated: false })}
                  </div>
                ) : (
                  item.render({ isolated: false })
                )}
              </CardContent>
            </Card>
          );
        })}
      </div>
    </ScrollArea>
  );
};

interface WorkbenchShellProps {
  readonly route: Extract<WorkbenchRoute, { readonly kind: "workbench" }>;
}

/**
 * Lightweight Maltor Fixture Workbench.
 * Left recessed sidebar auto-discovers `src/fixtures/<group>/<name>.fixture.tsx`;
 * right rounded workspace defaults to Grid view and switches to isolated Focus iframe on demand.
 */
export const WorkbenchShell = ({ route }: WorkbenchShellProps) => {
  const [filter, setFilter] = useState("");
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);

  const themeSnapshot = useSyncExternalStore(
    themeStore.subscribe,
    themeStore.getSnapshot
  );

  const activeFixture = resolveFixture(route.fixtureId);
  if (activeFixture === null) {
    return (
      <div className="bg-background text-foreground flex min-h-dvh items-center justify-center p-6 text-sm">
        No fixtures found.
      </div>
    );
  }

  const activeCase = resolveFixtureCase(activeFixture, route.query.caseName);
  const viewMode: WorkbenchViewMode = route.query.mode;
  const viewport: WorkbenchViewport = route.query.viewport;

  const normalizedFilter = filter.trim().toLowerCase();
  const visibleGroups = FIXTURE_GROUPS.map((group) => ({
    ...group,
    fixtures: group.fixtures.filter(
      (item) =>
        normalizedFilter.length === 0 ||
        item.name.toLowerCase().includes(normalizedFilter) ||
        item.label.toLowerCase().includes(normalizedFilter) ||
        item.group.toLowerCase().includes(normalizedFilter)
    ),
  })).filter((group) => group.fixtures.length > 0);

  const handleSelectFixture = (fixtureId: string) => {
    navigateTo(buildWorkbenchHref(fixtureId));
    setMobileDrawerOpen(false);
  };

  const handleViewModeChange = (nextMode: WorkbenchViewMode) => {
    if (nextMode === "grid") {
      navigateTo(buildWorkbenchHref(activeFixture.id), { replace: true });
      return;
    }
    navigateTo(
      buildWorkbenchHref(activeFixture.id, {
        mode: "focus",
        caseName: activeCase?.name ?? null,
        viewport,
      }),
      { replace: true }
    );
  };

  const handleViewportChange = (nextViewport: WorkbenchViewport) => {
    navigateTo(
      buildWorkbenchHref(activeFixture.id, {
        mode: nextViewport === "desktop" ? viewMode : "focus",
        caseName: activeCase?.name ?? null,
        viewport: nextViewport,
      }),
      { replace: true }
    );
  };

  const handleFocusCase = (caseName: string) => {
    navigateTo(
      buildWorkbenchHref(activeFixture.id, {
        mode: "focus",
        caseName,
        viewport: "desktop",
      })
    );
  };

  const handleSelectFocusCase = (caseName: string) => {
    navigateTo(
      buildWorkbenchHref(activeFixture.id, {
        mode: "focus",
        caseName,
        viewport,
      }),
      { replace: true }
    );
  };

  const FixtureToolbar = activeFixture.toolbar;

  return (
    <AppShell
      defaultSidebarWidth={228}
      mobileDrawerOpen={mobileDrawerOpen}
      mobileDrawerTitle="Fixtures"
      onMobileDrawerOpenChange={setMobileDrawerOpen}
      platform="web"
      sidebar={
        <SidebarRail
          top={
            <div className="px-4">
              <Input
                aria-label="Filter fixtures"
                onChange={(event) => {
                  setFilter(event.target.value);
                }}
                placeholder="Filter..."
                type="search"
                value={filter}
              />
            </div>
          }
        >
          {visibleGroups.map((group) => (
            <SidebarGroup
              key={group.id}
              label={<span className="font-normal">{group.label}</span>}
            >
              {group.fixtures.map((item) => (
                <SidebarItem
                  active={item.id === activeFixture.id}
                  key={item.id}
                  onClick={() => {
                    handleSelectFixture(item.id);
                  }}
                  trailing={
                    <span className="font-mono tabular-nums">
                      {item.cases.length}
                    </span>
                  }
                >
                  <span className="font-medium">{item.label}</span>
                </SidebarItem>
              ))}
            </SidebarGroup>
          ))}
        </SidebarRail>
      }
      titlebar={
        <AppShellTitlebar>
          <AppShellTitlebarSidebar>
            <div className="flex min-w-0 flex-1 items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <span
                  aria-hidden="true"
                  className="bg-primary text-primary-foreground inline-flex size-5 shrink-0 items-center justify-center rounded-md text-xs font-semibold select-none"
                >
                  M
                </span>
                <span className="text-foreground hidden truncate text-sm font-semibold sm:inline">
                  Maltor
                </span>
              </div>

              <Tooltip>
                <TooltipTrigger render={<AppShellSidebarTrigger />} />
                <TooltipContent>Toggle sidebar</TooltipContent>
              </Tooltip>
            </div>
          </AppShellTitlebarSidebar>

          <AppShellTitlebarMain>
            <div className="shell-titlebar-no-drag flex min-w-0 items-center gap-1.5 text-xs">
              <span className="text-muted-foreground hidden font-mono sm:inline">
                {activeFixture.group}
              </span>
              <span
                aria-hidden="true"
                className="text-muted-foreground/50 hidden sm:inline"
              >
                /
              </span>
              <span className="text-foreground truncate font-medium">
                {activeFixture.name}
              </span>
            </div>

            <div className="shell-titlebar-no-drag flex shrink-0 items-center gap-1.5">
              <SegmentedControl<WorkbenchViewMode>
                ariaLabel="View mode"
                iconOnly
                layoutId="workbench-view-mode"
                onValueChange={handleViewModeChange}
                options={[
                  {
                    value: "grid",
                    label: "Grid",
                    testId: "mode-grid",
                    icon: (
                      <HugeiconsIcon
                        aria-hidden="true"
                        className="size-3.5"
                        icon={GridViewIcon}
                        strokeWidth={1.75}
                      />
                    ),
                  },
                  {
                    value: "focus",
                    label: "Focus",
                    testId: "mode-focus",
                    icon: (
                      <HugeiconsIcon
                        aria-hidden="true"
                        className="size-3.5"
                        icon={SquareIcon}
                        strokeWidth={1.75}
                      />
                    ),
                  },
                ]}
                size="sm"
                testId="view-mode-toggle"
                value={viewMode}
              />

              <SegmentedControl<WorkbenchViewport>
                ariaLabel="Viewport"
                className={
                  viewMode === "grid"
                    ? "opacity-60 transition-opacity hover:opacity-100"
                    : ""
                }
                iconOnly
                layoutId="workbench-viewport"
                onValueChange={handleViewportChange}
                options={[
                  {
                    value: "desktop",
                    label: "Desktop (100%)",
                    testId: "viewport-desktop",
                    icon: (
                      <HugeiconsIcon
                        aria-hidden="true"
                        className="size-3.5"
                        icon={ComputerIcon}
                        strokeWidth={1.75}
                      />
                    ),
                  },
                  {
                    value: "tablet",
                    label: "Tablet (768px)",
                    testId: "viewport-tablet",
                    icon: (
                      <HugeiconsIcon
                        aria-hidden="true"
                        className="size-3.5"
                        icon={Tablet01Icon}
                        strokeWidth={1.75}
                      />
                    ),
                  },
                  {
                    value: "mobile",
                    label: "Mobile (390px)",
                    testId: "viewport-mobile",
                    icon: (
                      <HugeiconsIcon
                        aria-hidden="true"
                        className="size-3.5"
                        icon={SmartPhone01Icon}
                        strokeWidth={1.75}
                      />
                    ),
                  },
                ]}
                size="sm"
                testId="viewport-toggle"
                value={viewport}
              />

              <SegmentedControl<"light" | "dark">
                ariaLabel="Appearance"
                iconOnly
                layoutId="workbench-appearance"
                onValueChange={(picked) => {
                  themeStore.setTheme(picked);
                }}
                options={[
                  {
                    value: "light",
                    label: "Light",
                    testId: "appearance-light",
                    icon: (
                      <HugeiconsIcon
                        aria-hidden="true"
                        className="size-3.5"
                        icon={Sun03Icon}
                        strokeWidth={1.75}
                      />
                    ),
                  },
                  {
                    value: "dark",
                    label: "Dark",
                    testId: "appearance-dark",
                    icon: (
                      <HugeiconsIcon
                        aria-hidden="true"
                        className="size-3.5"
                        icon={Moon02Icon}
                        strokeWidth={1.75}
                      />
                    ),
                  },
                ]}
                size="sm"
                testId="appearance-toggle"
                value={themeSnapshot.resolvedTheme}
              />
            </div>
          </AppShellTitlebarMain>
        </AppShellTitlebar>
      }
      toggleSidebarLabel="Toggle sidebar"
    >
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        {FixtureToolbar === undefined ? null : (
          <div
            className="border-hairline bg-muted/25 flex shrink-0 flex-wrap items-center justify-end gap-2 border-b px-3 py-1.5"
            data-testid="fixture-toolbar"
          >
            <FixtureToolbar />
          </div>
        )}

        {viewMode === "focus" && activeCase !== null ? (
          <FocusStage
            activeCase={activeCase}
            fixture={activeFixture}
            key={activeFixture.id}
            onSelectCase={handleSelectFocusCase}
            viewport={viewport}
          />
        ) : (
          <GridStage fixture={activeFixture} onFocusCase={handleFocusCase} />
        )}
      </div>
    </AppShell>
  );
};
