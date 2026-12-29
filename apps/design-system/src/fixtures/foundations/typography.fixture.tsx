import { Badge } from "@maltor/ui/components/ui/badge";
import { Button } from "@maltor/ui/components/ui/button";
import { Label } from "@maltor/ui/components/ui/label";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@maltor/ui/components/ui/select";
import { Switch } from "@maltor/ui/components/ui/switch";
import {
  CODE_FONT_SIZE_OPTIONS,
  OFFICIAL_MONO_PRESETS,
  OFFICIAL_SANS_PRESETS,
  PROSE_FONT_SIZE_OPTIONS,
} from "@maltor/ui/fonts/presets";
import { fontStore } from "@maltor/ui/fonts/store";
import { useId, useState, useSyncExternalStore } from "react";

import { TokenTable } from "../shared/token-table";

const CLI_GLYPHS = [
  { id: "box-h", glyph: "─", label: "U+2500 BOX HORIZONTAL", code: "├─" },
  { id: "box-v", glyph: "│", label: "U+2502 BOX VERTICAL", code: "│ " },
  { id: "box-tl", glyph: "╭", label: "U+256D ARC TOP-LEFT", code: "╭─" },
  { id: "box-bl", glyph: "╰", label: "U+2570 ARC BOTTOM-LEFT", code: "╰─" },
  { id: "arrow", glyph: "→", label: "U+2192 RIGHT ARROW", code: "→ " },
  { id: "check", glyph: "✓", label: "U+2713 CHECK MARK", code: "✓ " },
  { id: "warn", glyph: "⚠", label: "U+26A0 WARNING SIGN", code: "⚠ " },
  { id: "dot", glyph: "●", label: "U+25CF STATUS DOT", code: "● " },
  { id: "braille", glyph: "⠋", label: "U+280B BRAILLE SPINNER", code: "⠋ " },
] as const;

