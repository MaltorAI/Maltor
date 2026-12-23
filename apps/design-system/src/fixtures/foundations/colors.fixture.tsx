import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@maltor/ui/components/ui/select";
import { BUILTIN_THEME_PACKS, themeStore } from "@maltor/ui/theme";
import { cn } from "cn";
import { useSyncExternalStore } from "react";

import { TokenTable } from "../shared/token-table";

const SEMANTIC_ROLES = [
  {
    key: "background",
    token: "--background",
    utility: "bg-background / text-foreground",
    previewClass: "bg-background text-foreground border-hairline-strong border",
    sample: "Canvas",
    usage: "Primary workspace surface and default page backdrop.",
  },
  {
    key: "card",
    token: "--card",
    utility: "bg-card / text-card-foreground",
    previewClass: "bg-card text-card-foreground border-hairline-strong border",
    sample: "Card / Well",
    usage: "Elevated cards, editable composer well, and code frames.",
  },
  {
    key: "popover",
    token: "--popover",
    utility: "bg-popover / text-popover-foreground",
    previewClass:
      "bg-popover text-popover-foreground border-hairline-strong border shadow-xs",
    sample: "Menu / Sheet",
    usage: "Floating menus, select lists, popovers, and toast overlays.",
  },
  {
    key: "sidebar",
    token: "--sidebar",
    utility: "bg-sidebar / text-sidebar-foreground",
    previewClass: "bg-sidebar text-sidebar-foreground border-hairline border",
    sample: "Recessed Frame",
    usage: "Continuous outer titlebar and docked navigation rail surface.",
  },
  {
    key: "muted",
    token: "--muted",
    utility: "bg-muted / text-muted-foreground",
    previewClass: "bg-muted text-muted-foreground border-hairline border",
    sample: "Muted Fill",
    usage: "Composer tray, subtle hover fills, and secondary grouped areas.",
  },
  {
    key: "input",
    token: "--input",
    utility: "border-input",
    previewClass:
      "border-input bg-transparent text-foreground rounded-lg border",
    sample: "Select / Input",
    usage: "Resting hairline boundary for text inputs and select triggers.",
  },
  {
    key: "accent",
    token: "--accent",
    utility: "bg-accent / text-accent-foreground",
    previewClass: "bg-accent text-accent-foreground",
    sample: "Hover / Active",
    usage: "Active navigation rows, menu highlights, and pressed states.",
  },
  {
    key: "secondary",
    token: "--secondary",
    utility: "bg-secondary / text-secondary-foreground",
    previewClass: "bg-secondary text-secondary-foreground",
    sample: "Secondary",
    usage: "Secondary buttons, active filter pills, and neutral badges.",
  },
  {
    key: "primary",
    token: "--primary",
    utility: "bg-primary / text-primary-foreground",
    previewClass: "bg-primary text-primary-foreground",
    sample: "Primary",
    usage: "High-emphasis neutral call-to-action fills and active switches.",
  },
  {
    key: "destructive",
    token: "--destructive",
    utility: "bg-destructive/10 / text-destructive",
    previewClass: "bg-destructive/10 text-destructive",
    sample: "Destructive",
    usage: "Irreversible removals, stop-run triggers, and invalid fields.",
  },
  {
    key: "ring",
    token: "--ring",
    utility: "focus-visible:border-ring / focus-ring",
    previewClass: "bg-card text-foreground ring-ring ring-2",
    sample: "Focus Ring",
    usage: "Keyboard focus core border paired with a 3px soft halo.",
  },
] as const;

const CONTRAST_RULES = [
  {
    key: "text",
    pair: "foreground / background, card, popover",
    minimum: "4.5:1",
    rule: "Body copy and primary labels across main canvas and floating layers.",
  },
  {
    key: "muted",
    pair: "muted-foreground / background, muted, accent",
    minimum: "4.5:1",
    rule: "Secondary labels, metadata, and helper copy on neutral fills.",
  },
  {
    key: "status",
    pair: "status-*-foreground / status-*-subtle",
    minimum: "4.5:1",
    rule: "Status banner and badge text paired with tinted subtle backgrounds.",
  },
  {
    key: "focus",
    pair: "ring / background, card, popover, muted, accent, sidebar",
    minimum: "3.0:1",
    rule: "Opaque 1px keyboard focus core across every interactive surface.",
  },
  {
    key: "hairline",
    pair: "--hairline / --hairline-strong",
    minimum: "Decorative",
    rule: "Subtle structural dividers exempted when layout context stays clear.",
  },
] as const;

const ThemePackToolbar = () => {
  const snapshot = useSyncExternalStore(
    themeStore.subscribe,
    themeStore.getSnapshot
  );

  return (
    <Select
      onValueChange={(nextValue) => {
        if (typeof nextValue === "string") {
          themeStore.setActivePack(nextValue);
        }
      }}
      value={snapshot.activePack.id}
    >
      <SelectTrigger
        aria-label="Theme pack"
        className="w-48"
        data-testid="local-theme-pack-select"
        size="sm"
      >
        <SelectValue>{snapshot.activePack.name}</SelectValue>
      </SelectTrigger>
      <SelectContent>
        <SelectGroup>
          {BUILTIN_THEME_PACKS.map((pack) => (
            <SelectItem key={pack.id} value={pack.id}>
              {pack.name}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  );
};

export const toolbar = () => <ThemePackToolbar />;

export default {
  "Surface Elevation": () => (
    <div className="bg-sidebar rounded-2xl border border-transparent p-1.5">
      <div className="px-3 py-2">
        <p className="text-foreground text-sm font-medium">Recessed Frame</p>
        <p className="text-muted-foreground font-mono text-xs">
          --sidebar · Outer titlebar & navigation rail
        </p>
      </div>
      <div className="bg-card border-hairline flex flex-col gap-3 rounded-xl border p-4 shadow-2xs">
        <div>
          <p className="text-foreground text-sm font-medium">Canvas & Card</p>
          <p className="text-muted-foreground font-mono text-xs">
            --background / --card · Workspace stage & floating surfaces
          </p>
        </div>
        <div className="bg-accent text-accent-foreground border-hairline-strong rounded-lg border px-3 py-2.5">
          <p className="text-sm font-medium">Interactive Surface</p>
          <p className="text-accent-foreground font-mono text-xs">
            --accent / --sidebar-accent · Active selection & hover feedback
          </p>
        </div>
      </div>
    </div>
  ),

  "Semantic Roles": () => (
    <TokenTable
      headers={["Example", "Token / Class", "Usage"]}
      rows={SEMANTIC_ROLES.map((role) => ({
        key: role.key,
        cells: [
          <span
            className={cn(
              "inline-flex h-8 min-w-28 items-center justify-center rounded-lg px-3 text-xs font-medium",
              role.previewClass
            )}
            key="preview"
          >
            {role.sample}
          </span>,
          <div className="flex flex-col gap-0.5 font-mono" key="token">
            <code className="text-foreground font-medium">{role.token}</code>
            <span className="text-muted-foreground">{role.utility}</span>
          </div>,
          role.usage,
        ],
      }))}
    />
  ),

  "Contrast Baseline": () => (
    <TokenTable
      headers={["Pairing", "Minimum", "Guardrail"]}
      rows={CONTRAST_RULES.map((item) => ({
        key: item.key,
        cells: [
          <code className="text-foreground font-mono" key="pair">
            {item.pair}
          </code>,
          <span className="text-foreground font-mono font-medium" key="min">
            {item.minimum}
          </span>,
          item.rule,
        ],
      }))}
    />
  ),
};
