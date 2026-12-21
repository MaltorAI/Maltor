import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@maltor/ui/components/ui/select";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import type { CatalogEntry } from "../../catalog/schema";
import { DocPage } from "../../doc/page";
import { DocSection, LiveCanvas } from "../../doc/section";

const DRIVER_LABELS: Record<string, string> = {
  acp: "ACP v1 Driver",
  codex: "Codex Native Driver",
  claude: "Claude Native Driver",
};

interface SelectEntryProps {
  readonly entry: CatalogEntry;
}

export const SelectEntry = ({ entry }: SelectEntryProps) => {
  const { t } = useTranslation();
  const [driver, setDriver] = useState("acp");

  return (
    <DocPage entry={entry}>
      <DocSection
        description={t("componentsDoc.interactiveDesc")}
        title={t("componentsDoc.interactiveTitle")}
      >
        <LiveCanvas>
          <div className="flex flex-wrap items-center gap-4">
            <Select
              onValueChange={(nextValue) => {
                if (typeof nextValue === "string") {
                  setDriver(nextValue);
                }
              }}
              value={driver}
            >
              <SelectTrigger aria-label="Agent driver" className="w-56">
                <SelectValue>{DRIVER_LABELS[driver] ?? driver}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  <SelectLabel>Protocol Drivers</SelectLabel>
                  <SelectItem value="acp">ACP v1 Driver</SelectItem>
                  <SelectItem value="codex">Codex Native Driver</SelectItem>
                  <SelectItem value="claude">Claude Native Driver</SelectItem>
                </SelectGroup>
              </SelectContent>
            </Select>

            <Select disabled value="acp">
              <SelectTrigger
                aria-label="Disabled driver"
                className="w-48"
                size="sm"
              >
                <SelectValue>Disabled (sm)</SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="acp">Disabled (sm)</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </LiveCanvas>
      </DocSection>
    </DocPage>
  );
};
