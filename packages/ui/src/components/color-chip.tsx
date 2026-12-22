import { Input } from "@maltor/ui/components/ui/input";
import { cn } from "cn";

export interface ColorChipProps {
  /** Editable CSS color string (typically `oklch(...)` or `#hex`). */
  readonly value: string;
  /** 6-digit `#rrggbb` color fed to the native OS color picker input. */
  readonly hexValue: string;
  /** Semantic Tailwind background utility reflecting the live token color (e.g. `bg-primary`). */
  readonly swatchClassName: string;
  readonly invalid?: boolean;
  readonly ariaLabel: string;
  readonly pickerAriaLabel: string;
  readonly onValueChange: (nextValue: string) => void;
  readonly onHexChange: (nextHex: string) => void;
  readonly className?: string;
}

/**
 * Integrated soft-filled color pill combining a clickable native color swatch
 * (overlaid directly on the swatch for Safari/iOS hit testing and visible keyboard focus)
 * with the `base-rhea` soft-filled `Input` primitive.
 */
export const ColorChip = ({
  value,
  hexValue,
  swatchClassName,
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
    <span
      className={cn(
        swatchClassName,
        "border-hairline-strong has-focus-visible:ring-ring absolute left-1.5 z-10 size-5 shrink-0 overflow-hidden rounded-full border has-focus-visible:ring-2 has-focus-visible:ring-offset-1"
      )}
    >
      <input
        aria-label={pickerAriaLabel}
        className="absolute inset-0 size-full cursor-pointer opacity-0"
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
