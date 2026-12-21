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
        <div className="flex flex-col gap-5">
          <LiveCanvas>
            <div className="flex flex-wrap items-end gap-3">
              <Button size="xs" type="button" variant="outline">
                xs (24px)
              </Button>
              <Button size="sm" type="button" variant="outline">
                sm (28px)
              </Button>
              <Button size="default" type="button" variant="outline">
                default (32px)
              </Button>
              <Button size="lg" type="button" variant="outline">
                lg (36px)
              </Button>
              <div className="w-48">
                <Input placeholder="Input default (32px)" />
              </div>
            </div>
          </LiveCanvas>

          <SpecTable
            headers={[
              t("sizingDoc.table.variant"),
              t("sizingDoc.table.utility"),
              t("sizingDoc.table.height"),
              t("sizingDoc.table.usage"),
            ]}
            rows={[
              {
                key: "xs",
                cells: [
                  <code className="font-mono" key="variant">
                    xs / icon-xs
                  </code>,
                  <code className="font-mono" key="utility">
                    h-6 / size-6
                  </code>,
                  "24px",
                  t("sizingDoc.table.xsUsage"),
                ],
              },
              {
                key: "sm",
                cells: [
                  <code className="font-mono" key="variant">
                    sm / icon-sm
                  </code>,
                  <code className="font-mono" key="utility">
                    h-7 / size-7
                  </code>,
                  "28px",
                  t("sizingDoc.table.smUsage"),
                ],
              },
              {
                key: "default",
                cells: [
                  <code className="font-mono" key="variant">
                    default / icon / Input
                  </code>,
                  <code className="font-mono" key="utility">
                    h-8 / size-8
                  </code>,
                  "32px",
                  t("sizingDoc.table.defaultUsage"),
                ],
              },
              {
                key: "lg",
                cells: [
                  <code className="font-mono" key="variant">
                    lg / icon-lg
                  </code>,
                  <code className="font-mono" key="utility">
                    h-9 / size-9
                  </code>,
                  "36px",
                  t("sizingDoc.table.lgUsage"),
                ],
              },
            ]}
          />
        </div>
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
