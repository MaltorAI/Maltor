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
import { Button } from "@maltor/ui/components/ui/button";
import { Separator } from "@maltor/ui/components/ui/separator";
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
  const [defaultSizeValue, setDefaultSizeValue] = useState("code");

  return (
    <DocPage entry={entry}>
      <DocSection
        description={t("segmentedControlDoc.variantsDesc")}
        title={t("segmentedControlDoc.variantsTitle")}
      >
        <LiveCanvas>
          <div className="flex flex-col gap-5">
            <div className="flex flex-wrap items-center gap-3">
              <SegmentedControl
                ariaLabel="Filter mode"
                layoutId="doc-segmented-text"
                onValueChange={setTextValue}
                options={[
                  { value: "all", label: "All" },
                  { value: "active", label: "Active" },
                  { value: "archived", label: "Archived", disabled: true },
                ]}
                size="sm"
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

            <Separator />

            <div className="flex flex-col gap-3">
              <p className="text-muted-foreground text-xs">
                {t("segmentedControlDoc.heightParityHint")}
              </p>
              <div className="flex flex-wrap items-center gap-4">
                <div className="flex items-center gap-2">
                  <SegmentedControl
                    ariaLabel="Small size parity"
                    layoutId="doc-segmented-parity-sm"
                    onValueChange={setTextValue}
                    options={[
                      { value: "all", label: "sm (28px)" },
                      { value: "active", label: "Active" },
                    ]}
                    size="sm"
                    value={textValue}
                  />
                  <Button size="sm" type="button" variant="outline">
                    Button sm (28px)
                  </Button>
                </div>

                <div className="flex items-center gap-2">
                  <SegmentedControl
                    ariaLabel="Default size parity"
                    layoutId="doc-segmented-parity-default"
                    onValueChange={setDefaultSizeValue}
                    options={[
                      { value: "code", label: "default (32px)" },
                      { value: "plan", label: "Plan" },
                    ]}
                    size="default"
                    value={defaultSizeValue}
                  />
                  <Button size="default" type="button" variant="outline">
                    Button default (32px)
                  </Button>
                </div>
              </div>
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
