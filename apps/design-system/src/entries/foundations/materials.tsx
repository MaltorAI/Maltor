import { cn } from "cn";
import { useTranslation } from "react-i18next";

import type { CatalogEntry } from "../../catalog/schema";
import { DocPage } from "../../doc/page";
import { DocSection, SpecTable } from "../../doc/section";

const RADIUS_STEPS = [
  {
    name: "rounded-sm",
    className: "rounded-sm",
    formula: "calc(var(--radius) * 0.6)",
    basePx: "6px",
    usageKey: "materialsDoc.radiusUsage.sm",
  },
  {
    name: "rounded-md",
    className: "rounded-md",
    formula: "calc(var(--radius) * 0.8)",
    basePx: "8px",
    usageKey: "materialsDoc.radiusUsage.md",
  },
  {
    name: "rounded-lg",
    className: "rounded-lg",
    formula: "var(--radius)",
    basePx: "10px",
    usageKey: "materialsDoc.radiusUsage.lg",
  },
  {
    name: "rounded-xl",
    className: "rounded-xl",
    formula: "calc(var(--radius) * 1.4)",
    basePx: "14px",
    usageKey: "materialsDoc.radiusUsage.xl",
  },
  {
    name: "rounded-2xl",
    className: "rounded-2xl",
    formula: "calc(var(--radius) * 1.8)",
    basePx: "18px",
    usageKey: "materialsDoc.radiusUsage.xxl",
  },
  {
    name: "rounded-full",
    className: "rounded-full",
    formula: "9999px",
    basePx: "Pill",
    usageKey: "materialsDoc.radiusUsage.full",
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
        <SpecTable
          headers={[
            t("doc.tableHeaders.example"),
            t("doc.tableHeaders.token"),
            t("doc.tableHeaders.usage"),
          ]}
          rows={[
            {
              key: "hairline",
              cells: [
                <div
                  className="border-hairline bg-card h-10 w-36 rounded-xl border"
                  key="ex"
                />,
                <div className="flex flex-col gap-0.5 font-mono" key="tok">
                  <code>--hairline</code>
                  <span className="text-muted-foreground">border-hairline</span>
                </div>,
                t("materialsDoc.hairlineNote"),
              ],
            },
            {
              key: "hairline-strong",
              cells: [
                <div
                  className="border-hairline-strong bg-card h-10 w-36 rounded-xl border"
                  key="ex"
                />,
                <div className="flex flex-col gap-0.5 font-mono" key="tok">
                  <code>--hairline-strong</code>
                  <span className="text-muted-foreground">
                    border-hairline-strong
                  </span>
                </div>,
                t("materialsDoc.hairlineStrongNote"),
              ],
            },
          ]}
        />
      </DocSection>

      <DocSection
        description={t("materialsDoc.radiusDesc")}
        title={t("materialsDoc.radiusTitle")}
      >
        <SpecTable
          headers={[
            t("doc.tableHeaders.example"),
            t("doc.tableHeaders.token"),
            t("doc.tableHeaders.usage"),
          ]}
          rows={RADIUS_STEPS.map((step) => ({
            key: step.name,
            cells: [
              <div
                className={cn(
                  "border-hairline-strong bg-muted h-10 w-24 border",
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
              t(step.usageKey),
            ],
          }))}
        />
      </DocSection>
    </DocPage>
  );
};
