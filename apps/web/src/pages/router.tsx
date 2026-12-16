import {
  createBrowserHistory,
  createHashHistory,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from "@tanstack/react-router";

import { AppLayout } from "@/pages/app-layout";
import { DiagnosticsPage } from "@/pages/diagnostics/diagnostics-page";

const rootRoute = createRootRoute({
  component: AppLayout,
});

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  component: DiagnosticsPage,
});

const fallbackRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "$",
  component: DiagnosticsPage,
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
  });
