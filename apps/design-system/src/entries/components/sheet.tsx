import { Button } from "@maltor/ui/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@maltor/ui/components/ui/sheet";
import { useTranslation } from "react-i18next";

import type { CatalogEntry } from "../../catalog/schema";
import { DocPage } from "../../doc/page";
import { DocSection, LiveCanvas } from "../../doc/section";

interface SheetEntryProps {
  readonly entry: CatalogEntry;
}

export const SheetEntry = ({ entry }: SheetEntryProps) => {
  const { t } = useTranslation();

  return (
    <DocPage entry={entry}>
      <DocSection
        description={t("componentsDoc.interactiveDesc")}
        title={t("componentsDoc.interactiveTitle")}
      >
        <LiveCanvas>
          <div className="flex flex-wrap items-center gap-3">
            {(["right", "left", "bottom"] as const).map((side) => (
              <Sheet key={side}>
                <SheetTrigger
                  render={<Button type="button" variant="outline" />}
                >
                  Open {side}
                </SheetTrigger>
                <SheetContent side={side}>
                  <SheetHeader>
                    <SheetTitle>Sheet ({side})</SheetTitle>
                    <SheetDescription>
                      Supports modal backdrop on mobile and non-modal
                      (modal=false, showOverlay=false) docking on desktop.
                    </SheetDescription>
                  </SheetHeader>
                  <SheetFooter>
                    <p className="text-muted-foreground text-xs">
                      Press Escape to close and restore trigger focus.
                    </p>
                  </SheetFooter>
                </SheetContent>
              </Sheet>
            ))}
          </div>
        </LiveCanvas>
      </DocSection>
    </DocPage>
  );
};