const FontPreferencesToolbar = () => {
  const ligatureId = useId();
  const snapshot = useSyncExternalStore(
    fontStore.subscribe,
    fontStore.getSnapshot
  );
  const {
    sansPresetId,
    monoPresetId,
    proseFontSize,
    codeFontSize,
    codeLigatures,
  } = snapshot.preferences;

  const activeSans =
    OFFICIAL_SANS_PRESETS.find((item) => item.id === sansPresetId)?.name ??
    sansPresetId;
  const activeMono =
    OFFICIAL_MONO_PRESETS.find((item) => item.id === monoPresetId)?.name ??
    monoPresetId;

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Select
        onValueChange={(nextValue) => {
          if (typeof nextValue === "string") {
            fontStore.setSansPreset(nextValue);
          }
        }}
        value={sansPresetId}
      >
        <SelectTrigger aria-label="Sans font" className="w-36" size="sm">
          <SelectValue>{activeSans}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            {OFFICIAL_SANS_PRESETS.map((preset) => (
              <SelectItem key={preset.id} value={preset.id}>
                {preset.name}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>

      <Select
        onValueChange={(nextValue) => {
          if (typeof nextValue === "string") {
            fontStore.setMonoPreset(nextValue);
          }
        }}
        value={monoPresetId}
      >
        <SelectTrigger aria-label="Mono font" className="w-40" size="sm">
          <SelectValue>{activeMono}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            {OFFICIAL_MONO_PRESETS.map((preset) => (
              <SelectItem key={preset.id} value={preset.id}>
                {preset.name}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>

      <Select
        onValueChange={(nextValue) => {
          const parsed = Number(nextValue);
          if (Number.isFinite(parsed)) {
            fontStore.setProseFontSize(parsed);
          }
        }}
        value={String(proseFontSize)}
      >
        <SelectTrigger aria-label="Prose font size" className="w-32" size="sm">
          <SelectValue>{`Prose ${proseFontSize}px`}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            {PROSE_FONT_SIZE_OPTIONS.map((size) => (
              <SelectItem key={size} value={String(size)}>
                {`Prose ${size}px`}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>

      <Select
        onValueChange={(nextValue) => {
          const parsed = Number(nextValue);
          if (Number.isFinite(parsed)) {
            fontStore.setCodeFontSize(parsed);
          }
        }}
        value={String(codeFontSize)}
      >
        <SelectTrigger aria-label="Code font size" className="w-32" size="sm">
          <SelectValue>{`Code ${codeFontSize}px`}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            {CODE_FONT_SIZE_OPTIONS.map((size) => (
              <SelectItem key={size} value={String(size)}>
                {`Code ${size}px`}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>

      <div className="flex items-center gap-1.5 pl-1">
        <Switch
          checked={codeLigatures}
          id={ligatureId}
          onCheckedChange={(checked) => {
            fontStore.setCodeLigatures(checked);
          }}
          size="sm"
        />
        <Label htmlFor={ligatureId}>Ligatures</Label>
      </div>

      <Button
        onClick={() => {
          fontStore.resetFonts();
        }}
        size="xs"
        type="button"
        variant="ghost"
      >
        Reset
      </Button>
    </div>
  );
};

const TabularNumbersCase = () => {
  const snapshot = useSyncExternalStore(
    fontStore.subscribe,
    fontStore.getSnapshot
  );
  const [percent, setPercent] = useState(68.4);
  const [elapsedSec, setElapsedSec] = useState(14);
  const [tokens, setTokens] = useState(12_480);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            onClick={() => {
              setPercent((prev) => Number(((prev + 17) % 100).toFixed(1)));
              setElapsedSec((prev) => prev + 23);
              setTokens((prev) => prev + 4830);
            }}
            size="xs"
            type="button"
            variant="outline"
          >
            Tick Metrics
          </Button>
          <Button
            onClick={() => {
              setPercent(68.4);
              setElapsedSec(14);
              setTokens(12_480);
            }}
            size="xs"
            type="button"
            variant="ghost"
          >
            Reset
          </Button>
        </div>
        <div className="flex items-center gap-1.5">
          <Badge variant="outline">
            Prose {snapshot.preferences.proseFontSize}px
          </Badge>
          <Badge variant="outline">
            Code {snapshot.preferences.codeFontSize}px
          </Badge>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="border-border bg-card rounded-lg border p-3">
          <p className="text-muted-foreground text-xs">Context Window</p>
          <p className="text-foreground mt-1 font-mono text-lg font-medium tabular-nums">
            {percent.toFixed(1)}%
          </p>
        </div>
        <div className="border-border bg-card rounded-lg border p-3">
          <p className="text-muted-foreground text-xs">Elapsed</p>
          <p className="text-foreground mt-1 font-mono text-lg font-medium tabular-nums">
            {elapsedSec}s
          </p>
        </div>
        <div className="border-border bg-card rounded-lg border p-3">
          <p className="text-muted-foreground text-xs">Tokens</p>
          <p className="text-foreground mt-1 font-mono text-lg font-medium tabular-nums">
            {tokens.toLocaleString("en-US")}
          </p>
        </div>
      </div>

      <div className="border-border bg-muted/30 flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 font-mono [font-size:var(--app-code-size)]">
        <span className="text-foreground">
          {"const sync = (a !== b) => a >= b -> a <= b;"}
        </span>
        <span className="text-muted-foreground text-xs">
          Ligatures: {snapshot.preferences.codeLigatures ? "on" : "off"}
        </span>
      </div>
    </div>
  );
};

export const toolbar = () => <FontPreferencesToolbar />;

export default {
  "Type Scale": () => (
    <TokenTable
      headers={["Example", "Classes & Metrics", "Usage"]}
      rows={[
        {
          key: "h1",
          cells: [
            <span
              className="text-foreground text-2xl leading-tight font-semibold tracking-tight"
              key="ex"
            >
              Workspace Overview
            </span>,
            <div className="flex flex-col gap-0.5 font-mono" key="tok">
              <code className="text-foreground">
                text-2xl font-semibold tracking-tight
              </code>
              <span className="text-muted-foreground">
                24px · 600 · lh 1.25
              </span>
            </div>,
            "Top-level view headings (max weight 600; never 700).",
          ],
        },
        {
          key: "h2",
          cells: [
            <span
              className="text-foreground text-lg leading-snug font-semibold"
              key="ex"
            >
              Active Sessions
            </span>,
            <div className="flex flex-col gap-0.5 font-mono" key="tok">
              <code className="text-foreground">
                text-lg font-semibold leading-snug
              </code>
              <span className="text-muted-foreground">
                17px (1.0625rem) · 600 · lh 1.45
              </span>
            </div>,
            "Section headings and grouped panels.",
          ],
        },
        {
          key: "h3",
          cells: [
            <span
              className="text-foreground text-base leading-snug font-medium"
              key="ex"
            >
              Approval Gate
            </span>,
            <div className="flex flex-col gap-0.5 font-mono" key="tok">
              <code className="text-foreground">
                text-base font-medium / font-book (520)
              </code>
              <span className="text-muted-foreground">
                15px (0.9375rem) · 500–520 · lh 1.55
              </span>
            </div>,
            "Card titles and dialog headers.",
          ],
        },
        {
          key: "prose",
          cells: [
            <p
              className="text-foreground max-w-prose [font-size:var(--app-prose-size)] leading-relaxed"
              key="ex"
            >
              中英文混排正文示例：Maltor orchestrates multi-agent sessions with
              consistent 65ch reading measure.
            </p>,
            <div className="flex flex-col gap-0.5 font-mono" key="tok">
              <code className="text-foreground">--app-prose-size</code>
              <span className="text-muted-foreground">
                13–16px · 400 · lh 1.65
              </span>
            </div>,
            "Conversation prose and Markdown reading streams.",
          ],
        },
        {
          key: "body-sm",
          cells: [
            <span className="text-foreground text-sm" key="ex">
              Controls, sidebar rows, dialog labels, and primary desktop UI text
            </span>,
            <div className="flex flex-col gap-0.5 font-mono" key="tok">
              <code className="text-foreground">text-sm (base-nova)</code>
              <span className="text-muted-foreground">
                13px macOS / 14px Win-Linux · 400–500 · lh 1.38
              </span>
            </div>,
            "Primary base-nova desktop control, sidebar row, and body text scale.",
          ],
        },
        {
          key: "caption-xs",
          cells: [
            <span
              className="text-muted-foreground text-xs font-medium"
              key="ex"
            >
              Secondary metadata, timestamps, badges, and section captions
            </span>,
            <div className="flex flex-col gap-0.5 font-mono" key="tok">
              <code className="text-foreground">text-xs font-medium</code>
              <span className="text-muted-foreground">
                12px · 400–500 · lh 1.35
              </span>
            </div>,
            "Secondary desktop metadata and supporting descriptions.",
          ],
        },
        {
          key: "input",
          cells: [
            <span className="text-foreground text-[1rem] md:text-sm" key="ex">
              16px mobile / 13px desktop input text
            </span>,
            <div className="flex flex-col gap-0.5 font-mono" key="tok">
              <code className="text-foreground">text-[1rem] md:text-sm</code>
              <span className="text-muted-foreground">
                Prevents iOS Safari auto-zoom
              </span>
            </div>,
            "All editable text inputs and composer fields.",
          ],
        },
        {
          key: "mono",
          cells: [
            <span
              className="text-foreground font-mono [font-size:var(--app-code-size)] tabular-nums"
              key="ex"
            >
              127.0.0.1:14310 · 68.4%
            </span>,
            <div className="flex flex-col gap-0.5 font-mono" key="tok">
              <code className="text-foreground">
                font-mono tabular-nums --app-code-size
              </code>
              <span className="text-muted-foreground">12–16px · 400 / 500</span>
            </div>,
            "IDs, file paths, git branches, logs, and live counters.",
          ],
        },
      ]}
    />
  ),

  "Tabular Numbers & Ligatures": () => <TabularNumbersCase />,

  "CLI & Box-Drawing Glyphs": () => (
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
      {CLI_GLYPHS.map((item) => (
        <div
          className="border-border bg-card flex items-center justify-between gap-2 rounded-lg border px-3 py-2"
          key={item.id}
        >
          <span className="text-foreground font-mono text-base">
            {item.code}
            {item.glyph}
          </span>
          <span className="text-muted-foreground truncate font-mono text-xs">
            {item.label}
          </span>
        </div>
      ))}
    </div>
  ),
};
