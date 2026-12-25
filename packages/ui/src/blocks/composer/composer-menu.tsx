"use client";

import type { ReactNode } from "react";
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";

import { haptic } from "./haptics";
import { findTrigger, getCaretRect, insertText, isImeComposing } from "./text";
import { useComposer } from "./use-composer-files";

export interface ComposerMenuItem {
  readonly value: string;
  readonly label: string;
  readonly description?: string;
  readonly icon?: ReactNode;
  readonly hint?: string;
  readonly group?: string;
  readonly keywords?: readonly string[];
  readonly insert?: string;
}

export interface ComposerMenuProps {
  readonly trigger: string;
  readonly items: readonly ComposerMenuItem[];
  readonly mode?: "mention" | "text";
  readonly label?: string;
  readonly limit?: number;
  readonly onSelect?: (item: ComposerMenuItem) => void;
  readonly addedAnnouncement?: (label: string) => string;
  readonly suggestionsAnnouncement?: (count: number) => string;
}

const noop = (): void => {
  // No cleanup needed when menu is closed.
};

const defaultAddedAnnouncement = (itemLabel: string): string =>
  `${itemLabel} added`;

const defaultSuggestionsAnnouncement = (count: number): string =>
  `${count} ${count === 1 ? "suggestion" : "suggestions"}`;

const rank = (item: ComposerMenuItem, query: string): number => {
  if (query.length === 0) {
    return 1;
  }
  const needle = query.toLowerCase();
  const label = item.label.toLowerCase();
  const value = item.value.toLowerCase();
  if (label.startsWith(needle) || value.startsWith(needle)) {
    return 3;
  }
  if (label.includes(needle) || value.includes(needle)) {
    return 2;
  }
  if (
    item.keywords?.some((word) => word.toLowerCase().includes(needle)) === true
  ) {
    return 1;
  }
  return 0;
};

