import type { QueryClient } from "@tanstack/react-query";
import { QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import { useEffect, useMemo, useSyncExternalStore } from "react";
import type { FallbackProps } from "react-error-boundary";
import { ErrorBoundary } from "react-error-boundary";
import { I18nextProvider, useTranslation } from "react-i18next";
import { Toaster } from "sonner";

import { Button } from "@/components/ui/button";
import type { HostConnectionPool } from "@/connection/host-connection-pool";
import { HostPoolProvider } from "@/connection/host-pool-context";
import { appearanceStore } from "@/host/appearance";
import { bindViewportHeight } from "@/host/viewport";
import { i18n } from "@/i18n";
import { createWebRouter } from "@/routes/router";

const ShellErrorFallback = ({ error, resetErrorBoundary }: FallbackProps) => {
  const { t } = useTranslation();
  const detail = error instanceof Error ? error.message : String(error);

  return (
    <div className="shell-viewport bg-background text-foreground flex flex-col items-center justify-center gap-4 p-6 text-center">
      <h1 className="text-base font-semibold">{t("errorBoundary.title")}</h1>
      <p className="text-muted-foreground max-w-md font-mono text-xs">
        {detail}
      </p>
      <Button onClick={resetErrorBoundary} type="button" variant="default">
        {t("errorBoundary.retry")}
      </Button>
    </div>
  );
};

export interface AppProps {
  pool: HostConnectionPool;
  queryClient: QueryClient;
}

export const App = ({ pool, queryClient }: AppProps) => {
  const router = useMemo(() => createWebRouter(), []);
  const appearance = useSyncExternalStore(
    appearanceStore.subscribe,
    appearanceStore.getSnapshot
  );

  useEffect(() => bindViewportHeight(), []);

  return (
    <I18nextProvider i18n={i18n}>
      <ErrorBoundary FallbackComponent={ShellErrorFallback}>
        <QueryClientProvider client={queryClient}>
          <HostPoolProvider pool={pool}>
            <RouterProvider router={router} />
            <Toaster position="bottom-right" theme={appearance.resolvedTheme} />
          </HostPoolProvider>
        </QueryClientProvider>
      </ErrorBoundary>
    </I18nextProvider>
  );
};
