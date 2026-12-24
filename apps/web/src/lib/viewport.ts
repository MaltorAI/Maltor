export const KEYBOARD_INSET_CSS_PROPERTY = "--keyboard-inset";
export const SHELL_KEYBOARD_INSET_CSS_PROPERTY = "--shell-keyboard-inset";

const resolveKeyboardInsetPx = (
  layoutViewportHeight: number,
  visualViewportHeight: number
): number => {
  if (
    !Number.isFinite(layoutViewportHeight) ||
    !Number.isFinite(visualViewportHeight) ||
    layoutViewportHeight <= 0 ||
    visualViewportHeight <= 0
  ) {
    return 0;
  }
  return Math.max(0, Math.round(layoutViewportHeight - visualViewportHeight));
};

export const bindViewportHeight = (): (() => void) => {
  if (globalThis.window === undefined || globalThis.document === undefined) {
    return () => {
      // No-op outside browser environments.
    };
  }

  const browserWindow = globalThis.window;
  const browserDocument = globalThis.document;
  const root = browserDocument.documentElement;
  const visualViewport = browserWindow.visualViewport ?? null;

  const applyKeyboardInset = (insetPx: number) => {
    const value = `${insetPx}px`;
    root.style.setProperty(KEYBOARD_INSET_CSS_PROPERTY, value);
    // Mirror the value for AppShell until it consumes --keyboard-inset directly.
    root.style.setProperty(SHELL_KEYBOARD_INSET_CSS_PROPERTY, value);
  };

  const resetKeyboardInset = () => {
    applyKeyboardInset(0);
  };

  const syncKeyboardInset = () => {
    if (
      visualViewport === null ||
      browserDocument.visibilityState === "hidden" ||
      visualViewport.height <= 0
    ) {
      resetKeyboardInset();
      return;
    }
    applyKeyboardInset(
      resolveKeyboardInsetPx(browserWindow.innerHeight, visualViewport.height)
    );
  };

  const handleBlur = () => {
    resetKeyboardInset();
  };

  const handleVisibilityChange = () => {
    if (browserDocument.visibilityState === "hidden") {
      resetKeyboardInset();
      return;
    }
    syncKeyboardInset();
  };

  const handlePageShow = () => {
    syncKeyboardInset();
  };

  syncKeyboardInset();

  if (visualViewport !== null) {
    visualViewport.addEventListener("resize", syncKeyboardInset);
    visualViewport.addEventListener("scroll", syncKeyboardInset);
  }
  browserWindow.addEventListener("orientationchange", syncKeyboardInset);
  browserWindow.addEventListener("blur", handleBlur);
  browserWindow.addEventListener("pageshow", handlePageShow);
  browserDocument.addEventListener("visibilitychange", handleVisibilityChange);

  return () => {
    if (visualViewport !== null) {
      visualViewport.removeEventListener("resize", syncKeyboardInset);
      visualViewport.removeEventListener("scroll", syncKeyboardInset);
    }
    browserWindow.removeEventListener("orientationchange", syncKeyboardInset);
    browserWindow.removeEventListener("blur", handleBlur);
    browserWindow.removeEventListener("pageshow", handlePageShow);
    browserDocument.removeEventListener(
      "visibilitychange",
      handleVisibilityChange
    );
    root.style.removeProperty(KEYBOARD_INSET_CSS_PROPERTY);
    root.style.removeProperty(SHELL_KEYBOARD_INSET_CSS_PROPERTY);
  };
};
