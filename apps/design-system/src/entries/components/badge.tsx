import { Badge } from "@maltor/ui/components/ui/badge";
import { useTranslation } from "react-i18next";

import type { CatalogEntry } from "../../catalog/schema";
import { DocPage } from "../../doc/page";
import { DocSection, LiveCanvas } from "../../doc/section";

interface BadgeEntryProps {
  readonly entry: CatalogEntry;
}

export const BadgeEntry = ({ entry }: BadgeEntryProps) => {
  const { t } = useTranslation();

  return (
    <DocPage entry={entry}>
      <DocSection
        description={t("componentsDoc.variantsDesc")}
        title={t("componentsDoc.variantsTitle")}
      >
        <LiveCanvas>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="default">Default</Badge>
            <Badge variant="secondary">Secondary</Badge>
            <Badge variant="outline">Outline</Badge>
            <Badge variant="destructive">Destructive</Badge>
            <Badge variant="ghost">Ghost</Badge>
          </div>
        </LiveCanvas>
      </DocSection>
    </DocPage>
  );
};
