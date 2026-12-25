import {
  ArrowDown01Icon,
  ArrowLeftRightIcon,
  ArrowRight01Icon,
  ComputerTerminal01Icon,
  File01Icon,
  FilterHorizontalIcon,
  Folder01Icon,
  Home01Icon,
  InboxIcon,
  PanelRightIcon,
  PencilEdit02Icon,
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
import { Kbd } from "@maltor/ui/components/ui/kbd";
import { Label } from "@maltor/ui/components/ui/label";
import { ScrollArea } from "@maltor/ui/components/ui/scroll-area";
import { Switch } from "@maltor/ui/components/ui/switch";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@maltor/ui/components/ui/tooltip";
import { DesktopPanes } from "@maltor/ui/layouts/desktop-panes";
import {
  SidebarBranch,
  SidebarChildItem,
  SidebarGroup,
  SidebarItem,
  SidebarRail,
} from "@maltor/ui/layouts/sidebar-rail";
import type { ShellChrome } from "@maltor/ui/layouts/workspace-shell";
import {
  WorkspaceShell,
  WorkspaceTitlebar,
} from "@maltor/ui/layouts/workspace-shell";
import { useId, useState } from "react";

interface WorkspaceShellCaseProps {
  readonly chrome: ShellChrome;
  readonly windowTitle: string;
}

interface WorkspacePaneToolbarProps {
  readonly inspectOpen: boolean;
  readonly swapped: boolean;
  readonly terminalOpen: boolean;
  readonly onToggleSwapped: () => void;
  readonly onToggleInspect: () => void;
  readonly onToggleTerminal: () => void;
  readonly onOpenSettings: () => void;
}

const WorkspacePaneToolbar = ({
  inspectOpen,
  swapped,
  terminalOpen,
  onToggleSwapped,
  onToggleInspect,
  onToggleTerminal,
  onOpenSettings,
}: WorkspacePaneToolbarProps) => (
  <>
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            aria-label="Swap panes"
            aria-pressed={swapped}
            className={
              swapped ? "bg-muted text-foreground" : "text-muted-foreground"
            }
            disabled={!inspectOpen}
            onClick={onToggleSwapped}
            size="icon-sm"
            type="button"
            variant="ghost"
          >
            <HugeiconsIcon
              aria-hidden="true"
              icon={ArrowLeftRightIcon}
              strokeWidth={1.75}
            />
          </Button>
        }
      />
      <TooltipContent side="bottom">
        <span>Swap panes</span>
        <Kbd>⌘⇧S</Kbd>
      </TooltipContent>
    </Tooltip>
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            aria-label="Toggle inspect pane"
            aria-pressed={inspectOpen}
            className={
              inspectOpen ? "bg-muted text-foreground" : "text-muted-foreground"
            }
            onClick={onToggleInspect}
            size="icon-sm"
            type="button"
            variant="ghost"
          >
            <HugeiconsIcon
              aria-hidden="true"
              icon={PanelRightIcon}
              strokeWidth={1.75}
            />
          </Button>
        }
      />
      <TooltipContent side="bottom">
        <span>Toggle inspect pane</span>
        <Kbd>⌘⌥B</Kbd>
      </TooltipContent>
    </Tooltip>
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            aria-label="Toggle terminal"
            aria-pressed={terminalOpen}
            className={
              terminalOpen
                ? "bg-muted text-foreground"
                : "text-muted-foreground"
            }
            onClick={onToggleTerminal}
            size="icon-sm"
            type="button"
            variant="ghost"
          >
            <HugeiconsIcon
              aria-hidden="true"
              icon={ComputerTerminal01Icon}
              strokeWidth={1.75}
            />
          </Button>
        }
      />
      <TooltipContent side="bottom">
        <span>Toggle terminal</span>
        <Kbd>⌘J</Kbd>
      </TooltipContent>
    </Tooltip>
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            aria-label="Open settings"
            onClick={onOpenSettings}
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
        }
      />
      <TooltipContent side="bottom">
        <span>Open settings</span>
        <Kbd>⌘,</Kbd>
      </TooltipContent>
    </Tooltip>
  </>
);

