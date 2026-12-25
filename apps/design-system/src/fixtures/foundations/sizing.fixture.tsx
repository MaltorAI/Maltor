import { Button } from "@maltor/ui/components/ui/button";
import { Input } from "@maltor/ui/components/ui/input";

import { TokenTable } from "../shared/token-table";

const SHELL_METRICS = [
  {
    key: "titlebar",
    sample: "44px",
    token: "--shell-titlebar-height",
    usage:
      "Fused desktop titlebar height (locked to 44pt across Electron zoom) aligned to macOS traffic lights.",
  },
  {
    key: "sidebar",
    sample: "248px",
    token: "200–360px resizable panel",
    usage:
      "Borderless recessed desktop navigation rail; 8px arrow steps and double-click reset.",
  },
  {
    key: "footer",
    sample: "36px",
    token: "--shell-sidebar-footer-height",
    usage: "Fixed borderless bottom footer zone inside SidebarRail.",
  },
  {
    key: "side",
    sample: "320px",
    token: "min 260px split column",
    usage:
      "Full-height (y = 0) split inspector column next to the main workspace.",
  },
  {
    key: "terminal",
    sample: "234px",
    token: "min 140px docked panel",
    usage: "Bottom docked pane height within the primary workspace column.",
  },
] as const;

export default {
  "Control Heights": () => (
    <TokenTable
      headers={["Example", "Size & Height", "Usage"]}
      rows={[
        {
          key: "xs",
          cells: [
            <Button key="ex" size="xs" type="button" variant="outline">
              xs (24px)
            </Button>,
            <div className="flex flex-col gap-0.5 font-mono" key="tok">
              <code className="text-foreground">
                size=&quot;xs&quot; / icon-xs
              </code>
              <span className="text-muted-foreground">h-6 / size-6 · 24px</span>
            </div>,
            "Titlebar icon buttons, compact inline actions, and quiet toolbar triggers.",
          ],
        },
        {
          key: "sm",
          cells: [
            <div className="flex flex-wrap items-center gap-2" key="ex">
              <Button size="sm" type="button" variant="outline">
                sm (28px)
              </Button>
              <div className="w-36">
                <Input placeholder="Input (28px)" />
              </div>
            </div>,
            <div className="flex flex-col gap-0.5 font-mono" key="tok">
              <code className="text-foreground">
                size=&quot;sm&quot; / icon-sm / Input
              </code>
              <span className="text-muted-foreground">h-7 / size-7 · 28px</span>
            </div>,
            "Desktop dense interactive controls, calibrated inputs, and select triggers.",
          ],
        },
        {
          key: "default",
          cells: [
            <Button key="ex" size="default" type="button" variant="outline">
              default (32px)
            </Button>,
            <div className="flex flex-col gap-0.5 font-mono" key="tok">
              <code className="text-foreground">
                size=&quot;default&quot; / Sidebar row (base-nova)
              </code>
              <span className="text-muted-foreground">h-8 / size-8 · 32px</span>
            </div>,
            "Default base-nova buttons, sidebar navigation rows, and dialog actions.",
          ],
        },
        {
          key: "lg",
          cells: [
            <Button key="ex" size="lg" type="button" variant="outline">
              lg (36px)
            </Button>,
            <div className="flex flex-col gap-0.5 font-mono" key="tok">
              <code className="text-foreground">
                size=&quot;lg&quot; / icon-lg
              </code>
              <span className="text-muted-foreground">h-9 / size-9 · 36px</span>
            </div>,
            "Prominent standalone dialog or onboarding actions.",
          ],
        },
        {
          key: "touch",
          cells: [
            <div
              className="border-foreground/20 bg-muted inline-flex h-11 items-center rounded-md border px-3 text-sm font-medium"
              key="ex"
            >
              Touch Target (44px)
            </div>,
            <div className="flex flex-col gap-0.5 font-mono" key="tok">
              <code className="text-foreground">
                h-11 / pointer-coarse:after:min-h-11
              </code>
              <span className="text-muted-foreground">44px minimum</span>
            </div>,
            "Coarse-pointer invisible 44px hit targets on Button, SelectTrigger, Toggle, and touch rows.",
          ],
        },
      ]}
    />
  ),

  "Shell Metrics": () => (
    <TokenTable
      headers={["Value", "Metric / Token", "Usage"]}
      rows={SHELL_METRICS.map((metric) => ({
        key: metric.key,
        cells: [
          <span
            className="text-foreground font-mono text-sm font-medium tabular-nums"
            key="val"
          >
            {metric.sample}
          </span>,
          <code className="text-foreground font-mono" key="tok">
            {metric.token}
          </code>,
          metric.usage,
        ],
      }))}
    />
  ),
};
