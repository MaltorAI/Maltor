import type { ReactElement } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach } from "vitest";

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);

export interface DomHarness {
  readonly container: HTMLDivElement;
  readonly root: Root;
  readonly render: (element: ReactElement) => void;
  readonly unmount: () => void;
}

export interface SetupDomHarnessOptions {
  readonly stubResizeObserver?: boolean;
  readonly beforeEach?: () => void;
  readonly afterEach?: () => void;
}

const noop = (): void => {
  // No-op stub for happy-dom tests that do not drive resize events.
};

class NoopResizeObserver implements ResizeObserver {
  observe = noop;

  unobserve = noop;

  disconnect = noop;
}

export const renderIntoDom = (
  element: ReactElement
): { container: HTMLDivElement; root: Root; unmount: () => void } => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  act(() => {
    root.render(element);
  });
  return {
    container,
    root,
    unmount: () => {
      act(() => {
        root.unmount();
      });
      container.remove();
    },
  };
};

export const setupDomHarness = (
  options: SetupDomHarnessOptions = {}
): DomHarness => {
  let container: HTMLDivElement | undefined;
  let root: Root | undefined;
  const originalResizeObserver = globalThis.ResizeObserver;

  beforeEach(() => {
    Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
    if (options.stubResizeObserver === true) {
      globalThis.ResizeObserver = NoopResizeObserver;
    }
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    options.beforeEach?.();
  });

  afterEach(() => {
    options.afterEach?.();
    if (root !== undefined) {
      const currentRoot = root;
      act(() => {
        currentRoot.unmount();
      });
    }
    container?.remove();
    container = undefined;
    root = undefined;
    if (options.stubResizeObserver === true) {
      globalThis.ResizeObserver = originalResizeObserver;
    }
  });

  return {
    get container(): HTMLDivElement {
      if (container === undefined) {
        throw new Error("DomHarness container accessed outside a test.");
      }
      return container;
    },
    get root(): Root {
      if (root === undefined) {
        throw new Error("DomHarness root accessed outside a test.");
      }
      return root;
    },
    render: (element: ReactElement) => {
      if (root === undefined) {
        throw new Error("DomHarness render called outside a test.");
      }
      const currentRoot = root;
      act(() => {
        currentRoot.render(element);
      });
    },
    unmount: () => {
      if (root !== undefined) {
        const currentRoot = root;
        act(() => {
          currentRoot.unmount();
        });
      }
    },
  };
};

export const requireEl = (root: ParentNode, selector: string): HTMLElement => {
  const el = root.querySelector(selector);
  if (!(el instanceof HTMLElement)) {
    throw new TypeError(`Expected HTMLElement matching "${selector}"`);
  }
  return el;
};

export const requireInput = (
  root: ParentNode,
  selector: string
): HTMLInputElement => {
  const el = root.querySelector(selector);
  if (!(el instanceof HTMLInputElement)) {
    throw new TypeError(`Expected HTMLInputElement matching "${selector}"`);
  }
  return el;
};

export const requireButton = (
  root: ParentNode,
  selector: string
): HTMLButtonElement => {
  const el = root.querySelector(selector);
  if (!(el instanceof HTMLButtonElement)) {
    throw new TypeError(`Expected HTMLButtonElement matching "${selector}"`);
  }
  return el;
};

export const requireImage = (
  root: ParentNode,
  selector: string
): HTMLImageElement => {
  const el = root.querySelector(selector);
  if (!(el instanceof HTMLImageElement)) {
    throw new TypeError(`Expected HTMLImageElement matching "${selector}"`);
  }
  return el;
};
