"use client";

import {
  AiSparklesIcon,
  CodeIcon,
  Folder01Icon,
  Message01Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { FileIcon } from "@maltor/ui/components/file-icon";
import { Kbd, KbdGroup } from "@maltor/ui/components/ui/kbd";
import type { ReactNode } from "react";
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";

import { getComposerTriggerSnapshot } from "./composer-editor";
import { haptic } from "./haptics";
import type { Trigger } from "./text";
import { findTrigger, isImeComposing, useIsMacPlatform } from "./text";
import type {
  ComposerLineRange,
  ComposerMentionKind,
  ComposerTriggerSnapshot,
} from "./use-composer-files";
import { formatLineRange, useComposer } from "./use-composer-files";

export type { ComposerLineRange } from "./use-composer-files";

export interface ParsedMentionQuery {
  readonly searchQuery: string;
  readonly lineRange: ComposerLineRange | undefined;
}

export interface ComposerMenuRoot {
  readonly id: string;
  readonly label: string;
  readonly primary?: boolean | undefined;
}

export interface ComposerMenuSearchFilters {
  readonly root: string | null;
  readonly kind: ComposerMentionKind | null;
}

export interface ComposerMenuItem {
  readonly value: string;
  readonly label: string;
  readonly path?: string | undefined;
  readonly rootLabel?: string | undefined;
  readonly kind?: ComposerMentionKind | undefined;
  readonly description?: string;
  readonly icon?: ReactNode;
  readonly hint?: string;
  readonly group?: string;
  readonly keywords?: readonly string[];
  readonly insert?: string;
}

export interface ComposerMenuProps {
  readonly trigger: string;
  readonly items?: readonly ComposerMenuItem[] | undefined;
  readonly roots?: readonly ComposerMenuRoot[] | undefined;
  readonly defaultRootLabel?: string | undefined;
  readonly onSearch?:
    | ((
        query: string,
        signal: AbortSignal,
        filters?: ComposerMenuSearchFilters
      ) => Promise<readonly ComposerMenuItem[]> | readonly ComposerMenuItem[])
    | undefined;
  readonly mode?: "mention" | "text";
  readonly label?: string;
  readonly limit?: number;
  readonly onSelect?: (item: ComposerMenuItem) => void;
  readonly addedAnnouncement?: (label: string) => string;
  readonly suggestionsAnnouncement?: (count: number) => string;
}

const EMPTY_ITEMS: readonly ComposerMenuItem[] = [];
const EMPTY_KINDS: readonly ComposerMentionKind[] = [];
const EMPTY_ROOTS: readonly ComposerMenuRoot[] = [];
const EMPTY_STRINGS: readonly string[] = [];

const PRIMARY_ROOT_ID = "__primary__";
const DEFAULT_ROOT_LABEL = "Workspace";

const KIND_ORDER: readonly ComposerMentionKind[] = [
  "file",
  "folder",
  "symbol",
  "agent",
  "thread",
  "image",
  "attachment",
  "custom",
];

const KIND_LABELS: Readonly<Record<ComposerMentionKind, string>> = {
  file: "Files",
  folder: "Folders",
  symbol: "Symbols",
  agent: "Agents",
  thread: "Threads",
  image: "Images",
  attachment: "Attachments",
  custom: "Other",
};

const HASH_LINE_RANGE_RE =
  /^(?<query>.+?)#L(?<start>\d*)(?:-L?(?<end>\d*))?$/iu;
const COLON_LINE_RANGE_RE = /^(?<query>.+?):(?<start>\d*)(?:-(?<end>\d*))?$/u;
const PURE_DIGITS_RE = /^\d+$/u;
const COMPACT_PATH_ELLIPSIS = "…";

const BOUNDARY_CHARS = new Set(["/", "\\", "-", "_", ".", ":", " "]);

const noop = (): void => {
  // No cleanup needed when menu is closed.
};

const parsePositiveLine = (raw: string | undefined): number | undefined => {
  if (raw === undefined || raw.length === 0) {
    return undefined;
  }
  const value = Math.trunc(Number(raw));
  return Number.isSafeInteger(value) && value > 0 ? value : undefined;
};

const normalizeLineRange = (
  startRaw: string | undefined,
  endRaw: string | undefined
): ComposerLineRange | undefined => {
  const start = parsePositiveLine(startRaw);
  if (start === undefined) {
    return undefined;
  }
  const end = parsePositiveLine(endRaw);
  if (end === undefined || end === start) {
    return { start };
  }
  return end < start ? { start: end, end: start } : { start, end };
};

/**
 * Parses an optional trailing line range suffix (`file:120-145`, `file:42`,
 * `file#L10-L24`, or in-progress `file:`) while preserving the file search query.
 */
export const parseMentionQuery = (rawQuery: string): ParsedMentionQuery => {
  const match =
    HASH_LINE_RANGE_RE.exec(rawQuery) ?? COLON_LINE_RANGE_RE.exec(rawQuery);
  const searchQuery = match?.groups?.query;
  if (match === null || searchQuery === undefined || searchQuery.length === 0) {
    return { searchQuery: rawQuery, lineRange: undefined };
  }
  return {
    searchQuery,
    lineRange: normalizeLineRange(match.groups?.start, match.groups?.end),
  };
};

const isFileMentionItem = (item: ComposerMenuItem): boolean =>
  item.kind === "file" || (item.kind === undefined && item.path !== undefined);

const mergeUnique = <T extends string>(
  existing: readonly T[],
  incoming: readonly T[]
): readonly T[] => {
  let next: T[] | null = null;
  for (const value of incoming) {
    const target = next ?? existing;
    if (!target.includes(value)) {
      next ??= [...existing];
      next.push(value);
    }
  }
  return next ?? existing;
};

const collectItemMetadata = (items: readonly ComposerMenuItem[]) => {
  const kinds: ComposerMentionKind[] = [];
  const rootLabels: string[] = [];
  let hasPrimaryItem = false;
  for (const item of items) {
    if (item.kind !== undefined && !kinds.includes(item.kind)) {
      kinds.push(item.kind);
    }
    if (item.rootLabel !== undefined && item.rootLabel.length > 0) {
      if (!rootLabels.includes(item.rootLabel)) {
        rootLabels.push(item.rootLabel);
      }
    } else {
      hasPrimaryItem = true;
    }
  }
  return { kinds, rootLabels, hasPrimaryItem };
};

const sortMentionKinds = (
  kinds: readonly ComposerMentionKind[]
): readonly ComposerMentionKind[] =>
  kinds.toSorted((a, b) => KIND_ORDER.indexOf(a) - KIND_ORDER.indexOf(b));

const deriveRoots = ({
  explicitRoots,
  seenRootLabels,
  hasPrimaryItem,
  defaultRootLabel,
}: {
  readonly explicitRoots: readonly ComposerMenuRoot[] | undefined;
  readonly seenRootLabels: readonly string[];
  readonly hasPrimaryItem: boolean;
  readonly defaultRootLabel: string;
}): readonly ComposerMenuRoot[] => {
  if (explicitRoots !== undefined) {
    return explicitRoots;
  }
  if (seenRootLabels.length === 0) {
    return EMPTY_ROOTS;
  }
  const derived: ComposerMenuRoot[] = [];
  if (hasPrimaryItem) {
    derived.push({
      id: PRIMARY_ROOT_ID,
      label: defaultRootLabel,
      primary: true,
    });
  }
  for (const rootLabel of seenRootLabels) {
    derived.push({ id: rootLabel, label: rootLabel });
  }
  return derived.length >= 2 ? derived : EMPTY_ROOTS;
};

const matchesRoot = (
  item: ComposerMenuItem,
  activeRoot: string,
  resolvedRoots: readonly ComposerMenuRoot[]
): boolean => {
  const selected = resolvedRoots.find((root) => root.id === activeRoot);
  const itemRoot = item.rootLabel;
  if (selected?.primary === true) {
    return (
      itemRoot === undefined ||
      itemRoot.length === 0 ||
      itemRoot === selected.id ||
      itemRoot === selected.label
    );
  }
  return (
    itemRoot === activeRoot ||
    (selected !== undefined && itemRoot === selected.label)
  );
};

const filterItemsByScope = ({
  items,
  activeRoot,
  resolvedRoots,
  activeKind,
}: {
  readonly items: readonly ComposerMenuItem[];
  readonly activeRoot: string | null;
  readonly resolvedRoots: readonly ComposerMenuRoot[];
  readonly activeKind: ComposerMentionKind | null;
}): readonly ComposerMenuItem[] => {
  if (activeRoot === null && activeKind === null) {
    return items;
  }
  return items.filter((item) => {
    if (activeKind !== null && item.kind !== activeKind) {
      return false;
    }
    if (activeRoot !== null && !matchesRoot(item, activeRoot, resolvedRoots)) {
      return false;
    }
    return true;
  });
};

const getNextCycleValue = <T extends string>(
  options: readonly T[],
  current: T | null,
  direction: 1 | -1 = 1
): T | null => {
  if (options.length === 0) {
    return null;
  }
  const edge =
    direction === 1 ? (options[0] ?? null) : (options.at(-1) ?? null);
  if (current === null) {
    return edge;
  }
  const index = options.indexOf(current);
  if (index === -1) {
    return edge;
  }
  const nextIndex = index + direction;
  if (nextIndex < 0 || nextIndex >= options.length) {
    return null;
  }
  return options[nextIndex] ?? null;
};

const defaultAddedAnnouncement = (itemLabel: string): string =>
  `${itemLabel} added`;

const defaultSuggestionsAnnouncement = (count: number): string =>
  `${count} ${count === 1 ? "suggestion" : "suggestions"}`;

const isComposingKeyEvent = (
  event: KeyboardEvent | React.KeyboardEvent<HTMLElement>
): boolean =>
  isImeComposing("nativeEvent" in event ? event.nativeEvent : event);

const isSubsequence = (text: string, needle: string): boolean => {
  let cursor = 0;
  for (const char of needle) {
    const found = text.indexOf(char, cursor);
    if (found === -1) {
      return false;
    }
    cursor = found + 1;
  }
  return true;
};

const isWordBoundaryAt = (raw: string, index: number): boolean => {
  if (index === 0) {
    return true;
  }
  const prev = raw[index - 1] ?? "";
  if (BOUNDARY_CHARS.has(prev)) {
    return true;
  }
  const curr = raw[index] ?? "";
  const prevIsLower =
    prev.toLowerCase() === prev && prev.toUpperCase() !== prev;
  const currIsUpper =
    curr.toUpperCase() === curr && curr.toLowerCase() !== curr;
  return prevIsLower && currIsUpper;
};

const matchSubstringKind = (
  raw: string,
  lower: string,
  needle: string
): "boundary" | "inner" | null => {
  let at = lower.indexOf(needle);
  if (at === -1) {
    return null;
  }
  while (at !== -1) {
    if (isWordBoundaryAt(raw, at)) {
      return "boundary";
    }
    at = lower.indexOf(needle, at + 1);
  }
  return "inner";
};

const rankPrimaryField = (
  labelRaw: string,
  valueRaw: string,
  needle: string
): number => {
  const label = labelRaw.toLowerCase();
  const value = valueRaw.toLowerCase();
  if (label === needle || value === needle) {
    return 6;
  }
  if (label.startsWith(needle) || value.startsWith(needle)) {
    return 5;
  }
  const labelSub = matchSubstringKind(labelRaw, label, needle);
  const valueSub = matchSubstringKind(valueRaw, value, needle);
  if (labelSub === "boundary" || valueSub === "boundary") {
    return 4.5;
  }
  if (labelSub === "inner" || valueSub === "inner") {
    return 4;
  }
  return isSubsequence(label, needle) ? 3 : 0;
};

const rankPathField = (item: ComposerMenuItem, needle: string): number => {
  const pathLower = item.path?.toLowerCase() ?? "";
  if (
    pathLower.length > 0 &&
    (pathLower.includes(needle) || isSubsequence(pathLower, needle))
  ) {
    return 2;
  }
  const scopedLower =
    item.rootLabel !== undefined && item.path !== undefined
      ? `${item.rootLabel}/${item.path}`.toLowerCase()
      : (item.rootLabel?.toLowerCase() ?? "");
  if (
    scopedLower.length > 0 &&
    (scopedLower.includes(needle) || isSubsequence(scopedLower, needle))
  ) {
    return 2;
  }
  return 0;
};

const rankMetadataField = (item: ComposerMenuItem, needle: string): number => {
  if (
    item.keywords?.some((word) => word.toLowerCase().includes(needle)) === true
  ) {
    return 1;
  }
  if (item.description?.toLowerCase().includes(needle) === true) {
    return 1;
  }
  if (item.hint?.toLowerCase().includes(needle) === true) {
    return 1;
  }
  return 0;
};

const rank = (item: ComposerMenuItem, needle: string): number => {
  const primary = rankPrimaryField(item.label, item.value, needle);
  if (primary > 0) {
    return primary;
  }
  const pathScore = rankPathField(item, needle);
  if (pathScore > 0) {
    return pathScore;
  }
  return rankMetadataField(item, needle);
};

/**
 * Ranks and filters inline menu items with exact, prefix, word-boundary substring,
 * subsequence fuzzy, scoped path (`rootLabel/path`), and metadata matching.
 */
export const filterItems = (
  items: readonly ComposerMenuItem[],
  query: string,
  limit = 8
): ComposerMenuItem[] => {
  const needle = query.trim().toLowerCase();
  if (needle.length === 0) {
    return items.slice(0, limit);
  }
  return items
    .map((item, index) => ({ item, index, score: rank(item, needle) }))
    .filter((entry) => entry.score > 0)
    .toSorted((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, limit)
    .map((entry) => entry.item);
};

const Highlight = ({
  text,
  query,
}: {
  readonly text: string;
  readonly query: string;
}) => {
  const at =
    query.length > 0 ? text.toLowerCase().indexOf(query.toLowerCase()) : -1;
  if (at < 0) {
    return text;
  }
  return (
    <>
      {text.slice(0, at)}
      <span className="text-foreground font-semibold">
        {text.slice(at, at + query.length)}
      </span>
      {text.slice(at + query.length)}
    </>
  );
};

interface GroupedEntries {
  readonly group: string | null;
  readonly entries: readonly {
    readonly item: ComposerMenuItem;
    readonly index: number;
  }[];
}

const groupMenuResults = (
  results: readonly ComposerMenuItem[]
): readonly GroupedEntries[] => {
  const hasGroups = results.some(
    (item) => item.group !== undefined && item.group.length > 0
  );
  if (!hasGroups) {
    return [
      {
        group: null,
        entries: results.map((item, index) => ({ item, index })),
      },
    ];
  }

  const buckets = new Map<
    string,
    { readonly item: ComposerMenuItem; readonly index: number }[]
  >();
  for (const [index, item] of results.entries()) {
    const key = item.group ?? "";
    const existing = buckets.get(key);
    if (existing === undefined) {
      buckets.set(key, [{ item, index }]);
    } else {
      existing.push({ item, index });
    }
  }
  return [...buckets.entries()].map(([group, entries]) => ({
    group: group.length > 0 ? group : null,
    entries,
  }));
};

const formatCompactPath = (raw: string, maxChars = 28): string => {
  const normalized = raw.trim();
  if (normalized.length <= maxChars) {
    return normalized;
  }
  const separator = normalized.includes("\\") ? "\\" : "/";
  const segments = normalized
    .split(/[/\\]+/u)
    .filter((part) => part.length > 0);
  const keep = Math.max(1, maxChars - 1);
  if (segments.length >= 2) {
    const last = segments.at(-1) ?? "";
    const prev = segments.at(-2) ?? "";
    const tailTwo = `${COMPACT_PATH_ELLIPSIS}${separator}${prev}${separator}${last}`;
    if (tailTwo.length <= maxChars) {
      return tailTwo;
    }
    const tailOne = `${COMPACT_PATH_ELLIPSIS}${separator}${last}`;
    if (tailOne.length <= maxChars) {
      return tailOne;
    }
    return `${COMPACT_PATH_ELLIPSIS}${last.slice(-keep)}`;
  }
  return `${COMPACT_PATH_ELLIPSIS}${normalized.slice(-keep)}`;
};

const formatItemLocation = (
  item: ComposerMenuItem | undefined
): string | null => {
  if (item === undefined) {
    return null;
  }
  const hasRoot = item.rootLabel !== undefined && item.rootLabel.length > 0;
  const hasPath = item.path !== undefined && item.path.length > 0;
  if (hasRoot && hasPath) {
    return `${item.rootLabel} / ${item.path}`;
  }
  if (hasPath) {
    return item.path ?? null;
  }
  if (hasRoot) {
    return item.rootLabel ?? null;
  }
  return null;
};

const buildOptionTooltip = (item: ComposerMenuItem): string | undefined => {
  const parts: string[] = [];
  const location = formatItemLocation(item);
  if (location !== null) {
    parts.push(location);
  }
  if (item.description !== undefined && item.description.length > 0) {
    parts.push(item.description);
  }
  return parts.length > 0 ? parts.join(" — ") : undefined;
};

const renderMenuItemIcon = (item: ComposerMenuItem): ReactNode => {
  if (item.icon !== undefined) {
    return item.icon;
  }
  if (item.kind === "folder") {
    return (
      <FileIcon
        className="size-4 shrink-0"
        isFolder
        path={item.path ?? item.label}
      />
    );
  }
  if (item.path !== undefined || item.kind === "file") {
    return (
      <FileIcon className="size-4 shrink-0" path={item.path ?? item.label} />
    );
  }
  if (item.kind === "symbol") {
    return (
      <HugeiconsIcon
        aria-hidden="true"
        className="text-primary size-4 shrink-0"
        icon={CodeIcon}
        strokeWidth={1.8}
      />
    );
  }
  if (item.kind === "agent") {
    return (
      <HugeiconsIcon
        aria-hidden="true"
        className="text-primary size-4 shrink-0"
        icon={AiSparklesIcon}
        strokeWidth={1.8}
      />
    );
  }
  if (item.kind === "thread") {
    return (
      <HugeiconsIcon
        aria-hidden="true"
        className="text-muted-foreground size-4 shrink-0"
        icon={Message01Icon}
        strokeWidth={1.8}
      />
    );
  }
  return null;
};

const renderMenuItemMeta = (item: ComposerMenuItem): ReactNode => {
  const hasRoot = item.rootLabel !== undefined && item.rootLabel.length > 0;
  const hasHint = item.hint !== undefined && item.hint.length > 0;
  if (!hasRoot && !hasHint) {
    return null;
  }
  const compactHint =
    hasHint && item.hint !== undefined ? formatCompactPath(item.hint) : null;
  return (
    <span className="text-muted-foreground ms-auto flex max-w-[52%] min-w-0 shrink items-center gap-1 ps-2 text-xs">
      {hasRoot ? (
        <span
          className="bg-muted/70 text-muted-foreground max-w-24 shrink-0 truncate rounded px-1 py-px font-mono text-[11px] leading-tight"
          title={item.rootLabel}
        >
          {item.rootLabel}
        </span>
      ) : null}
      {compactHint === null ? null : (
        <span className="min-w-0 truncate" title={item.hint}>
          {compactHint}
        </span>
      )}
    </span>
  );
};

const ComposerMenuFilterPill = ({
  label,
  active,
  onClick,
}: {
  readonly label: string;
  readonly active: boolean;
  readonly onClick: () => void;
}) => (
  <button
    aria-pressed={active}
    className="text-muted-foreground hover:bg-foreground/[0.05] hover:text-foreground data-active:bg-foreground/10 data-active:text-foreground shrink-0 rounded-lg px-2 py-0.5 text-[11px] font-medium transition-colors select-none"
    data-active={active ? "" : undefined}
    onClick={onClick}
    onMouseDown={(event) => {
      // Keep focus and aria-activedescendant ownership inside the Composer editor.
      event.preventDefault();
    }}
    tabIndex={-1}
    type="button"
  >
    {label}
  </button>
);

const ComposerMenuRootSwitch = ({
  resolvedRoots,
  activeRoot,
  onCycleRoot,
}: {
  readonly resolvedRoots: readonly ComposerMenuRoot[];
  readonly activeRoot: string | null;
  readonly onCycleRoot: (direction: 1 | -1) => void;
}) => {
  const selectedRoot =
    activeRoot === null
      ? undefined
      : resolvedRoots.find((root) => root.id === activeRoot);
  const label = selectedRoot?.label ?? "All dirs";
  const isFiltered = activeRoot !== null;
  return (
    <div className="flex shrink-0 items-center" data-slot="composer-menu-roots">
      <button
        aria-label={`Directory scope: ${label}`}
        aria-pressed={isFiltered}
        className="text-muted-foreground hover:bg-foreground/[0.05] hover:text-foreground data-active:bg-foreground/10 data-active:text-foreground flex shrink-0 items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] font-medium transition-colors select-none"
        data-active={isFiltered ? "" : undefined}
        data-slot="composer-menu-root-switch"
        onClick={() => {
          onCycleRoot(1);
        }}
        onMouseDown={(event) => {
          // Keep focus and aria-activedescendant ownership inside the Composer editor.
          event.preventDefault();
        }}
        tabIndex={-1}
        title={`${label} · Alt+←/→ to switch directory`}
        type="button"
      >
        <HugeiconsIcon
          aria-hidden="true"
          className="size-3 shrink-0"
          icon={Folder01Icon}
          strokeWidth={1.8}
        />
        <span className="max-w-28 truncate">{label}</span>
      </button>
    </div>
  );
};

const ComposerMenuFilterBar = ({
  resolvedRoots,
  availableKinds,
  showRootFilter,
  showKindFilter,
  activeRoot,
  activeKind,
  onCycleRoot,
  onSelectKind,
}: {
  readonly resolvedRoots: readonly ComposerMenuRoot[];
  readonly availableKinds: readonly ComposerMentionKind[];
  readonly showRootFilter: boolean;
  readonly showKindFilter: boolean;
  readonly activeRoot: string | null;
  readonly activeKind: ComposerMentionKind | null;
  readonly onCycleRoot: (direction: 1 | -1) => void;
  readonly onSelectKind: (kind: ComposerMentionKind | null) => void;
}) => {
  if (!showRootFilter && !showKindFilter) {
    return null;
  }
  return (
    <div
      className="border-border/60 mb-1 flex items-center gap-1.5 border-b px-1.5 pb-1.5"
      data-slot="composer-menu-filters"
    >
      {showRootFilter ? (
        <ComposerMenuRootSwitch
          activeRoot={activeRoot}
          onCycleRoot={onCycleRoot}
          resolvedRoots={resolvedRoots}
        />
      ) : null}
      {showRootFilter && showKindFilter ? (
        <span aria-hidden="true" className="bg-border h-3.5 w-px shrink-0" />
      ) : null}
      {showKindFilter ? (
        <div
          className="flex min-w-0 flex-1 [scrollbar-width:none] items-center gap-1 overflow-x-auto"
          data-slot="composer-menu-kinds"
        >
          <ComposerMenuFilterPill
            active={activeKind === null}
            label="All"
            onClick={() => {
              onSelectKind(null);
            }}
          />
          {availableKinds.map((kind) => (
            <ComposerMenuFilterPill
              active={activeKind === kind}
              key={kind}
              label={KIND_LABELS[kind]}
              onClick={() => {
                onSelectKind(kind);
              }}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
};

const ComposerMenuOption = ({
  item,
  index,
  active,
  listId,
  mode,
  trigger,
  query,
  lineRange,
  onHover,
  onChoose,
}: {
  readonly item: ComposerMenuItem;
  readonly index: number;
  readonly active: boolean;
  readonly listId: string;
  readonly mode: "mention" | "text";
  readonly trigger: string;
  readonly query: string;
  readonly lineRange: ComposerLineRange | undefined;
  readonly onHover: (index: number) => void;
  readonly onChoose: (item: ComposerMenuItem) => void;
}) => (
  // Rich caret-anchored listbox options stay mouse-clickable without stealing editor focus;
  // keyboard navigation is owned by the editor via aria-activedescendant.
  // oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/interactive-supports-focus
  <div
    aria-selected={active}
    className="group/option data-active:bg-foreground/[0.07] data-active:text-foreground [&_svg:not([data-slot=file-icon])]:text-muted-foreground data-active:[&_svg:not([data-slot=file-icon])]:text-foreground flex h-8 shrink-0 cursor-default items-center gap-2.5 rounded-xl px-2 text-sm select-none pointer-coarse:h-11 [&_svg]:size-4 [&_svg]:shrink-0"
    data-active={active ? "" : undefined}
    id={`${listId}-${index}`}
    onClick={() => {
      onChoose(item);
    }}
    onMouseDown={(event) => {
      event.preventDefault();
    }}
    onMouseMove={() => {
      if (!active) {
        onHover(index);
      }
    }}
    // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- Caret-anchored ARIA option inside custom popover listbox.
    role="option"
    title={buildOptionTooltip(item)}
  >
    {renderMenuItemIcon(item)}
    <span className="min-w-0 shrink truncate">
      <Highlight
        query={query}
        text={mode === "text" ? `${trigger}${item.label}` : item.label}
      />
    </span>
    {mode === "mention" &&
    lineRange !== undefined &&
    isFileMentionItem(item) ? (
      <span
        className="bg-primary/10 text-primary shrink-0 rounded px-1 py-px font-mono text-[11px] leading-tight tabular-nums"
        data-slot="composer-menu-line-range"
      >
        {formatLineRange(lineRange)}
      </span>
    ) : null}
    {item.description === undefined ? null : (
      <span className="text-muted-foreground min-w-0 truncate">
        {item.description}
      </span>
    )}
    {renderMenuItemMeta(item)}
  </div>
);

const ComposerMenuList = ({
  groupedResults,
  current,
  listId,
  mode,
  trigger,
  query,
  lineRange,
  onHover,
  onChoose,
}: {
  readonly groupedResults: readonly GroupedEntries[];
  readonly current: number;
  readonly listId: string;
  readonly mode: "mention" | "text";
  readonly trigger: string;
  readonly query: string;
  readonly lineRange: ComposerLineRange | undefined;
  readonly onHover: (index: number) => void;
  readonly onChoose: (item: ComposerMenuItem) => void;
}) => (
  <>
    {groupedResults.map((bucket, bucketIndex) => {
      if (bucket.group === null) {
        return bucket.entries.map(({ item, index }) => (
          <ComposerMenuOption
            active={index === current}
            index={index}
            item={item}
            key={item.value}
            lineRange={lineRange}
            listId={listId}
            mode={mode}
            onChoose={onChoose}
            onHover={onHover}
            query={query}
            trigger={trigger}
          />
        ));
      }
      const groupLabelId = `${listId}-group-${bucketIndex}`;
      return (
        <div
          aria-labelledby={groupLabelId}
          className="flex flex-col"
          key={bucket.group}
          // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- ARIA 1.2 listbox option grouping.
          role="group"
        >
          <div
            className="text-muted-foreground px-2 pt-1.5 pb-1 text-xs font-medium"
            id={groupLabelId}
            role="presentation"
          >
            {bucket.group}
          </div>
          {bucket.entries.map(({ item, index }) => (
            <ComposerMenuOption
              active={index === current}
              index={index}
              item={item}
              key={item.value}
              lineRange={lineRange}
              listId={listId}
              mode={mode}
              onChoose={onChoose}
              onHover={onHover}
              query={query}
              trigger={trigger}
            />
          ))}
        </div>
      );
    })}
  </>
);

const useMenuPosition = ({
  open,
  matchStart,
  resultsCount,
  snapshot,
  editorElementRef,
  popupRef,
}: {
  readonly open: boolean;
  readonly matchStart: number | null;
  readonly resultsCount: number;
  readonly snapshot: ComposerTriggerSnapshot | null;
  readonly editorElementRef: React.RefObject<HTMLElement | null>;
  readonly popupRef: React.RefObject<HTMLDivElement | null>;
}): void => {
  useLayoutEffect(() => {
    const popup = popupRef.current;
    if (
      !open ||
      popup === null ||
      matchStart === null ||
      snapshot === null ||
      resultsCount === 0
    ) {
      return;
    }
    const caret = snapshot.getRectAtOffset(matchStart);
    if (caret === null) {
      return;
    }
    const width = popup.offsetWidth;
    const left = Math.max(
      8,
      Math.min(caret.left, window.innerWidth - width - 8)
    );
    // Anchor downward menus below the outer composer shell so popups never slice
    // across toolbar buttons or footer selectors.
    const field = editorElementRef.current;
    const composerContainer =
      field?.closest('[data-slot="composer-inset"]') ??
      field?.closest('[data-slot="composer"]') ??
      field;
    const containerBottom =
      composerContainer?.getBoundingClientRect().bottom ??
      caret.top + caret.height;
    const popupHeight = popup.offsetHeight > 0 ? popup.offsetHeight : 280;
    const spaceAbove = caret.top - 12;
    const spaceBelow = window.innerHeight - containerBottom - 12;
    const above = spaceAbove >= popupHeight || spaceAbove >= spaceBelow;
    const downwardTop = Math.max(containerBottom, caret.top + caret.height) + 6;
    popup.dataset.side = above ? "top" : "bottom";
    popup.style.setProperty("--menu-left", `${left}px`);
    popup.style.setProperty(
      "--menu-y",
      above ? `${window.innerHeight - caret.top + 6}px` : `${downwardTop}px`
    );
  }, [open, matchStart, resultsCount, snapshot, editorElementRef, popupRef]);
};

const resolveMenuDefaults = (
  trigger: string,
  mode?: "mention" | "text",
  label?: string
): { readonly mode: "mention" | "text"; readonly label: string } => ({
  mode: mode ?? (trigger === "@" ? "mention" : "text"),
  label: label ?? (trigger === "@" ? "Mentions" : "Commands"),
});

const resolveActiveMatch = (
  focused: boolean,
  snapshot: ComposerTriggerSnapshot | null,
  trigger: string
): Trigger | null => {
  if (!focused || snapshot === null) {
    return null;
  }
  const rawMatch = findTrigger(snapshot.textBeforeCaret, snapshot.caretOffset, [
    trigger,
  ]);
  if (rawMatch !== null && rawMatch.char === "/" && snapshot.blockStart > 1) {
    return null;
  }
  if (
    rawMatch !== null &&
    rawMatch.char === "#" &&
    rawMatch.query.length > 0 &&
    PURE_DIGITS_RE.test(rawMatch.query)
  ) {
    return null;
  }
  return rawMatch;
};

type MenuKeyAction =
  | "next"
  | "prev"
  | "first"
  | "last"
  | "select"
  | "dismiss"
  | "cycleFilter"
  | "nextRoot"
  | "prevRoot"
  | null;

const UNMODIFIED_KEY_ACTIONS: Readonly<Record<string, MenuKeyAction>> = {
  ArrowDown: "next",
  ArrowUp: "prev",
  Home: "first",
  End: "last",
  Enter: "select",
  Tab: "select",
};

const hasAnyModifier = (
  event: KeyboardEvent | React.KeyboardEvent<HTMLElement>
): boolean => event.shiftKey || event.metaKey || event.ctrlKey || event.altKey;

const isShiftTabKey = (
  event: KeyboardEvent | React.KeyboardEvent<HTMLElement>
): boolean =>
  event.key === "Tab" &&
  event.shiftKey &&
  !event.metaKey &&
  !event.ctrlKey &&
  !event.altKey;

const isAltOnlyArrowKey = (
  event: KeyboardEvent | React.KeyboardEvent<HTMLElement>,
  key: "ArrowLeft" | "ArrowRight"
): boolean =>
  event.altKey &&
  !event.metaKey &&
  !event.ctrlKey &&
  !event.shiftKey &&
  event.key === key;

const isCtrlOnlyKey = (
  event: KeyboardEvent | React.KeyboardEvent<HTMLElement>,
  target: string
): boolean =>
  event.ctrlKey &&
  !event.metaKey &&
  !event.altKey &&
  !event.shiftKey &&
  event.key.toLowerCase() === target;

const classifyMenuKey = (
  event: KeyboardEvent | React.KeyboardEvent<HTMLElement>
): MenuKeyAction => {
  if (event.key === "Escape") {
    return "dismiss";
  }
  if (isShiftTabKey(event)) {
    return "cycleFilter";
  }
  if (isAltOnlyArrowKey(event, "ArrowRight")) {
    return "nextRoot";
  }
  if (isAltOnlyArrowKey(event, "ArrowLeft")) {
    return "prevRoot";
  }
  if (isCtrlOnlyKey(event, "n")) {
    return "next";
  }
  if (isCtrlOnlyKey(event, "p")) {
    return "prev";
  }
  if (hasAnyModifier(event)) {
    return null;
  }
  return UNMODIFIED_KEY_ACTIONS[event.key] ?? null;
};

const resolveNextActiveIndex = (
  action: "next" | "prev" | "first" | "last",
  current: number,
  count: number
): number => {
  if (action === "next") {
    return (current + 1) % count;
  }
  if (action === "prev") {
    return (current + count - 1) % count;
  }
  return action === "first" ? 0 : count - 1;
};

const createMenuKeyHandler =
  ({
    open,
    results,
    current,
    matchAnchor,
    setActive,
    choose,
    setDismissed,
    onCycleFilter,
    onCycleRoot,
  }: {
    readonly open: boolean;
    readonly results: readonly ComposerMenuItem[];
    readonly current: number;
    readonly matchAnchor: number | null;
    readonly setActive: (next: number) => void;
    readonly choose: (item: ComposerMenuItem) => void;
    readonly setDismissed: (anchor: number | null) => void;
    readonly onCycleFilter: (() => void) | undefined;
    readonly onCycleRoot: ((direction: 1 | -1) => void) | undefined;
  }) =>
  (event: KeyboardEvent | React.KeyboardEvent<HTMLElement>): boolean => {
    if (!open || isComposingKeyEvent(event)) {
      return false;
    }
    const action = classifyMenuKey(event);
    if (action === null) {
      return false;
    }
    if (action === "cycleFilter") {
      if (onCycleFilter === undefined) {
        return false;
      }
      event.preventDefault();
      onCycleFilter();
      return true;
    }
    if (action === "nextRoot" || action === "prevRoot") {
      if (onCycleRoot === undefined) {
        return false;
      }
      event.preventDefault();
      onCycleRoot(action === "nextRoot" ? 1 : -1);
      return true;
    }
    if (action === "dismiss") {
      event.preventDefault();
      setDismissed(matchAnchor);
      return true;
    }
    const count = results.length;
    if (count === 0) {
      return false;
    }
    event.preventDefault();
    if (action === "select") {
      const chosen = results[current];
      if (chosen !== undefined) {
        choose(chosen);
      }
      return true;
    }
    setActive(resolveNextActiveIndex(action, current, count));
    return true;
  };

const resolveMenuOpenState = ({
  match,
  searchQuery,
  snapshot,
  resultsCount,
  hasActiveFilter,
  dismissed,
  disabled,
  selection,
}: {
  readonly match: Trigger | null;
  readonly searchQuery: string | null;
  readonly snapshot: ComposerTriggerSnapshot | null;
  readonly resultsCount: number;
  readonly hasActiveFilter: boolean;
  readonly dismissed: number | null;
  readonly disabled: boolean;
  readonly selection: { readonly key: string; readonly active: number };
}) => {
  const matchAnchor =
    match === null || snapshot === null
      ? null
      : snapshot.blockStart + match.start;
  const open =
    match !== null &&
    matchAnchor !== null &&
    (resultsCount > 0 || hasActiveFilter) &&
    dismissed !== matchAnchor &&
    !disabled;
  const matchKey =
    match === null || matchAnchor === null
      ? ""
      : `${matchAnchor}:${searchQuery ?? match.query}`;
  const rawActive = selection.key === matchKey ? selection.active : 0;
  const current = Math.min(rawActive, Math.max(0, resultsCount - 1));
  return { matchAnchor, open, matchKey, current };
};

interface AsyncMenuState {
  readonly anchor: number | null;
  readonly items: readonly ComposerMenuItem[];
  readonly seenKinds: readonly ComposerMentionKind[];
  readonly seenRootLabels: readonly string[];
  readonly hasPrimaryItem: boolean;
}

const EMPTY_ASYNC_STATE: AsyncMenuState = {
  anchor: null,
  items: EMPTY_ITEMS,
  seenKinds: EMPTY_KINDS,
  seenRootLabels: EMPTY_STRINGS,
  hasPrimaryItem: false,
};

const useAsyncMenuSearch = ({
  onSearch,
  query,
  matchAnchor,
  active,
  limit,
  activeRoot,
  activeKind,
}: {
  readonly onSearch: ComposerMenuProps["onSearch"];
  readonly query: string | null;
  readonly matchAnchor: number | null;
  readonly active: boolean;
  readonly limit: number;
  readonly activeRoot: string | null;
  readonly activeKind: ComposerMentionKind | null;
}): AsyncMenuState => {
  const hasOnSearch = onSearch !== undefined;
  const onSearchRef = useRef(onSearch);
  useLayoutEffect(() => {
    onSearchRef.current = onSearch;
  });

  // Stale-while-revalidate scoped to the active mention anchor so refining a query
  // never flickers, while a new mention at a different anchor starts clean.
  const [asyncState, setAsyncState] =
    useState<AsyncMenuState>(EMPTY_ASYNC_STATE);

  useEffect(() => {
    if (!hasOnSearch || !active || query === null || matchAnchor === null) {
      return noop;
    }
    const search = onSearchRef.current;
    if (search === undefined) {
      return noop;
    }
    const controller = new AbortController();
    const filters: ComposerMenuSearchFilters = {
      root: activeRoot,
      kind: activeKind,
    };
    let outcome:
      | Promise<readonly ComposerMenuItem[]>
      | readonly ComposerMenuItem[];
    try {
      outcome = search(query, controller.signal, filters);
    } catch {
      // Ignore synchronous search failures so previous results remain visible.
      return () => {
        controller.abort();
      };
    }
    Promise.resolve(outcome)
      .then((nextItems) => {
        if (!controller.signal.aborted) {
          const meta = collectItemMetadata(nextItems);
          setAsyncState((prev) => {
            const sameAnchor = prev.anchor === matchAnchor;
            return {
              anchor: matchAnchor,
              items: nextItems.slice(0, limit),
              // Accumulate discovered kinds/roots across filtered searches on the same anchor
              // so selecting one tab never hides the other tabs.
              seenKinds: sameAnchor
                ? mergeUnique(prev.seenKinds, meta.kinds)
                : meta.kinds,
              seenRootLabels: sameAnchor
                ? mergeUnique(prev.seenRootLabels, meta.rootLabels)
                : meta.rootLabels,
              hasPrimaryItem: sameAnchor
                ? prev.hasPrimaryItem || meta.hasPrimaryItem
                : meta.hasPrimaryItem,
            };
          });
        }
        return null;
      })
      .catch(() => {
        // Ignore aborted or failed searches so previous results remain visible.
      });
    return () => {
      controller.abort();
    };
  }, [hasOnSearch, active, query, matchAnchor, limit, activeRoot, activeKind]);

  if (!hasOnSearch || asyncState.anchor !== matchAnchor) {
    return EMPTY_ASYNC_STATE;
  }
  return asyncState;
};

const resolveMenuAnchor = (
  match: Trigger | null,
  snapshot: ComposerTriggerSnapshot | null
): number | null =>
  match === null || snapshot === null
    ? null
    : snapshot.blockStart + match.start;

const resolveMenuFilters = ({
  resolvedMode,
  roots,
  defaultRootLabel,
  hasOnSearch,
  items,
  asyncState,
  activeRoot,
  activeKind,
}: {
  readonly resolvedMode: "mention" | "text";
  readonly roots: readonly ComposerMenuRoot[] | undefined;
  readonly defaultRootLabel: string;
  readonly hasOnSearch: boolean;
  readonly items: readonly ComposerMenuItem[];
  readonly asyncState: AsyncMenuState;
  readonly activeRoot: string | null;
  readonly activeKind: ComposerMentionKind | null;
}) => {
  const staticMeta = hasOnSearch ? null : collectItemMetadata(items);
  const seenKinds =
    staticMeta === null ? asyncState.seenKinds : staticMeta.kinds;
  const seenRootLabels =
    staticMeta === null ? asyncState.seenRootLabels : staticMeta.rootLabels;
  const hasPrimaryItem =
    staticMeta === null ? asyncState.hasPrimaryItem : staticMeta.hasPrimaryItem;

  const resolvedRoots = deriveRoots({
    explicitRoots: roots,
    seenRootLabels,
    hasPrimaryItem,
    defaultRootLabel,
  });
  const availableKinds =
    resolvedMode === "mention" ? sortMentionKinds(seenKinds) : EMPTY_KINDS;
  const showRootFilter = resolvedRoots.length >= 2;
  const showKindFilter =
    resolvedMode === "mention" && availableKinds.length >= 2;

  const effectiveActiveRoot =
    showRootFilter &&
    activeRoot !== null &&
    resolvedRoots.some((root) => root.id === activeRoot)
      ? activeRoot
      : null;
  const effectiveActiveKind =
    showKindFilter && activeKind !== null && availableKinds.includes(activeKind)
      ? activeKind
      : null;

  return {
    resolvedRoots,
    availableKinds,
    showRootFilter,
    showKindFilter,
    effectiveActiveRoot,
    effectiveActiveKind,
    hasActiveFilter:
      effectiveActiveRoot !== null || effectiveActiveKind !== null,
  };
};

const resolveMenuResults = ({
  searchQuery,
  hasOnSearch,
  asyncResults,
  items,
  resolvedRoots,
  activeRoot,
  activeKind,
  limit,
}: {
  readonly searchQuery: string | null;
  readonly hasOnSearch: boolean;
  readonly asyncResults: readonly ComposerMenuItem[];
  readonly items: readonly ComposerMenuItem[];
  readonly resolvedRoots: readonly ComposerMenuRoot[];
  readonly activeRoot: string | null;
  readonly activeKind: ComposerMentionKind | null;
  readonly limit: number;
}): readonly ComposerMenuItem[] => {
  if (searchQuery === null) {
    return EMPTY_ITEMS;
  }
  if (hasOnSearch) {
    return asyncResults;
  }
  const scopedItems = filterItemsByScope({
    items,
    activeRoot,
    resolvedRoots,
    activeKind,
  });
  return filterItems(scopedItems, searchQuery, limit);
};

const useMenuSelectionHandlers = ({
  matchKey,
  showKindFilter,
  showRootFilter,
  availableKinds,
  resolvedRoots,
  effectiveActiveKind,
  effectiveActiveRoot,
  setSelection,
  setActiveRoot,
  setActiveKind,
}: {
  readonly matchKey: string;
  readonly showKindFilter: boolean;
  readonly showRootFilter: boolean;
  readonly availableKinds: readonly ComposerMentionKind[];
  readonly resolvedRoots: readonly ComposerMenuRoot[];
  readonly effectiveActiveKind: ComposerMentionKind | null;
  readonly effectiveActiveRoot: string | null;
  readonly setSelection: React.Dispatch<
    React.SetStateAction<{ key: string; active: number }>
  >;
  readonly setActiveRoot: React.Dispatch<React.SetStateAction<string | null>>;
  readonly setActiveKind: React.Dispatch<
    React.SetStateAction<ComposerMentionKind | null>
  >;
}) => {
  const setActive = useCallback(
    (next: number) => {
      setSelection({ key: matchKey, active: next });
    },
    [matchKey, setSelection]
  );

  const cycleRoot = useCallback(
    (direction: 1 | -1) => {
      if (!showRootFilter) {
        return;
      }
      setActiveRoot(
        getNextCycleValue(
          resolvedRoots.map((root) => root.id),
          effectiveActiveRoot,
          direction
        )
      );
      setSelection({ key: matchKey, active: 0 });
    },
    [
      effectiveActiveRoot,
      matchKey,
      resolvedRoots,
      setActiveRoot,
      setSelection,
      showRootFilter,
    ]
  );

  const selectKind = useCallback(
    (nextKind: ComposerMentionKind | null) => {
      setActiveKind(nextKind);
      setSelection({ key: matchKey, active: 0 });
    },
    [matchKey, setActiveKind, setSelection]
  );

  const cycleFilter = useCallback(() => {
    if (showKindFilter) {
      setActiveKind(getNextCycleValue(availableKinds, effectiveActiveKind));
      setSelection({ key: matchKey, active: 0 });
      return;
    }
    cycleRoot(1);
  }, [
    availableKinds,
    cycleRoot,
    effectiveActiveKind,
    matchKey,
    setActiveKind,
    setSelection,
    showKindFilter,
  ]);

  return { setActive, cycleRoot, selectKind, cycleFilter };
};

const parseActiveQuery = (
  resolvedMode: "mention" | "text",
  matchQuery: string | null
): {
  readonly searchQuery: string | null;
  readonly lineRange: ComposerLineRange | undefined;
} => {
  if (resolvedMode !== "mention" || matchQuery === null) {
    return { searchQuery: matchQuery, lineRange: undefined };
  }
  const parsed = parseMentionQuery(matchQuery);
  return { searchQuery: parsed.searchQuery, lineRange: parsed.lineRange };
};

const ComposerMenuBody = ({
  resultsCount,
  current,
  groupedResults,
  lineRange,
  listId,
  mode,
  onChoose,
  onHover,
  query,
  trigger,
}: {
  readonly resultsCount: number;
  readonly current: number;
  readonly groupedResults: readonly GroupedEntries[];
  readonly lineRange: ComposerLineRange | undefined;
  readonly listId: string;
  readonly mode: "mention" | "text";
  readonly onChoose: (item: ComposerMenuItem) => void;
  readonly onHover: (index: number) => void;
  readonly query: string;
  readonly trigger: string;
}) => {
  if (resultsCount === 0) {
    return (
      <div
        className="text-muted-foreground px-2 py-4 text-center text-xs"
        data-slot="composer-menu-empty"
        role="presentation"
      >
        No matching items
      </div>
    );
  }
  return (
    <ComposerMenuList
      current={current}
      groupedResults={groupedResults}
      lineRange={lineRange}
      listId={listId}
      mode={mode}
      onChoose={onChoose}
      onHover={onHover}
      query={query}
      trigger={trigger}
    />
  );
};

const useMenuLifecycleEffects = ({
  open,
  listId,
  current,
  resultsCount,
  popupRef,
  handleRef,
  setMenu,
  announce,
  suggestionsAnnouncement,
}: {
  readonly open: boolean;
  readonly listId: string;
  readonly current: number;
  readonly resultsCount: number;
  readonly popupRef: React.RefObject<HTMLDivElement | null>;
  readonly handleRef: React.RefObject<
    (event: KeyboardEvent | React.KeyboardEvent<HTMLElement>) => boolean
  >;
  readonly setMenu: ReturnType<typeof useComposer>["setMenu"];
  readonly announce: ReturnType<typeof useComposer>["announce"];
  readonly suggestionsAnnouncement: (count: number) => string;
}): void => {
  useEffect(() => {
    if (!open) {
      return;
    }
    setMenu({
      listId,
      activeId: resultsCount > 0 ? `${listId}-${current}` : undefined,
      handleKey: (event) => handleRef.current(event),
    });
  }, [open, current, listId, resultsCount, setMenu, handleRef]);

  useEffect(() => {
    if (!open) {
      return noop;
    }
    return () => {
      setMenu(null);
    };
  }, [open, setMenu]);

  useEffect(() => {
    if (open) {
      announce(suggestionsAnnouncement(resultsCount));
    }
  }, [announce, open, resultsCount, suggestionsAnnouncement]);

  useEffect(() => {
    if (!open || resultsCount === 0) {
      return;
    }
    popupRef.current
      ?.querySelector(`[id="${listId}-${current}"]`)
      ?.scrollIntoView?.({ block: "nearest" });
  }, [open, current, listId, resultsCount, popupRef]);
};

const renderComposerMenuHeader = ({
  headingId,
  label,
  showKindShortcut,
  isMac,
}: {
  readonly headingId: string;
  readonly label: string;
  readonly showKindShortcut: boolean;
  readonly isMac: boolean;
}) => (
  <div className="flex items-center justify-between gap-2 px-2 pt-1 pb-1">
    <span className="text-muted-foreground text-xs font-medium" id={headingId}>
      {label}
    </span>
    {showKindShortcut ? (
      <KbdGroup aria-hidden="true" className="gap-0.5">
        <Kbd className="h-4 min-w-4 px-1 text-[10px]">
          {isMac ? "⇧" : "Shift"}
        </Kbd>
        <Kbd className="h-4 min-w-4 px-1 text-[10px]">Tab</Kbd>
      </KbdGroup>
    ) : null}
  </div>
);

const ComposerMenuFooter = ({
  activeItem,
  showRootFilter,
  isMac,
}: {
  readonly activeItem: ComposerMenuItem | undefined;
  readonly showRootFilter: boolean;
  readonly isMac: boolean;
}) => {
  const location = formatItemLocation(activeItem);
  if (location === null && !showRootFilter) {
    return null;
  }
  return (
    <div
      className="border-border/60 text-muted-foreground mt-1 flex items-center justify-between gap-2 border-t px-2 pt-1.5 pb-0.5 text-[11px]"
      data-slot="composer-menu-footer"
    >
      <span
        className="min-w-0 truncate font-mono"
        title={location ?? undefined}
      >
        {location ?? ""}
      </span>
      {showRootFilter ? (
        <KbdGroup aria-hidden="true" className="shrink-0 gap-0.5">
          <Kbd className="h-4 min-w-4 px-1 text-[10px]">
            {isMac ? "⌥" : "Alt"}
          </Kbd>
          <Kbd className="h-4 min-w-4 px-1 text-[10px]">←</Kbd>
          <Kbd className="h-4 min-w-4 px-1 text-[10px]">→</Kbd>
        </KbdGroup>
      ) : null}
    </div>
  );
};

const createMenuChooseHandler =
  ({
    context,
    match,
    snapshot,
    resolvedMode,
    lineRange,
    trigger,
    addedAnnouncement,
    onSelect,
  }: {
    readonly context: ReturnType<typeof useComposer>;
    readonly match: Trigger | null;
    readonly snapshot: ComposerTriggerSnapshot | null;
    readonly resolvedMode: "mention" | "text";
    readonly lineRange: ComposerLineRange | undefined;
    readonly trigger: string;
    readonly addedAnnouncement: (label: string) => string;
    readonly onSelect: ((item: ComposerMenuItem) => void) | undefined;
  }) =>
  (item: ComposerMenuItem): void => {
    const editor = context.editorRef.current;
    if (editor === null || match === null || snapshot === null) {
      return;
    }
    const range = {
      from: snapshot.blockStart + match.start,
      to: snapshot.blockStart + match.end,
    };
    haptic("tick");
    if (resolvedMode === "mention") {
      const mentionLineRange = isFileMentionItem(item) ? lineRange : undefined;
      editor.insertMention(
        {
          id: item.value,
          label: item.label,
          path: item.path,
          kind: item.kind,
          lineRange: mentionLineRange,
          icon: item.icon,
        },
        range
      );
      context.announce(addedAnnouncement(item.label));
    } else {
      editor.insertText(item.insert ?? `${trigger}${item.value} `, range);
    }
    onSelect?.(item);
  };

const useComposerMenuQueryData = ({
  focused,
  hintId,
  disabled,
  trigger,
  resolvedMode,
  roots,
  defaultRootLabel,
  onSearch,
  items,
  limit,
  lastMatchAnchor,
  dismissed,
  activeRoot,
  activeKind,
}: {
  readonly focused: boolean;
  readonly hintId: string;
  readonly disabled: boolean;
  readonly trigger: string;
  readonly resolvedMode: "mention" | "text";
  readonly roots: readonly ComposerMenuRoot[] | undefined;
  readonly defaultRootLabel: string;
  readonly onSearch: ComposerMenuProps["onSearch"];
  readonly items: readonly ComposerMenuItem[];
  readonly limit: number;
  readonly lastMatchAnchor: number | null;
  readonly dismissed: number | null;
  readonly activeRoot: string | null;
  readonly activeKind: ComposerMentionKind | null;
}) => {
  const snapshot = focused ? getComposerTriggerSnapshot(hintId) : null;
  const match = resolveActiveMatch(focused, snapshot, trigger);
  const { searchQuery, lineRange } = parseActiveQuery(
    resolvedMode,
    match?.query ?? null
  );
  const rawMatchAnchor = resolveMenuAnchor(match, snapshot);
  const anchorChanged = rawMatchAnchor !== lastMatchAnchor;
  const searchActive =
    rawMatchAnchor !== null && !disabled && dismissed !== rawMatchAnchor;
  const hasOnSearch = onSearch !== undefined;
  const filterRootForQuery = anchorChanged ? null : activeRoot;
  const filterKindForQuery = anchorChanged ? null : activeKind;
  const asyncState = useAsyncMenuSearch({
    onSearch,
    query: searchQuery,
    matchAnchor: rawMatchAnchor,
    active: searchActive,
    limit,
    activeRoot: filterRootForQuery,
    activeKind: filterKindForQuery,
  });
  const filterState = resolveMenuFilters({
    resolvedMode,
    roots,
    defaultRootLabel,
    hasOnSearch,
    items,
    asyncState,
    activeRoot: filterRootForQuery,
    activeKind: filterKindForQuery,
  });
  const results = resolveMenuResults({
    searchQuery,
    hasOnSearch,
    asyncResults: asyncState.items,
    items,
    resolvedRoots: filterState.resolvedRoots,
    activeRoot: filterState.effectiveActiveRoot,
    activeKind: filterState.effectiveActiveKind,
    limit,
  });
  return {
    snapshot,
    match,
    searchQuery,
    lineRange,
    rawMatchAnchor,
    anchorChanged,
    filterState,
    results,
    groupedResults: groupMenuResults(results),
  };
};

/**
 * Caret-anchored inline trigger menu (for example `@` file/symbol mentions and
 * `/` slash commands) backed by ProseMirror trigger snapshots with shared `<FileIcon>` rendering.
 */
export const ComposerMenu = ({
  trigger,
  items = EMPTY_ITEMS,
  roots,
  defaultRootLabel = DEFAULT_ROOT_LABEL,
  onSearch,
  mode,
  label,
  limit = 8,
  onSelect,
  addedAnnouncement = defaultAddedAnnouncement,
  suggestionsAnnouncement = defaultSuggestionsAnnouncement,
}: ComposerMenuProps) => {
  const { mode: resolvedMode, label: resolvedLabel } = resolveMenuDefaults(
    trigger,
    mode,
    label
  );
  const context = useComposer("ComposerMenu");
  const isMac = useIsMacPlatform();
  const listId = useId();
  const headingId = useId();
  const popupRef = useRef<HTMLDivElement>(null);
  const [selection, setSelection] = useState({ key: "", active: 0 });
  const [dismissed, setDismissed] = useState<number | null>(null);
  const [lastMatchAnchor, setLastMatchAnchor] = useState<number | null>(null);
  const [activeRoot, setActiveRoot] = useState<string | null>(null);
  const [activeKind, setActiveKind] = useState<ComposerMentionKind | null>(
    null
  );

  // Trigger snapshot is updated synchronously by ComposerEditor before incrementing triggerVersion.
  const {
    snapshot,
    match,
    searchQuery,
    lineRange,
    rawMatchAnchor,
    anchorChanged,
    filterState,
    results,
    groupedResults,
  } = useComposerMenuQueryData({
    focused: context.focused,
    hintId: context.hintId,
    disabled: context.disabled,
    trigger,
    resolvedMode,
    roots,
    defaultRootLabel,
    onSearch,
    items,
    limit,
    lastMatchAnchor,
    dismissed,
    activeRoot,
    activeKind,
  });

  const { matchAnchor, open, matchKey, current } = resolveMenuOpenState({
    match,
    searchQuery,
    snapshot,
    resultsCount: results.length,
    hasActiveFilter: filterState.hasActiveFilter,
    dismissed,
    disabled: context.disabled,
    selection,
  });
  if (anchorChanged) {
    setLastMatchAnchor(rawMatchAnchor);
    if (rawMatchAnchor === null || rawMatchAnchor !== dismissed) {
      setDismissed(null);
    }
    setActiveRoot(null);
    setActiveKind(null);
  }

  const canCycleFilter =
    filterState.showKindFilter || filterState.showRootFilter;
  const { setActive, cycleRoot, selectKind, cycleFilter } =
    useMenuSelectionHandlers({
      matchKey,
      showKindFilter: filterState.showKindFilter,
      showRootFilter: filterState.showRootFilter,
      availableKinds: filterState.availableKinds,
      resolvedRoots: filterState.resolvedRoots,
      effectiveActiveKind: filterState.effectiveActiveKind,
      effectiveActiveRoot: filterState.effectiveActiveRoot,
      setSelection,
      setActiveRoot,
      setActiveKind,
    });

  const choose = createMenuChooseHandler({
    context,
    match,
    snapshot,
    resolvedMode,
    lineRange,
    trigger,
    addedAnnouncement,
    onSelect,
  });

  const handleRef = useRef<
    (event: KeyboardEvent | React.KeyboardEvent<HTMLElement>) => boolean
  >(() => false);

  useLayoutEffect(() => {
    handleRef.current = createMenuKeyHandler({
      open,
      results,
      current,
      matchAnchor,
      setActive,
      choose,
      setDismissed,
      onCycleFilter: canCycleFilter ? cycleFilter : undefined,
      onCycleRoot: filterState.showRootFilter ? cycleRoot : undefined,
    });
  }, [
    canCycleFilter,
    choose,
    current,
    cycleFilter,
    cycleRoot,
    filterState.showRootFilter,
    handleRef,
    matchAnchor,
    open,
    results,
    setActive,
  ]);

  const resultsCount = results.length;
  useMenuLifecycleEffects({
    open,
    listId,
    current,
    resultsCount,
    popupRef,
    handleRef,
    setMenu: context.setMenu,
    announce: context.announce,
    suggestionsAnnouncement,
  });

  useMenuPosition({
    open,
    matchStart: match?.start ?? null,
    resultsCount,
    snapshot,
    editorElementRef: context.textareaRef,
    popupRef,
  });

  if (!open || match === null || typeof document === "undefined") {
    return null;
  }

  return createPortal(
    <div
      className="fixed left-(--menu-left) z-50 w-96 max-w-[min(26rem,calc(100vw-1rem))] data-[side=bottom]:top-(--menu-y) data-[side=top]:bottom-(--menu-y)"
      data-slot="composer-menu"
      ref={popupRef}
    >
      <div className="bg-popover text-popover-foreground ring-foreground/10 motion-safe:animate-in motion-safe:fade-in-0 flex flex-col overflow-hidden rounded-2xl p-1.5 shadow-lg ring-1 duration-100">
        {renderComposerMenuHeader({
          headingId,
          label: resolvedLabel,
          showKindShortcut: filterState.showKindFilter,
          isMac,
        })}
        <ComposerMenuFilterBar
          activeKind={filterState.effectiveActiveKind}
          activeRoot={filterState.effectiveActiveRoot}
          availableKinds={filterState.availableKinds}
          onCycleRoot={cycleRoot}
          onSelectKind={selectKind}
          resolvedRoots={filterState.resolvedRoots}
          showKindFilter={filterState.showKindFilter}
          showRootFilter={filterState.showRootFilter}
        />
        <div
          aria-labelledby={headingId}
          className="flex max-h-72 flex-col overflow-y-auto overscroll-contain"
          id={listId}
          // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- Caret-anchored ARIA listbox paired with editor aria-controls.
          role="listbox"
        >
          <ComposerMenuBody
            current={current}
            groupedResults={groupedResults}
            lineRange={lineRange}
            listId={listId}
            mode={resolvedMode}
            onChoose={choose}
            onHover={setActive}
            query={searchQuery ?? match.query}
            resultsCount={resultsCount}
            trigger={trigger}
          />
        </div>
        <ComposerMenuFooter
          activeItem={results[current]}
          isMac={isMac}
          showRootFilter={filterState.showRootFilter}
        />
      </div>
    </div>,
    document.body
  );
};
