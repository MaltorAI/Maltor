import { ColorChip } from "@maltor/ui/components/color-chip";
import { Button } from "@maltor/ui/components/ui/button";
import { hexToOklch, oklchToHex } from "@maltor/ui/theme";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import type { CatalogEntry } from "../../catalog/schema";
import { DocPage } from "../../doc/page";
import { DocSection, LiveCanvas, SpecTable } from "../../doc/section";

const INITIAL_PRIMARY = "oklch(0.205 0 0)";
const INITIAL_ACCENT = "oklch(0.546 0.215 262.881)";
const INITIAL_INVALID = "rgb(255, 0, 0)";

interface ColorChipEntryProps {
  readonly entry: CatalogEntry;
}

export const ColorChipEntry = ({ entry }: ColorChipEntryProps) => {
  const { t } = useTranslation();
  const [primaryValue, setPrimaryValue] = useState(INITIAL_PRIMARY);
  const [accentValue, setAccentValue] = useState(INITIAL_ACCENT);
  const [invalidValue, setInvalidValue] = useState(INITIAL_INVALID);

  const primaryHex = oklchToHex(primaryValue) ?? "#171717";
  const accentHex = oklchToHex(accentValue) ?? "#3b82f6";
  const invalidHex = oklchToHex(invalidValue) ?? "#ef4444";

  const handleReset = () => {
    setPrimaryValue(INITIAL_PRIMARY);
    setAccentValue(INITIAL_ACCENT);
    setInvalidValue(INITIAL_INVALID);
  };

  return (
    <DocPage entry={entry}>
      <DocSection
        description={t("colorChipDoc.interactiveDesc")}
        title={t("colorChipDoc.interactiveTitle")}
      >
        <LiveCanvas>
          <div className="flex flex-col gap-4">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-2 font-mono text-xs">
                  <span className="text-foreground font-medium">--primary</span>
                  <span className="text-muted-foreground tabular-nums">
                    {primaryHex}
                  </span>
                </div>
                <ColorChip
                  ariaLabel="Primary OKLCH value"
                  hexValue={primaryHex}
                  onHexChange={(nextHex) => {
                    const converted = hexToOklch(nextHex);
                    if (converted !== null) {
                      setPrimaryValue(converted);
                    }
                  }}
                  onValueChange={setPrimaryValue}
                  pickerAriaLabel="Pick primary color"
                  swatchClassName="bg-primary"
                  value={primaryValue}
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-2 font-mono text-xs">
                  <span className="text-foreground font-medium">
                    --status-info
                  </span>
                  <span className="text-muted-foreground tabular-nums">
                    {accentHex}
                  </span>
                </div>
                <ColorChip
                  ariaLabel="Info OKLCH value"
                  hexValue={accentHex}
                  onHexChange={(nextHex) => {
                    const converted = hexToOklch(nextHex);
                    if (converted !== null) {
                      setAccentValue(converted);
                    }
                  }}
                  onValueChange={setAccentValue}
                  pickerAriaLabel="Pick info color"
                  swatchClassName="bg-status-info"
                  value={accentValue}
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-2 font-mono text-xs">
                  <span className="text-destructive font-medium">
                    Invalid value
                  </span>
                  <span className="text-muted-foreground tabular-nums">
                    {invalidHex}
                  </span>
                </div>
                <ColorChip
                  ariaLabel="Invalid color value"
                  hexValue={invalidHex}
                  invalid={oklchToHex(invalidValue) === null}
                  onHexChange={(nextHex) => {
                    const converted = hexToOklch(nextHex);
                    if (converted !== null) {
                      setInvalidValue(converted);
                    }
                  }}
                  onValueChange={setInvalidValue}
                  pickerAriaLabel="Pick error color"
                  swatchClassName="bg-destructive"
                  value={invalidValue}
                />
              </div>
            </div>

            <div>
              <Button
                onClick={handleReset}
                size="xs"
                type="button"
                variant="outline"
              >
                {t("typeSpecimen.resetCounter")}
              </Button>
            </div>
          </div>
        </LiveCanvas>
      </DocSection>

      <DocSection
        description={t("colorChipDoc.contractDesc")}
        title={t("colorChipDoc.contractTitle")}
      >
        <SpecTable
          headers={[
            t("colorChipDoc.table.aspect"),
            t("colorChipDoc.table.implementation"),
          ]}
          rows={[
            {
              key: "surface",
              cells: [
                t("colorChipDoc.table.surfaceLabel"),
                t("colorChipDoc.table.surfaceValue"),
              ],
            },
            {
              key: "picker",
              cells: [
                t("colorChipDoc.table.pickerLabel"),
                t("colorChipDoc.table.pickerValue"),
              ],
            },
            {
              key: "mobile",
              cells: [
                t("colorChipDoc.table.mobileLabel"),
                t("colorChipDoc.table.mobileValue"),
              ],
            },
          ]}
        />
      </DocSection>
    </DocPage>
  );
};
