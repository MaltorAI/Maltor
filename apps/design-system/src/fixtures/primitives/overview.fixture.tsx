import {
  Alert02Icon,
  ArrowDown01Icon,
  ArrowRight01Icon,
  Brain02Icon,
  Cancel01Icon,
  CheckmarkCircle02Icon,
  Download01Icon,
  File01Icon,
  Folder01Icon,
  GitBranchIcon,
  Image01Icon,
  InformationCircleIcon,
  Search01Icon,
  TerminalIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  Attachment,
  AttachmentAction,
  AttachmentActions,
  AttachmentContent,
  AttachmentDescription,
  AttachmentGroup,
  AttachmentMedia,
  AttachmentTitle,
} from "@maltor/ui/components/ui/attachment";
import { Badge } from "@maltor/ui/components/ui/badge";
import { Bubble, BubbleContent } from "@maltor/ui/components/ui/bubble";
import { Button } from "@maltor/ui/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@maltor/ui/components/ui/card";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@maltor/ui/components/ui/collapsible";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@maltor/ui/components/ui/dialog";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "@maltor/ui/components/ui/field";
import { Input } from "@maltor/ui/components/ui/input";
import { Label } from "@maltor/ui/components/ui/label";
import {
  Marker,
  MarkerContent,
  MarkerIcon,
} from "@maltor/ui/components/ui/marker";
import {
  Message,
  MessageContent,
  MessageHeader,
} from "@maltor/ui/components/ui/message";
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from "@maltor/ui/components/ui/message-scroller";
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@maltor/ui/components/ui/popover";
import { ScrollArea } from "@maltor/ui/components/ui/scroll-area";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@maltor/ui/components/ui/select";
import { Separator } from "@maltor/ui/components/ui/separator";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@maltor/ui/components/ui/sheet";
import { Switch } from "@maltor/ui/components/ui/switch";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@maltor/ui/components/ui/tabs";
import { toast } from "@maltor/ui/components/ui/toast";
import { Toggle } from "@maltor/ui/components/ui/toggle";
import {
  ToggleGroup,
  ToggleGroupItem,
} from "@maltor/ui/components/ui/toggle-group";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@maltor/ui/components/ui/tooltip";
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceDescription,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from "@maltor/ui/components/ui/trace";
import { useId, useState } from "react";

const ButtonsAndStatusCase = () => (
  <div className="flex flex-col gap-4">
    <div className="flex flex-wrap items-center gap-2">
      <Button type="button">Primary</Button>
      <Button type="button" variant="secondary">
        Secondary
      </Button>
      <Button type="button" variant="outline">
        Outline
      </Button>
      <Button type="button" variant="ghost">
        Ghost
      </Button>
      <Button type="button" variant="destructive">
        Destructive
      </Button>
      <Button type="button" variant="link">
        Link
      </Button>
      <Button disabled type="button">
        Disabled
      </Button>
    </div>

    <div className="flex flex-wrap items-center gap-2">
      <Button size="xs" type="button" variant="outline">
        xs
      </Button>
      <Button size="sm" type="button" variant="outline">
        sm
      </Button>
      <Button size="default" type="button" variant="outline">
        default
      </Button>
      <Button size="lg" type="button" variant="outline">
        lg
      </Button>
      <Badge>Default</Badge>
      <Badge variant="secondary">Secondary</Badge>
      <Badge variant="outline">Outline</Badge>
      <Badge variant="destructive">Destructive</Badge>
    </div>

    <Separator />

    <div className="flex flex-wrap items-center gap-2 text-xs">
      <span className="border-status-info-border bg-status-info-subtle text-status-info-foreground inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 font-medium">
        <HugeiconsIcon
          aria-hidden="true"
          className="text-status-info size-3.5"
          icon={InformationCircleIcon}
          strokeWidth={1.75}
        />
        Info
      </span>
      <span className="border-status-success-border bg-status-success-subtle text-status-success-foreground inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 font-medium">
        <HugeiconsIcon
          aria-hidden="true"
          className="text-status-success size-3.5"
          icon={CheckmarkCircle02Icon}
          strokeWidth={1.75}
        />
        Success
      </span>
      <span className="border-status-warning-border bg-status-warning-subtle text-status-warning-foreground inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 font-medium">
        <HugeiconsIcon
          aria-hidden="true"
          className="text-status-warning size-3.5"
          icon={Alert02Icon}
          strokeWidth={1.75}
        />
        Warning
      </span>
      <span className="border-status-danger-border bg-status-danger-subtle text-status-danger-foreground inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 font-medium">
        <HugeiconsIcon
          aria-hidden="true"
          className="text-status-danger size-3.5"
          icon={Alert02Icon}
          strokeWidth={1.75}
        />
        Danger
      </span>
    </div>
  </div>
);

