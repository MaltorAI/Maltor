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
import { DocSection, LiveCanvas, SpecTable } from "../../doc/section";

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
  const [compactDriver, setCompactDriver] = useState("codex");

  return (
    <DocPage entry={entry}>
      <DocSection
        description={t("selectDoc.interactiveDesc")}
        title={t("selectDoc.interactiveTitle")}
      >
        <div className="flex flex-col gap-4">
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

              <Select
                onValueChange={(nextValue) => {
                  if (typeof nextValue === "string") {
                    setCompactDriver(nextValue);
                  }
                }}
                value={compactDriver}
              >
                <SelectTrigger
                  aria-label="Compact agent driver"
                  className="w-48"
                  size="sm"
                >
                  <SelectValue>
                    {DRIVER_LABELS[compactDriver] ?? compactDriver}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectItem value="acp">ACP v1 Driver</SelectItem>
                    <SelectItem value="codex">Codex Native Driver</SelectItem>
                    <SelectItem value="claude">Claude Native Driver</SelectItem>
                  </SelectGroup>
                </SelectContent>
              </Select>

              <Select disabled value="acp">
                <SelectTrigger
                  aria-label="Disabled driver"
                  className="w-44"
                  size="sm"
                >
                  <SelectValue>Disabled (sm)</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectItem value="acp">Disabled (sm)</SelectItem>
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>
          </LiveCanvas>

          <SpecTable
            headers={[
              t("sizingDoc.table.variant"),
              t("sizingDoc.table.height"),
              t("sizingDoc.table.usage"),
            ]}
            rows={[
              {
                key: "default",
                cells: [
                  <code className="font-mono" key="s">
                    size=&quot;default&quot;
                  </code>,
                  "32px (h-8)",
                  t("selectDoc.table.defaultUsage"),
                ],
              },
              {
                key: "sm",
                cells: [
                  <code className="font-mono" key="s">
                    size=&quot;sm&quot;
                  </code>,
                  "28px (h-7)",
                  t("selectDoc.table.smUsage"),
                ],
              },
            ]}
          />
        </div>
      </DocSection>
    </DocPage>
  );
};
