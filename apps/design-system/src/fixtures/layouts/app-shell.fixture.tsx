import {
  ArrowDown01Icon,
  ArrowRight01Icon,
  ComputerTerminal01Icon,
  File01Icon,
  Folder01Icon,
  Home01Icon,
  InboxIcon,
  PanelRightIcon,
  Settings01Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Badge } from "@maltor/ui/components/ui/badge";
import { Button } from "@maltor/ui/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@maltor/ui/components/ui/dialog";
import { Input } from "@maltor/ui/components/ui/input";
import { Label } from "@maltor/ui/components/ui/label";
import { ScrollArea } from "@maltor/ui/components/ui/scroll-area";
import { Switch } from "@maltor/ui/components/ui/switch";
import type {
  ShellBreakpoint,
  ShellPlatform,
} from "@maltor/ui/layouts/app-shell";
import {
  AppShell,
  AppShellSidebarTrigger,
  AppShellTitlebar,
  AppShellTitlebarMain,
  AppShellTitlebarSidebar,
} from "@maltor/ui/layouts/app-shell";
import {
  SidebarBranch,
  SidebarChildItem,
  SidebarGroup,
  SidebarItem,
  SidebarRail,
} from "@maltor/ui/layouts/sidebar-rail";
import type { WorkspaceSideState } from "@maltor/ui/layouts/workspace-panes";
import { WorkspacePanes } from "@maltor/ui/layouts/workspace-panes";
import { useId, useState } from "react";

interface AppShellPlatformCaseProps {
  readonly platform: ShellPlatform;
  readonly windowTitle: string;
}

