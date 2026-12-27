import { useSyncExternalStore } from "react";

export interface Trigger {
  readonly char: string;
  readonly query: string;
  readonly start: number;
  readonly end: number;
}

const TRIGGER_PATTERN = /(?<prefix>^|\s)(?<char>\S)(?<query>\S*)$/u;
const PHYSICAL_KEY_PATTERN = /^(?:Key(?<letter>[A-Z])|Digit(?<digit>[0-9]))$/u;
const APPLE_PLATFORM_PATTERN = /Mac|iPhone|iPad|iPod/iu;

const MODIFIER_ORDER: readonly string[] = [
  "ctrl",
  "alt",
  "shift",
  "mod",
  "meta",
];

const MAC_KEY_LABELS: Readonly<Record<string, string>> = {
  mod: "⌘",
  meta: "⌘",
  ctrl: "⌃",
  alt: "⌥",
  shift: "⇧",
  enter: "↵",
  backspace: "⌫",
  escape: "esc",
  arrowup: "↑",
  arrowdown: "↓",
  arrowleft: "←",
  arrowright: "→",
};

const OTHER_KEY_LABELS: Readonly<Record<string, string>> = {
  mod: "Ctrl",
  meta: "Win",
  ctrl: "Ctrl",
  alt: "Alt",
  shift: "Shift",
  enter: "Enter",
  backspace: "Backspace",
  escape: "Esc",
  arrowup: "↑",
  arrowdown: "↓",
  arrowleft: "←",
  arrowright: "→",
};

const SHARED_KEY_LABELS: Readonly<Record<string, string>> = {
  space: "Space",
  tab: "Tab",
  delete: "Del",
  home: "Home",
  end: "End",
  pageup: "PgUp",
  pagedown: "PgDn",
};

const KEY_ALIASES: Readonly<Record<string, string>> = {
  cmd: "meta",
  command: "meta",
  control: "ctrl",
  option: "alt",
  opt: "alt",
  return: "enter",
  esc: "escape",
  up: "arrowup",
  down: "arrowdown",
  left: "arrowleft",
  right: "arrowright",
  " ": "space",
};

const readUaPlatform = (): string | undefined => {
  if (typeof navigator === "undefined") {
    return undefined;
  }
  const uaData: unknown = Reflect.get(navigator, "userAgentData");
  if (typeof uaData === "object" && uaData !== null) {
    const platform: unknown = Reflect.get(uaData, "platform");
    if (typeof platform === "string" && platform.length > 0) {
      return platform;
    }
  }
  return undefined;
};

/**
 * Resolves the host OS platform strictly for single-platform shortcut handling:
 * respects Maltor's `html[data-platform]` attribute first, then `navigator.userAgentData`,
 * `navigator.platform`, and `navigator.userAgent`.
 */
export const isMacPlatform = (): boolean => {
  if (typeof document !== "undefined") {
    const declared = document.documentElement.dataset.platform;
    if (declared === "macos" || declared === "darwin") {
      return true;
    }
    if (
      declared === "win32" ||
      declared === "windows" ||
      declared === "linux"
    ) {
      return false;
    }
  }
  if (typeof navigator === "undefined") {
    return true;
  }
  const source =
    readUaPlatform() ?? (navigator.platform || navigator.userAgent);
  return APPLE_PLATFORM_PATTERN.test(source);
};

const subscribePlatform = (onStoreChange: () => void): (() => void) => {
  if (
    typeof document === "undefined" ||
    typeof MutationObserver === "undefined"
  ) {
    return () => {
      // No DOM platform observer available in non-browser environments.
    };
  }
  const observer = new MutationObserver(onStoreChange);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-platform"],
  });
  return () => {
    observer.disconnect();
  };
};

/** Reactively tracks whether shortcuts should use macOS or Windows/Linux conventions. */
export const useIsMacPlatform = (): boolean =>
  useSyncExternalStore(subscribePlatform, isMacPlatform, () => true);

/**
 * Checks the strict single-platform primary modifier key (Command-only on macOS,
 * Control-only on Windows/Linux) without accepting both simultaneously.
 */
export const isPlatformMod = (
  event: Pick<KeyboardEvent, "metaKey" | "ctrlKey">
): boolean =>
  isMacPlatform()
    ? event.metaKey && !event.ctrlKey
    : event.ctrlKey && !event.metaKey;

