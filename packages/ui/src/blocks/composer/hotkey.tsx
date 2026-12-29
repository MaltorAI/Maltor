"use client";

import { Kbd, KbdGroup } from "@maltor/ui/components/ui/kbd";

import { keyLabel, parseHotkeyChord, useIsMacPlatform } from "./text";

export const noop = (): void => {
  // No cleanup needed for inactive effect branches.
};

export const isEditableTarget = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement &&
  (target.isContentEditable ||
    ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));

export const refocus = (field: HTMLElement | null): void => {
  requestAnimationFrame(() => {
    field?.focus();
  });
};

/** Renders a single-platform OS-appropriate keyboard shortcut chord using `<KbdGroup>` + `<Kbd>`. */
export const HotkeyKbd = ({
  keys,
  className,
}: {
  readonly keys: string;
  readonly className?: string;
}) => {
  const isMac = useIsMacPlatform();
  const parts = parseHotkeyChord(keys);
  if (parts.length === 0) {
    return null;
  }
  return (
    <KbdGroup className={className}>
      {parts.map((part) => (
        <Kbd key={part}>{keyLabel(part, isMac)}</Kbd>
      ))}
    </KbdGroup>
  );
};
