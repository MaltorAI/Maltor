import { useSyncExternalStore } from "react";

export const DEFAULT_CATALOG_PATH = "/blocks/composer";

const HISTORY_CHANGE_EVENT = "maltor:design-system:navigate";

export type WorkbenchRoute =
  | { kind: "catalog"; slug: string }
  | { kind: "themes" }
  | { kind: "fonts" }
  | { kind: "preview"; slug: string; initialState: string | null };

const normalizePathname = (rawPathname: string): string => {
  const trimmed = rawPathname.replace(/\/+$/u, "");
  return trimmed.length === 0 ? "/" : trimmed;
};

/** Parses a location pathname and search string into a typed workbench route. */
export const parseWorkbenchRoute = (
  rawPathname: string,
  search = ""
): WorkbenchRoute => {
  const pathname = normalizePathname(rawPathname);

  if (pathname === "/") {
    return {
      kind: "catalog",
      slug: DEFAULT_CATALOG_PATH.slice(1),
    };
  }

  if (pathname === "/themes") {
    return { kind: "themes" };
  }

  if (pathname === "/fonts") {
    return { kind: "fonts" };
  }

  if (pathname.startsWith("/preview/")) {
    const slug = pathname.slice("/preview/".length);
    const params = new URLSearchParams(search);
    const stateParam = params.get("state");
    return {
      kind: "preview",
      slug,
      initialState:
        stateParam !== null && stateParam.length > 0 ? stateParam : null,
    };
  }

  return {
    kind: "catalog",
    slug: pathname.slice(1),
  };
};

const getLocationSnapshot = (): string => {
  if (globalThis.window === undefined) {
    return DEFAULT_CATALOG_PATH;
  }
  return `${globalThis.window.location.pathname}${globalThis.window.location.search}`;
};

const subscribeLocation = (listener: () => void): (() => void) => {
  if (globalThis.window === undefined) {
    return () => {
      // No-op outside browser environments.
    };
  }
  globalThis.window.addEventListener("popstate", listener);
  globalThis.window.addEventListener(HISTORY_CHANGE_EVENT, listener);
  return () => {
    globalThis.window.removeEventListener("popstate", listener);
    globalThis.window.removeEventListener(HISTORY_CHANGE_EVENT, listener);
  };
};

/** Navigates within the workbench via History API without triggering a full page reload. */
export const navigateTo = (to: string): void => {
  if (globalThis.window === undefined) {
    return;
  }
  const current = `${globalThis.window.location.pathname}${globalThis.window.location.search}`;
  if (current === to) {
    return;
  }
  globalThis.window.history.pushState(null, "", to);
  globalThis.window.dispatchEvent(new Event(HISTORY_CHANGE_EVENT));
  globalThis.window.scrollTo({ top: 0 });
};

/** React hook subscribing to the current workbench pathname + search route. */
export const useWorkbenchRoute = (): WorkbenchRoute => {
  const locationKey = useSyncExternalStore(
    subscribeLocation,
    getLocationSnapshot,
    () => DEFAULT_CATALOG_PATH
  );
  const queryIndex = locationKey.indexOf("?");
  const pathname =
    queryIndex === -1 ? locationKey : locationKey.slice(0, queryIndex);
  const search = queryIndex === -1 ? "" : locationKey.slice(queryIndex);
  return parseWorkbenchRoute(pathname, search);
};
