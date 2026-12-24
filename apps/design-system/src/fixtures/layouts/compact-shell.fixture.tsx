import {
  File01Icon,
  Folder01Icon,
  Home01Icon,
  InboxIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Badge } from "@maltor/ui/components/ui/badge";
import { Button } from "@maltor/ui/components/ui/button";
import { Input } from "@maltor/ui/components/ui/input";
import { ScrollArea } from "@maltor/ui/components/ui/scroll-area";
import { CompactShell } from "@maltor/ui/layouts/compact-shell";
import {
  SidebarGroup,
  SidebarItem,
  SidebarRail,
} from "@maltor/ui/layouts/sidebar-rail";
import { useState } from "react";

const CompactShellDemo = () => {
  const [activeNav, setActiveNav] = useState("thread-1");
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [inspectOpen, setInspectOpen] = useState(false);

  return (
    <div className="bg-muted/20 flex size-full items-center justify-center p-4">
      <div className="border-border bg-background size-full max-w-[390px] overflow-hidden rounded-xl border shadow-xs">
        <CompactShell
          bottomBar={
            <div className="flex items-center gap-2 px-3 py-2">
              <Input
                aria-label="Reply draft"
                className="text-[1rem]"
                placeholder="Message agent..."
              />
              <Button size="sm" type="button">
                Send
              </Button>
            </div>
          }
          className="h-full"
          headerTitle={
            <span className="text-foreground truncate text-sm font-semibold">
              Flush Shell Task
            </span>
          }
          inspect={
            <ScrollArea
              className="min-h-0 flex-1"
              edgeFade="vertical"
              viewportClassName="p-4"
            >
              <div className="flex flex-col gap-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-foreground font-medium">
                    Pending Diff Review
                  </span>
                  <Badge variant="secondary">2 files</Badge>
                </div>
                <div className="border-border bg-card rounded-lg border p-3 font-mono">
                  compact-shell.tsx (+152)
                </div>
                <div className="border-border bg-card rounded-lg border p-3 font-mono">
                  desktop-panes.tsx (+198)
                </div>
              </div>
            </ScrollArea>
          }
          inspectOpen={inspectOpen}
          inspectTitle="Changes & Terminal"
          onInspectOpenChange={setInspectOpen}
          onSidebarOpenChange={setSidebarOpen}
          sidebar={
            <SidebarRail density="touch">
              <SidebarGroup label="Workspace">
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
                    setSidebarOpen(false);
                  }}
                >
                  Overview
                </SidebarItem>
                <SidebarItem
                  active={activeNav === "approvals"}
                  badge={<Badge variant="secondary">2</Badge>}
                  icon={
                    <HugeiconsIcon
                      aria-hidden="true"
                      className="size-4"
                      icon={InboxIcon}
                      strokeWidth={1.75}
                    />
                  }
                  onClick={() => {
                    setActiveNav("approvals");
                    setSidebarOpen(false);
                  }}
                >
                  Approvals
                </SidebarItem>
              </SidebarGroup>
              <SidebarGroup label="Threads" maxVisible={5}>
                <SidebarItem
                  active={activeNav === "thread-1"}
                  icon={
                    <HugeiconsIcon
                      aria-hidden="true"
                      className="size-4"
                      icon={Folder01Icon}
                      strokeWidth={1.75}
                    />
                  }
                  onClick={() => {
                    setActiveNav("thread-1");
                    setSidebarOpen(false);
                  }}
                >
                  Flush Shell Task
                </SidebarItem>
                <SidebarItem
                  active={activeNav === "thread-2"}
                  icon={
                    <HugeiconsIcon
                      aria-hidden="true"
                      className="size-4"
                      icon={File01Icon}
                      strokeWidth={1.75}
                    />
                  }
                  onClick={() => {
                    setActiveNav("thread-2");
                    setSidebarOpen(false);
                  }}
                >
                  ACP Driver Audit
                </SidebarItem>
              </SidebarGroup>
            </SidebarRail>
          }
          sidebarOpen={sidebarOpen}
          sidebarTitle="Navigation"
        >
          <ScrollArea
            className="min-h-0 flex-1"
            edgeFade="vertical"
            viewportClassName="p-4"
          >
            <div className="flex flex-col gap-3 text-sm">
              <p className="text-muted-foreground">
                Single-view mobile stage (&lt; 768px) with sticky safe-area
                header, slide-over navigation sheet, and full-height inspect
                sheet.
              </p>
              <div className="flex flex-wrap gap-2">
                <Button
                  onClick={() => {
                    setSidebarOpen(true);
                  }}
                  size="sm"
                  type="button"
                  variant="outline"
                >
                  Open Nav Sheet
                </Button>
                <Button
                  onClick={() => {
                    setInspectOpen(true);
                  }}
                  size="sm"
                  type="button"
                  variant="outline"
                >
                  Open Inspect Sheet
                </Button>
              </div>
            </div>
          </ScrollArea>
        </CompactShell>
      </div>
    </div>
  );
};

export const layout = "fullscreen" as const;

export default {
  "Mobile Stage (390px)": () => <CompactShellDemo />,
};
