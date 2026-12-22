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
import { DocSection, LiveCanvas, SpecTable } from "../../doc/section";

interface SheetEntryProps {
  readonly entry: CatalogEntry;
}

export const SheetEntry = ({ entry }: SheetEntryProps) => {
  const { t } = useTranslation();

  return (
    <DocPage entry={entry}>
      <DocSection
        description={t("sheetDoc.interactiveDesc")}
        title={t("sheetDoc.interactiveTitle")}
      >
        <div className="flex flex-col gap-4">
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
                      <SheetTitle>Modal Sheet ({side})</SheetTitle>
                      <SheetDescription>
                        Default modal drawer with backdrop dim for mobile menus
                        and focused forms.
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

              <Sheet modal={false}>
                <SheetTrigger
                  render={<Button type="button" variant="secondary" />}
                >
                  {t("sheetDoc.openNonModal")}
                </SheetTrigger>
                <SheetContent showOverlay={false} side="right">
                  <SheetHeader>
                    <SheetTitle>Non-Modal Inspector</SheetTitle>
                    <SheetDescription>
                      Uses modal=false and Maltor&apos;s showOverlay=false
                      extension so the workspace canvas stays interactive.
                    </SheetDescription>
                  </SheetHeader>
                  <SheetFooter>
                    <p className="text-muted-foreground text-xs">
                      You can keep clicking the page behind this inspector.
                    </p>
                  </SheetFooter>
                </SheetContent>
              </Sheet>
            </div>
          </LiveCanvas>

          <SpecTable
            headers={[
              t("sheetDoc.table.mode"),
              t("sheetDoc.table.props"),
              t("sheetDoc.table.usage"),
            ]}
            rows={[
              {
                key: "modal",
                cells: [
                  t("sheetDoc.table.modalMode"),
                  <code className="font-mono" key="p">
                    modal=true, showOverlay=true
                  </code>,
                  t("sheetDoc.table.modalUsage"),
                ],
              },
              {
                key: "non-modal",
                cells: [
                  t("sheetDoc.table.nonModalMode"),
                  <code className="font-mono" key="p">
                    modal=false, showOverlay=false
                  </code>,
                  t("sheetDoc.table.nonModalUsage"),
                ],
              },
            ]}
          />
        </div>
      </DocSection>
    </DocPage>
  );
};
