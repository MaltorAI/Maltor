import { Badge } from "@maltor/ui/components/ui/badge";
import { Button } from "@maltor/ui/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@maltor/ui/components/ui/card";
import { useTranslation } from "react-i18next";

import type { CatalogEntry } from "../../catalog/schema";
import { DocPage } from "../../doc/page";
import { DocSection, LiveCanvas, SpecTable } from "../../doc/section";

interface CardEntryProps {
  readonly entry: CatalogEntry;
}

export const CardEntry = ({ entry }: CardEntryProps) => {
  const { t } = useTranslation();

  return (
    <DocPage entry={entry}>
      <DocSection
        description={t("cardDoc.compositionDesc")}
        title={t("cardDoc.compositionTitle")}
      >
        <div className="flex flex-col gap-4">
          <LiveCanvas>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <Card>
                <CardHeader>
                  <CardTitle>Default Card</CardTitle>
                  <CardDescription>
                    Floating S1 surface with optional action slot and footer
                    bar.
                  </CardDescription>
                  <CardAction>
                    <Badge variant="outline">Active</Badge>
                  </CardAction>
                </CardHeader>
                <CardContent>
                  <p className="text-muted-foreground text-xs leading-relaxed">
                    Cards inherit surface elevation from the active ThemePack
                    and compose cleanly with Base UI actions.
                  </p>
                </CardContent>
                <CardFooter className="justify-end gap-2">
                  <Button size="xs" type="button" variant="outline">
                    Inspect
                  </Button>
                  <Button size="xs" type="button">
                    Apply
                  </Button>
                </CardFooter>
              </Card>

              <Card size="sm">
                <CardHeader>
                  <CardTitle>Compact Card (size=&quot;sm&quot;)</CardTitle>
                  <CardDescription>
                    Tighter internal rhythm for dense workspace panels.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <p className="text-muted-foreground font-mono text-xs tabular-nums">
                    127.0.0.1:14310 · 18ms RTT
                  </p>
                </CardContent>
              </Card>
            </div>
          </LiveCanvas>

          <SpecTable
            headers={[t("cardDoc.table.slot"), t("cardDoc.table.role")]}
            rows={[
              {
                key: "header",
                cells: [
                  <code className="font-mono" key="s">
                    CardHeader / CardAction
                  </code>,
                  t("cardDoc.table.headerRole"),
                ],
              },
              {
                key: "content",
                cells: [
                  <code className="font-mono" key="s">
                    CardContent
                  </code>,
                  t("cardDoc.table.contentRole"),
                ],
              },
              {
                key: "footer",
                cells: [
                  <code className="font-mono" key="s">
                    CardFooter
                  </code>,
                  t("cardDoc.table.footerRole"),
                ],
              },
            ]}
          />
        </div>
      </DocSection>
    </DocPage>
  );
};
