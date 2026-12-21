import { cn } from "cn";
import { useTranslation } from "react-i18next";

import type { CatalogEntry } from "../../catalog/schema";
import { DocPage } from "../../doc/page";
import { DocSection, LiveCanvas } from "../../doc/section";

const RADIUS_STEPS = [
  {
    name: "rounded-sm",
    className: "rounded-sm",
    formula: "calc(var(--radius) * 0.6)",
  },
  {
    name: "rounded-md",
    className: "rounded-md",
    formula: "calc(var(--radius) * 0.8)",
  },
  { name: "rounded-lg", className: "rounded-lg", formula: "var(--radius)" },
  {
    name: "rounded-xl",
    className: "rounded-xl",
    formula: "calc(var(--radius) * 1.4)",
  },
  {
    name: "rounded-2xl",
    className: "rounded-2xl",
    formula: "calc(var(--radius) * 1.8)",
  },
] as const;

interface MaterialsEntryProps {
  readonly entry: CatalogEntry;
}

export const MaterialsEntry = ({ entry }: MaterialsEntryProps) => {
  const { t } = useTranslation();

  return (
    <DocPage entry={entry}>
      <DocSection
        description={t("materialsDoc.hairlinesDesc")}
        title={t("materialsDoc.hairlinesTitle")}
      >
        <LiveCanvas>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="border-hairline bg-card rounded-xl border p-4">
              <p className="text-foreground text-sm font-medium">--hairline</p>
              <p className="text-muted-foreground mt-1 text-xs">
                {t("materialsDoc.hairlineNote")}
              </p>
            </div>
            <div className="border-hairline-strong bg-card rounded-xl border p-4">
              <p className="text-foreground text-sm font-medium">
                --hairline-strong
              </p>
              <p className="text-muted-foreground mt-1 text-xs">
                {t("materialsDoc.hairlineStrongNote")}
              </p>
            </div>
          </div>
        </LiveCanvas>
      </DocSection>

      <DocSection
        description={t("materialsDoc.radiusDesc")}
        title={t("materialsDoc.radiusTitle")}
      >
        <LiveCanvas>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-5">
            {RADIUS_STEPS.map((step) => (
              <div className="flex flex-col gap-2" key={step.name}>
                <div
                  className={cn(
                    "border-hairline-strong bg-muted h-16 w-full border",
                    step.className
                  )}
                />
                <span className="text-foreground font-mono text-xs font-medium">
                  {step.name}
                </span>
                <span className="text-muted-foreground font-mono text-xs">
                  {step.formula}
                </span>
              </div>
            ))}
          </div>
        </LiveCanvas>
      </DocSection>
    </DocPage>
  );
};
