import { Button } from "@maltor/ui/components/ui/button";
import { Input } from "@maltor/ui/components/ui/input";
import { useTranslation } from "react-i18next";

import type { CatalogEntry } from "../../catalog/schema";
import { DocPage } from "../../doc/page";
import { DocSection, LiveCanvas, SpecTable } from "../../doc/section";

interface SizingEntryProps {
  readonly entry: CatalogEntry;
}

export const SizingEntry = ({ entry }: SizingEntryProps) => {
  const { t } = useTranslation();

  return (
    <DocPage entry={entry}>
      <DocSection
        description={t("sizingDoc.controlsDesc")}
        title={t("sizingDoc.controlsTitle")}
      >
        <SpecTable
          headers={[
            t("doc.tableHeaders.example"),
            t("doc.tableHeaders.token"),
            t("doc.tableHeaders.usage"),
          ]}
          rows={[
            {
              key: "xs",
              cells: [
                <Button key="ex" size="xs" type="button" variant="outline">
                  xs (24px)
                </Button>,
                <div className="flex flex-col gap-0.5 font-mono" key="tok">
                  <code>size=&quot;xs&quot; / icon-xs</code>
                  <span className="text-muted-foreground">
                    h-6 / size-6 · 24px
                  </span>
                </div>,
                t("sizingDoc.table.xsUsage"),
              ],
            },
            {
              key: "sm",
              cells: [
                <Button key="ex" size="sm" type="button" variant="outline">
                  sm (28px)
                </Button>,
                <div className="flex flex-col gap-0.5 font-mono" key="tok">
                  <code>size=&quot;sm&quot; / icon-sm</code>
                  <span className="text-muted-foreground">
                    h-7 / size-7 · 28px
                  </span>
                </div>,
                t("sizingDoc.table.smUsage"),
              ],
            },
            {
              key: "default",
              cells: [
                <div className="flex flex-wrap items-center gap-2" key="ex">
                  <Button size="default" type="button" variant="outline">
                    default (32px)
                  </Button>
                  <div className="w-36">
                    <Input placeholder="Input (32px)" />
                  </div>
                </div>,
                <div className="flex flex-col gap-0.5 font-mono" key="tok">
                  <code>size=&quot;default&quot; / Input</code>
                  <span className="text-muted-foreground">
                    h-8 / size-8 · 32px
                  </span>
                </div>,
                t("sizingDoc.table.defaultUsage"),
              ],
            },
            {
              key: "lg",
              cells: [
                <Button key="ex" size="lg" type="button" variant="outline">
                  lg (36px)
                </Button>,
                <div className="flex flex-col gap-0.5 font-mono" key="tok">
                  <code>size=&quot;lg&quot; / icon-lg</code>
                  <span className="text-muted-foreground">
                    h-9 / size-9 · 36px
                  </span>
                </div>,
                t("sizingDoc.table.lgUsage"),
              ],
            },
          ]}
        />
      </DocSection>

      <DocSection
        description={t("sizingDoc.concentricDesc")}
        title={t("sizingDoc.concentricTitle")}
      >
        <LiveCanvas>
          <div className="bg-muted inline-flex rounded-2xl border border-transparent p-1.5">
            <div className="bg-card border-hairline rounded-xl border px-4 py-3 text-xs">
              <p className="text-foreground font-medium">
                outerRadius = innerRadius + padding
              </p>
              <p className="text-muted-foreground mt-1 font-mono">
                rounded-2xl + p-1.5 → rounded-xl
              </p>
            </div>
          </div>
        </LiveCanvas>
      </DocSection>
    </DocPage>
  );
};