const WorkspaceShellCase = ({
  chrome,
  windowTitle,
}: WorkspaceShellCaseProps) => {
  const draftId = useId();
  const prefSwitchId = useId();

  const [isFullscreen, setIsFullscreen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [prefChecked, setPrefChecked] = useState(true);
  const [activeNav, setActiveNav] = useState("thread-main");
  const [branchExpanded, setBranchExpanded] = useState(true);
  const [filterOnlyActive, setFilterOnlyActive] = useState(false);
  const [threadCounter, setThreadCounter] = useState(1);
  const [inspectOpen, setInspectOpen] = useState(true);
  const [swapped, setSwapped] = useState(false);
  const [terminalOpen, setTerminalOpen] = useState(false);

  const showMacTrafficLights = chrome === "mac-desktop" && !isFullscreen;
  const showWinWco = chrome === "windows-desktop" && !isFullscreen;
  const mainIsLeading = !inspectOpen || !swapped;
  const mainIsTrailing = !inspectOpen || swapped;

  const paneActions = (
    <WorkspacePaneToolbar
      inspectOpen={inspectOpen}
      onOpenSettings={() => {
        setSettingsOpen(true);
      }}
      onToggleInspect={() => {
        setInspectOpen((prev) => !prev);
      }}
      onToggleSwapped={() => {
        setSwapped((prev) => !prev);
      }}
      onToggleTerminal={() => {
        setTerminalOpen((prev) => !prev);
      }}
      swapped={swapped}
      terminalOpen={terminalOpen}
    />
  );

  return (
    <div className="relative size-full">
      {showMacTrafficLights ? (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-4 left-4 z-30 flex items-center gap-2"
        >
          <span className="bg-destructive size-3 rounded-full" />
          <span className="bg-warning size-3 rounded-full" />
          <span className="bg-success size-3 rounded-full" />
        </div>
      ) : null}

      {showWinWco ? (
        <div
          aria-hidden="true"
          className="bg-muted/60 text-muted-foreground pointer-events-none absolute top-2.5 right-2 z-30 flex h-6 items-center gap-2 rounded-md px-2 font-mono text-xs"
        >
          <span>−</span>
          <span>□</span>
          <span>×</span>
        </div>
      ) : null}

      <WorkspaceShell
        chrome={chrome}
        className="h-full"
        collapsedSidebarActions={
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  aria-label="New thread"
                  onClick={() => {
                    setThreadCounter((prev) => prev + 1);
                  }}
                  size="icon-sm"
                  type="button"
                  variant="ghost"
                >
                  <HugeiconsIcon
                    aria-hidden="true"
                    icon={PencilEdit02Icon}
                    strokeWidth={1.75}
                  />
                </Button>
              }
            />
            <TooltipContent side="bottom">
              <span>New thread</span>
              <Kbd>⌘N</Kbd>
            </TooltipContent>
          </Tooltip>
        }
        headlessStage
        isFullscreen={isFullscreen}
        overlays={
          <Dialog onOpenChange={setSettingsOpen} open={settingsOpen}>
            <DialogContent finalFocus={false}>
              <DialogHeader>
                <DialogTitle>Global Settings</DialogTitle>
                <DialogDescription>
                  Mounted in WorkspaceShell overlays without unmounting canvas
                  state.
                </DialogDescription>
              </DialogHeader>
              <div className="border-border flex items-center justify-between gap-3 rounded-lg border p-3">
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
        sidebar={
          <SidebarRail
            bottom={
              <div className="w-full">
                <SidebarItem
                  icon={
                    <HugeiconsIcon
                      aria-hidden="true"
                      icon={Settings01Icon}
                      strokeWidth={1.75}
                    />
                  }
                  onClick={() => {
                    setSettingsOpen(true);
                  }}
                >
                  Settings
                </SidebarItem>
              </div>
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
            <SidebarGroup label={filterOnlyActive ? "Active Only" : "Maltor"}>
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
                  <Tooltip>
                    <TooltipTrigger
                      render={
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
                            icon={
                              branchExpanded
                                ? ArrowDown01Icon
                                : ArrowRight01Icon
                            }
                            strokeWidth={1.75}
                          />
                        </Button>
                      }
                    />
                    <TooltipContent>
                      {branchExpanded ? "Collapse branch" : "Expand branch"}
                    </TooltipContent>
                  </Tooltip>
                }
              >
                Flush Shell Refactor (#{threadCounter})
              </SidebarItem>

              {branchExpanded && !filterOnlyActive ? (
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
                    WorkspaceShell &amp; Panes
                  </SidebarChildItem>
                </SidebarBranch>
              ) : null}
            </SidebarGroup>
          </SidebarRail>
        }
        sidebarHeader={
          <span className="text-foreground truncate text-xs font-semibold">
            Maltor
          </span>
        }
        sidebarHeaderActions={
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  aria-label="Filter threads"
                  aria-pressed={filterOnlyActive}
                  className={
                    filterOnlyActive
                      ? "bg-muted text-foreground"
                      : "text-muted-foreground"
                  }
                  onClick={() => {
                    setFilterOnlyActive((prev) => !prev);
                  }}
                  size="icon-sm"
                  type="button"
                  variant="ghost"
                >
                  <HugeiconsIcon
                    aria-hidden="true"
                    icon={FilterHorizontalIcon}
                    strokeWidth={1.75}
                  />
                </Button>
              }
            />
            <TooltipContent side="bottom">Filter threads</TooltipContent>
          </Tooltip>
        }
        toggleSidebarShortcut="⌘B"
      >
        <DesktopPanes
          // Reserve extra width so "Inspect · Changes" clears Windows WCO padding plus 4 toolbar buttons.
          defaultInspectWidth={chrome === "windows-desktop" ? 440 : 320}
          inspect={
            <ScrollArea className="h-full min-h-0" data-edge-fade="vertical">
              <div className="flex flex-col gap-2 px-4 py-3 text-xs">
                <span className="text-muted-foreground font-mono">
                  workspace-shell.tsx (+240)
                </span>
                <span className="text-muted-foreground font-mono">
                  desktop-panes.tsx (+190)
                </span>
                <span className="text-muted-foreground font-mono">
                  kbd.tsx (+26)
                </span>
              </div>
            </ScrollArea>
          }
          inspectHeader={
            <WorkspaceTitlebar
              actions={swapped ? undefined : paneActions}
              leadingEdge={swapped}
              title={
                <span className="text-foreground truncate text-xs font-medium">
                  Inspect · Changes
                </span>
              }
              trailingEdge={!swapped}
            />
          }
          inspectOpen={inspectOpen}
          main={
            <ScrollArea className="h-full min-h-0" data-edge-fade="vertical">
              <div className="flex flex-col gap-3 px-4 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Badge variant="outline">{chrome}</Badge>
                  {chrome === "web" ? null : (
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
                </div>

                <div className="border-border bg-muted/30 flex flex-col gap-2 rounded-xl border p-3">
                  <Label htmlFor={draftId}>
                    Draft (survives collapse, swap &amp; overlays)
                  </Label>
                  <Input
                    defaultValue="Collapse sidebar: New Thread surfaces, Filter hides; Inspect hairline reaches y=0."
                    id={draftId}
                  />
                </div>
              </div>
            </ScrollArea>
          }
          mainHeader={
            <WorkspaceTitlebar
              actions={mainIsTrailing ? paneActions : undefined}
              leadingEdge={mainIsLeading}
              title={
                <span className="text-muted-foreground truncate text-xs">
                  {windowTitle}
                </span>
              }
              trailingEdge={mainIsTrailing}
            />
          }
          swapped={swapped}
          terminal={
            <ScrollArea className="h-full min-h-0" data-edge-fade="vertical">
              <div className="flex flex-col gap-1 p-3 font-mono text-xs">
                <span className="text-foreground font-medium">Terminal</span>
                <span className="text-muted-foreground">
                  $ pnpm check — passed
                </span>
              </div>
            </ScrollArea>
          }
          terminalOpen={terminalOpen}
        />
      </WorkspaceShell>
    </div>
  );
};

export const layout = "fullscreen" as const;

export default {
  "macOS Desktop": () => (
    <WorkspaceShellCase
      chrome="mac-desktop"
      windowTitle="macOS · full-height flush 3-col (y=0 divider)"
    />
  ),
  "Windows Desktop": () => (
    <WorkspaceShellCase
      chrome="windows-desktop"
      windowTitle="Windows · WCO titlebar inset"
    />
  ),
  "Linux Desktop": () => (
    <WorkspaceShellCase
      chrome="linux-desktop"
      windowTitle="Linux · native OS decorations (zero WCO inset)"
    />
  ),
  Web: () => (
    <WorkspaceShellCase
      chrome="web"
      windowTitle="Web · zero native window-control inset"
    />
  ),
};