const DRIVER_LABELS: Record<string, string> = {
  acp: "ACP v1 Driver",
  codex: "Codex Native",
  claude: "Claude Native",
};

const InputsAndSelectionCase = () => {
  const defaultId = useId();
  const invalidId = useId();
  const invalidErrId = useId();
  const switchId = useId();
  const [driver, setDriver] = useState("acp");
  const [enabled, setEnabled] = useState(true);
  const [toggled, setToggled] = useState(true);
  const [groupValue, setGroupValue] = useState<string[]>(["left"]);

  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
      <Field>
        <FieldLabel htmlFor={defaultId}>Host URL</FieldLabel>
        <Input
          defaultValue="http://127.0.0.1:14310"
          id={defaultId}
          placeholder="http://127.0.0.1:14310"
        />
        <FieldDescription>Loopback daemon endpoint.</FieldDescription>
      </Field>

      <Field>
        <FieldLabel htmlFor={invalidId}>Invalid Input</FieldLabel>
        <Input
          aria-describedby={invalidErrId}
          aria-invalid="true"
          defaultValue="not-a-valid-host"
          id={invalidId}
        />
        <FieldError id={invalidErrId}>
          Must include http:// or https://.
        </FieldError>
      </Field>

      <div className="flex flex-wrap items-center gap-3">
        <Select
          onValueChange={(nextValue) => {
            if (typeof nextValue === "string") {
              setDriver(nextValue);
            }
          }}
          value={driver}
        >
          <SelectTrigger aria-label="Agent driver" className="w-44" size="sm">
            <SelectValue>{DRIVER_LABELS[driver] ?? driver}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              <SelectItem value="acp">ACP v1 Driver</SelectItem>
              <SelectItem value="codex">Codex Native</SelectItem>
              <SelectItem value="claude">Claude Native</SelectItem>
            </SelectGroup>
          </SelectContent>
        </Select>

        <div className="flex items-center gap-2">
          <Switch
            checked={enabled}
            id={switchId}
            onCheckedChange={setEnabled}
            size="sm"
          />
          <Label htmlFor={switchId}>Auto-reconnect</Label>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Toggle
          onPressedChange={setToggled}
          pressed={toggled}
          size="sm"
          variant="outline"
        >
          Wrap lines
        </Toggle>
        <ToggleGroup
          aria-label="Alignment"
          onValueChange={setGroupValue}
          size="sm"
          value={groupValue}
          variant="outline"
        >
          <ToggleGroupItem value="left">Left</ToggleGroupItem>
          <ToggleGroupItem value="center">Center</ToggleGroupItem>
          <ToggleGroupItem value="right">Right</ToggleGroupItem>
        </ToggleGroup>
      </div>
    </div>
  );
};

