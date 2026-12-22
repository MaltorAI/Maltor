import { Badge } from "@maltor/ui/components/ui/badge";
import { useTranslation } from "react-i18next";

import type { CatalogEntry } from "../../catalog/schema";
import { DocPage } from "../../doc/page";
import { DocSection, LiveCanvas, SpecTable } from "../../doc/section";

interface BadgeEntryProps {
  readonly entry: CatalogEntry;
}

export const BadgeEntry = ({ entry }: BadgeEntryProps) => {
  const { t } = useTranslation();

  return (
    <DocPage entry={entry}>
      <DocSection
        description={t("badgeDoc.variantsDesc")}
        title={t("badgeDoc.variantsTitle")}
      >
        <div className="flex flex-col gap-4">
          <LiveCanvas>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="default">Default</Badge>
              <Badge variant="secondary">Secondary</Badge>
              <Badge variant="outline">Outline</Badge>
              <Badge variant="destructive">Destructive</Badge>
              <Badge variant="ghost">Ghost</Badge>
            </div>
          </LiveCanvas>

          <SpecTable
            headers={[
              t("doc.tableHeaders.example"),
              t("doc.tableHeaders.token"),
              t("doc.tableHeaders.usage"),
            ]}
            rows={[
              {
                key: "default",
                cells: [
                  <Badge key="ex" variant="default">
                    Default
                  </Badge>,
                  <code className="font-mono" key="tok">
                    variant=&quot;default&quot;
                  </code>,
                  t("badgeDoc.usage.default"),
                ],
              },
              {
                key: "secondary",
                cells: [
                  <Badge key="ex" variant="secondary">
                    Secondary
                  </Badge>,
                  <code className="font-mono" key="tok">
                    variant=&quot;secondary&quot;
                  </code>,
                  t("badgeDoc.usage.secondary"),
                ],
              },
              {
                key: "outline",
                cells: [
                  <Badge key="ex" variant="outline">
                    Outline
                  </Badge>,
                  <code className="font-mono" key="tok">
                    variant=&quot;outline&quot;
                  </code>,
                  t("badgeDoc.usage.outline"),
                ],
              },
              {
                key: "destructive",
                cells: [
                  <Badge key="ex" variant="destructive">
                    Destructive
                  </Badge>,
                  <code className="font-mono" key="tok">
                    variant=&quot;destructive&quot;
                  </code>,
                  t("badgeDoc.usage.destructive"),
                ],
              },
              {
                key: "ghost",
                cells: [
                  <Badge key="ex" variant="ghost">
                    Ghost
                  </Badge>,
                  <code className="font-mono" key="tok">
                    variant=&quot;ghost&quot;
                  </code>,
                  t("badgeDoc.usage.ghost"),
                ],
              },
            ]}
          />
        </div>
      </DocSection>
    </DocPage>
  );
};
