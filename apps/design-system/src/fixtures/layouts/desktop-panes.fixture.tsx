import {
  ArrowLeftRightIcon,
  ComputerTerminal01Icon,
  File01Icon,
  PanelRightIcon,
  RefreshIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { IconButton } from "@maltor/ui/components/icon-button";
import { Badge } from "@maltor/ui/components/ui/badge";
import { Bubble, BubbleContent } from "@maltor/ui/components/ui/bubble";
import { Input } from "@maltor/ui/components/ui/input";
import {
  Message,
  MessageContent,
  MessageHeader,
} from "@maltor/ui/components/ui/message";
import { ScrollArea } from "@maltor/ui/components/ui/scroll-area";
import { DesktopPanes } from "@maltor/ui/layouts/desktop-panes";
import { WorkspaceTitlebar } from "@maltor/ui/layouts/workspace-shell";
import { useId, useState } from "react";

const CHANGED_FILES = [
  { path: "layouts/workspace-shell.tsx", added: "+245", removed: "-0" },
  { path: "layouts/desktop-panes.tsx", added: "+198", removed: "-0" },
  { path: "components/icon-button.tsx", added: "+86", removed: "-0" },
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

  const controls = (
    <>
      <IconButton
        active={swapped}
        disabled={!inspectOpen}
        icon={ArrowLeftRightIcon}
        label="Swap panes"
        onClick={() => {
          setSwapped((prev) => !prev);
        }}
        shortcut="⌘⇧S"
        titlebar
      />
      <IconButton
        active={inspectOpen}
        icon={PanelRightIcon}
        label="Toggle inspect"
        onClick={() => {
          setInspectOpen((prev) => !prev);
        }}
        shortcut="⌘."
        titlebar
      />
      <IconButton
        active={terminalOpen}
        icon={ComputerTerminal01Icon}
        label="Toggle terminal"
        onClick={() => {
          setTerminalOpen((prev) => !prev);
        }}
        shortcut="⌘J"
        titlebar
      />
      <IconButton
        icon={RefreshIcon}
        label="Reset pane sizes"
        onClick={handleReset}
        titlebar
      />
    </>
  );

  const mainIsTrailing = !inspectOpen || swapped;

  return (
    <div className="bg-background text-foreground size-full min-h-0 overflow-hidden">
      <DesktopPanes
        inspect={
          <ScrollArea
            className="min-h-0 flex-1"
            edgeFade="vertical"
            viewportClassName="px-3 py-2"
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
        }
        inspectHeader={
          <WorkspaceTitlebar
            actions={swapped ? undefined : controls}
            title={
              <div className="flex min-w-0 items-center gap-2">
                <span className="text-foreground truncate text-xs font-medium">
                  Inspect · Changes
                </span>
                <Badge variant="secondary">3 files</Badge>
              </div>
            }
          />
        }
        inspectOpen={inspectOpen}
        inspectWidth={inspectWidth}
        main={
          <div className="bg-background flex h-full min-h-0 flex-col">
            <ScrollArea
              className="min-h-0 flex-1"
              edgeFade="vertical"
              viewportClassName="px-3.5 py-2"
            >
              <div className="flex flex-col gap-3">
                <Message align="end">
                  <MessageContent>
                    <MessageHeader>You</MessageHeader>
                    <Bubble align="end" variant="default">
                      <BubbleContent>
                        Keep the draft and xterm mounted when swapping panes,
                        and run the vertical hairline all the way to y=0.
                      </BubbleContent>
                    </Bubble>
                  </MessageContent>
                </Message>
                <Message align="start">
                  <MessageContent>
                    <MessageHeader>Agent</MessageHeader>
                    <Bubble align="start" variant="muted">
                      <BubbleContent>
                        Zero horizontal titlebar dividers — edit the draft below
                        and toggle Swap or Terminal.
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
        mainHeader={
          <WorkspaceTitlebar
            actions={mainIsTrailing ? controls : undefined}
            title={
              <div className="flex min-w-0 items-center gap-2">
                <span className="text-foreground truncate text-xs font-medium">
                  Main · Session
                </span>
                <Badge variant="outline">Full-Height y=0</Badge>
              </div>
            }
          />
        }
        onInspectWidthChange={setInspectWidth}
        onTerminalHeightChange={setTerminalHeight}
        swapped={swapped}
        terminal={
          <div className="bg-muted/20 flex h-full min-h-0 flex-col">
            <div className="flex h-8 shrink-0 items-center justify-between px-3">
              <span className="text-foreground font-mono text-xs font-medium">
                Terminal A (Main Column Only)
              </span>
              <span className="text-muted-foreground font-mono text-xs tabular-nums">
                {terminalHeight}px
              </span>
            </div>
            <div className="flex flex-col gap-1 px-3 pb-3 font-mono text-xs">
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
  );
};

export const layout = "fullscreen" as const;

export default {
  "Flush Full-Height Grid Stage": () => <DesktopPanesWorkbench />,
};
