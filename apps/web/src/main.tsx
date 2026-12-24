import { DESKTOP_WINDOW_BACKGROUND } from "@maltor/contract";
import { fontStore } from "@maltor/ui/fonts/store";
import { themeStore } from "@maltor/ui/theme";
import { QueryClient } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { App } from "./app";
import { bootstrapInitialHosts, HostConnectionPool } from "./features/hosts";
import "./i18n";

import "./index.css";

const syncThemeColorMeta = (): void => {
  const themeColorMeta = document.querySelector<HTMLMetaElement>(
    'meta[name="theme-color"]'
  );
  if (themeColorMeta === null) {
    return;
  }
  themeColorMeta.content =
    DESKTOP_WINDOW_BACKGROUND[themeStore.getSnapshot().resolvedTheme];
};

// Apply saved theme and font attributes synchronously before first render without inline HTML scripts (CSP safe).
themeStore.getSnapshot();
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
