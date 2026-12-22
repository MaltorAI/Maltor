import {
  ComputerIcon,
  MonitorIcon,
  Moon02Icon,
  SmartPhone01Icon,
  Sun03Icon,
  Tablet01Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { SegmentedControl } from "@maltor/ui/components/segmented-control";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import type { CatalogEntry } from "../../catalog/schema";
import { DocPage } from "../../doc/page";
import { DocSection, LiveCanvas, SpecTable } from "../../doc/section";

interface SegmentedControlEntryProps {
  readonly entry: CatalogEntry;
}

export const SegmentedControlEntry = ({
  entry,
}: SegmentedControlEntryProps) => {
  const { t } = useTranslation();
  const [textValue, setTextValue] = useState("all");
  const [viewportValue, setViewportValue] = useState("desktop");
  const [iconValue, setIconValue] = useState("system");

  return (
    <DocPage entry={entry}>
      <DocSection
        description={t("segmentedControlDoc.variantsDesc")}
        title={t("segmentedControlDoc.variantsTitle")}
      >
        <LiveCanvas>
          <div className="flex flex-col gap-5">
            <div className="flex flex-wrap items-center gap-4">
              <SegmentedControl
                ariaLabel="Filter mode"
                layoutId="doc-segmented-text"
                onValueChange={setTextValue}
                options={[
                  { value: "all", label: "All" },
                  { value: "active", label: "Active" },
                  { value: "archived", label: "Archived", disabled: true },
                ]}
                size="default"
                value={textValue}
              />

              <SegmentedControl
                ariaLabel="Viewport switcher"
                layoutId="doc-segmented-icon-text"
                onValueChange={setViewportValue}
                options={[
                  {
                    value: "desktop",
                    label: t("preview.viewports.desktop"),
                    icon: (
                      <HugeiconsIcon
                        aria-hidden="true"
                        className="size-3.5 shrink-0"
                        icon={ComputerIcon}
                        strokeWidth={1.75}
                      />
                    ),
                  },
                  {
                    value: "tablet",
                    label: t("preview.viewports.tablet"),
                    icon: (
                      <HugeiconsIcon
                        aria-hidden="true"
                        className="size-3.5 shrink-0"
                        icon={Tablet01Icon}
                        strokeWidth={1.75}
                      />
                    ),
                  },
                  {
                    value: "mobile",
                    label: t("preview.viewports.mobile"),
                    icon: (
                      <HugeiconsIcon
                        aria-hidden="true"
                        className="size-3.5 shrink-0"
                        icon={SmartPhone01Icon}
                        strokeWidth={1.75}
                      />
                    ),
                  },
                ]}
                size="sm"
                value={viewportValue}
              />

              <SegmentedControl
                ariaLabel={t("appearance.label")}
                iconOnly
                layoutId="doc-segmented-icon-only"
                onValueChange={setIconValue}
                options={[
                  {
                    value: "system",
                    label: t("appearance.system"),
                    icon: (
                      <HugeiconsIcon
                        aria-hidden="true"
                        className="size-3.5 shrink-0"
                        icon={MonitorIcon}
                        strokeWidth={1.75}
                      />
                    ),
                  },
                  {
                    value: "light",
                    label: t("appearance.light"),
                    icon: (
                      <HugeiconsIcon
                        aria-hidden="true"
                        className="size-3.5 shrink-0"
                        icon={Sun03Icon}
                        strokeWidth={1.75}
                      />
                    ),
                  },
                  {
                    value: "dark",
                    label: t("appearance.dark"),
                    icon: (
                      <HugeiconsIcon
                        aria-hidden="true"
                        className="size-3.5 shrink-0"
                        icon={Moon02Icon}
                        strokeWidth={1.75}
                      />
                    ),
                  },
                ]}
                size="sm"
                value={iconValue}
              />
            </div>
          </div>
        </LiveCanvas>
      </DocSection>

      <DocSection
        description={t("segmentedControlDoc.comparisonDesc")}
        title={t("segmentedControlDoc.comparisonTitle")}
      >
        <SpecTable
          headers={[
            t("segmentedControlDoc.table.component"),
            t("segmentedControlDoc.table.semantics"),
            t("segmentedControlDoc.table.whenToUse"),
          ]}
          rows={[
            {
              key: "segmented-control",
              cells: [
                <code className="font-mono" key="c">
                  SegmentedControl
                </code>,
                t("segmentedControlDoc.table.segmentedSemantics"),
                t("segmentedControlDoc.table.segmentedUse"),
              ],
            },
            {
              key: "tabs",
              cells: [
                <code className="font-mono" key="c">
                  Tabs
                </code>,
                t("segmentedControlDoc.table.tabsSemantics"),
                t("segmentedControlDoc.table.tabsUse"),
              ],
            },
            {
              key: "toggle-group",
              cells: [
                <code className="font-mono" key="c">
                  ToggleGroup
                </code>,
                t("segmentedControlDoc.table.toggleGroupSemantics"),
                t("segmentedControlDoc.table.toggleGroupUse"),
              ],
            },
          ]}
        />
      </DocSection>
    </DocPage>
  );
};
