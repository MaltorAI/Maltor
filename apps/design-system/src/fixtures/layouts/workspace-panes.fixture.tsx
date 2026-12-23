import {
  ArrowLeftRightIcon,
  ComputerTerminal01Icon,
  File01Icon,
  RefreshIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { SegmentedControl } from "@maltor/ui/components/segmented-control";
import { Badge } from "@maltor/ui/components/ui/badge";
import { Bubble, BubbleContent } from "@maltor/ui/components/ui/bubble";
import { Button } from "@maltor/ui/components/ui/button";
import { Input } from "@maltor/ui/components/ui/input";
import {
  Message,
  MessageContent,
  MessageHeader,
} from "@maltor/ui/components/ui/message";
import { ScrollArea } from "@maltor/ui/components/ui/scroll-area";
import type {
  WorkspacePanesHandle,
  WorkspaceSideState,
} from "@maltor/ui/layouts/workspace-panes";
import { WorkspacePanes } from "@maltor/ui/layouts/workspace-panes";
import { useCallback, useId, useRef, useState } from "react";

const CHANGED_FILES = [
  { path: "workbench/shell.tsx", added: "+18", removed: "-6" },
  { path: "layouts/app-shell.tsx", added: "+42", removed: "-11" },
  { path: "shared/token-table.tsx", added: "+4", removed: "-2" },
] as const;

const SIDEBAR_HINTS = [
  "Refactor Workbench",
  "Multi-Host Sync",
  "Approval Gate",
] as const;

const WorkspacePanesWorkbench = () => {
  const draftId = useId();
  const [sideState, setSideState] = useState<WorkspaceSideState>("split");
  const [swapped, setSwapped] = useState(false);
  const [terminalOpen, setTerminalOpen] = useState(true);
  const workspaceRef = useRef<WorkspacePanesHandle | null>(null);

  const handleReset = useCallback(() => {
    setSideState("split");
    setSwapped(false);
    setTerminalOpen(true);
    workspaceRef.current?.resetSideWidth();
    workspaceRef.current?.resetTerminalHeight();
  }, []);

  return (
    <div className="bg-sidebar text-sidebar-foreground flex size-full min-h-0 flex-col overflow-hidden">
      <header className="flex h-10 shrink-0 items-center justify-between gap-2 px-3">
        <div className="flex min-w-0 items-center gap-2">
          <span
            aria-hidden="true"
            className="bg-primary text-primary-foreground inline-flex size-4 shrink-0 items-center justify-center rounded-sm text-xs font-semibold"
          >
            M
          </span>
          <span className="text-foreground truncate text-xs font-medium">
            Maltor · Workspace Stage
          </span>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
          <SegmentedControl<WorkspaceSideState>
            ariaLabel="Side pane state"
            layoutId="wp-workbench-side-state"
            onValueChange={setSideState}
            options={[
              { label: "Hidden", value: "hidden" },
              { label: "Split", value: "split" },
              { label: "Expanded", value: "expanded" },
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
            Swap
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
            Terminal
          </Button>
          <Button
            aria-label="Reset pane sizes"
            onClick={handleReset}
            size="icon-sm"
            type="button"
            variant="ghost"
          >
            <HugeiconsIcon
              aria-hidden="true"
              className="size-3.5"
              icon={RefreshIcon}
              strokeWidth={1.75}
            />
          </Button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 overflow-hidden">
        <aside
          aria-label="Sidebar context"
          className="hidden w-40 shrink-0 flex-col gap-1 px-3 py-2 md:flex"
        >
          <span className="text-muted-foreground px-2 pb-1 text-xs">
            Sessions
          </span>
          {SIDEBAR_HINTS.map((title, index) => (
            <div
              className={
                index === 0
                  ? "bg-sidebar-accent text-sidebar-accent-foreground truncate rounded-md px-2 py-1.5 text-xs font-medium"
                  : "text-muted-foreground truncate rounded-md px-2 py-1.5 text-xs"
              }
              key={title}
            >
              {title}
            </div>
          ))}
        </aside>

        <div className="flex min-w-0 flex-1 pr-1.5 pb-1.5 pl-1.5 md:pl-0">
          <div className="border-hairline bg-background flex min-h-0 min-w-0 flex-1 overflow-hidden rounded-xl border">
            <WorkspacePanes
              main={
                <div className="bg-background flex h-full min-h-0 flex-col">
                  <div className="border-hairline flex h-9 shrink-0 items-center justify-between border-b px-3">
                    <span className="text-foreground text-xs font-medium">
                      Main · Session
                    </span>
                    <Badge variant="outline">Draft Preserved</Badge>
                  </div>
                  <ScrollArea
                    className="min-h-0 flex-1"
                    edgeFade="vertical"
                    viewportClassName="p-3.5"
                  >
                    <div className="flex flex-col gap-3">
                      <Message align="end">
                        <MessageContent>
                          <MessageHeader>You</MessageHeader>
                          <Bubble align="end" variant="default">
                            <BubbleContent>
                              Keep the composer draft mounted when swapping
                              panes.
                            </BubbleContent>
                          </Bubble>
                        </MessageContent>
                      </Message>
                      <Message align="start">
                        <MessageContent>
                          <MessageHeader>Agent</MessageHeader>
                          <Bubble align="start" variant="muted">
                            <BubbleContent>
                              Done — edit the draft below and try Swap, Expand,
                              or Hide.
                            </BubbleContent>
                          </Bubble>
                        </MessageContent>
                      </Message>
                    </div>
                  </ScrollArea>
                  <div className="border-hairline shrink-0 border-t p-3">
                    <Input
                      aria-label="Session draft"
                      defaultValue="Unsent draft stays intact across pane swaps…"
                      id={draftId}
                    />
                  </div>
                </div>
              }
              onSideStateChange={setSideState}
              onSwappedChange={setSwapped}
              onTerminalOpenChange={setTerminalOpen}
              side={
                <div className="bg-background flex h-full min-h-0 flex-col">
                  <div className="border-hairline flex h-9 shrink-0 items-center justify-between border-b px-3">
                    <span className="text-foreground text-xs font-medium">
                      Side · Changes
                    </span>
                    <Badge variant="secondary">3 files</Badge>
                  </div>
                  <ScrollArea
                    className="min-h-0 flex-1"
                    edgeFade="vertical"
                    viewportClassName="p-3"
                  >
                    <div className="flex flex-col gap-1.5">
                      {CHANGED_FILES.map((file) => (
                        <div
                          className="border-hairline bg-card flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-xs"
                          key={file.path}
                        >
                          <span className="text-foreground flex min-w-0 items-center gap-1.5 font-mono">
                            <HugeiconsIcon
                              aria-hidden="true"
                              className="text-muted-foreground size-3.5 shrink-0"
                              icon={File01Icon}
                              strokeWidth={1.75}
                            />
                            <span className="truncate">{file.path}</span>
                          </span>
                          <span className="shrink-0 font-mono tabular-nums">
                            <span className="text-status-success-foreground">
                              {file.added}
                            </span>{" "}
                            <span className="text-status-danger-foreground">
                              {file.removed}
                            </span>
                          </span>
                        </div>
                      ))}
                    </div>
                  </ScrollArea>
                </div>
              }
              sideState={sideState}
              swapped={swapped}
              terminal={
                <div className="bg-muted/20 flex h-full min-h-0 flex-col">
                  <div className="border-hairline flex h-8 shrink-0 items-center justify-between border-b px-3">
                    <span className="text-foreground font-mono text-xs font-medium">
                      Terminal
                    </span>
                    <span className="text-muted-foreground font-mono text-xs">
                      zsh
                    </span>
                  </div>
                  <div className="flex flex-col gap-1 p-3 font-mono text-xs">
                    <span className="text-foreground">$ pnpm check</span>
                    <span className="text-status-success-foreground">
                      ✓ 33 test files passed
                    </span>
                    <span className="text-muted-foreground">
                      ✓ build complete in 1.1s
                    </span>
                  </div>
                </div>
              }
              terminalOpen={terminalOpen}
              workspaceRef={workspaceRef}
            />
          </div>
        </div>
      </div>
    </div>
  );
};

export const layout = "fullscreen" as const;

export default {
  "Interactive Workbench": () => <WorkspacePanesWorkbench />,
};
