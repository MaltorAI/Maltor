import {
  ArrowLeftRightIcon,
  ComputerTerminal01Icon,
  File01Icon,
  PanelRightIcon,
  RefreshIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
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
import { DesktopPanes } from "@maltor/ui/layouts/desktop-panes";
import { useId, useState } from "react";

const CHANGED_FILES = [
  { path: "layouts/workspace-shell.tsx", added: "+245", removed: "-0" },
  { path: "layouts/desktop-panes.tsx", added: "+198", removed: "-0" },
  { path: "layouts/compact-shell.tsx", added: "+152", removed: "-0" },
] as const;

const DesktopPanesWorkbench = () => {
  const draftId = useId();
  const [inspectOpen, setInspectOpen] = useState(true);
  const [swapped, setSwapped] = useState(false);
  const [terminalOpen, setTerminalOpen] = useState(true);
  const [inspectWidth, setInspectWidth] = useState(320);
  const [terminalHeight, setTerminalHeight] = useState(234);

  const handleReset = () => {
    setInspectOpen(true);
    setSwapped(false);
    setTerminalOpen(true);
    setInspectWidth(320);
    setTerminalHeight(234);
  };

  return (
    <div className="bg-background text-foreground flex size-full min-h-0 flex-col overflow-hidden">
      <header className="border-border flex h-[var(--shell-titlebar-height)] shrink-0 items-center justify-between gap-2 border-b px-3">
        <span className="text-foreground truncate text-xs font-medium">
          Single-Layer CSS Grid · DesktopPanes
        </span>

        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
          <Button
            aria-pressed={inspectOpen}
            onClick={() => {
              setInspectOpen((prev) => !prev);
            }}
            size="sm"
            type="button"
            variant={inspectOpen ? "secondary" : "outline"}
          >
            <HugeiconsIcon
              aria-hidden="true"
              data-icon="inline-start"
              icon={PanelRightIcon}
              strokeWidth={1.75}
            />
            Inspect
          </Button>
          <Button
            aria-pressed={swapped}
            disabled={!inspectOpen}
            onClick={() => {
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

      <div className="min-h-0 flex-1 overflow-hidden">
        <DesktopPanes
          inspect={
            <div className="bg-background flex h-full min-h-0 flex-col">
              <div className="border-border flex h-9 shrink-0 items-center justify-between border-b px-3">
                <span className="text-foreground text-xs font-medium">
                  Inspect · Changes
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
                      className="border-border bg-card flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-xs"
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
                        <span className="text-success-foreground">
                          {file.added}
                        </span>{" "}
                        <span className="text-destructive-foreground">
                          {file.removed}
                        </span>
                      </span>
                    </div>
                  ))}
                </div>
              </ScrollArea>
            </div>
          }
          inspectOpen={inspectOpen}
          inspectWidth={inspectWidth}
          main={
            <div className="bg-background flex h-full min-h-0 flex-col">
              <div className="border-border flex h-9 shrink-0 items-center justify-between border-b px-3">
                <span className="text-foreground text-xs font-medium">
                  Main · Session
                </span>
                <Badge variant="outline">Zero-Unmount Swap</Badge>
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
                          Keep the draft and xterm mounted when swapping panes.
                        </BubbleContent>
                      </Bubble>
                    </MessageContent>
                  </Message>
                  <Message align="start">
                    <MessageContent>
                      <MessageHeader>Agent</MessageHeader>
                      <Bubble align="start" variant="muted">
                        <BubbleContent>
                          Swapping only updates CSS Grid placement — edit the
                          draft below and toggle Swap or Terminal.
                        </BubbleContent>
                      </Bubble>
                    </MessageContent>
                  </Message>
                </div>
              </ScrollArea>
              <div className="border-border shrink-0 border-t p-3">
                <Input
                  aria-label="Session draft"
                  defaultValue="Unsent draft stays mounted across swaps…"
                  id={draftId}
                />
              </div>
            </div>
          }
          onInspectWidthChange={setInspectWidth}
          onTerminalHeightChange={setTerminalHeight}
          swapped={swapped}
          terminal={
            <div className="bg-muted/20 flex h-full min-h-0 flex-col">
              <div className="border-border flex h-8 shrink-0 items-center justify-between border-b px-3">
                <span className="text-foreground font-mono text-xs font-medium">
                  Terminal A (Main Column Only)
                </span>
                <span className="text-muted-foreground font-mono text-xs tabular-nums">
                  {terminalHeight}px
                </span>
              </div>
              <div className="flex flex-col gap-1 p-3 font-mono text-xs">
                <span className="text-foreground">$ pnpm check</span>
                <span className="text-success-foreground">
                  ✓ all layout suites passed
                </span>
              </div>
            </div>
          }
          terminalHeight={terminalHeight}
          terminalOpen={terminalOpen}
        />
      </div>
    </div>
  );
};

export const layout = "fullscreen" as const;

export default {
  "Interactive Grid Stage": () => <DesktopPanesWorkbench />,
};
