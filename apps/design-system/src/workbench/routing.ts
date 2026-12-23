import { useSyncExternalStore } from "react";

export type WorkbenchViewMode = "grid" | "focus";
export type WorkbenchViewport = "desktop" | "tablet" | "mobile";

export interface WorkbenchQuery {
  readonly mode: WorkbenchViewMode;
  readonly caseName: string | null;
  readonly viewport: WorkbenchViewport;
}

export type WorkbenchRoute =
  | {
      readonly kind: "workbench";
      readonly fixtureId: string | null;
      readonly query: WorkbenchQuery;
    }
  | {
      readonly kind: "preview";
      readonly fixtureId: string;
      readonly caseName: string | null;
    };

const NAVIGATE_EVENT = "maltor:design-system:navigate";

const normalizePathname = (pathname: string): string => {
  if (pathname === "/" || pathname.trim().length === 0) {
    return "/";
  }
  const normalized = pathname.replace(/\/+$/u, "");
  return normalized.length === 0 ? "/" : normalized;
};

const readNonEmptyParam = (
  params: URLSearchParams,
  key: string
): string | null => {
  const value = params.get(key)?.trim();
  return value !== undefined && value.length > 0 ? value : null;
};

const parseViewport = (raw: string | null): WorkbenchViewport => {
  if (raw === "tablet" || raw === "mobile") {
    return raw;
  }
  return "desktop";
};

/** Parses browser pathname + search string into a typed workbench or isolated preview route. */
export const parseWorkbenchRoute = (
  pathname: string,
  search = ""
): WorkbenchRoute => {
  const normalized = normalizePathname(pathname);
  const params = new URLSearchParams(search);
  const caseName = readNonEmptyParam(params, "case");

  if (normalized.startsWith("/preview/")) {
    return {
      kind: "preview",
      fixtureId: normalized.slice("/preview/".length),
      caseName,
    };
  }

  const viewport = parseViewport(readNonEmptyParam(params, "vp"));
  const modeParam = readNonEmptyParam(params, "mode");
  const mode: WorkbenchViewMode =
    modeParam === "focus" || viewport !== "desktop" ? "focus" : "grid";

  return {
    kind: "workbench",
    fixtureId: normalized === "/" ? null : normalized.slice(1),
    query: {
      mode,
      caseName: mode === "focus" ? caseName : null,
      viewport: mode === "focus" ? viewport : "desktop",
    },
  };
};

/** Serializes a workbench route path + query string while omitting default Grid/Desktop params. */
export const buildWorkbenchHref = (
  fixtureId: string,
  query?: Partial<WorkbenchQuery>
): string => {
  const params = new URLSearchParams();
  const viewport: WorkbenchViewport = query?.viewport ?? "desktop";
  const mode: WorkbenchViewMode =
    query?.mode === "focus" || viewport !== "desktop" ? "focus" : "grid";

  if (mode === "focus") {
    params.set("mode", "focus");
    if (
      query?.caseName !== undefined &&
      query.caseName !== null &&
      query.caseName.length > 0
    ) {
      params.set("case", query.caseName);
    }
    if (viewport !== "desktop") {
      params.set("vp", viewport);
    }
  }

  const serialized = params.toString();
  return serialized.length === 0
    ? `/${fixtureId}`
    : `/${fixtureId}?${serialized}`;
};

/** Builds a standalone `/preview/<group>/<name>?case=<name>` URL. */
export const buildPreviewHref = (
  fixtureId: string,
  caseName?: string | null
): string => {
  if (caseName === undefined || caseName === null || caseName.length === 0) {
    return `/preview/${fixtureId}`;
  }
  const params = new URLSearchParams({ case: caseName });
  return `/preview/${fixtureId}?${params.toString()}`;
};

const getCurrentHrefKey = (): string => {
  if (globalThis.window === undefined) {
    return "/";
  }
  return `${globalThis.window.location.pathname}${globalThis.window.location.search}`;
};

let cachedHrefKey = getCurrentHrefKey();
let cachedRoute: WorkbenchRoute = parseWorkbenchRoute(
  globalThis.window?.location.pathname ?? "/",
  globalThis.window?.location.search ?? ""
);

const getRouteSnapshot = (): WorkbenchRoute => {
  const nextHrefKey = getCurrentHrefKey();
  if (nextHrefKey === cachedHrefKey) {
    return cachedRoute;
  }
  cachedHrefKey = nextHrefKey;
  cachedRoute = parseWorkbenchRoute(
    globalThis.window?.location.pathname ?? "/",
    globalThis.window?.location.search ?? ""
  );
  return cachedRoute;
};

/** Navigates within the standalone workbench SPA via History API without full reload. */
export const navigateTo = (
  href: string,
  options?: { readonly replace?: boolean }
): void => {
  if (globalThis.window === undefined) {
    return;
  }
  const current = `${globalThis.window.location.pathname}${globalThis.window.location.search}`;
  if (current === href) {
    return;
  }
  if (options?.replace === true) {
    globalThis.window.history.replaceState(null, "", href);
  } else {
    globalThis.window.history.pushState(null, "", href);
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
    () => parseWorkbenchRoute("/")
  );
