import { cn } from "cn";
import { useTranslation } from "react-i18next";

import type { CatalogEntry } from "../../catalog/schema";
import { DocPage } from "../../doc/page";
import { DocSection, LiveCanvas, SpecTable } from "../../doc/section";

interface ColorsEntryProps {
  readonly entry: CatalogEntry;
}

const SEMANTIC_ROLE_ROWS = [
  {
    key: "background",
    token: "--background",
    utility: "bg-background / text-foreground",
    previewClass: "bg-background text-foreground border-hairline-strong border",
    sample: "Canvas",
    usageKey: "colorsDoc.roles.background",
  },
  {
    key: "card",
    token: "--card",
    utility: "bg-card / text-card-foreground",
    previewClass: "bg-card text-card-foreground border-hairline-strong border",
    sample: "Card / Code",
    usageKey: "colorsDoc.roles.card",
  },
  {
    key: "popover",
    token: "--popover",
    utility: "bg-popover / text-popover-foreground",
    previewClass:
      "bg-popover text-popover-foreground border-hairline-strong border shadow-xs",
    sample: "Menu / Sheet",
    usageKey: "colorsDoc.roles.popover",
  },
  {
    key: "sidebar",
    token: "--sidebar",
    utility: "bg-sidebar / text-sidebar-foreground",
    previewClass: "bg-sidebar text-sidebar-foreground border-hairline border",
    sample: "Γ Frame S0",
    usageKey: "colorsDoc.roles.sidebar",
  },
  {
    key: "muted",
    token: "--muted",
    utility: "bg-muted / text-muted-foreground",
    previewClass: "bg-muted text-muted-foreground border-hairline border",
    sample: "Muted Fill",
    usageKey: "colorsDoc.roles.muted",
  },
  {
    key: "input",
    token: "--input",
    utility: "border-input / dark:bg-input/30 (base-nova)",
    previewClass:
      "border-input bg-transparent text-foreground rounded-lg border",
    sample: "Select / Input",
    usageKey: "colorsDoc.roles.input",
  },
  {
    key: "accent",
    token: "--accent",
    utility: "bg-accent / text-accent-foreground",
    previewClass: "bg-accent text-accent-foreground",
    sample: "Hover / Active",
    usageKey: "colorsDoc.roles.accent",
  },
  {
    key: "secondary",
    token: "--secondary",
    utility: "bg-secondary / text-secondary-foreground",
    previewClass: "bg-secondary text-secondary-foreground",
    sample: "Secondary",
    usageKey: "colorsDoc.roles.secondary",
  },
  {
    key: "primary",
    token: "--primary",
    utility: "bg-primary / text-primary-foreground",
    previewClass: "bg-primary text-primary-foreground",
    sample: "Primary",
    usageKey: "colorsDoc.roles.primary",
  },
  {
    key: "destructive",
    token: "--destructive",
    utility: "bg-destructive/10 / text-destructive",
    previewClass: "bg-destructive/10 text-destructive",
    sample: "Destructive",
    usageKey: "colorsDoc.roles.destructive",
  },
  {
    key: "ring",
    token: "--ring",
    utility: "focus-visible:border-ring / focus-ring",
    previewClass: "bg-card text-foreground ring-ring ring-2",
    sample: "Focus Ring",
    usageKey: "colorsDoc.roles.ring",
  },
] as const;

export const ColorsEntry = ({ entry }: ColorsEntryProps) => {
  const { t } = useTranslation();

  return (
    <DocPage entry={entry}>
      <DocSection
        description={t("colorsDoc.elevationDesc")}
        title={t("colorsDoc.elevationTitle")}
      >
        <LiveCanvas>
          <div className="bg-sidebar rounded-2xl border border-transparent p-1.5">
            <div className="px-3 py-2">
              <p className="text-foreground text-sm font-medium">
                {t("surfaceCards.recessedTitle")}
              </p>
              <p className="text-muted-foreground font-mono text-xs">
                {t("surfaceCards.recessedToken")}
              </p>
            </div>
            <div className="bg-card border-hairline flex flex-col gap-3 rounded-xl border p-4 shadow-2xs">
              <div>
                <p className="text-foreground text-sm font-medium">
                  {t("surfaceCards.canvasTitle")}
                </p>
                <p className="text-muted-foreground font-mono text-xs">
                  {t("surfaceCards.canvasToken")}
                </p>
              </div>
              <div className="bg-accent text-accent-foreground border-hairline-strong rounded-lg border px-3 py-2.5">
                <p className="text-sm font-medium">
                  {t("surfaceCards.interactiveTitle")}
                </p>
                <p className="text-accent-foreground font-mono text-xs">
                  {t("surfaceCards.interactiveToken")}
                </p>
              </div>
            </div>
          </div>
        </LiveCanvas>
      </DocSection>

      <DocSection
        description={t("colorsDoc.semanticDesc")}
        title={t("colorsDoc.semanticTitle")}
      >
        <SpecTable
          headers={[
            t("doc.tableHeaders.example"),
            t("doc.tableHeaders.token"),
            t("doc.tableHeaders.usage"),
          ]}
          rows={SEMANTIC_ROLE_ROWS.map((role) => ({
            key: role.key,
            cells: [
              <div className="flex items-center" key="preview">
                <span
                  className={cn(
                    "inline-flex h-8 min-w-28 items-center justify-center rounded-lg px-3 text-xs font-medium",
                    role.previewClass
                  )}
                >
                  {role.sample}
                </span>
              </div>,
              <div className="flex flex-col gap-0.5 font-mono" key="token">
                <code className="text-foreground font-medium">
                  {role.token}
                </code>
                <span className="text-muted-foreground">{role.utility}</span>
              </div>,
              t(role.usageKey),
            ],
          }))}
        />
      </DocSection>

      <DocSection
        description={t("colorsDoc.contrastDesc")}
        title={t("colorsDoc.contrastTitle")}
      >
        <SpecTable
          headers={[
            t("colorsDoc.table.pair"),
            t("colorsDoc.table.minimum"),
            t("colorsDoc.table.rule"),
          ]}
          rows={[
            {
              key: "text",
              cells: [
                <code className="font-mono" key="pair">
                  foreground / background, card
                </code>,
                "4.5:1",
                t("colorsDoc.table.textRule"),
              ],
            },
            {
              key: "input-soft",
              cells: [
                <code className="font-mono" key="pair">
                  foreground, muted-foreground / dark:bg-input/30, /50
                </code>,
                "4.5:1",
                t("colorsDoc.table.inputSoftRule"),
              ],
            },
            {
              key: "muted",
              cells: [
                <code className="font-mono" key="pair">
                  muted-foreground / accent
                </code>,
                "4.5:1",
                t("colorsDoc.table.mutedRule"),
              ],
            },
            {
              key: "focus",
              cells: [
                <code className="font-mono" key="pair">
                  ring / background, card, popover, muted, accent, sidebar
                </code>,
                "3.0:1",
                t("colorsDoc.table.focusRule"),
              ],
            },
            {
              key: "hairline",
              cells: [
                <code className="font-mono" key="pair">
                  --hairline / --hairline-strong
                </code>,
                "Decorative",
                t("colorsDoc.table.hairlineRule"),
              ],
            },
          ]}
        />
      </DocSection>
    </DocPage>
  );
};
