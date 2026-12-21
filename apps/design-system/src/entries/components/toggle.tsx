import {
  ComputerIcon,
  SmartPhone01Icon,
  Tablet01Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Toggle } from "@maltor/ui/components/ui/toggle";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import type { CatalogEntry } from "../../catalog/schema";
import { DocPage } from "../../doc/page";
import { DocSection, LiveCanvas } from "../../doc/section";

interface ToggleEntryProps {
  readonly entry: CatalogEntry;
}

export const ToggleEntry = ({ entry }: ToggleEntryProps) => {
  const { t } = useTranslation();
  const [pressed, setPressed] = useState(true);

  return (
    <DocPage entry={entry}>
      <DocSection
        description={t("componentsDoc.variantsDesc")}
        title={t("componentsDoc.variantsTitle")}
      >
        <LiveCanvas>
          <div className="flex flex-wrap items-center gap-3">
            <Toggle
              aria-label="Toggle desktop preview"
              onPressedChange={setPressed}
              pressed={pressed}
              variant="outline"
            >
              <HugeiconsIcon
                aria-hidden="true"
                icon={ComputerIcon}
                strokeWidth={1.75}
              />
              Pressed
            </Toggle>
            <Toggle aria-label="Toggle tablet" size="sm" variant="default">
              <HugeiconsIcon
                aria-hidden="true"
                icon={Tablet01Icon}
                strokeWidth={1.75}
              />
              Ghost (sm)
            </Toggle>
            <Toggle aria-label="Toggle mobile" disabled variant="outline">
              <HugeiconsIcon
                aria-hidden="true"
                icon={SmartPhone01Icon}
                strokeWidth={1.75}
              />
              Disabled
            </Toggle>
          </div>
        </LiveCanvas>
      </DocSection>
    </DocPage>
  );
};
