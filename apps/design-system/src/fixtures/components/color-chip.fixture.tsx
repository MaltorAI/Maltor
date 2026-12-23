import { ColorChip } from "@maltor/ui/components/color-chip";
import { Button } from "@maltor/ui/components/ui/button";
import { hexToOklch, oklchToHex } from "@maltor/ui/theme";
import { useState } from "react";

const INITIAL_PRIMARY = "oklch(0.205 0 0)";
const INITIAL_INFO = "oklch(0.58 0.16 252)";
const INITIAL_INVALID = "rgb(255, 0, 0)";

const OklchSwatchesCase = () => {
  const [primary, setPrimary] = useState(INITIAL_PRIMARY);
  const [info, setInfo] = useState(INITIAL_INFO);

  const primaryHex = oklchToHex(primary) ?? "#171717";
  const infoHex = oklchToHex(info) ?? "#3b82f6";

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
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
                setPrimary(converted);
              }
            }}
            onValueChange={setPrimary}
            pickerAriaLabel="Pick primary color"
            value={primary}
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2 font-mono text-xs">
            <span className="text-foreground font-medium">--status-info</span>
            <span className="text-muted-foreground tabular-nums">
              {infoHex}
            </span>
          </div>
          <ColorChip
            ariaLabel="Info OKLCH value"
            hexValue={infoHex}
            onHexChange={(nextHex) => {
              const converted = hexToOklch(nextHex);
              if (converted !== null) {
                setInfo(converted);
              }
            }}
            onValueChange={setInfo}
            pickerAriaLabel="Pick info color"
            value={info}
          />
        </div>
      </div>

      <div>
        <Button
          onClick={() => {
            setPrimary(INITIAL_PRIMARY);
            setInfo(INITIAL_INFO);
          }}
          size="xs"
          type="button"
          variant="outline"
        >
          Reset
        </Button>
      </div>
    </div>
  );
};

const InvalidInputCase = () => {
  const [value, setValue] = useState(INITIAL_INVALID);
  const hex = oklchToHex(value) ?? "#ef4444";

  return (
    <div className="flex max-w-sm flex-col gap-1.5">
      <div className="flex items-center justify-between gap-2 font-mono text-xs">
        <span className="text-destructive font-medium">Non-OKLCH Input</span>
        <span className="text-muted-foreground tabular-nums">{hex}</span>
      </div>
      <ColorChip
        ariaLabel="Invalid color value"
        hexValue={hex}
        invalid={oklchToHex(value) === null}
        onHexChange={(nextHex) => {
          const converted = hexToOklch(nextHex);
          if (converted !== null) {
            setValue(converted);
          }
        }}
        onValueChange={setValue}
        pickerAriaLabel="Pick fallback color"
        value={value}
      />
    </div>
  );
};

export default {
  "OKLCH Swatches": () => <OklchSwatchesCase />,
  "Invalid Input": () => <InvalidInputCase />,
};
