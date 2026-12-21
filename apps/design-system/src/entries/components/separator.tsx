import { Separator } from "@maltor/ui/components/ui/separator";
import { useTranslation } from "react-i18next";

import type { CatalogEntry } from "../../catalog/schema";
import { DocPage } from "../../doc/page";
import { DocSection, LiveCanvas } from "../../doc/section";

interface SeparatorEntryProps {
  readonly entry: CatalogEntry;
}

export const SeparatorEntry = ({ entry }: SeparatorEntryProps) => {
  const { t } = useTranslation();

  return (
    <DocPage entry={entry}>
      <DocSection
        description={t("componentsDoc.compositionDesc")}
        title={t("componentsDoc.compositionTitle")}
      >
        <LiveCanvas>
          <div className="flex flex-col gap-4">
            <div>
              <p className="text-foreground text-sm font-medium">
                Maltor Design System
              </p>
              <p className="text-muted-foreground text-xs">
                1px hairline structural dividers across horizontal and vertical
                tracks.
              </p>
            </div>
            <Separator />
            <div className="flex h-5 items-center gap-3 text-xs">
              <span>Foundations</span>
              <Separator orientation="vertical" />
              <span>Components</span>
              <Separator orientation="vertical" />
              <span>Blocks</span>
              <Separator orientation="vertical" />
              <span>Layouts</span>
            </div>
          </div>
        </LiveCanvas>
      </DocSection>
    </DocPage>
  );
};