const AppShellPlatformCase = ({
  platform,
  windowTitle,
}: AppShellPlatformCaseProps) => {
  const draftId = useId();
  const prefSwitchId = useId();

  const [isFullscreen, setIsFullscreen] = useState(false);
  const [mobileImmersive, setMobileImmersive] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [prefChecked, setPrefChecked] = useState(true);
  const [activeNav, setActiveNav] = useState("thread-main");
  const [branchExpanded, setBranchExpanded] = useState(true);
  const [breakpoint, setBreakpoint] = useState<ShellBreakpoint>("wide");
  const [sideState, setSideState] = useState<WorkspaceSideState>("split");
  const [terminalOpen, setTerminalOpen] = useState(false);

  const isCompact = breakpoint === "compact";
  const showMacTrafficLights =
    platform === "mac-desktop" && !isFullscreen && !isCompact;
  const showWinWco =
    platform === "win-linux-desktop" && !isFullscreen && !isCompact;

  return (
    <div className="relative size-full">
      {showMacTrafficLights ? (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-3 left-3 z-20 flex items-center gap-1.5"
        >
          <span className="bg-status-danger size-2.5 rounded-full" />
          <span className="bg-status-warning size-2.5 rounded-full" />
          <span className="bg-status-success size-2.5 rounded-full" />
        </div>
      ) : null}

      {showWinWco ? (
        <div
          aria-hidden="true"
          className="border-hairline bg-muted/60 text-muted-foreground pointer-events-none absolute top-1.5 right-2 z-20 flex h-6 items-center gap-2 rounded-md border px-2 font-mono text-xs"
        >
          <span>−</span>
          <span>□</span>
          <span>×</span>
        </div>
      ) : null}

      <AppShell
        className="h-full"
        isFullscreen={isFullscreen}
        mobileImmersive={mobileImmersive}
        mobileNav={
          <div className="grid grid-cols-3 gap-1 px-2 py-1.5">
            <Button
              onClick={() => {
                setSideState("hidden");
              }}
              size="sm"
              type="button"
              variant={sideState === "expanded" ? "ghost" : "secondary"}
            >
              Workspace
            </Button>
            <Button
              onClick={() => {
                setSideState((prev) =>
                  prev === "expanded" ? "hidden" : "expanded"
                );
              }}
              size="sm"
              type="button"
              variant={sideState === "expanded" ? "secondary" : "ghost"}
            >
              Changes
            </Button>
            <Button
              onClick={() => {
                setSettingsOpen(true);
              }}
              size="sm"
              type="button"
              variant="ghost"
            >
              Settings
            </Button>
          </div>
        }
        onBreakpointChange={setBreakpoint}
        overlays={
          <Dialog onOpenChange={setSettingsOpen} open={settingsOpen}>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Global Settings</DialogTitle>
                <DialogDescription>
                  Mounted in AppShell overlays without unmounting workspace
                  state.
                </DialogDescription>
              </DialogHeader>
              <div className="border-hairline flex items-center justify-between gap-3 rounded-lg border p-3">
                <Label htmlFor={prefSwitchId}>Auto-save drafts</Label>
                <Switch
                  checked={prefChecked}
                  id={prefSwitchId}
                  onCheckedChange={setPrefChecked}
                  size="sm"
                />
              </div>
              <DialogFooter>
                <Button
                  onClick={() => {
                    setSettingsOpen(false);
                  }}
                  size="sm"
                  type="button"
                  variant="outline"
                >
                  Close
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        }
        platform={platform}
        sidebar={
          <SidebarRail
            bottom={
              <Button
                onClick={() => {
                  setSettingsOpen(true);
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
                Settings
              </Button>
            }
            top={
              <SidebarGroup label="Quick">
                <SidebarItem
                  active={activeNav === "home"}
                  icon={
                    <HugeiconsIcon
                      aria-hidden="true"
                      className="size-4"
                      icon={Home01Icon}
                      strokeWidth={1.75}
                    />
                  }
                  onClick={() => {
                    setActiveNav("home");
                  }}
                >
                  Overview
                </SidebarItem>
                <SidebarItem
                  active={activeNav === "inbox"}
                  badge={<Badge variant="secondary">3</Badge>}
                  icon={
                    <HugeiconsIcon
                      aria-hidden="true"
                      className="size-4"
                      icon={InboxIcon}
                      strokeWidth={1.75}
                    />
                  }
                  onClick={() => {
                    setActiveNav("inbox");
                  }}
                >
                  Approvals
                </SidebarItem>
              </SidebarGroup>
            }
          >
            <SidebarGroup label="Maltor">
              <SidebarItem
                active={activeNav === "thread-main"}
                aria-expanded={branchExpanded}
                icon={
                  <HugeiconsIcon
                    aria-hidden="true"
                    className="size-4"
                    icon={Folder01Icon}
                    strokeWidth={1.75}
                  />
                }
                onClick={() => {
                  setActiveNav("thread-main");
                }}
                trailingAction={
                  <Button
                    aria-label={
                      branchExpanded ? "Collapse branch" : "Expand branch"
                    }
                    onClick={() => {
                      setBranchExpanded((prev) => !prev);
                    }}
                    size="icon-xs"
                    type="button"
                    variant="ghost"
                  >
                    <HugeiconsIcon
                      aria-hidden="true"
                      className="size-3.5"
                      icon={branchExpanded ? ArrowDown01Icon : ArrowRight01Icon}
                      strokeWidth={1.75}
                    />
                  </Button>
                }
              >
                Layout Skeleton
              </SidebarItem>

              {branchExpanded ? (
                <SidebarBranch>
                  <SidebarChildItem
                    active={activeNav === "sub-1"}
                    icon={
                      <HugeiconsIcon
                        aria-hidden="true"
                        className="size-4"
                        icon={File01Icon}
                        strokeWidth={1.75}
                      />
                    }
                    isLast
                    onClick={() => {
                      setActiveNav("sub-1");
                    }}
                  >
                    AppShell & Panes
                  </SidebarChildItem>
                </SidebarBranch>
              ) : null}
            </SidebarGroup>
          </SidebarRail>
        }
        titlebar={
          <AppShellTitlebar>
            <AppShellTitlebarSidebar>
              <div className="flex min-w-0 flex-1 items-center justify-between gap-2">
                <span className="text-foreground truncate text-xs font-semibold">
                  Maltor
                </span>
                <AppShellSidebarTrigger />
              </div>
            </AppShellTitlebarSidebar>

            <AppShellTitlebarMain>
              <span className="text-muted-foreground truncate text-xs">
                {windowTitle}
              </span>

              <div className="shell-titlebar-no-drag flex shrink-0 items-center gap-1">
                <Button
                  aria-label="Toggle changes pane"
                  aria-pressed={sideState !== "hidden"}
                  onClick={() => {
                    setSideState((prev) =>
                      prev === "hidden" ? "split" : "hidden"
                    );
                  }}
                  size="icon-sm"
                  type="button"
                  variant={sideState === "hidden" ? "ghost" : "secondary"}
                >
                  <HugeiconsIcon
                    aria-hidden="true"
                    icon={PanelRightIcon}
                    strokeWidth={1.75}
                  />
                </Button>
                <Button
                  aria-label="Toggle terminal"
                  aria-pressed={terminalOpen}
                  onClick={() => {
                    setTerminalOpen((prev) => !prev);
                  }}
                  size="icon-sm"
                  type="button"
                  variant={terminalOpen ? "secondary" : "ghost"}
                >
                  <HugeiconsIcon
                    aria-hidden="true"
                    icon={ComputerTerminal01Icon}
                    strokeWidth={1.75}
                  />
                </Button>
                <Button
                  aria-label="Open settings"
                  onClick={() => {
                    setSettingsOpen(true);
                  }}
                  size="icon-sm"
                  type="button"
                  variant="ghost"
                >
                  <HugeiconsIcon
                    aria-hidden="true"
                    icon={Settings01Icon}
                    strokeWidth={1.75}
                  />
                </Button>
              </div>
            </AppShellTitlebarMain>
          </AppShellTitlebar>
        }
        toggleSidebarLabel="Toggle sidebar"
      >
        <WorkspacePanes
          main={
            <ScrollArea
              className="h-full min-h-0"
              edgeFade="vertical"
              viewportClassName="p-4"
            >
              <div className="flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <Badge variant="outline">{platform}</Badge>
                    <Badge variant="secondary">{breakpoint}</Badge>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {platform === "web" ? null : (
                      <Button
                        aria-pressed={isFullscreen}
                        onClick={() => {
                          setIsFullscreen((prev) => !prev);
                        }}
                        size="xs"
                        type="button"
                        variant={isFullscreen ? "secondary" : "outline"}
                      >
                        {isFullscreen ? "Exit Fullscreen" : "Fullscreen"}
                      </Button>
                    )}
                    {isCompact ? (
                      <Button
                        aria-pressed={mobileImmersive}
                        onClick={() => {
                          setMobileImmersive((prev) => !prev);
                        }}
                        size="xs"
                        type="button"
                        variant={mobileImmersive ? "secondary" : "outline"}
                      >
                        Immersive
                      </Button>
                    ) : null}
                  </div>
                </div>

                <div className="border-hairline bg-muted/30 flex flex-col gap-2 rounded-xl border p-3">
                  <Label htmlFor={draftId}>
                    Draft (survives sidebar & modal)
                  </Label>
                  <Input
                    defaultValue="Type here, then collapse sidebar or open Settings."
                    id={draftId}
                  />
                </div>
              </div>
            </ScrollArea>
          }
          onSideStateChange={setSideState}
          onTerminalOpenChange={setTerminalOpen}
          side={
            <ScrollArea
              className="h-full min-h-0"
              edgeFade="vertical"
              viewportClassName="p-4"
            >
              <div className="flex flex-col gap-2 text-xs">
                <span className="text-foreground font-medium">Changes</span>
                <span className="text-muted-foreground font-mono">
                  app-shell.tsx (+18 -4)
                </span>
                <span className="text-muted-foreground font-mono">
                  sidebar-rail.tsx (+6 -2)
                </span>
              </div>
            </ScrollArea>
          }
          sideState={sideState}
          terminal={
            <ScrollArea
              className="h-full min-h-0"
              edgeFade="vertical"
              viewportClassName="p-3"
            >
              <div className="flex flex-col gap-1 font-mono text-xs">
                <span className="text-foreground font-medium">Terminal</span>
                <span className="text-muted-foreground">
                  $ pnpm check — passed
                </span>
              </div>
            </ScrollArea>
          }
          terminalOpen={terminalOpen}
        />
      </AppShell>
    </div>
  );
};

export const layout = "fullscreen" as const;

export default {
  "macOS Desktop": () => (
    <AppShellPlatformCase
      platform="mac-desktop"
      windowTitle="macOS · hiddenInset traffic lights"
    />
  ),
  "Windows / Linux Desktop": () => (
    <AppShellPlatformCase
      platform="win-linux-desktop"
      windowTitle="Windows / Linux · WCO titlebar inset"
    />
  ),
  Web: () => (
    <AppShellPlatformCase
      platform="web"
      windowTitle="Web · flush browser titlebar"
    />
  ),
};
