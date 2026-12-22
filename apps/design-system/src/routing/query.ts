export type PreviewViewportMode = "desktop" | "tablet" | "medium" | "mobile";

export interface PreviewQueryState {
  readonly state: string | null;
  readonly variant: string | null;
  readonly breakMode: boolean;
  readonly viewport: PreviewViewportMode | null;
}

const isViewportMode = (value: string): value is PreviewViewportMode =>
  value === "desktop" ||
  value === "tablet" ||
  value === "medium" ||
  value === "mobile";

const normalizeNonEmpty = (value: string | null): string | null => {
  if (value === null) {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
};

/**
 * Shared typed query parser used by both workbench routes and standalone `/preview/*` routes.
 * Supports canonical `__state`, `__variant`, `__break`, `__viewport`, with legacy `?state=` fallback.
 */
export const parsePreviewQuery = (search: string): PreviewQueryState => {
  const params = new URLSearchParams(search);
  const state =
    normalizeNonEmpty(params.get("__state")) ??
    normalizeNonEmpty(params.get("state"));
  const variant = normalizeNonEmpty(params.get("__variant"));
  const rawBreak = params.get("__break")?.trim().toLowerCase();
  const breakMode = rawBreak === "1" || rawBreak === "true";
  const rawViewport = params.get("__viewport")?.trim().toLowerCase() ?? "";
  const viewport = isViewportMode(rawViewport) ? rawViewport : null;

  return { state, variant, breakMode, viewport };
};

/** Serializes canonical preview verification query parameters (`__state`, `__variant`, `__break`, `__viewport`). */
export const serializePreviewQuery = (
  query: Partial<PreviewQueryState>
): string => {
  const params = new URLSearchParams();
  if (query.state !== undefined && query.state !== null && query.state !== "") {
    params.set("__state", query.state);
  }
  if (
    query.variant !== undefined &&
    query.variant !== null &&
    query.variant !== ""
  ) {
    params.set("__variant", query.variant);
  }
  if (query.breakMode === true) {
    params.set("__break", "1");
  }
  if (
    query.viewport !== undefined &&
    query.viewport !== null &&
    query.viewport !== "desktop"
  ) {
    params.set("__viewport", query.viewport);
  }
  const encoded = params.toString();
  return encoded.length > 0 ? `?${encoded}` : "";
};
