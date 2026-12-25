import type { DesktopPlatform } from "@maltor/contract";
import { DESKTOP_WINDOW_BACKGROUND } from "@maltor/contract";
import { fontStore } from "@maltor/ui/fonts/store";
import { oklchToHex, resolveThemeTokens, themeStore } from "@maltor/ui/theme";
import { QueryClient } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { App } from "./app";
import { bootstrapInitialHosts, HostConnectionPool } from "./features/hosts";
import {
  initDesktopZoomSync,
  restoreDesktopZoomFactor,
} from "./features/settings";
import "./i18n";

import "./index.css";

const resolveHostPlatform = (
  bridgePlatform: DesktopPlatform | undefined
): DesktopPlatform => {
  if (bridgePlatform !== undefined) {
    return bridgePlatform;
  }
  const ua = globalThis.navigator?.userAgent.toLowerCase() ?? "";
  if (ua.includes("win")) {
    return "win32";
  }
  if (ua.includes("linux")) {
    return "linux";
  }
  return "darwin";
};

const resolveActiveBackgroundHex = (): string => {
  const { activePack, resolvedTheme } = themeStore.getSnapshot();
  const { background } = resolveThemeTokens(activePack, resolvedTheme).tokens;
  return oklchToHex(background) ?? DESKTOP_WINDOW_BACKGROUND[resolvedTheme];
};

const syncThemeColorMeta = (): void => {
  const themeColorMeta = document.querySelector<HTMLMetaElement>(
    'meta[name="theme-color"]'
  );
  if (themeColorMeta === null) {
    return;
  }
  themeColorMeta.content = resolveActiveBackgroundHex();
};

// Prevent unhandled external file drops from navigating the webview away from the app (DN-23).
const guardUnhandledFileDrop = (event: DragEvent): void => {
  if (
    !event.defaultPrevented &&
    event.dataTransfer?.types.includes("Files") === true
  ) {
    event.preventDefault();
  }
};

const installDesktopShellGuards = (): void => {
  if (globalThis.window === undefined) {
    return;
  }
  const bridge = globalThis.window.__MALTOR_DESKTOP__;
  const rootEl = document.documentElement;
  rootEl.dataset.platform = resolveHostPlatform(bridge?.platform);
  rootEl.dataset.windowFocused = document.hasFocus() ? "true" : "false";

  if (bridge === undefined) {
    globalThis.window.addEventListener("focus", () => {
      rootEl.dataset.windowFocused = "true";
    });
    globalThis.window.addEventListener("blur", () => {
      rootEl.dataset.windowFocused = "false";
    });
  } else {
    const syncInitialFocus = async (): Promise<void> => {
      try {
        const focused = await bridge.isWindowFocused();
        rootEl.dataset.windowFocused = focused ? "true" : "false";
      } catch {
        // Ignore bridge read failures during early shutdown.
      }
    };
    void syncInitialFocus();
    bridge.onWindowFocusChange((focused) => {
      rootEl.dataset.windowFocused = focused ? "true" : "false";
    });
  }

  // Disable accidental Ctrl/Cmd + scroll wheel browser zoom while preserving deliberate Route A zoom.
  globalThis.window.addEventListener(
    "wheel",
    (event) => {
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault();
      }
    },
    { passive: false }
  );

  globalThis.window.addEventListener("dragover", guardUnhandledFileDrop);
  globalThis.window.addEventListener("drop", guardUnhandledFileDrop);

  // Suppress browser-tell reload/print/view-source shortcuts in packaged desktop builds only (DN-08).
  if (bridge?.isPackaged === true) {
    globalThis.window.addEventListener("keydown", (event) => {
      if (event.key === "F5") {
        event.preventDefault();
        return;
      }
      const hasPrimaryMod =
        bridge.platform === "darwin" ? event.metaKey : event.ctrlKey;
      if (!hasPrimaryMod || event.altKey) {
        return;
      }
      const lower = event.key.toLowerCase();
      if (lower === "r" || lower === "p" || lower === "u") {
        event.preventDefault();
      }
    });
  }
};

const desktopBridge = globalThis.window?.__MALTOR_DESKTOP__;

// Apply platform stamp, saved theme, desktop bridge sync, zoom factor, and font attributes synchronously before first render.
installDesktopShellGuards();
themeStore.initialize(
  desktopBridge === undefined
    ? {}
    : {
        syncDesktopThemeSource: async (theme) => {
          try {
            await desktopBridge.setThemeSource(
              theme,
              resolveActiveBackgroundHex()
            );
          } catch {
            // Ignore desktop bridge sync errors outside Electron or during shutdown.
          }
        },
      }
);
initDesktopZoomSync();
restoreDesktopZoomFactor();
fontStore.initialize();
syncThemeColorMeta();
themeStore.subscribe(syncThemeColorMeta);

const boot = async (): Promise<void> => {
  if (import.meta.env.DEV && import.meta.env.VITE_MSW === "true") {
    const { startMockWorker } = await import("./mocks/browser");
    await startMockWorker();
  }

  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        refetchOnWindowFocus: false,
      },
    },
  });

  const pool = new HostConnectionPool({ queryClient });
  await bootstrapInitialHosts(pool);

  const rootElement = document.querySelector("#root");
  if (rootElement === null) {
    throw new Error("Missing #root mount element");
  }

  createRoot(rootElement).render(
    <StrictMode>
      <App pool={pool} queryClient={queryClient} />
    </StrictMode>
  );
};

// oxlint-disable-next-line typescript/no-floating-promises -- Application entrypoint boot.
boot();
