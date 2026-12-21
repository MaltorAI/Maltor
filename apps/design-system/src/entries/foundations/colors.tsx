import { cn } from "cn";
import { useTranslation } from "react-i18next";

import type { CatalogEntry } from "../../catalog/schema";
import { DocPage } from "../../doc/page";
import { DocSection, LiveCanvas, SpecTable } from "../../doc/section";

interface ColorsEntryProps {
  readonly entry: CatalogEntry;
}

const SURFACE_SWATCHES = [
  {
    token: "--background",
    className: "bg-background",
    role: "Primary canvas",
  },
  {
    token: "--card",
    className: "bg-card",
    role: "Floating surface & code/terminal backdrop",
  },
  {
    token: "--popover",
    className: "bg-popover",
    role: "Overlay popovers & menus",
  },
  {
    token: "--muted",
    className: "bg-muted",
    role: "Recessed tray, sidebar, subtle bands",
  },
  {
    token: "--accent",
    className: "bg-accent",
    role: "Active selection & hover highlight",
  },
  {
    token: "--secondary",
    className: "bg-secondary",
    role: "Interactive secondary control fill",
  },
  {
    token: "--primary",
    className: "bg-primary",
    role: "Primary action & cursor",
  },
  {
    token: "--destructive",
    className: "bg-destructive",
    role: "Irreversible or danger action",
  },
  {
    token: "--ring",
    className: "bg-ring",
    role: "Keyboard focus ring (>= 3:1)",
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
          <div className="bg-muted rounded-2xl border border-transparent p-1.5">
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
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {SURFACE_SWATCHES.map((swatch) => (
            <div
              className="border-hairline bg-card flex items-center gap-3 rounded-xl border p-3"
              key={swatch.token}
            >
              <span
                aria-hidden="true"
                className={cn(
                  swatch.className,
                  "border-hairline-strong size-9 shrink-0 rounded-lg border"
                )}
              />
              <div className="min-w-0">
                <p className="text-foreground truncate font-mono text-xs font-medium">
                  {swatch.token}
                </p>
                <p className="text-muted-foreground truncate text-xs">
                  {swatch.role}
                </p>
              </div>
            </div>
          ))}
        </div>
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
                  foreground / background
                </code>,
                "4.5:1",
                t("colorsDoc.table.textRule"),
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
                  ring / background, card, accent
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
