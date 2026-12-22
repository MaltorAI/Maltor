import { Input } from "@maltor/ui/components/ui/input";
import { cn } from "cn";

export interface ColorChipProps {
  /** Editable CSS color string (typically `oklch(...)` or `#hex`). */
  readonly value: string;
  /** 6-digit `#rrggbb` color rendered directly by the native color swatch input. */
  readonly hexValue: string;
  readonly invalid?: boolean;
  readonly ariaLabel: string;
  readonly pickerAriaLabel: string;
  readonly onValueChange: (nextValue: string) => void;
  readonly onHexChange: (nextHex: string) => void;
  readonly className?: string;
}

/**
 * Integrated soft-filled color pill combining a live native `<input type="color">` circular swatch
 * (rendering `hexValue` directly without inline styles, preserving Safari/iOS hit testing and
 * visible keyboard focus) with the `base-rhea` soft-filled `Input` primitive.
 */
export const ColorChip = ({
  value,
  hexValue,
  invalid = false,
  ariaLabel,
  pickerAriaLabel,
  onValueChange,
  onHexChange,
  className,
}: ColorChipProps) => (
  <div
    className={cn(
      "relative inline-flex w-full min-w-0 items-center",
      className
    )}
    data-slot="color-chip"
  >
    <span className="border-hairline-strong has-focus-visible:ring-ring has-focus-visible:ring-offset-background absolute left-1.5 z-10 size-5 shrink-0 overflow-hidden rounded-full border has-focus-visible:ring-2 has-focus-visible:ring-offset-1">
      <input
        aria-label={pickerAriaLabel}
        className="block size-full cursor-pointer border-0 bg-transparent p-0 outline-none"
        data-slot="color-chip-swatch"
        onChange={(event) => {
          onHexChange(event.target.value);
        }}
        type="color"
        value={hexValue}
      />
    </span>
    <span className="w-full min-w-0 font-mono">
      <Input
        aria-invalid={invalid || undefined}
        aria-label={ariaLabel}
        className="indent-6"
        onChange={(event) => {
          onValueChange(event.target.value);
        }}
        spellCheck={false}
        type="text"
        value={value}
      />
    </span>
  </div>
);
