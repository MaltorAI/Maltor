import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@maltor/ui/components/ui/tabs";
import { useTranslation } from "react-i18next";

import type { CatalogEntry } from "../../catalog/schema";
import { DocPage } from "../../doc/page";
import { DocSection, LiveCanvas, SpecTable } from "../../doc/section";

interface TabsEntryProps {
  readonly entry: CatalogEntry;
}

export const TabsEntry = ({ entry }: TabsEntryProps) => {
  const { t } = useTranslation();

  return (
    <DocPage entry={entry}>
      <DocSection
        description={t("tabsDoc.variantsDesc")}
        title={t("tabsDoc.variantsTitle")}
      >
        <div className="flex flex-col gap-4">
          <LiveCanvas>
            <Tabs defaultValue="overview">
              <TabsList>
                <TabsTrigger value="overview">Overview</TabsTrigger>
                <TabsTrigger value="changes">Changes</TabsTrigger>
                <TabsTrigger value="terminal">Terminal</TabsTrigger>
              </TabsList>
              <TabsContent value="overview">
                <p className="text-muted-foreground pt-3 text-xs">
                  Default pill track with Base UI native sliding Tabs.Indicator
                  for inspector panels and view switchers.
                </p>
              </TabsContent>
              <TabsContent value="changes">
                <p className="text-muted-foreground pt-3 text-xs">
                  Diff summary and modified workspace files.
                </p>
              </TabsContent>
              <TabsContent value="terminal">
                <p className="text-muted-foreground pt-3 text-xs">
                  Ref-piped PTY output bound to active terminal theme.
                </p>
              </TabsContent>
            </Tabs>
          </LiveCanvas>

          <LiveCanvas>
            <Tabs defaultValue="visual">
              <TabsList variant="line">
                <TabsTrigger value="visual">Visual</TabsTrigger>
                <TabsTrigger value="json">JSON</TabsTrigger>
                <TabsTrigger disabled value="disabled">
                  Disabled
                </TabsTrigger>
              </TabsList>
              <TabsContent value="visual">
                <p className="text-muted-foreground pt-3 text-xs">
                  Underline tabs (
                  <code className="font-mono">variant=&quot;line&quot;</code>)
                  with sliding bottom indicator for editorial headers and
                  sub-views.
                </p>
              </TabsContent>
              <TabsContent value="json">
                <p className="text-muted-foreground pt-3 text-xs">
                  Raw JSON inspection view.
                </p>
              </TabsContent>
            </Tabs>
          </LiveCanvas>

          <SpecTable
            headers={[
              t("doc.tableHeaders.variant"),
              t("doc.tableHeaders.usage"),
            ]}
            rows={[
              {
                key: "default",
                cells: [
                  <code className="font-mono" key="v">
                    variant=&quot;default&quot;
                  </code>,
                  t("tabsDoc.table.defaultUsage"),
                ],
              },
              {
                key: "line",
                cells: [
                  <code className="font-mono" key="v">
                    variant=&quot;line&quot;
                  </code>,
                  t("tabsDoc.table.lineUsage"),
                ],
              },
            ]}
          />
        </div>
      </DocSection>
    </DocPage>
  );
};