const TabsAndOverlaysCase = () => {
  const [collapsibleOpen, setCollapsibleOpen] = useState(true);
  const popoverInputId = useId();

  return (
    <div className="flex flex-col gap-5">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Tabs defaultValue="overview">
          <TabsList>
            <TabsTrigger value="overview">Overview</TabsTrigger>
            <TabsTrigger value="changes">Changes</TabsTrigger>
            <TabsTrigger value="terminal">Terminal</TabsTrigger>
          </TabsList>
          <TabsContent value="overview">
            <p className="text-muted-foreground pt-2.5 text-xs">
              Default pill track with Base UI sliding indicator.
            </p>
          </TabsContent>
          <TabsContent value="changes">
            <p className="text-muted-foreground pt-2.5 text-xs">
              Modified files and diff hunks.
            </p>
          </TabsContent>
          <TabsContent value="terminal">
            <p className="text-muted-foreground pt-2.5 text-xs">
              Interactive PTY session output.
            </p>
          </TabsContent>
        </Tabs>

        <Tabs defaultValue="visual">
          <TabsList variant="line">
            <TabsTrigger value="visual">Visual</TabsTrigger>
            <TabsTrigger value="json">JSON</TabsTrigger>
            <TabsTrigger disabled value="disabled">
              Disabled
            </TabsTrigger>
          </TabsList>
          <TabsContent value="visual">
            <p className="text-muted-foreground pt-2.5 text-xs">
              Underline tabs variant.
            </p>
          </TabsContent>
          <TabsContent value="json">
            <p className="text-muted-foreground pt-2.5 text-xs">
              Raw JSON payload inspection.
            </p>
          </TabsContent>
        </Tabs>
      </div>

      <Separator />

      <div className="flex flex-wrap items-center gap-2">
        <Dialog>
          <DialogTrigger
            render={<Button size="sm" type="button" variant="outline" />}
          >
            Dialog
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Remove Worktree</DialogTitle>
              <DialogDescription>
                Uncommitted edits inside this worktree will be permanently
                deleted.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <DialogClose
                render={<Button size="sm" type="button" variant="outline" />}
              >
                Cancel
              </DialogClose>
              <DialogClose
                render={
                  <Button size="sm" type="button" variant="destructive" />
                }
              >
                Remove
              </DialogClose>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <Sheet>
          <SheetTrigger
            render={<Button size="sm" type="button" variant="outline" />}
          >
            Modal Sheet
          </SheetTrigger>
          <SheetContent side="right">
            <SheetHeader>
              <SheetTitle>Inspector Sheet</SheetTitle>
              <SheetDescription>
                Modal drawer with backdrop dim.
              </SheetDescription>
            </SheetHeader>
            <SheetFooter>
              <p className="text-muted-foreground text-xs">
                Press Escape to close.
              </p>
            </SheetFooter>
          </SheetContent>
        </Sheet>

        <Sheet modal={false}>
          <SheetTrigger
            render={<Button size="sm" type="button" variant="outline" />}
          >
            Non-Modal Sheet
          </SheetTrigger>
          <SheetContent showOverlay={false} side="right">
            <SheetHeader>
              <SheetTitle>Non-Modal Sheet</SheetTitle>
              <SheetDescription>
                Canvas remains interactive behind.
              </SheetDescription>
            </SheetHeader>
          </SheetContent>
        </Sheet>

        <Popover>
          <PopoverTrigger
            render={<Button size="sm" type="button" variant="outline" />}
          >
            Popover
          </PopoverTrigger>
          <PopoverContent align="start" className="w-64">
            <PopoverHeader>
              <PopoverTitle>Branch</PopoverTitle>
              <PopoverDescription>Isolated worktree target.</PopoverDescription>
            </PopoverHeader>
            <div className="flex flex-col gap-1.5 pt-2">
              <Label htmlFor={popoverInputId}>Name</Label>
              <Input defaultValue="feat/workbench" id={popoverInputId} />
            </div>
          </PopoverContent>
        </Popover>

        <Tooltip>
          <TooltipTrigger
            render={<Button size="sm" type="button" variant="outline" />}
          >
            Tooltip
          </TooltipTrigger>
          <TooltipContent>Keyboard and pointer tooltip</TooltipContent>
        </Tooltip>
      </div>

      <Separator />

      <div className="flex flex-wrap items-center gap-2">
        <Button
          onClick={() => {
            toast.add({ title: "Syncing workspace state", type: "info" });
          }}
          size="sm"
          type="button"
          variant="outline"
        >
          Info Toast
        </Button>

        <Button
          onClick={() => {
            toast.add({ title: "Saved workspace state", type: "success" });
          }}
          size="sm"
          type="button"
          variant="outline"
        >
          Success Toast
        </Button>

        <Button
          onClick={() => {
            toast.add({ title: "Daemon connection degraded", type: "warning" });
          }}
          size="sm"
          type="button"
          variant="outline"
        >
          Warning Toast
        </Button>

        <Button
          onClick={() => {
            toast.add({ title: "Failed to reach daemon host", type: "error" });
          }}
          size="sm"
          type="button"
          variant="destructive"
        >
          Error Toast
        </Button>

        <Button
          onClick={() => {
            toast.add({
              title: "Worktree archived",
              description: "feat/workbench was moved to archive.",
              type: "info",
              actionProps: {
                children: "Undo",
                onClick: () => {
                  toast.add({ title: "Restored worktree", type: "success" });
                },
              },
            });
          }}
          size="sm"
          type="button"
          variant="secondary"
        >
          Undo Toast
        </Button>

        <Button
          onClick={() => {
            // oxlint-disable-next-line promise/avoid-new -- Simulated delay for toast.promise() loading state verification.
            const task = new Promise<string>((resolve) => {
              globalThis.setTimeout(() => {
                resolve("ok");
              }, 900);
            });
            void toast.promise(task, {
              loading: "Running workspace checks…",
              success: "All checks passed",
              error: "Workspace checks failed",
            });
          }}
          size="sm"
          type="button"
          variant="secondary"
        >
          Async Toast
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Collapsible Group</CardTitle>
            <CardDescription>
              Disclosure primitive + nested file list.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Collapsible
              onOpenChange={setCollapsibleOpen}
              open={collapsibleOpen}
            >
              <CollapsibleTrigger
                render={<Button size="sm" type="button" variant="ghost" />}
              >
                <HugeiconsIcon
                  aria-hidden="true"
                  icon={collapsibleOpen ? ArrowDown01Icon : ArrowRight01Icon}
                  strokeWidth={1.75}
                />
                <HugeiconsIcon
                  aria-hidden="true"
                  icon={Folder01Icon}
                  strokeWidth={1.75}
                />
                <span className="font-mono text-xs">
                  packages/ui/src/blocks/
                </span>
              </CollapsibleTrigger>
              <CollapsibleContent className="mt-2">
                <div className="border-hairline flex flex-col gap-1 rounded-lg border p-2.5 font-mono text-xs">
                  <span className="truncate">markdown/markdown.tsx</span>
                  <span className="truncate">composer/tray-well.tsx</span>
                </div>
              </CollapsibleContent>
            </Collapsible>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>ScrollArea Edge Fade</CardTitle>
            <CardDescription>
              Inset focus-ring + vertical edge fade.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="border-hairline overflow-hidden rounded-lg border">
              <ScrollArea className="h-28" edgeFade="vertical">
                <div className="flex flex-col gap-1 p-2.5 font-mono text-xs">
                  {Array.from({ length: 12 }, (_, idx) => (
                    <div
                      className="text-muted-foreground"
                      key={`row-${idx + 1}`}
                    >
                      {`[${String(idx + 1).padStart(2, "0")}] worker event seq=${100 + idx}`}
                    </div>
                  ))}
                </div>
              </ScrollArea>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
};

const ChatPrimitivesCase = () => (
  <div className="mx-auto flex w-full max-w-2xl flex-col gap-5">
    <Marker variant="separator">
      <MarkerIcon>
        <HugeiconsIcon
          aria-hidden="true"
          icon={GitBranchIcon}
          strokeWidth={1.75}
        />
      </MarkerIcon>
      <MarkerContent>Checkpoint · feat/workbench</MarkerContent>
    </Marker>

    <Message align="end">
      <MessageContent>
        <MessageHeader>You</MessageHeader>
        <Bubble align="end" variant="default">
          <BubbleContent>
            Inspect the diff and verify streaming fallback under mobile widths.
          </BubbleContent>
        </Bubble>
      </MessageContent>
    </Message>

    <Trace>
      <TraceLine status="running">
        <TraceIcon>
          <HugeiconsIcon
            aria-hidden="true"
            icon={Search01Icon}
            strokeWidth={1.75}
          />
        </TraceIcon>
        <TraceTitle>Scanning fixture modules</TraceTitle>
        <TraceDescription>1.2s</TraceDescription>
      </TraceLine>
      <TraceCollapsible defaultOpen>
        <TraceCollapsibleTrigger>
          <TraceLine>
            <TraceIcon>
              <HugeiconsIcon
                aria-hidden="true"
                icon={Brain02Icon}
                strokeWidth={1.75}
              />
            </TraceIcon>
            <TraceTitle>Reasoning</TraceTitle>
            <TraceDescription>420ms</TraceDescription>
          </TraceLine>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent>
          Verified zero i18n runtime overhead and isolated preview postMessage
          sync.
        </TraceCollapsibleContent>
      </TraceCollapsible>
      <TraceLine status="error">
        <TraceIcon>
          <HugeiconsIcon
            aria-hidden="true"
            icon={TerminalIcon}
            strokeWidth={1.75}
          />
        </TraceIcon>
        <TraceTitle>Simulated failing check</TraceTitle>
        <TraceDescription>exit 1</TraceDescription>
      </TraceLine>
    </Trace>

    <AttachmentGroup>
      <Attachment state="done">
        <AttachmentMedia variant="icon">
          <HugeiconsIcon
            aria-hidden="true"
            icon={File01Icon}
            strokeWidth={1.75}
          />
        </AttachmentMedia>
        <AttachmentContent>
          <AttachmentTitle>architecture-spec.md</AttachmentTitle>
          <AttachmentDescription>Markdown · 48 KB</AttachmentDescription>
        </AttachmentContent>
        <AttachmentActions>
          <AttachmentAction
            aria-label="Download attachment"
            onClick={() => {
              toast.add({
                title: "Downloaded architecture-spec.md",
                type: "info",
              });
            }}
          >
            <HugeiconsIcon
              aria-hidden="true"
              icon={Download01Icon}
              strokeWidth={1.75}
            />
          </AttachmentAction>
        </AttachmentActions>
      </Attachment>
      <Attachment state="uploading">
        <AttachmentMedia variant="icon">
          <HugeiconsIcon
            aria-hidden="true"
            icon={Image01Icon}
            strokeWidth={1.75}
          />
        </AttachmentMedia>
        <AttachmentContent>
          <AttachmentTitle>capture.png</AttachmentTitle>
          <AttachmentDescription>Uploading…</AttachmentDescription>
        </AttachmentContent>
      </Attachment>
      <Attachment state="error">
        <AttachmentMedia variant="icon">
          <HugeiconsIcon
            aria-hidden="true"
            icon={File01Icon}
            strokeWidth={1.75}
          />
        </AttachmentMedia>
        <AttachmentContent>
          <AttachmentTitle>dump.bin</AttachmentTitle>
          <AttachmentDescription>Exceeds limit</AttachmentDescription>
        </AttachmentContent>
        <AttachmentActions>
          <AttachmentAction
            aria-label="Remove attachment"
            onClick={() => {
              toast.add({ title: "Removed dump.bin", type: "info" });
            }}
          >
            <HugeiconsIcon
              aria-hidden="true"
              icon={Cancel01Icon}
              strokeWidth={1.75}
            />
          </AttachmentAction>
        </AttachmentActions>
      </Attachment>
    </AttachmentGroup>
  </div>
);

interface DemoTurn {
  readonly id: string;
  readonly role: "user" | "assistant";
  readonly text: string;
}

const INITIAL_TURNS: readonly DemoTurn[] = [
  {
    id: "t-1",
    role: "user",
    text: "Check daemon health and active worktrees.",
  },
  {
    id: "t-2",
    role: "assistant",
    text: "maltord is listening on 127.0.0.1:14310 with 2 active worktrees.",
  },
  { id: "t-3", role: "user", text: "Run pnpm check across the workspace." },
  {
    id: "t-4",
    role: "assistant",
    text: "Formatting, type-aware lint, CSS purity, knip, and unit tests passed.",
  },
  { id: "t-5", role: "user", text: "Summarize Streamdown chunk boundaries." },
  {
    id: "t-6",
    role: "assistant",
    text: "Streamdown, Mermaid, KaTeX, and Shiki grammars load lazily on demand.",
  },
];

const MessageScrollerCase = () => {
  const [turns, setTurns] = useState<readonly DemoTurn[]>(INITIAL_TURNS);

  const handleAppend = () => {
    const next = turns.length + 1;
    const isUser = next % 2 === 1;
    setTurns((prev) => [
      ...prev,
      {
        id: `t-${next}`,
        role: isUser ? "user" : "assistant",
        text: isUser
          ? `Follow-up prompt #${next}: verify sticky auto-scroll behavior.`
          : `Streaming reply #${next}: scrolled up pauses auto-follow until jumping back down.`,
      },
    ]);
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={handleAppend} size="xs" type="button">
          Append Turn
        </Button>
        <Button
          onClick={() => {
            setTurns(INITIAL_TURNS);
          }}
          size="xs"
          type="button"
          variant="outline"
        >
          Reset
        </Button>
      </div>
      <div className="border-hairline h-68 rounded-xl border p-3">
        <MessageScrollerProvider autoScroll>
          <MessageScroller>
            <MessageScrollerViewport>
              <MessageScrollerContent className="gap-3">
                {turns.map((turn) => (
                  <MessageScrollerItem
                    key={turn.id}
                    messageId={turn.id}
                    scrollAnchor={turn.role === "user"}
                  >
                    <Message align={turn.role === "user" ? "end" : "start"}>
                      <MessageContent>
                        <MessageHeader>
                          {turn.role === "user" ? "You" : "Assistant"}
                        </MessageHeader>
                        <Bubble
                          align={turn.role === "user" ? "end" : "start"}
                          variant={turn.role === "user" ? "default" : "muted"}
                        >
                          <BubbleContent>{turn.text}</BubbleContent>
                        </Bubble>
                      </MessageContent>
                    </Message>
                  </MessageScrollerItem>
                ))}
              </MessageScrollerContent>
            </MessageScrollerViewport>
            <MessageScrollerButton />
          </MessageScroller>
        </MessageScrollerProvider>
      </div>
    </div>
  );
};

export default {
  "Buttons & Status": () => <ButtonsAndStatusCase />,
  "Inputs & Selection": () => <InputsAndSelectionCase />,
  "Tabs & Overlays": () => <TabsAndOverlaysCase />,
  "Chat Primitives": () => <ChatPrimitivesCase />,
  "Message Scroller": () => <MessageScrollerCase />,
};