/** Ranks and filters inline menu items by prefix, substring, and keyword matches. */
export const filterItems = (
  items: readonly ComposerMenuItem[],
  query: string,
  limit: number
): ComposerMenuItem[] =>
  items
    .map((item, index) => ({ item, index, score: rank(item, query) }))
    .filter((entry) => entry.score > 0)
    .toSorted((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, limit)
    .map((entry) => entry.item);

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

const ComposerMenuOption = ({
  item,
  index,
  active,
  listId,
  mode,
  trigger,
  query,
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
  readonly onHover: (index: number) => void;
  readonly onChoose: (item: ComposerMenuItem) => void;
}) => (
  // Rich caret-anchored listbox options stay mouse-clickable without stealing textarea focus;
  // keyboard navigation is owned by the textarea via aria-activedescendant.
  // oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/interactive-supports-focus
  <div
    aria-selected={active}
    className="group/option data-active:bg-foreground/[0.07] data-active:text-foreground [&_svg]:text-muted-foreground data-active:[&_svg]:text-foreground flex h-8 shrink-0 cursor-default items-center gap-2.5 rounded-xl px-2 text-sm select-none pointer-coarse:h-11 [&_svg]:size-4 [&_svg]:shrink-0"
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
  >
    {item.icon}
    <span className="shrink-0">
      <Highlight
        query={query}
        text={mode === "text" ? `${trigger}${item.label}` : item.label}
      />
    </span>
    {item.description === undefined ? null : (
      <span className="text-muted-foreground min-w-0 truncate">
        {item.description}
      </span>
    )}
    {item.hint === undefined ? null : (
      <span className="text-muted-foreground ms-auto min-w-0 shrink truncate ps-2 text-xs">
        {item.hint}
      </span>
    )}
  </div>
);

const ComposerMenuList = ({
  groupedResults,
  current,
  listId,
  mode,
  trigger,
  query,
  onHover,
  onChoose,
}: {
  readonly groupedResults: readonly GroupedEntries[];
  readonly current: number;
  readonly listId: string;
  readonly mode: "mention" | "text";
  readonly trigger: string;
  readonly query: string;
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
  popupRef,
  textareaRef,
}: {
  readonly open: boolean;
  readonly matchStart: number | null;
  readonly resultsCount: number;
  readonly popupRef: React.RefObject<HTMLDivElement | null>;
  readonly textareaRef: React.RefObject<HTMLTextAreaElement | null>;
}): void => {
  useLayoutEffect(() => {
    const field = textareaRef.current;
    const popup = popupRef.current;
    if (
      !open ||
      field === null ||
      popup === null ||
      matchStart === null ||
      resultsCount === 0
    ) {
      return;
    }
    const caret = getCaretRect(field, matchStart);
    const width = popup.offsetWidth;
    const left = Math.max(
      8,
      Math.min(caret.left, window.innerWidth - width - 8)
    );
    // Anchor downward menus below the outer composer shell so popups never slice
    // across toolbar buttons or footer selectors.
    const composerContainer =
      field.closest('[data-slot="composer-inset"]') ??
      field.closest('[data-slot="composer"]') ??
      field;
    const containerRect = composerContainer.getBoundingClientRect();
    const popupHeight = popup.offsetHeight > 0 ? popup.offsetHeight : 280;
    const spaceAbove = caret.top - 12;
    const spaceBelow = window.innerHeight - containerRect.bottom - 12;
    const above = spaceAbove >= popupHeight || spaceAbove >= spaceBelow;
    const downwardTop =
      Math.max(containerRect.bottom, caret.top + caret.height) + 6;
    popup.dataset.side = above ? "top" : "bottom";
    popup.style.setProperty("--menu-left", `${left}px`);
    popup.style.setProperty(
      "--menu-y",
      above ? `${window.innerHeight - caret.top + 6}px` : `${downwardTop}px`
    );
  }, [open, matchStart, resultsCount, popupRef, textareaRef]);
};

const resolveMenuDefaults = (
  trigger: string,
  mode?: "mention" | "text",
  label?: string
): { readonly mode: "mention" | "text"; readonly label: string } => ({
  mode: mode ?? (trigger === "@" ? "mention" : "text"),
  label: label ?? (trigger === "@" ? "Mentions" : "Commands"),
});

/**
 * Caret-anchored inline trigger menu (for example `@` file/symbol mentions and
 * `/` slash commands) with filtering, optional grouping, and full keyboard control.
 */
export const ComposerMenu = ({
  trigger,
  items,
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
  const listId = useId();
  const headingId = useId();
  const popupRef = useRef<HTMLDivElement>(null);
  const [selection, setSelection] = useState({ key: "", active: 0 });
  const [dismissed, setDismissed] = useState<number | null>(null);
  const [lastMatchStart, setLastMatchStart] = useState<number | null>(null);

  const match = context.focused
    ? findTrigger(context.text, context.caret, [trigger])
    : null;
  const results = useMemo(
    () => (match === null ? [] : filterItems(items, match.query, limit)),
    [items, limit, match]
  );
  const groupedResults = useMemo(() => groupMenuResults(results), [results]);

  const matchStart = match?.start ?? null;
  if (matchStart !== lastMatchStart) {
    setLastMatchStart(matchStart);
    if (matchStart === null || matchStart !== dismissed) {
      setDismissed(null);
    }
  }

  const open =
    match !== null &&
    results.length > 0 &&
    dismissed !== match.start &&
    !context.disabled;
  const matchKey = match === null ? "" : `${match.start}:${match.query}`;
  const rawActive = selection.key === matchKey ? selection.active : 0;
  const current = Math.min(rawActive, Math.max(0, results.length - 1));

  const setActive = useCallback(
    (next: number) => {
      setSelection({ key: matchKey, active: next });
    },
    [matchKey]
  );

  const choose = useCallback(
    (item: ComposerMenuItem): void => {
      const field = context.textareaRef.current;
      if (field === null || match === null) {
        return;
      }
      haptic("tick");
      if (resolvedMode === "mention") {
        insertText(field, `${trigger}${item.label} `, match.start, match.end);
        context.addMention({
          id: item.value,
          label: item.label,
          icon: item.icon,
        });
        context.announce(addedAnnouncement(item.label));
      } else {
        insertText(
          field,
          item.insert ?? `${trigger}${item.value} `,
          match.start,
          match.end
        );
      }
      onSelect?.(item);
    },
    [addedAnnouncement, context, match, onSelect, resolvedMode, trigger]
  );

  const handleRef = useRef<
    (event: React.KeyboardEvent<HTMLTextAreaElement>) => boolean
  >(() => false);

  useLayoutEffect(() => {
    handleRef.current = (event) => {
      if (!open || isImeComposing(event.nativeEvent)) {
        return false;
      }
      const count = results.length;
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        setActive(
          (current + (event.key === "ArrowDown" ? 1 : count - 1)) % count
        );
        return true;
      }
      if ((event.key === "Enter" || event.key === "Tab") && !event.shiftKey) {
        event.preventDefault();
        const chosen = results[current];
        if (chosen !== undefined) {
          choose(chosen);
        }
        return true;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        setDismissed(matchStart);
        return true;
      }
      return false;
    };
  }, [choose, current, matchStart, open, results, setActive]);

  const { setMenu, announce } = context;

  useEffect(() => {
    if (!open) {
      return;
    }
    setMenu({
      listId,
      activeId: `${listId}-${current}`,
      handleKey: (event) => handleRef.current(event),
    });
  }, [open, current, listId, setMenu]);

  useEffect(() => {
    if (!open) {
      return noop;
    }
    return () => {
      setMenu(null);
    };
  }, [open, setMenu]);

  const resultsCount = results.length;
  useEffect(() => {
    if (open) {
      announce(suggestionsAnnouncement(resultsCount));
    }
  }, [announce, open, resultsCount, suggestionsAnnouncement]);

  useMenuPosition({
    open,
    matchStart,
    resultsCount,
    popupRef,
    textareaRef: context.textareaRef,
  });

  useEffect(() => {
    if (!open) {
      return;
    }
    popupRef.current
      ?.querySelector(`[id="${listId}-${current}"]`)
      ?.scrollIntoView?.({ block: "nearest" });
  }, [open, current, listId]);

  if (!open || typeof document === "undefined") {
    return null;
  }

  const hasGroupHeaders = groupedResults.some(
    (bucket) => bucket.group !== null
  );

  return createPortal(
    <div
      className="fixed left-(--menu-left) z-50 w-96 max-w-[min(28rem,calc(100vw-1rem))] min-w-80 data-[side=bottom]:top-(--menu-y) data-[side=top]:bottom-(--menu-y)"
      data-slot="composer-menu"
      ref={popupRef}
    >
      <div className="bg-popover text-popover-foreground ring-foreground/10 motion-safe:animate-in motion-safe:fade-in-0 flex flex-col overflow-hidden rounded-2xl p-1.5 shadow-lg ring-1 duration-100">
        <div
          className={
            hasGroupHeaders
              ? "sr-only"
              : "text-muted-foreground px-2 pt-1 pb-1 text-xs font-medium"
          }
          id={headingId}
        >
          {resolvedLabel}
        </div>
        <div
          aria-labelledby={headingId}
          className="flex max-h-72 flex-col overflow-y-auto overscroll-contain"
          id={listId}
          // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- Caret-anchored ARIA listbox paired with textarea aria-controls.
          role="listbox"
        >
          <ComposerMenuList
            current={current}
            groupedResults={groupedResults}
            listId={listId}
            mode={resolvedMode}
            onChoose={choose}
            onHover={setActive}
            query={match.query}
            trigger={trigger}
          />
        </div>
      </div>
    </div>,
    document.body
  );
};
