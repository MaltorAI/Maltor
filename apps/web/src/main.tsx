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
import { webLogger } from "./lib/logger";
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

const renderBootFailureFallback = (error: unknown): void => {
  const rootElement = document.querySelector("#root");
  if (rootElement === null) {
    return;
  }
  const detail = error instanceof Error ? error.message : String(error);
  const container = document.createElement("div");
  container.className =
    "bg-background text-foreground flex min-h-dvh flex-col items-center justify-center gap-3 p-6 text-center";
  const heading = document.createElement("h1");
  heading.className = "text-base font-semibold";
  heading.textContent = "Maltor failed to start";
  const message = document.createElement("p");
  message.className = "text-muted-foreground max-w-md font-mono text-xs";
  message.textContent = detail;
  const retryButton = document.createElement("button");
  retryButton.type = "button";
  retryButton.className =
    "bg-primary text-primary-foreground rounded-md px-3 py-1.5 text-xs font-medium";
  retryButton.textContent = "Reload";
  retryButton.addEventListener("click", () => {
    globalThis.window.location.reload();
  });
  container.append(heading, message, retryButton);
  rootElement.replaceChildren(container);
  notifyDesktopWindowReady();
};

if (globalThis.window !== undefined) {
  globalThis.window.addEventListener("unhandledrejection", (event) => {
    webLogger.error("Unhandled promise rejection", { reason: event.reason });
  });
}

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

const runBoot = async (): Promise<void> => {
  try {
    await boot();
  } catch (error: unknown) {
    webLogger.error("Application bootstrap failed", { error });
    renderBootFailureFallback(error);
  }
};

void runBoot();
