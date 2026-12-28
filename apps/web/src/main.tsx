import { fontStore } from "@maltor/ui/fonts/store";
import { themeStore } from "@maltor/ui/theme";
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
import { createDesktopThemeSync } from "./lib/desktop-theme-sync";
import {
  getDesktopBridge,
  installDesktopShellGuards,
  notifyDesktopWindowReady,
} from "./lib/platform";

const syncThemeColorMeta = (backgroundHex: string): void => {
  const themeColorMeta = document.querySelector<HTMLMetaElement>(
    'meta[name="theme-color"]'
  );
  if (themeColorMeta === null) {
    return;
  }
  themeColorMeta.content = backgroundHex;
};

// Apply platform stamp, saved theme, desktop bridge sync, zoom factor, and font attributes synchronously before first render.
installDesktopShellGuards();
createDesktopThemeSync({
  store: themeStore,
  bridge: getDesktopBridge(),
  onBackgroundHexChange: syncThemeColorMeta,
});
initDesktopZoomSync();
restoreDesktopZoomFactor();
fontStore.initialize();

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
  if (import.meta.env.DEV && import.meta.env.VITE_MSW === "true") {
    const { bootstrapMockMode } = await import("./mocks/bootstrap");
    bootstrapMockMode(pool);
  }

  const rootElement = document.querySelector("#root");
  if (rootElement === null) {
    throw new Error("Missing #root mount element");
  }

  createRoot(rootElement).render(
    <StrictMode>
      <App pool={pool} queryClient={queryClient} />
    </StrictMode>
  );
  notifyDesktopWindowReady();
};

// oxlint-disable-next-line typescript/no-floating-promises -- Application entrypoint boot.
boot();
