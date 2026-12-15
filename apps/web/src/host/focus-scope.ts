export const FOCUS_SCOPE_LAYERS = [
  "global",
  "route",
  "dialog-drawer",
  "editor",
  "terminal",
] as const;

export type FocusScopeLayer = (typeof FOCUS_SCOPE_LAYERS)[number];

const LAYER_PRIORITY: Record<FocusScopeLayer, number> = {
  global: 0,
  route: 1,
  "dialog-drawer": 2,
  editor: 3,
  terminal: 4,
};

interface ScopeEntry {
  id: number;
  layer: FocusScopeLayer;
}

export interface ShortcutKeyboardLikeEvent {
  key: string;
  metaKey?: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
  target?: unknown;
}

export interface FocusScopeManager {
  pushScope: (layer: FocusScopeLayer) => number;
  popScope: (idOrLayer: number | FocusScopeLayer) => void;
  getActiveScope: () => FocusScopeLayer;
  getStack: () => readonly FocusScopeLayer[];
  shouldHandleGlobalShortcut: (event?: ShortcutKeyboardLikeEvent) => boolean;
  shouldHandleRouteShortcut: (event?: ShortcutKeyboardLikeEvent) => boolean;
  subscribe: (listener: () => void) => () => void;
  reset: () => void;
}

const isEditableTarget = (target: unknown): boolean => {
  if (typeof target !== "object" || target === null) {
    return false;
  }
  const candidate = target as {
    tagName?: unknown;
    isContentEditable?: unknown;
  };
  if (candidate.isContentEditable === true) {
    return true;
  }
  if (typeof candidate.tagName === "string") {
    const tag = candidate.tagName.toUpperCase();
    return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
  }
  return false;
};

export const createFocusScopeManager = (): FocusScopeManager => {
  let nextId = 1;
  let entries: ScopeEntry[] = [];
  let cachedActive: FocusScopeLayer = "global";
  let cachedLayers: readonly FocusScopeLayer[] = [];
  const listeners = new Set<() => void>();

  const recompute = () => {
    let highest: FocusScopeLayer = "global";
    for (const entry of entries) {
      if (LAYER_PRIORITY[entry.layer] >= LAYER_PRIORITY[highest]) {
        highest = entry.layer;
      }
    }
    cachedActive = highest;
    cachedLayers = entries.map((entry) => entry.layer);
    for (const listener of listeners) {
      listener();
    }
  };

  const pushScope = (layer: FocusScopeLayer): number => {
    const id = nextId;
    nextId += 1;
    entries = [...entries, { id, layer }];
    recompute();
    return id;
  };

  const popScope = (idOrLayer: number | FocusScopeLayer): void => {
    if (typeof idOrLayer === "number") {
      const index = entries.findIndex((entry) => entry.id === idOrLayer);
      if (index === -1) {
        return;
      }
      entries = [...entries.slice(0, index), ...entries.slice(index + 1)];
      recompute();
      return;
    }

    for (let index = entries.length - 1; index >= 0; index -= 1) {
      const entry = entries[index];
      if (entry?.layer === idOrLayer) {
        entries = [...entries.slice(0, index), ...entries.slice(index + 1)];
        recompute();
        return;
      }
    }
  };

  const getActiveScope = (): FocusScopeLayer => cachedActive;

  const getStack = (): readonly FocusScopeLayer[] => cachedLayers;

  const shouldHandleGlobalShortcut = (
    event?: ShortcutKeyboardLikeEvent
  ): boolean => {
    if (
      cachedActive === "terminal" ||
      cachedActive === "editor" ||
      cachedActive === "dialog-drawer"
    ) {
      return false;
    }
    if (event !== undefined && isEditableTarget(event.target)) {
      return false;
    }
    return true;
  };

  const shouldHandleRouteShortcut = (
    event?: ShortcutKeyboardLikeEvent
  ): boolean => {
    if (cachedActive !== "global" && cachedActive !== "route") {
      return false;
    }
    if (event !== undefined && isEditableTarget(event.target)) {
      return false;
    }
    return true;
  };

  const subscribe = (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };

  const reset = (): void => {
    entries = [];
    recompute();
  };

  return {
    pushScope,
    popScope,
    getActiveScope,
    getStack,
    shouldHandleGlobalShortcut,
    shouldHandleRouteShortcut,
    subscribe,
    reset,
  };
};

export const focusScopeManager = createFocusScopeManager();
