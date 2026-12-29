import { Button } from "@maltor/ui/components/ui/button";
import type { ErrorComponentProps } from "@tanstack/react-router";
import {
  createBrowserHistory,
  createHashHistory,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from "@tanstack/react-router";
import { useTranslation } from "react-i18next";

import { webLogger } from "@/lib/logger";
import { AppLayout } from "@/pages/app-layout";
import { WorkspacePage } from "@/pages/workspace/page";

const RouteErrorFallback = ({ error, reset }: ErrorComponentProps) => {
  const { t } = useTranslation();
  const detail = error instanceof Error ? error.message : String(error);

  return (
    <div className="bg-background text-foreground flex min-h-0 flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
      <h2 className="text-sm font-semibold">{t("errorBoundary.title")}</h2>
      <p className="text-muted-foreground max-w-md font-mono text-xs">
        {detail}
      </p>
      <Button
        onClick={() => {
          webLogger.warn("Resetting failed route boundary");
          reset();
        }}
        size="sm"
        type="button"
        variant="outline"
      >
        {t("errorBoundary.retry")}
      </Button>
    </div>
  );
};

const rootRoute = createRootRoute({
  component: AppLayout,
  errorComponent: RouteErrorFallback,
});

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  component: WorkspacePage,
});

const fallbackRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "$",
  component: WorkspacePage,
});

const routeTree = rootRoute.addChildren([indexRoute, fallbackRoute]);

const createAdaptiveHistory = () => {
  if (globalThis.window === undefined) {
    return createMemoryHistory({ initialEntries: ["/"] });
  }
  if (globalThis.window.location.protocol === "file:") {
    return createHashHistory();
  }
  return createBrowserHistory();
};

export const createWebRouter = () =>
  createRouter({
    routeTree,
    history: createAdaptiveHistory(),
    defaultErrorComponent: RouteErrorFallback,
  });
