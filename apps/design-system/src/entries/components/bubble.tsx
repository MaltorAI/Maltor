import { Badge } from "@maltor/ui/components/ui/badge";
import {
  Bubble,
  BubbleContent,
  BubbleGroup,
  BubbleReactions,
} from "@maltor/ui/components/ui/bubble";
import { useTranslation } from "react-i18next";

import type { CatalogEntry } from "../../catalog/schema";
import { DocPage } from "../../doc/page";
import { DocSection, LiveCanvas } from "../../doc/section";

const BUBBLE_VARIANTS = [
  "default",
  "secondary",
  "muted",
  "tinted",
  "outline",
  "ghost",
  "destructive",
] as const;

interface BubbleEntryProps {
  readonly entry: CatalogEntry;
}

export const BubbleEntry = ({ entry }: BubbleEntryProps) => {
  const { t } = useTranslation();

  return (
    <DocPage entry={entry}>
      <DocSection
        description={t("bubbleDoc.variantsDesc")}
        title={t("bubbleDoc.variantsTitle")}
      >
        <LiveCanvas>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {BUBBLE_VARIANTS.map((variant) => (
              <div
                className="border-hairline flex flex-col gap-2 rounded-xl border p-4"
                key={variant}
              >
                <span className="text-muted-foreground font-mono text-xs">
                  variant=&quot;{variant}&quot;
                </span>
                <Bubble align="start" variant={variant}>
                  <BubbleContent>
                    {t("bubbleSpecimen.sampleText", { variant })}
                  </BubbleContent>
                </Bubble>
              </div>
            ))}
          </div>
        </LiveCanvas>
      </DocSection>

      <DocSection
        description={t("bubbleDoc.reactionsDesc")}
        title={t("bubbleDoc.reactionsTitle")}
      >
        <LiveCanvas>
          <div className="py-2">
            <BubbleGroup className="mx-auto max-w-lg gap-6">
              <Bubble align="end" variant="default">
                <BubbleContent>{t("bubbleSpecimen.reactionEnd")}</BubbleContent>
                <BubbleReactions align="end" side="bottom">
                  <Badge variant="secondary">✓ 2</Badge>
                </BubbleReactions>
              </Bubble>

              <Bubble align="start" variant="muted">
                <BubbleContent>
                  {t("bubbleSpecimen.reactionStart")}
                </BubbleContent>
                <BubbleReactions align="start" side="bottom">
                  <Badge variant="outline">100%</Badge>
                </BubbleReactions>
              </Bubble>
            </BubbleGroup>
          </div>
        </LiveCanvas>
      </DocSection>
    </DocPage>
  );
};
