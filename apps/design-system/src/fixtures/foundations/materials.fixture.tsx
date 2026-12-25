import { cn } from "cn";

import { TokenTable } from "../shared/token-table";

const RADIUS_STEPS = [
  {
    name: "rounded-sm",
    className: "rounded-sm",
    formula: "0.25rem",
    basePx: "4px",
    usage: "Small tags, inline badges, kbd keys, and micro swatches.",
  },
  {
    name: "rounded-md",
    className: "rounded-md",
    formula: "0.3125rem",
    basePx: "5px",
    usage: "Compact segmented control thumbs and dense sidebar rows.",
  },
  {
    name: "rounded-lg",
    className: "rounded-lg",
    formula: "var(--radius)",
    basePx: "6px",
    usage:
      "Default base-nova buttons, inputs, select triggers, and segmented tracks.",
  },
  {
    name: "rounded-xl",
    className: "rounded-xl",
    formula: "0.625rem",
    basePx: "10px",
    usage: "Cards, dialogs, popovers, and nested panels.",
  },
  {
    name: "rounded-2xl",
    className: "rounded-2xl",
    formula: "0.875rem",
    basePx: "14px",
    usage: "Outer recessed trays wrapping rounded-xl inner surfaces.",
  },
  {
    name: "rounded-full",
    className: "rounded-full",
    formula: "9999px",
    basePx: "Pill",
    usage: "Status pills, switches, and circular indicator dots.",
  },
] as const;

export default {
  "Retina Hairline & Borders": () => (
    <TokenTable
      headers={["Example", "Token / Class", "Usage"]}
      rows={[
        {
          key: "hairline-width",
          cells: [
            <div
              className="border-border border-hairline bg-card h-10 w-36 rounded-xl border"
              key="ex"
            />,
            <div className="flex flex-col gap-0.5 font-mono" key="tok">
              <code className="text-foreground font-medium">
                --hairline / border / ring-1 / Separator
              </code>
              <span className="text-muted-foreground">
                0.5px @ &gt;=2dppx · 8% alpha cool-neutral border
              </span>
            </div>,
            "Global 0.5px weakened border width mapped across border-*, ring-1, inset-ring-1, popup rings, and Separator.",
          ],
        },
        {
          key: "border",
          cells: [
            <div
              className="border-border bg-card h-10 w-36 rounded-xl border"
              key="ex"
            />,
            <div className="flex flex-col gap-0.5 font-mono" key="tok">
              <code className="text-foreground font-medium">--border</code>
              <span className="text-muted-foreground">border-border</span>
            </div>,
            "Default neutral hairline border color for inner wells, code blocks, inputs, and dialogs.",
          ],
        },
        {
          key: "emphasized-border",
          cells: [
            <div
              className="border-foreground/20 bg-card h-10 w-36 rounded-xl border"
              key="ex"
            />,
            <div className="flex flex-col gap-0.5 font-mono" key="tok">
              <code className="text-foreground font-medium">
                border-foreground/20
              </code>
              <span className="text-muted-foreground">bg-foreground/20</span>
            </div>,
            "Emphasized neutral outline for hover handles and scroll thumbs.",
          ],
        },
      ]}
    />
  ),

  "Border Radius": () => (
    <TokenTable
      headers={["Example", "Scale & Formula", "Usage"]}
      rows={RADIUS_STEPS.map((step) => ({
        key: step.name,
        cells: [
          <div
            className={cn(
              "border-foreground/20 bg-muted h-10 w-24 border",
              step.className
            )}
            key="ex"
          />,
          <div className="flex flex-col gap-0.5 font-mono" key="tok">
            <code className="text-foreground font-medium">
              {step.name} ({step.basePx})
            </code>
            <span className="text-muted-foreground">{step.formula}</span>
          </div>,
          step.usage,
        ],
      }))}
    />
  ),

  "Concentric Pairing": () => (
    <div className="bg-muted inline-flex rounded-2xl border border-transparent p-1">
      <div className="bg-card border-border rounded-xl border px-4 py-3 text-xs">
        <p className="text-foreground font-medium">
          outerRadius = innerRadius + padding
        </p>
        <p className="text-muted-foreground mt-1 font-mono">
          rounded-2xl (14px) + p-1 (4px) → rounded-xl (10px)
        </p>
      </div>
    </div>
  ),
};
