import { Button } from "@maltor/ui/components/ui/button";
import { Input } from "@maltor/ui/components/ui/input";
import { Label } from "@maltor/ui/components/ui/label";
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@maltor/ui/components/ui/popover";
import { useId } from "react";
import { useTranslation } from "react-i18next";

import type { CatalogEntry } from "../../catalog/schema";
import { DocPage } from "../../doc/page";
import { DocSection, LiveCanvas } from "../../doc/section";

interface PopoverEntryProps {
  readonly entry: CatalogEntry;
}

export const PopoverEntry = ({ entry }: PopoverEntryProps) => {
  const { t } = useTranslation();
  const branchId = useId();

  return (
    <DocPage entry={entry}>
      <DocSection
        description={t("componentsDoc.interactiveDesc")}
        title={t("componentsDoc.interactiveTitle")}
      >
        <LiveCanvas>
          <div className="flex flex-wrap items-center gap-3">
            <Popover>
              <PopoverTrigger
                render={<Button type="button" variant="outline" />}
              >
                Open Popover
              </PopoverTrigger>
              <PopoverContent align="start" className="w-72">
                <PopoverHeader>
                  <PopoverTitle>Worktree Branch</PopoverTitle>
                  <PopoverDescription>
                    Configure an isolated branch before spawning an agent run.
                  </PopoverDescription>
                </PopoverHeader>
                <div className="flex flex-col gap-1.5 pt-2">
                  <Label htmlFor={branchId}>Branch name</Label>
                  <Input defaultValue="feat/geist-workbench" id={branchId} />
                </div>
              </PopoverContent>
            </Popover>
          </div>
        </LiveCanvas>
      </DocSection>
    </DocPage>
  );
};
