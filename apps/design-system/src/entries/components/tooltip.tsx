import { Button } from "@maltor/ui/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@maltor/ui/components/ui/tooltip";
import { useTranslation } from "react-i18next";

import type { CatalogEntry } from "../../catalog/schema";
import { DocPage } from "../../doc/page";
import { DocSection, LiveCanvas } from "../../doc/section";

interface TooltipEntryProps {
  readonly entry: CatalogEntry;
}

export const TooltipEntry = ({ entry }: TooltipEntryProps) => {
  const { t } = useTranslation();

  return (
    <DocPage entry={entry}>
      <DocSection
        description={t("componentsDoc.interactiveDesc")}
        title={t("componentsDoc.interactiveTitle")}
      >
        <LiveCanvas>
          <div className="flex flex-wrap items-center gap-3">
            {(["top", "right", "bottom", "left"] as const).map((side) => (
              <Tooltip key={side}>
                <TooltipTrigger
                  render={<Button size="sm" type="button" variant="outline" />}
                >
                  Tooltip ({side})
                </TooltipTrigger>
                <TooltipContent side={side}>
                  Anchored on {side} edge
                </TooltipContent>
              </Tooltip>
            ))}
          </div>
        </LiveCanvas>
      </DocSection>
    </DocPage>
  );
};
