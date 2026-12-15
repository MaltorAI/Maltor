const VIEWPORT_HEIGHT_VAR = "--app-viewport-height";
const FALLBACK_VIEWPORT_HEIGHT = "100dvh";

export const bindViewportHeight = (): (() => void) => {
  if (globalThis.window === undefined || globalThis.document === undefined) {
    return () => {
      // No-op outside browser environments.
    };
  }

  const root = globalThis.document.documentElement;
  const { visualViewport } = globalThis.window;

  const syncHeight = () => {
    if (visualViewport !== null && visualViewport.height > 0) {
      root.style.setProperty(
        VIEWPORT_HEIGHT_VAR,
        `${Math.round(visualViewport.height)}px`
      );
      return;
    }
    root.style.setProperty(VIEWPORT_HEIGHT_VAR, FALLBACK_VIEWPORT_HEIGHT);
  };

  syncHeight();

  if (visualViewport !== null) {
    visualViewport.addEventListener("resize", syncHeight);
    visualViewport.addEventListener("scroll", syncHeight);
  }
  globalThis.window.addEventListener("orientationchange", syncHeight);

  return () => {
    if (visualViewport !== null) {
      visualViewport.removeEventListener("resize", syncHeight);
      visualViewport.removeEventListener("scroll", syncHeight);
    }
    globalThis.window.removeEventListener("orientationchange", syncHeight);
    root.style.setProperty(VIEWPORT_HEIGHT_VAR, FALLBACK_VIEWPORT_HEIGHT);
  };
};
