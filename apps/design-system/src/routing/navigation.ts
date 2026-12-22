import { useSyncExternalStore } from "react";

import type { PreviewQueryState } from "./query";
import { parsePreviewQuery } from "./query";

export const DEFAULT_ROUTE_PATH = "/introduction";
const DEFAULT_SLUG = "introduction";
const NAVIGATE_EVENT = "maltor:design-system:navigate";

export type WorkbenchRoute =
  | { kind: "doc"; slug: string; query: PreviewQueryState }
  | { kind: "preview"; slug: string; query: PreviewQueryState };

const normalizePathname = (pathname: string): string => {
  if (pathname === "/" || pathname.trim().length === 0) {
    return "/";
  }
  const normalized = pathname.replace(/\/+$/u, "");
  return normalized.length === 0 ? "/" : normalized;
};

/** Parses browser pathname + search into a typed workbench route. */
export const parseWorkbenchRoute = (
  pathname: string,
  search = ""
): WorkbenchRoute => {
  const normalized = normalizePathname(pathname);
  const query = parsePreviewQuery(search);

  if (normalized === "/") {
    return { kind: "doc", slug: DEFAULT_SLUG, query };
  }

  if (normalized.startsWith("/preview/")) {
    const slug = normalized.slice("/preview/".length);
    return { kind: "preview", slug, query };
  }

  return { kind: "doc", slug: normalized.slice(1), query };
};

const getCurrentHrefKey = (): string => {
  if (globalThis.window === undefined) {
    return DEFAULT_ROUTE_PATH;
  }
  return `${globalThis.window.location.pathname}${globalThis.window.location.search}`;
};

let cachedHrefKey = getCurrentHrefKey();
let cachedRoute: WorkbenchRoute = parseWorkbenchRoute(
  globalThis.window?.location.pathname ?? DEFAULT_ROUTE_PATH,
  globalThis.window?.location.search ?? ""
);

const getRouteSnapshot = (): WorkbenchRoute => {
  const nextHrefKey = getCurrentHrefKey();
  if (nextHrefKey === cachedHrefKey) {
    return cachedRoute;
  }
  cachedHrefKey = nextHrefKey;
  cachedRoute = parseWorkbenchRoute(
    globalThis.window?.location.pathname ?? DEFAULT_ROUTE_PATH,
    globalThis.window?.location.search ?? ""
  );
  return cachedRoute;
};

/** Navigates within the standalone design-system SPA via History API without full page reload. */
export const navigateTo = (
  path: string,
  options?: { replace?: boolean }
): void => {
  if (globalThis.window === undefined) {
    return;
  }
  const current = `${globalThis.window.location.pathname}${globalThis.window.location.search}`;
  if (current === path) {
    return;
  }
  if (options?.replace === true) {
    globalThis.window.history.replaceState(null, "", path);
  } else {
    globalThis.window.history.pushState(null, "", path);
    globalThis.window.scrollTo(0, 0);
  }
  globalThis.window.dispatchEvent(new Event(NAVIGATE_EVENT));
};

/** Subscribes to workbench route changes (`popstate` and in-app navigation). */
export const useWorkbenchRoute = (): WorkbenchRoute =>
  useSyncExternalStore(
    (onStoreChange) => {
      if (globalThis.window === undefined) {
        return () => {
          // No-op outside browser environments.
        };
      }
      globalThis.window.addEventListener("popstate", onStoreChange);
      globalThis.window.addEventListener(NAVIGATE_EVENT, onStoreChange);
      return () => {
        globalThis.window.removeEventListener("popstate", onStoreChange);
        globalThis.window.removeEventListener(NAVIGATE_EVENT, onStoreChange);
      };
    },
    getRouteSnapshot,
    () => parseWorkbenchRoute(DEFAULT_ROUTE_PATH)
  );
