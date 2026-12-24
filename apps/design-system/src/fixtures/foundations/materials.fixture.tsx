import { cn } from "cn";

import { TokenTable } from "../shared/token-table";

const RADIUS_STEPS = [
  {
    name: "rounded-sm",
    className: "rounded-sm",
    formula: "calc(var(--radius) * 0.6)",
    basePx: "6px",
    usage: "Small tags, inline badges, and micro swatches.",
  },
  {
    name: "rounded-md",
    className: "rounded-md",
    formula: "calc(var(--radius) * 0.8)",
    basePx: "8px",
    usage: "Sidebar rows, compact menu items, and icon buttons.",
  },
  {
    name: "rounded-lg",
    className: "rounded-lg",
    formula: "var(--radius)",
    basePx: "10px",
    usage: "Default buttons, inputs, select triggers, and nested cards.",
  },
  {
    name: "rounded-xl",
    className: "rounded-xl",
    formula: "calc(var(--radius) * 1.4)",
    basePx: "14px",
    usage: "Cards, dialogs, composer editable well, and workspace frames.",
  },
  {
    name: "rounded-2xl",
    className: "rounded-2xl",
    formula: "calc(var(--radius) * 1.8)",
    basePx: "18px",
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
                --hairline / border-hairline
              </code>
              <span className="text-muted-foreground">
                1px @ 1x · 0.5px @ 2x · 0.333px @ 3x
              </span>
            </div>,
            "True physical-pixel border width applied via --default-border-width and @utility border-hairline.",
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
            "Default neutral border color for cards, tables, and structural dividers.",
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
            "Emphasized neutral outline for hover handles, scroll thumbs, and focused composer well.",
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
    <div className="bg-muted inline-flex rounded-2xl border border-transparent p-1.5">
      <div className="bg-card border-border rounded-xl border px-4 py-3 text-xs">
        <p className="text-foreground font-medium">
          outerRadius = innerRadius + padding
        </p>
        <p className="text-muted-foreground mt-1 font-mono">
          rounded-2xl + p-1.5 → rounded-xl (Card nests to rounded-lg)
        </p>
      </div>
    </div>
  ),
};
