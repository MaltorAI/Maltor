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
import { Badge } from "@maltor/ui/components/ui/badge";
import { Button } from "@maltor/ui/components/ui/button";
import { ScrollArea, ScrollBar } from "@maltor/ui/components/ui/scroll-area";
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
import { useState, useSyncExternalStore } from "react";

const REDLINE_GUIDES = [
  { coordinate: "8", leftClass: "left-2" },
  { coordinate: "16", leftClass: "left-4" },
  { coordinate: "24", leftClass: "left-6" },
  { coordinate: "40", leftClass: "left-10" },
  { coordinate: "64", leftClass: "left-16" },
] as const;

const RECENT_ITEMS = Array.from({ length: 8 }, (_, index) => {
  const num = index + 1;
  return {
    id: `recent-${num}`,
    label: `Session #${num} — worktree verification`,
    time: `${num * 4}m`,
  };
});

let redlinesVisible = false;
const redlineListeners = new Set<() => void>();

const subscribeRedlines = (listener: () => void): (() => void) => {
  redlineListeners.add(listener);
  return () => {
    redlineListeners.delete(listener);
  };
};

const getRedlinesSnapshot = (): boolean => redlinesVisible;

const toggleRedlines = (): void => {
  redlinesVisible = !redlinesVisible;
  for (const listener of redlineListeners) {
    listener();
  }
};

const SidebarRailToolbar = () => {
  const showRedlines = useSyncExternalStore(
    subscribeRedlines,
    getRedlinesSnapshot
  );

  return (
    <Button
      aria-pressed={showRedlines}
      onClick={toggleRedlines}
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
      Redlines
    </Button>
  );
};

interface SidebarRailSpecimenProps {
  readonly density: ResolvedSidebarDensity;
  readonly narrow?: boolean;
  readonly shortWindow?: boolean;
}

