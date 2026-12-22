/** Responsive layout tier derived from the `AppShell` container width (`specs/LAYOUT.md` §1.1). */
export type ShellBreakpoint = "compact" | "medium" | "expanded" | "wide";

/** Host platform controlling native window-chrome reservations (`specs/LAYOUT.md` §2.1). */
export type ShellPlatform = "mac-desktop" | "win-linux-desktop" | "web";

/** Resolved location of macOS `hiddenInset` traffic-light buttons within the shell. */
export type MacTrafficLightPlacement = "none" | "sidebar" | "titlebar";

/** Optional bounds overrides for sidebar width clamping. */
export interface SidebarWidthClampOptions {
  minSidebarWidth?: number;
  maxSidebarWidth?: number;
  minWorkspaceWidth?: number;
}

/** Optional overrides for keyboard sidebar stepping. */
export interface SidebarStepOptions extends SidebarWidthClampOptions {
  stepPx?: number;
}

/** Canonical shell geometry defaults aligned with `specs/LAYOUT.md` and `specs/DESIGN.md`. */
export const APP_SHELL_DEFAULTS = {
  inset: 6,
  minWorkspaceWidth: 360,
  radius: 12,
  shortWindowMaxHeight: 600,
  sidebarMaxWidth: 400,
  sidebarMinWidth: 216,
  sidebarStepPx: 8,
  sidebarWidth: 240,
  titlebarHeight: 38,
} as const;

const COMPACT_MAX_WIDTH = 600;
const MEDIUM_MAX_WIDTH = 768;
const EXPANDED_MAX_WIDTH = 1200;

/** Resolve the responsive breakpoint tier from the shell container width in pixels. */
export const resolveShellBreakpoint = (width: number): ShellBreakpoint => {
  if (!Number.isFinite(width)) {
    return "wide";
  }
  if (width < COMPACT_MAX_WIDTH) {
    return "compact";
  }
  if (width < MEDIUM_MAX_WIDTH) {
    return "medium";
  }
  if (width < EXPANDED_MAX_WIDTH) {
    return "expanded";
  }
  return "wide";
};

/** Return `true` when the shell height is at or below the short-window threshold (`600px`). */
export const isShortShellWindow = (height: number): boolean =>
  Number.isFinite(height) &&
  height > 0 &&
  height <= APP_SHELL_DEFAULTS.shortWindowMaxHeight;

/**
 * Clamp a sidebar pixel width against `[minSidebarWidth, maxSidebarWidth]` and the remaining
 * workspace width budget (`containerWidthPx - minWorkspaceWidth`).
 */
export const clampSidebarWidthPx = (
  widthPx: number,
  containerWidthPx: number,
  options?: SidebarWidthClampOptions
): number => {
  const rawMin = options?.minSidebarWidth ?? APP_SHELL_DEFAULTS.sidebarMinWidth;
  const rawMax = options?.maxSidebarWidth ?? APP_SHELL_DEFAULTS.sidebarMaxWidth;
  const rawMinWorkspace =
    options?.minWorkspaceWidth ?? APP_SHELL_DEFAULTS.minWorkspaceWidth;

  const safeMin = Math.max(
    1,
    Number.isFinite(rawMin)
      ? Math.round(rawMin)
      : APP_SHELL_DEFAULTS.sidebarMinWidth
  );
  const safeConfiguredMax = Math.max(
    safeMin,
    Number.isFinite(rawMax)
      ? Math.round(rawMax)
      : APP_SHELL_DEFAULTS.sidebarMaxWidth
  );
  const safeMinWorkspace = Math.max(
    0,
    Number.isFinite(rawMinWorkspace)
      ? Math.round(rawMinWorkspace)
      : APP_SHELL_DEFAULTS.minWorkspaceWidth
  );

  let effectiveMax = safeConfiguredMax;
  if (Number.isFinite(containerWidthPx) && containerWidthPx > 0) {
    const workspaceBoundedMax = Math.floor(containerWidthPx - safeMinWorkspace);
    effectiveMax = Math.max(
      safeMin,
      Math.min(safeConfiguredMax, workspaceBoundedMax)
    );
  }

  const candidate = Number.isFinite(widthPx)
    ? widthPx
    : APP_SHELL_DEFAULTS.sidebarWidth;

  return Math.round(Math.min(effectiveMax, Math.max(safeMin, candidate)));
};

/** Apply a clamped keyboard step delta (in multiples of `stepPx`, default `8px`) to the sidebar width. */
export const stepSidebarWidthPx = (
  currentWidthPx: number,
  deltaSteps: number,
  containerWidthPx: number,
  options?: SidebarStepOptions
): number => {
  const rawStep = options?.stepPx ?? APP_SHELL_DEFAULTS.sidebarStepPx;
  const stepPx =
    Number.isFinite(rawStep) && rawStep > 0
      ? rawStep
      : APP_SHELL_DEFAULTS.sidebarStepPx;
  const safeSteps = Number.isFinite(deltaSteps) ? deltaSteps : 0;

  const baseWidth = clampSidebarWidthPx(
    currentWidthPx,
    containerWidthPx,
    options
  );

  return clampSidebarWidthPx(
    baseWidth + safeSteps * stepPx,
    containerWidthPx,
    options
  );
};

/**
 * Resolve macOS `hiddenInset` traffic-light reservation placement.
 *
 * Fullscreen windows and non-macOS hosts release the reservation (`"none"`). Desktop viewports
 * place traffic lights over the open sidebar (`"sidebar"`) or shift them into the titlebar when
 * the sidebar is collapsed or rendered as a drawer (`"titlebar"`).
 */
export const resolveMacTrafficLightPlacement = (
  platform: ShellPlatform,
  breakpoint: ShellBreakpoint,
  sidebarOpen: boolean,
  isFullscreen: boolean
): MacTrafficLightPlacement => {
  if (platform !== "mac-desktop" || isFullscreen) {
    return "none";
  }
  const isDesktop = breakpoint === "expanded" || breakpoint === "wide";
  if (isDesktop && sidebarOpen) {
    return "sidebar";
  }
  return "titlebar";
};
