import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { ColorChip } from "./color-chip";

const noop = () => {
  // Read-only render fixture.
};

describe(ColorChip, () => {
  it("renders a visible native color swatch bound directly to hexValue without opacity-0 masking", () => {
    const html = renderToStaticMarkup(
      <ColorChip
        ariaLabel="Primary color"
        hexValue="#d02f2f"
        onHexChange={noop}
        onValueChange={noop}
        pickerAriaLabel="Pick primary color"
        value="oklch(0.5627 0.1974 26.3)"
      />
    );

    expect({
      hasColorInput: html.includes('type="color"'),
      hasSwatchSlot: html.includes('data-slot="color-chip-swatch"'),
      hasHexValue: html.includes('value="#d02f2f"'),
      hasOklchValue: html.includes('value="oklch(0.5627 0.1974 26.3)"'),
      preservesSize: html.includes("size-5"),
      usesBackgroundRingOffset: html.includes("ring-offset-background"),
      masksWithOpacityZero: html.includes("opacity-0"),
    }).toStrictEqual({
      hasColorInput: true,
      hasSwatchSlot: true,
      hasHexValue: true,
      hasOklchValue: true,
      preservesSize: true,
      usesBackgroundRingOffset: true,
      masksWithOpacityZero: false,
    });
  });

  it("reflects updated hexValue and invalid state on re-render", () => {
    const html = renderToStaticMarkup(
      <ColorChip
        ariaLabel="Primary color"
        hexValue="#00ad2f"
        invalid
        onHexChange={noop}
        onValueChange={noop}
        pickerAriaLabel="Pick primary color"
        value="rgb(0, 173, 47)"
      />
    );

    expect(html).toContain('value="#00ad2f"');
    expect(html).toContain('aria-invalid="true"');
  });
});
