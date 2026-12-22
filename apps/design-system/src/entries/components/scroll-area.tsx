import { ScrollArea } from "@maltor/ui/components/ui/scroll-area";
import { Separator } from "@maltor/ui/components/ui/separator";
import { useTranslation } from "react-i18next";

import type { CatalogEntry } from "../../catalog/schema";
import { DocPage } from "../../doc/page";
import { DocSection, LiveCanvas } from "../../doc/section";

const SAMPLE_FILES = [
  "packages/ui/src/styles/globals.css",
  "packages/ui/src/styles/prose.css",
  "packages/ui/src/blocks/code/code-block.tsx",
  "packages/ui/src/blocks/code/diff-view.tsx",
  "packages/ui/src/motion/presets.ts",
  "packages/ui/src/theme/color-math.ts",
  "packages/ui/src/theme/code-themes.ts",
  "packages/ui/src/theme/terminal.ts",
  "packages/ui/src/theme/store.ts",
  "packages/ui/src/fonts/store.ts",
  "packages/ui/src/components/segmented-control.tsx",
  "packages/ui/src/components/color-chip.tsx",
] as const;

interface ScrollAreaEntryProps {
  readonly entry: CatalogEntry;
}

export const ScrollAreaEntry = ({ entry }: ScrollAreaEntryProps) => {
  const { t } = useTranslation();

  return (
    <DocPage entry={entry}>
      <DocSection
        description={t("scrollAreaDoc.previewDesc")}
        title={t("scrollAreaDoc.previewTitle")}
      >
        <LiveCanvas>
          <div className="border-hairline w-full max-w-md overflow-hidden rounded-lg border">
            <ScrollArea className="h-48 w-full" edgeFade="vertical">
              <div className="p-3">
                {SAMPLE_FILES.map((filePath, index) => (
                  <div key={filePath}>
                    <p className="text-foreground py-1.5 font-mono text-xs">
                      {filePath}
                    </p>
                    {index < SAMPLE_FILES.length - 1 ? <Separator /> : null}
                  </div>
                ))}
              </div>
            </ScrollArea>
          </div>
        </LiveCanvas>
      </DocSection>
    </DocPage>
  );
};
