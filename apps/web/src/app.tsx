import { Button } from "@maltor/ui/components/ui/button";
import { Toaster } from "@maltor/ui/components/ui/toast";
import { TooltipProvider } from "@maltor/ui/components/ui/tooltip";
import { MotionProvider } from "@maltor/ui/motion/provider";
import { HotkeysProvider } from "@tanstack/react-hotkeys";
import type { QueryClient } from "@tanstack/react-query";
import { QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import { useEffect, useMemo } from "react";
import type { FallbackProps } from "react-error-boundary";
import { ErrorBoundary } from "react-error-boundary";
import { I18nextProvider, useTranslation } from "react-i18next";

import type { HostConnectionPool } from "@/features/hosts";
import { HostPoolProvider } from "@/features/hosts";
import { i18n } from "@/i18n";
import { webLogger } from "@/lib/logger";
import { resolveHotkeyPlatform } from "@/lib/shortcuts";
import { bindViewportHeight } from "@/lib/viewport";
import { createWebRouter } from "@/pages/router";

const ShellErrorFallback = ({ error, resetErrorBoundary }: FallbackProps) => {
  const { t } = useTranslation();
  const detail = error instanceof Error ? error.message : String(error);

  return (
    <div className="bg-background text-foreground flex min-h-dvh flex-col items-center justify-center gap-4 p-6 text-center">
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
  const hotkeysDefaultOptions = useMemo(
    () => ({
      platform: resolveHotkeyPlatform(),
      hotkey: {
        conflictBehavior: "error" as const,
        ignoreInputs: "auto" as const,
      },
    }),
    []
  );

  useEffect(() => bindViewportHeight(), []);

  return (
    <I18nextProvider i18n={i18n}>
      <ErrorBoundary
        FallbackComponent={ShellErrorFallback}
        onError={(error, info) => {
          webLogger.error("Shell ErrorBoundary caught render error", {
            error,
            componentStack: info.componentStack,
          });
        }}
        onReset={() => {
          queryClient.clear();
        }}
      >
        <QueryClientProvider client={queryClient}>
          <MotionProvider>
            <HotkeysProvider defaultOptions={hotkeysDefaultOptions}>
              <TooltipProvider>
                <Toaster>
                  <HostPoolProvider pool={pool}>
                    <RouterProvider router={router} />
                  </HostPoolProvider>
                </Toaster>
              </TooltipProvider>
            </HotkeysProvider>
          </MotionProvider>
        </QueryClientProvider>
      </ErrorBoundary>
    </I18nextProvider>
  );
};
