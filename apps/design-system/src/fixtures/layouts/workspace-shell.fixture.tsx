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
import { DesktopPanes } from "@maltor/ui/layouts/desktop-panes";
import {
  SidebarBranch,
  SidebarChildItem,
  SidebarGroup,
  SidebarItem,
  SidebarRail,
} from "@maltor/ui/layouts/sidebar-rail";
import type { ShellChrome } from "@maltor/ui/layouts/workspace-shell";
import { WorkspaceShell } from "@maltor/ui/layouts/workspace-shell";
import { useId, useState } from "react";

interface WorkspaceShellCaseProps {
  readonly chrome: ShellChrome;
  readonly windowTitle: string;
}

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
  const [inspectOpen, setInspectOpen] = useState(true);
  const [terminalOpen, setTerminalOpen] = useState(false);

  const showMacTrafficLights = chrome === "mac-desktop" && !isFullscreen;
  const showWinWco = chrome === "win-linux-desktop" && !isFullscreen;

  return (
    <div className="relative size-full">
      {showMacTrafficLights ? (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-3.5 left-3.5 z-30 flex items-center gap-1.5"
        >
          <span className="bg-destructive size-2.5 rounded-full" />
          <span className="bg-warning size-2.5 rounded-full" />
          <span className="bg-success size-2.5 rounded-full" />
        </div>
      ) : null}

      {showWinWco ? (
        <div
          aria-hidden="true"
          className="border-border bg-muted/60 text-muted-foreground pointer-events-none absolute top-1.5 right-2 z-30 flex h-6 items-center gap-2 rounded-md border px-2 font-mono text-xs"
        >
          <span>−</span>
          <span>□</span>
          <span>×</span>
        </div>
      ) : null}

      <WorkspaceShell
        chrome={chrome}
        className="h-full"
        headerActions={
          <>
            <Button
              aria-label="Toggle inspect pane"
              aria-pressed={inspectOpen}
              onClick={() => {
                setInspectOpen((prev) => !prev);
              }}
              size="icon-sm"
              type="button"
              variant={inspectOpen ? "secondary" : "ghost"}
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
          </>
        }
        headerTitle={
          <span className="text-muted-foreground truncate text-xs">
            {windowTitle}
          </span>
        }
        isFullscreen={isFullscreen}
        overlays={
          <Dialog onOpenChange={setSettingsOpen} open={settingsOpen}>
            <DialogContent>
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
                Flush Shell Refactor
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
                    WorkspaceShell & Panes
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
      >
        <DesktopPanes
          inspect={
            <ScrollArea
              className="h-full min-h-0"
              edgeFade="vertical"
              viewportClassName="p-4"
            >
              <div className="flex flex-col gap-2 text-xs">
                <span className="text-foreground font-medium">Changes</span>
                <span className="text-muted-foreground font-mono">
                  workspace-shell.tsx (+240)
                </span>
                <span className="text-muted-foreground font-mono">
                  desktop-panes.tsx (+190)
                </span>
              </div>
            </ScrollArea>
          }
          inspectOpen={inspectOpen}
          main={
            <ScrollArea
              className="h-full min-h-0"
              edgeFade="vertical"
              viewportClassName="p-4"
            >
              <div className="flex flex-col gap-3">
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
                    Draft (survives sidebar collapse &amp; overlays)
                  </Label>
                  <Input
                    defaultValue="Type here, then collapse sidebar or open Settings."
                    id={draftId}
                  />
                </div>
              </div>
            </ScrollArea>
          }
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
      </WorkspaceShell>
    </div>
  );
};

export const layout = "fullscreen" as const;

export default {
  "macOS Desktop": () => (
    <WorkspaceShellCase
      chrome="mac-desktop"
      windowTitle="macOS · flush traffic-light reservation"
    />
  ),
  "Windows / Linux Desktop": () => (
    <WorkspaceShellCase
      chrome="win-linux-desktop"
      windowTitle="Windows / Linux · WCO titlebar inset"
    />
  ),
  Web: () => (
    <WorkspaceShellCase
      chrome="web"
      windowTitle="Web · zero native window-control inset"
    />
  ),
};
