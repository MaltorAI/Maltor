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
import type { AccentId } from "@maltor/ui/theme";
import { ACCENT_PRESETS, themeStore } from "@maltor/ui/theme";
import { cn } from "cn";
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

interface AccentSwatchPickerProps {
  readonly value: AccentId;
  readonly appearance: "light" | "dark";
  readonly onChange: (next: AccentId) => void;
}

const resolveAccentSwatchColor = (
  swatch: { readonly light: string; readonly dark: string } | undefined,
  appearance: "light" | "dark"
): string | undefined => {
  if (swatch === undefined) {
    return undefined;
  }
  return appearance === "dark" ? swatch.dark : swatch.light;
};

const AccentSwatchPicker = ({
  value,
  appearance,
  onChange,
}: AccentSwatchPickerProps) => (
  <fieldset
    aria-label="Accent color"
    className="bg-muted m-0 inline-flex h-7 items-center gap-1 rounded-full border-0 px-1.5"
    data-testid="accent-swatch-picker"
  >
    {ACCENT_PRESETS.map((preset) => {
      const isSelected = preset.id === value;
      const swatchColor = resolveAccentSwatchColor(preset.swatch, appearance);

      return (
        <Tooltip key={preset.id}>
          <TooltipTrigger
            render={
              <button
                aria-label={`Accent: ${preset.name}`}
                aria-pressed={isSelected}
                className={cn(
                  "focus-ring relative inline-flex size-4.5 items-center justify-center rounded-full transition-[opacity,scale] motion-safe:not-disabled:active:scale-95",
                  isSelected
                    ? "ring-foreground ring-offset-muted ring-1.5 ring-offset-1"
                    : "opacity-80 hover:opacity-100"
                )}
                data-accent-option={preset.id}
                onClick={() => {
                  onChange(preset.id);
                }}
                type="button"
              />
            }
          >
            {swatchColor === undefined ? (
              <span
                aria-hidden="true"
                className="border-foreground/25 bg-background relative size-3.5 overflow-hidden rounded-full border"
              >
                <span className="bg-foreground absolute inset-y-0 right-0 w-1/2" />
              </span>
            ) : (
              <span
                aria-hidden="true"
                className="border-foreground/15 size-3.5 rounded-full border"
                style={{ backgroundColor: swatchColor }}
              />
            )}
          </TooltipTrigger>
          <TooltipContent>
            {preset.id === "theme"
              ? "Theme Default (follows pack)"
              : preset.name}
          </TooltipContent>
        </Tooltip>
      );
    })}
  </fieldset>
);

interface GridStageProps {
  readonly fixture: DiscoveredFixture;
  readonly onFocusCase: (caseName: string) => void;
}

/** Open, decluttered grid stage using airy whitespace and crisp Retina hairline dividers instead of nested cards. */
const GridStage = ({ fixture, onFocusCase }: GridStageProps) => {
  const isFullscreen = fixture.layout === "fullscreen";

  return (
    <ScrollArea
      className="min-h-0 flex-1"
      data-testid="grid-stage"
      edgeFade="vertical"
      viewportClassName="px-6 py-6 md:px-10 md:py-8"
    >
      <div className="divide-border mx-auto flex w-full max-w-6xl flex-col divide-y">
        {fixture.cases.map((item, index) => {
          const standaloneHref = buildPreviewHref(fixture.id, item.name);
          return (
            <section
              className={cn(
                "min-w-0",
                index === 0 ? "pb-9" : "py-9",
                index === fixture.cases.length - 1 && index > 0 && "pb-4"
              )}
              data-case-card={item.name}
              key={item.name}
            >
              <header className="mb-4 flex items-center justify-between gap-3">
                <h2 className="text-foreground min-w-0 truncate text-sm font-semibold tracking-tight">
                  {item.name}
                </h2>

                <div className="flex shrink-0 items-center gap-0.5">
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
                </div>
              </header>

              <div className="min-w-0">
                {isFullscreen ? (
                  <div className="border-border relative h-135 overflow-hidden rounded-xl border">
                    {item.render({ isolated: false })}
                  </div>
                ) : (
                  item.render({ isolated: false })
                )}
              </div>
            </section>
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
 * Left sidebar auto-discovers `src/fixtures/<group>/<name>.fixture.tsx`;
 * right workspace defaults to decluttered open Grid view and switches to isolated Focus iframe on demand.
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

              <AccentSwatchPicker
                appearance={themeSnapshot.resolvedTheme}
                onChange={(nextAccent) => {
                  themeStore.setAccent(nextAccent);
                }}
                value={themeSnapshot.accentId}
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
            className="border-border bg-muted/25 flex shrink-0 flex-wrap items-center justify-end gap-2 border-b px-4 py-2"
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
