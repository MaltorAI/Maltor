import type { DesktopOpenTarget } from "@maltor/contract";

import type { SettingsTab } from "@/features/settings";
import { extractTargetBasename } from "@/lib/platform";

export type NotificationRouteAction =
  | { readonly kind: "settings"; readonly tab: SettingsTab }
  | { readonly kind: "workspace" };

export type OpenTargetAction =
  | {
      readonly kind: "open-path";
      readonly filePath: string;
      readonly basename: string;
    }
  | { readonly kind: "settings"; readonly tab: SettingsTab }
  | { readonly kind: "workspace"; readonly toastTitle?: string };

const hasControlChar = (value: string): boolean => {
  for (const char of value) {
    const code = char.codePointAt(0);
    if (code !== undefined && (code <= 0x1f || code === 0x7f)) {
      return true;
    }
  }
  return false;
};

const resolveSettingsTab = (segment: string | undefined): SettingsTab => {
  if (
    segment === "appearance" ||
    segment === "typography" ||
    segment === "hosts" ||
    segment === "keybindings"
  ) {
    return segment;
  }
  return "appearance";
};

/** Validates and classifies an internal route delivered by an OS notification click. */
export const parseNotificationRoute = (
  rawRoute: string
): NotificationRouteAction | null => {
  if (
    !rawRoute.startsWith("/") ||
    rawRoute.startsWith("//") ||
    rawRoute.startsWith("/\\") ||
    hasControlChar(rawRoute)
  ) {
    return null;
  }
  const pathname = rawRoute.split(/[?#]/u)[0] ?? "/";
  if (pathname === "/settings" || pathname.startsWith("/settings/")) {
    const segment = pathname
      .slice("/settings".length)
      .replace(/^\/+/u, "")
      .split("/")[0]
      ?.toLowerCase();
    return {
      kind: "settings",
      tab: resolveSettingsTab(
        segment === undefined || segment.length === 0 ? undefined : segment
      ),
    };
  }
  return { kind: "workspace" };
};

/** Classifies a deep-link URL or file path delivered by the desktop shell `onOpenTarget`. */
export const parseOpenTargetAction = (
  target: DesktopOpenTarget
): OpenTargetAction | null => {
  if (target.kind === "path") {
    const trimmedPath = target.filePath.trim();
    if (trimmedPath.length === 0) {
      return null;
    }
    return {
      kind: "open-path",
      filePath: trimmedPath,
      basename: extractTargetBasename(trimmedPath),
    };
  }

  try {
    const parsed = new URL(target.url);
    if (parsed.protocol !== "maltor:") {
      return null;
    }
    const segments = [parsed.hostname, ...parsed.pathname.split("/")].filter(
      Boolean
    );
    const primary = segments[0]?.toLowerCase();
    if (primary === "settings") {
      return {
        kind: "settings",
        tab: resolveSettingsTab(segments[1]?.toLowerCase()),
      };
    }
    if (primary === "workspace" || primary === undefined) {
      return { kind: "workspace" };
    }
    return {
      kind: "workspace",
      toastTitle: target.url,
    };
  } catch {
    return null;
  }
};
