import { Label } from "@maltor/ui/components/ui/label";
import { Switch } from "@maltor/ui/components/ui/switch";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";

import type { CatalogEntry } from "../../catalog/schema";
import { DocPage } from "../../doc/page";
import { DocSection, LiveCanvas, SpecTable } from "../../doc/section";

interface SwitchEntryProps {
  readonly entry: CatalogEntry;
}

export const SwitchEntry = ({ entry }: SwitchEntryProps) => {
  const { t } = useTranslation();
  const [enabled, setEnabled] = useState(true);
  const [compact, setCompact] = useState(false);
  const defaultId = useId();
  const compactId = useId();
  const disabledId = useId();

  return (
    <DocPage entry={entry}>
      <DocSection
        description={t("switchDoc.interactiveDesc")}
        title={t("switchDoc.interactiveTitle")}
      >
        <div className="flex flex-col gap-4">
          <LiveCanvas>
            <div className="flex flex-col gap-4">
              <div className="flex items-center gap-3">
                <Switch
                  checked={enabled}
                  id={defaultId}
                  onCheckedChange={setEnabled}
                />
                <Label htmlFor={defaultId}>Code ligatures (default)</Label>
              </div>
              <div className="flex items-center gap-3">
                <Switch
                  checked={compact}
                  id={compactId}
                  onCheckedChange={setCompact}
                  size="sm"
                />
                <Label htmlFor={compactId}>
                  Auto-collapse completed tree (sm)
                </Label>
              </div>
              <div className="flex items-center gap-3">
                <Switch checked disabled id={disabledId} />
                <Label htmlFor={disabledId}>
                  Loopback origin guard (disabled)
                </Label>
              </div>
            </div>
          </LiveCanvas>

          <SpecTable
            headers={[t("sizingDoc.table.variant"), t("sizingDoc.table.usage")]}
            rows={[
              {
                key: "default",
                cells: [
                  <code className="font-mono" key="s">
                    size=&quot;default&quot;
                  </code>,
                  t("switchDoc.table.defaultUsage"),
                ],
              },
              {
                key: "sm",
                cells: [
                  <code className="font-mono" key="s">
                    size=&quot;sm&quot;
                  </code>,
                  t("switchDoc.table.smUsage"),
                ],
              },
            ]}
          />
        </div>
      </DocSection>
    </DocPage>
  );
};
