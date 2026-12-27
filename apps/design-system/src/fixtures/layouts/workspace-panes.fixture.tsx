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
import { Kbd } from "@maltor/ui/components/ui/kbd";
import {
  Message,
  MessageContent,
  MessageHeader,
} from "@maltor/ui/components/ui/message";
import { ScrollArea } from "@maltor/ui/components/ui/scroll-area";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@maltor/ui/components/ui/tooltip";
import { WorkspacePanes } from "@maltor/ui/layouts/workspace-panes";
import { WorkspaceTitlebar } from "@maltor/ui/layouts/workspace-shell";
import { useId, useState } from "react";

const CHANGED_FILES = [
  { path: "layouts/workspace-shell.tsx", added: "+245", removed: "-0" },
  { path: "layouts/workspace-panes.tsx", added: "+198", removed: "-0" },
  { path: "components/ui/kbd.tsx", added: "+26", removed: "-0" },
] as const;

const ChangedFilesList = () => (
  <div className="flex flex-col gap-1.5 px-3 py-2">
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
          <span className="text-success-foreground">{file.added}</span>{" "}
          <span className="text-destructive-foreground">{file.removed}</span>
        </span>
      </div>
    ))}
  </div>
);

const SessionThread = ({ draftId }: { readonly draftId: string }) => (
  <div className="bg-background flex h-full min-h-0 flex-col">
    <ScrollArea className="min-h-0 flex-1" data-edge-fade="vertical">
      <div className="flex flex-col gap-3 px-3.5 py-2">
        <Message align="end">
          <MessageContent>
            <MessageHeader>You</MessageHeader>
            <Bubble align="end" variant="default">
              <BubbleContent>
                Keep the draft and xterm mounted when swapping panes, and run
                the vertical hairline all the way to y=0.
              </BubbleContent>
            </Bubble>
          </MessageContent>
        </Message>
        <Message align="start">
          <MessageContent>
            <MessageHeader>Agent</MessageHeader>
            <Bubble align="start" variant="muted">
              <BubbleContent>
                Zero horizontal titlebar dividers — edit the draft below and
                toggle Swap or Terminal.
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
);

interface WorkspacePanesToolbarProps {
  readonly canSwap: boolean;
  readonly inspectOpen: boolean;
  readonly swapped: boolean;
  readonly terminalOpen: boolean;
  readonly onToggleInspect: () => void;
  readonly onToggleSwapped: () => void;
  readonly onToggleTerminal: () => void;
  readonly onReset: () => void;
}

const WorkspacePanesToolbar = ({
  canSwap,
  inspectOpen,
  swapped,
  terminalOpen,
  onToggleInspect,
  onToggleSwapped,
  onToggleTerminal,
  onReset,
}: WorkspacePanesToolbarProps) => (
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
            disabled={!canSwap}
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
            aria-label="Toggle inspect"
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
        <span>Toggle inspect</span>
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
            aria-label="Reset pane sizes"
            onClick={onReset}
            size="icon-sm"
            type="button"
            variant="ghost"
          >
            <HugeiconsIcon
              aria-hidden="true"
              icon={RefreshIcon}
              strokeWidth={1.75}
            />
          </Button>
        }
      />
      <TooltipContent side="bottom">Reset pane sizes</TooltipContent>
    </Tooltip>
  </>
);

interface WorkspacePanesDemoProps {
  readonly compact?: boolean;
  readonly initialSwapped?: boolean;
}

const WorkspacePanesDemo = ({
  compact = false,
  initialSwapped = false,
}: WorkspacePanesDemoProps) => {
  const draftId = useId();
  const [inspectOpen, setInspectOpen] = useState(!compact);
  const [swapped, setSwapped] = useState(initialSwapped);
  const [terminalOpen, setTerminalOpen] = useState(!compact);
  const [inspectWidth, setInspectWidth] = useState(320);
  const [terminalHeight, setTerminalHeight] = useState(234);

  const handleReset = () => {
    setInspectOpen(!compact);
    setSwapped(initialSwapped);
    setTerminalOpen(!compact);
    setInspectWidth(320);
    setTerminalHeight(234);
  };

  const controls = (
    <WorkspacePanesToolbar
      canSwap={!compact && inspectOpen}
      inspectOpen={inspectOpen}
      onReset={handleReset}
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

  const mainIsTrailing = compact || !inspectOpen || swapped;

  const panes = (
    <WorkspacePanes
      compact={compact}
      inspect={
        <ScrollArea className="min-h-0 flex-1" data-edge-fade="vertical">
          <ChangedFilesList />
        </ScrollArea>
      }
      inspectHeader={
        compact ? undefined : (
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
        )
      }
      inspectOpen={inspectOpen}
      inspectTitle="Inspect · Changes"
      inspectWidth={inspectWidth}
      main={<SessionThread draftId={draftId} />}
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
      onInspectOpenChange={setInspectOpen}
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
  );

  if (compact) {
    return (
      <div className="bg-muted/20 flex size-full items-center justify-center p-4">
        <div className="border-border bg-background relative size-full max-w-[390px] overflow-hidden rounded-xl border shadow-xs">
          {panes}
        </div>
      </div>
    );
  }

  return (
    <div className="bg-background text-foreground size-full min-h-0 overflow-hidden">
      {panes}
    </div>
  );
};

export const layout = "fullscreen" as const;

export default {
  "Docked Multi-Pane Grid": () => <WorkspacePanesDemo />,
  "Swapped Panes": () => <WorkspacePanesDemo initialSwapped />,
  "Compact Inspect Sheet": () => <WorkspacePanesDemo compact />,
};