const normalizeKey = (token: string): string => {
  const key = token.trim().toLowerCase();
  return KEY_ALIASES[key] ?? key;
};

const sortModifiers = (parts: readonly string[]): string[] => {
  const key = parts.at(-1) ?? "";
  const modifiers = parts
    .slice(0, -1)
    .toSorted((a, b) => MODIFIER_ORDER.indexOf(a) - MODIFIER_ORDER.indexOf(b));
  return [...modifiers, key];
};

/** Parses a shortcut chord string (for example `"mod+enter"` or `"alt+m"`) into normalized parts. */
export const parseHotkeyChord = (hotkey: string): string[] => {
  const compact = hotkey.replaceAll(/\s+/gu, "");
  if (compact.length === 0) {
    return [];
  }
  const tokens = compact
    .split(/\+(?!$)/u)
    .map(normalizeKey)
    .filter((token) => token.length > 0);
  return tokens.length > 0 ? sortModifiers(tokens) : [];
};

/** Formats a single normalized key token into its OS-appropriate display glyph or label. */
export const keyLabel = (key: string, isMac: boolean): string => {
  const names = isMac ? MAC_KEY_LABELS : OTHER_KEY_LABELS;
  const direct = names[key] ?? SHARED_KEY_LABELS[key];
  if (direct !== undefined) {
    return direct;
  }
  if (key.length === 1) {
    return key.toUpperCase();
  }
  const first = key.at(0) ?? "";
  return `${first.toUpperCase()}${key.slice(1)}`;
};

const eventKeys = (event: KeyboardEvent): Set<string> => {
  const keys = new Set<string>([
    normalizeKey(event.key === " " ? "space" : event.key),
  ]);
  const physical = PHYSICAL_KEY_PATTERN.exec(event.code);
  const codeKey = physical?.groups?.letter ?? physical?.groups?.digit;
  if (codeKey !== undefined) {
    keys.add(codeKey.toLowerCase());
  }
  return keys;
};

/** Matches a keyboard event against a hotkey chord using strict single-platform modifier semantics. */
export const matchesHotkey = (
  event: KeyboardEvent,
  hotkey: string
): boolean => {
  const parts = parseHotkeyChord(hotkey);
  const key = parts.pop();
  if (key === undefined) {
    return false;
  }
  const wants = new Set(parts);
  const mac = isMacPlatform();
  const wantsMeta = wants.has("meta") || (wants.has("mod") && mac);
  const wantsCtrl = wants.has("ctrl") || (wants.has("mod") && !mac);

  return (
    eventKeys(event).has(key) &&
    event.metaKey === wantsMeta &&
    event.ctrlKey === wantsCtrl &&
    event.altKey === wants.has("alt") &&
    event.shiftKey === wants.has("shift")
  );
};

/**
 * Inserts text into a controlled textarea while preserving browser undo history
 * when `execCommand("insertText")` is available, falling back to `setRangeText` +
 * a synthetic `input` event in environments such as happy-dom.
 */
export const insertText = (
  element: HTMLTextAreaElement,
  text: string,
  start = element.selectionStart,
  end = element.selectionEnd
): void => {
  element.focus();
  element.setSelectionRange(start, end);
  let inserted = false;
  try {
    // oxlint-disable-next-line typescript/no-deprecated -- Intentional native undo-preserving path with setRangeText fallback.
    inserted = document.execCommand("insertText", false, text);
  } catch {
    inserted = false;
  }
  if (!inserted || element.value.slice(start, start + text.length) !== text) {
    const nextValue = `${element.value.slice(0, start)}${text}${element.value.slice(end)}`;
    // Invoke the native prototype setter so React's controlled `_valueTracker` detects
    // the mutation even in JS-implemented DOMs (such as happy-dom) where `setRangeText`
    // routes through `this.value = ...`.
    const descriptor = Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "value"
    );
    if (descriptor?.set === undefined) {
      element.setRangeText(text, start, end, "end");
    } else {
      descriptor.set.call(element, nextValue);
      const nextCaret = start + text.length;
      element.setSelectionRange(nextCaret, nextCaret);
    }
    element.dispatchEvent(new Event("input", { bubbles: true }));
  }
};

