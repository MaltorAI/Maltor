import {
  Outlet,
  createBrowserHistory,
  createHashHistory,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from "@tanstack/react-router";

import { DiagnosticWorkspace } from "@/components/diagnostic-workspace";

const RootLayout = () => <Outlet />;

const rootRoute = createRootRoute({
  component: RootLayout,
});

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  component: DiagnosticWorkspace,
});

const fallbackRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "$",
  component: DiagnosticWorkspace,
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