const SidebarRailSpecimen = ({
  density,
  narrow = false,
  shortWindow = false,
}: SidebarRailSpecimenProps) => {
  const showRedlines = useSyncExternalStore(
    subscribeRedlines,
    getRedlinesSnapshot
  );
  const [activeId, setActiveId] = useState("thread-main");
  const [expanded, setExpanded] = useState(true);

  return (
    <div className="bg-muted/20 flex size-full min-h-0 overflow-hidden">
      <ScrollArea className="min-h-0 flex-1">
        <div className="flex items-start justify-center p-4">
          <div
            className={cn(
              "border-border bg-sidebar flex shrink-0 flex-col overflow-hidden rounded-xl border shadow-xs",
              narrow ? "w-54" : "w-60"
            )}
          >
            {showRedlines ? (
              <div
                aria-hidden="true"
                className="border-border bg-muted/60 relative shrink-0 border-b px-2 pt-1 pb-2"
              >
                <div className="flex items-center justify-between gap-1">
                  {REDLINE_GUIDES.map((guide) => (
                    <span
                      className="bg-destructive/10 text-destructive rounded-xs px-1 font-mono text-xs tabular-nums"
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
                shortWindow ? "h-96" : "h-112"
              )}
            >
              <SidebarRail
                bottom={
                  <div className="flex w-full min-w-0 items-center justify-between gap-2">
                    <Button
                      className="-ml-2 gap-2 border-0 px-2 has-data-[icon=inline-start]:pl-2 [&_svg:not([class*='size-'])]:size-4"
                      onClick={() => {
                        toast.add({ title: "Settings", type: "info" });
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
                    <span className="text-muted-foreground font-mono text-xs">
                      Local · Online
                    </span>
                  </div>
                }
                density={density}
                shortWindow={shortWindow}
                top={
                  <SidebarGroup label="Global">
                    <SidebarItem
                      active={activeId === "home"}
                      icon={
                        <HugeiconsIcon
                          aria-hidden="true"
                          className="size-4"
                          icon={Home01Icon}
                          strokeWidth={1.75}
                        />
                      }
                      onClick={() => {
                        setActiveId("home");
                      }}
                    >
                      Overview
                    </SidebarItem>
                    <SidebarItem
                      active={activeId === "running"}
                      badge={<Badge variant="secondary">4</Badge>}
                      icon={
                        <HugeiconsIcon
                          aria-hidden="true"
                          className="size-4"
                          icon={Layers01Icon}
                          strokeWidth={1.75}
                        />
                      }
                      onClick={() => {
                        setActiveId("running");
                      }}
                    >
                      Running
                    </SidebarItem>
                  </SidebarGroup>
                }
              >
                <SidebarGroup label="Projects">
                  <SidebarItem
                    active={activeId === "thread-main"}
                    aria-expanded={expanded}
                    badge={
                      expanded ? null : <Badge variant="secondary">+2</Badge>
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
                      setActiveId("thread-main");
                    }}
                    trailingAction={
                      <div className="flex items-center gap-0.5">
                        <Button
                          aria-label={
                            expanded ? "Collapse branch" : "Expand branch"
                          }
                          onClick={() => {
                            setExpanded((prev) => !prev);
                          }}
                          size="icon-xs"
                          type="button"
                          variant="ghost"
                        >
                          <HugeiconsIcon
                            aria-hidden="true"
                            className="size-3.5"
                            icon={expanded ? ArrowDown01Icon : ArrowRight01Icon}
                            strokeWidth={1.75}
                          />
                        </Button>
                        <Button
                          aria-label="More actions"
                          onClick={() => {
                            toast.add({
                              title: "Thread actions",
                              type: "info",
                            });
                          }}
                          size="icon-xs"
                          type="button"
                          variant="ghost"
                        >
                          <HugeiconsIcon
                            aria-hidden="true"
                            className="size-3.5"
                            icon={MoreHorizontalIcon}
                            strokeWidth={1.75}
                          />
                        </Button>
                      </div>
                    }
                  >
                    Maltor Design System
                  </SidebarItem>

                  {expanded ? (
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
                        trailing="2m"
                      >
                        Sidebar Geometry
                      </SidebarChildItem>
                      <SidebarChildItem
                        active={activeId === "child-2"}
                        icon={
                          <HugeiconsIcon
                            aria-hidden="true"
                            className="size-4"
                            icon={CommandIcon}
                            strokeWidth={1.75}
                          />
                        }
                        isLast
                        onClick={() => {
                          setActiveId("child-2");
                        }}
                        trailing="5m"
                      >
                        Multi-Pane Swap
                      </SidebarChildItem>
                    </SidebarBranch>
                  ) : null}
                </SidebarGroup>

                <SidebarGroup label="Recent" maxVisible={5}>
                  {RECENT_ITEMS.map((item) => (
                    <SidebarItem
                      active={activeId === item.id}
                      icon={
                        <HugeiconsIcon
                          aria-hidden="true"
                          className="size-4"
                          icon={
                            item.id === "recent-1" ? Clock01Icon : File01Icon
                          }
                          strokeWidth={1.75}
                        />
                      }
                      key={item.id}
                      onClick={() => {
                        setActiveId(item.id);
                      }}
                      preview={
                        <div className="flex flex-col gap-1">
                          <span className="text-foreground font-medium">
                            {item.label}
                          </span>
                          <span className="text-muted-foreground">
                            Read-only hover preview · last activity {item.time}{" "}
                            ago
                          </span>
                        </div>
                      }
                      trailing={item.time}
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
        </div>
        <ScrollBar orientation="horizontal" />
      </ScrollArea>
    </div>
  );
};

export const layout = "fullscreen" as const;
export const toolbar = () => <SidebarRailToolbar />;

export default {
  "Desktop (240px · 32px)": () => <SidebarRailSpecimen density="desktop" />,
  "Touch (240px · 44px)": () => <SidebarRailSpecimen density="touch" />,
  "Narrow & Short (216px · ≤600px)": () => (
    <SidebarRailSpecimen density="desktop" narrow shortWindow />
  ),
};
