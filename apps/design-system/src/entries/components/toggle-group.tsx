import { MonitorIcon, Moon02Icon, Sun03Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  ToggleGroup,
  ToggleGroupItem,
} from "@maltor/ui/components/ui/toggle-group";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import type { CatalogEntry } from "../../catalog/schema";
import { DocPage } from "../../doc/page";
import { DocSection, LiveCanvas } from "../../doc/section";

interface ToggleGroupEntryProps {
  readonly entry: CatalogEntry;
}

export const ToggleGroupEntry = ({ entry }: ToggleGroupEntryProps) => {
  const { t } = useTranslation();
  const [single, setSingle] = useState<string[]>(["system"]);
  const [multi, setMulti] = useState<string[]>(["lint", "test"]);

  return (
    <DocPage entry={entry}>
      <DocSection
        description={t("toggleGroupDoc.interactiveDesc")}
        title={t("toggleGroupDoc.interactiveTitle")}
      >
        <LiveCanvas>
          <div className="flex flex-col gap-4">
            <ToggleGroup
              aria-label="Segmented appearance demo"
              onValueChange={(values) => {
                if (values.length > 0) {
                  setSingle(values);
                }
              }}
              size="sm"
              spacing={0}
              value={single}
              variant="outline"
            >
              <ToggleGroupItem aria-label="System" value="system">
                <HugeiconsIcon
                  aria-hidden="true"
                  icon={MonitorIcon}
                  strokeWidth={1.75}
                />
                System
              </ToggleGroupItem>
              <ToggleGroupItem aria-label="Light" value="light">
                <HugeiconsIcon
                  aria-hidden="true"
                  icon={Sun03Icon}
                  strokeWidth={1.75}
                />
                Light
              </ToggleGroupItem>
              <ToggleGroupItem aria-label="Dark" value="dark">
                <HugeiconsIcon
                  aria-hidden="true"
                  icon={Moon02Icon}
                  strokeWidth={1.75}
                />
                Dark
              </ToggleGroupItem>
            </ToggleGroup>

            <ToggleGroup
              aria-label="Quality gate filters"
              multiple
              onValueChange={setMulti}
              size="sm"
              value={multi}
              variant="outline"
            >
              <ToggleGroupItem value="lint">Lint</ToggleGroupItem>
              <ToggleGroupItem value="test">Test</ToggleGroupItem>
              <ToggleGroupItem value="build">Build</ToggleGroupItem>
            </ToggleGroup>
          </div>
        </LiveCanvas>
      </DocSection>
    </DocPage>
  );
};
