import {
  ArrowDown01Icon,
  ArrowRight01Icon,
  Folder01Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Button } from "@maltor/ui/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@maltor/ui/components/ui/collapsible";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import type { CatalogEntry } from "../../catalog/schema";
import { DocPage } from "../../doc/page";
import { DocSection, LiveCanvas } from "../../doc/section";

const WORKSPACE_FILES = [
  "packages/ui/src/blocks/markdown/markdown.tsx",
  "packages/ui/src/blocks/markdown/streamdown-view.tsx",
  "packages/ui/src/blocks/markdown/security.ts",
] as const;

interface CollapsibleEntryProps {
  readonly entry: CatalogEntry;
}

export const CollapsibleEntry = ({ entry }: CollapsibleEntryProps) => {
  const { t } = useTranslation();
  const [open, setOpen] = useState(true);

  return (
    <DocPage entry={entry}>
      <DocSection
        description={t("collapsibleDoc.interactiveDesc")}
        title={t("collapsibleDoc.interactiveTitle")}
      >
        <LiveCanvas>
          <div className="mx-auto flex w-full max-w-md flex-col gap-3">
            <Collapsible onOpenChange={setOpen} open={open}>
              <div className="flex items-center justify-between gap-2">
                <CollapsibleTrigger
                  render={
                    <Button
                      className="justify-start gap-2"
                      size="sm"
                      type="button"
                      variant="ghost"
                    />
                  }
                >
                  <HugeiconsIcon
                    aria-hidden="true"
                    icon={open ? ArrowDown01Icon : ArrowRight01Icon}
                    strokeWidth={1.75}
                  />
                  <HugeiconsIcon
                    aria-hidden="true"
                    icon={Folder01Icon}
                    strokeWidth={1.75}
                  />
                  <span className="font-mono text-xs">
                    packages/ui/src/blocks/markdown/
                  </span>
                </CollapsibleTrigger>
                <span className="text-muted-foreground text-xs tabular-nums">
                  {t("collapsibleSpecimen.fileCount", {
                    count: WORKSPACE_FILES.length,
                  })}
                </span>
              </div>

              <CollapsibleContent className="mt-2">
                <div className="border-hairline flex flex-col gap-1.5 rounded-xl border p-3">
                  {WORKSPACE_FILES.map((filePath) => (
                    <code
                      className="text-foreground truncate font-mono text-xs"
                      key={filePath}
                    >
                      {filePath}
                    </code>
                  ))}
                </div>
              </CollapsibleContent>
            </Collapsible>
          </div>
        </LiveCanvas>
      </DocSection>
    </DocPage>
  );
};