/**
 * Guards against active IME composition keys (Enter, Tab, Arrows, Escape),
 * including WebKit's legacy `keyCode === 229` and `"Process"` key edge cases
 * where `event.isComposing` can already be `false`.
 */
export const isImeComposing = (event: KeyboardEvent): boolean =>
  event.isComposing ||
  event.key === "Process" ||
  Reflect.get(event, "keyCode") === 229;

/** Finds an active inline trigger token (such as `@` or `/`) immediately before the caret. */
export const findTrigger = (
  value: string,
  caret: number,
  triggers: readonly string[]
): Trigger | null => {
  const before = value.slice(0, caret);
  const match = TRIGGER_PATTERN.exec(before);
  if (match?.groups === undefined) {
    return null;
  }
  const prefix = match.groups.prefix ?? "";
  const char = match.groups.char ?? "";
  const query = match.groups.query ?? "";
  if (!triggers.includes(char)) {
    return null;
  }
  const start = match.index + prefix.length;
  // Slash commands only activate at the start of the prompt.
  if (char === "/" && before.slice(0, start).trim() !== "") {
    return null;
  }
  return { char, query, start, end: caret };
};

const MIRRORED_STYLE_PROPERTIES = [
  "boxSizing",
  "width",
  "paddingTop",
  "paddingRight",
  "paddingBottom",
  "paddingLeft",
  "borderTopWidth",
  "borderRightWidth",
  "borderBottomWidth",
  "borderLeftWidth",
  "fontFamily",
  "fontSize",
  "fontWeight",
  "fontStyle",
  "letterSpacing",
  "lineHeight",
  "textTransform",
  "wordSpacing",
  "tabSize",
  "direction",
] as const;

const parsePx = (value: string): number => Number(value.replace(/px$/u, ""));

/** Measures the viewport rectangle of a character offset inside a textarea using an offscreen mirror div. */
export const getCaretRect = (
  element: HTMLTextAreaElement,
  index: number
): { readonly left: number; readonly top: number; readonly height: number } => {
  const box = element.getBoundingClientRect();
  const style = getComputedStyle(element);
  const mirror = document.createElement("div");
  for (const property of MIRRORED_STYLE_PROPERTIES) {
    mirror.style[property] = style[property];
  }
  mirror.style.position = "absolute";
  mirror.style.visibility = "hidden";
  mirror.style.top = "0";
  mirror.style.left = "-9999px";
  mirror.style.whiteSpace = "pre-wrap";
  mirror.style.overflowWrap = "break-word";
  mirror.textContent = element.value.slice(0, index);
  const marker = document.createElement("span");
  marker.textContent = element.value.slice(index) || ".";
  mirror.append(marker);
  document.body.append(mirror);
  const parsedLineHeight = parsePx(style.lineHeight);
  const lineHeight = Number.isFinite(parsedLineHeight)
    ? parsedLineHeight
    : marker.offsetHeight;
  const rect = {
    left: box.left + marker.offsetLeft - element.scrollLeft,
    top: box.top + marker.offsetTop - element.scrollTop,
    height: lineHeight,
  };
  mirror.remove();
  return rect;
};

/** Checks whether a File satisfies a standard HTML `accept` filter string. */
export const matchesAccept = (file: File, accept?: string): boolean => {
  if (accept === undefined || accept.trim().length === 0) {
    return true;
  }
  const name = file.name.toLowerCase();
  const type = file.type.toLowerCase();
  return accept
    .split(",")
    .map((token) => token.trim().toLowerCase())
    .filter((token) => token.length > 0)
    .some((token) => {
      if (token.startsWith(".")) {
        return name.endsWith(token);
      }
      if (token.endsWith("/*")) {
        return type.startsWith(token.slice(0, -1));
      }
      return type === token;
    });
};

/** Formats a byte length into human-readable units (B, KB, MB, GB). */
export const formatBytes = (bytes: number): string => {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  const units = ["KB", "MB", "GB"] as const;
  let value = bytes / 1024;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  const formatted = value < 10 ? value.toFixed(1) : String(Math.round(value));
  return `${formatted} ${units[unitIndex]}`;
};

/** Counts newline-delimited lines in a text snippet. */
export const countLines = (text: string): number => text.split("\n").length;
