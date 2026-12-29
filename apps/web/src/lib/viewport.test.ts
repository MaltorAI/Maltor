import { afterEach, describe, expect, it, vi } from "vitest";

import { bindViewportHeight } from "@/lib/viewport";

type Listener = () => void;

interface FakeEventTarget {
  addEventListener: (type: string, listener: Listener) => void;
  dispatch: (type: string) => void;
  removeEventListener: (type: string, listener: Listener) => void;
}

interface FakeStyle {
  getPropertyValue: (propertyName: string) => string;
  minHeight: string;
  removeProperty: (propertyName: string) => string;
  setProperty: (propertyName: string, value: string) => void;
}

const createFakeEventTarget = (): FakeEventTarget => {
  const listeners = new Map<string, Set<Listener>>();
  return {
    addEventListener: (type, listener) => {
      const bucket = listeners.get(type) ?? new Set<Listener>();
      bucket.add(listener);
      listeners.set(type, bucket);
    },
    dispatch: (type) => {
      for (const listener of listeners.get(type) ?? []) {
        listener();
      }
    },
    removeEventListener: (type, listener) => {
      listeners.get(type)?.delete(listener);
    },
  };
};

const createFakeStyle = (): FakeStyle => {
  const values = new Map<string, string>();
  return {
    getPropertyValue: (propertyName) => values.get(propertyName) ?? "",
    minHeight: "",
    removeProperty: (propertyName) => {
      const previousValue = values.get(propertyName) ?? "";
      values.delete(propertyName);
      return previousValue;
    },
    setProperty: (propertyName, value) => {
      values.set(propertyName, value);
    },
  };
};

const installBrowser = () => {
  const visualViewport = {
    ...createFakeEventTarget(),
    height: 800,
  };
  const fakeWindow = {
    ...createFakeEventTarget(),
    innerHeight: 800,
    visualViewport,
  };
  const style = createFakeStyle();
  const fakeDocument = {
    ...createFakeEventTarget(),
    documentElement: { style },
    visibilityState: "visible" as DocumentVisibilityState,
  };
  vi.stubGlobal("window", fakeWindow);
  vi.stubGlobal("document", fakeDocument);
  return {
    fakeDocument,
    fakeWindow,
    style,
    visualViewport,
  };
};

const readInsets = (style: FakeStyle) => ({
  keyboard: style.getPropertyValue("--keyboard-inset"),
  shell: style.getPropertyValue("--shell-keyboard-inset"),
});

describe("viewport keyboard inset binding", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("publishes keyboard insets without mutating documentElement minHeight", () => {
    const { style, visualViewport } = installBrowser();
    const cleanup = bindViewportHeight();

    expect(readInsets(style)).toStrictEqual({
      keyboard: "0px",
      shell: "0px",
    });
    expect(style.minHeight).toBe("");

    visualViewport.height = 560;
    visualViewport.dispatch("resize");

    expect(readInsets(style)).toStrictEqual({
      keyboard: "240px",
      shell: "240px",
    });
    expect(style.minHeight).toBe("");

    cleanup();
  });

  it("resets the inset on blur and viewport close", () => {
    const { fakeWindow, style, visualViewport } = installBrowser();
    const cleanup = bindViewportHeight();

    visualViewport.height = 560;
    visualViewport.dispatch("resize");
    expect(readInsets(style).keyboard).toBe("240px");

    fakeWindow.dispatch("blur");
    expect(readInsets(style).keyboard).toBe("0px");

    visualViewport.dispatch("resize");
    expect(readInsets(style).keyboard).toBe("240px");

    visualViewport.height = 0;
    visualViewport.dispatch("resize");
    expect(readInsets(style).keyboard).toBe("0px");

    cleanup();
  });

  it("resets the inset when the document is hidden and resumes when visible", () => {
    const { fakeDocument, style, visualViewport } = installBrowser();
    const cleanup = bindViewportHeight();

    visualViewport.height = 560;
    visualViewport.dispatch("resize");
    expect(readInsets(style).keyboard).toBe("240px");

    fakeDocument.visibilityState = "hidden";
    fakeDocument.dispatch("visibilitychange");
    expect(readInsets(style).keyboard).toBe("0px");

    fakeDocument.visibilityState = "visible";
    fakeDocument.dispatch("visibilitychange");
    expect(readInsets(style).keyboard).toBe("240px");

    cleanup();
  });

  it("removes listeners and custom properties during cleanup", () => {
    const { style, visualViewport } = installBrowser();
    const cleanup = bindViewportHeight();

    visualViewport.height = 560;
    visualViewport.dispatch("resize");
    expect(readInsets(style).keyboard).toBe("240px");

    cleanup();
    expect(readInsets(style)).toStrictEqual({
      keyboard: "",
      shell: "",
    });

    visualViewport.height = 400;
    visualViewport.dispatch("resize");
    expect(readInsets(style).keyboard).toBe("");
  });
});
