import { Settings01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import type { HostId } from "@maltor/contract";
import { Button } from "@maltor/ui/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@maltor/ui/components/ui/tooltip";
import { CompactShell } from "@maltor/ui/layouts/compact-shell";
import type { ShellChrome } from "@maltor/ui/layouts/workspace-shell";
import { WorkspaceShell } from "@maltor/ui/layouts/workspace-shell";
import { Outlet } from "@tanstack/react-router";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";

import {
  AddHostDialog,
  HostList,
  HostTelemetryPanel,
  useHostLiveState,
  useHostPool,
  useHostPoolSnapshot,
} from "@/features/hosts";
import type { SettingsTab } from "@/features/settings";
import { SettingsDialog } from "@/features/settings";
import {
  useWorkspaceLayoutStore,
  WorkspaceSidebarSkeleton,
} from "@/features/workspace";
import { formatAppShortcut, useAppShortcut } from "@/lib/shortcuts";

const COMPACT_MEDIA_QUERY = "(max-width: 767px)";

const resolveAppChrome = (): ShellChrome => {
  const desktopBridge = globalThis.window?.__MALTOR_DESKTOP__;
  if (desktopBridge === undefined) {
    return "web";
  }
  return desktopBridge.platform === "darwin"
    ? "mac-desktop"
    : "win-linux-desktop";
};

export const subscribeCompactViewport = (
  onStoreChange: () => void
): (() => void) => {
  if (
    globalThis.window === undefined ||
    typeof globalThis.window.matchMedia !== "function"
  ) {
    return () => {
      // No-op outside browser environments.
    };
  }
  const media = globalThis.window.matchMedia(COMPACT_MEDIA_QUERY);
  media.addEventListener("change", onStoreChange);
  return () => {
    media.removeEventListener("change", onStoreChange);
  };
};

export const getCompactViewportSnapshot = (): boolean => {
  if (
    globalThis.window === undefined ||
    typeof globalThis.window.matchMedia !== "function"
  ) {
    return false;
  }
  return globalThis.window.matchMedia(COMPACT_MEDIA_QUERY).matches;
};

export const getCompactViewportServerSnapshot = (): boolean => false;

const useDesktopFullscreen = (): boolean => {
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    const bridge = globalThis.window?.__MALTOR_DESKTOP__;
    if (bridge === undefined) {
      return () => {
        // Web shell has no native fullscreen chrome reservation.
      };
    }
    let active = true;
    const loadInitial = async (): Promise<void> => {
      try {
        const current = await bridge.getFullscreenState();
        if (active) {
          setIsFullscreen(current);
        }
      } catch {
        // Ignore bridge read failures during early shutdown.
      }
    };
    void loadInitial();
    const unsubscribe = bridge.onFullscreenChange((nextFullscreen) => {
      setIsFullscreen(nextFullscreen);
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  return isFullscreen;
};

interface UseShellShortcutsOptions {
  readonly isCompact: boolean;
  readonly settingsOpen: boolean;
  readonly openSettings: (tab?: SettingsTab) => void;
  readonly toggleSidebar: () => void;
}

const useShellShortcuts = ({
  isCompact,
  settingsOpen,
  openSettings,
  toggleSidebar,
}: UseShellShortcutsOptions): void => {
  const toggleInspect = useWorkspaceLayoutStore((state) => state.toggleInspect);
  const toggleTerminal = useWorkspaceLayoutStore(
    (state) => state.toggleTerminal
  );
  const toggleSwapped = useWorkspaceLayoutStore((state) => state.toggleSwapped);
  const mobileInspectOpen = useWorkspaceLayoutStore(
    (state) => state.mobileInspectOpen
  );
  const setMobileInspectOpen = useWorkspaceLayoutStore(
    (state) => state.setMobileInspectOpen
  );

  useEffect(() => {
    const bridge = globalThis.window?.__MALTOR_DESKTOP__;
    if (bridge === undefined) {
      return () => {
        // Web shell has no native application menu shell commands.
      };
    }
    return bridge.onShellCommand((command) => {
      if (command === "open-settings") {
        openSettings("appearance");
      }
    });
  }, [openSettings]);

  useAppShortcut(
    "openSettings",
    () => {
      if (!settingsOpen) {
        openSettings("appearance");
      }
    },
    {
      // On macOS Desktop, `Maltor -> Settings…` (`Cmd+,`) in the native menu bar is the single owner.
      enabled: () =>
        globalThis.window?.__MALTOR_DESKTOP__?.platform !== "darwin",
    }
  );

  useAppShortcut("toggleSidebar", toggleSidebar);

  useAppShortcut("toggleTerminal", () => {
    if (!isCompact) {
      toggleTerminal();
    }
  });

  useAppShortcut("toggleInspect", () => {
    if (isCompact) {
      setMobileInspectOpen(!mobileInspectOpen);
      return;
    }
    toggleInspect();
  });

  useAppShortcut("swapPanes", () => {
    if (!isCompact) {
      toggleSwapped();
    }
  });
};

export const AppLayout = () => {
  const { t } = useTranslation();
  const pool = useHostPool();
  const snapshot = useHostPoolSnapshot();
  const { activeHostId } = snapshot;
  const activeLive = useHostLiveState(activeHostId);

  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>("appearance");

  const sidebarOpen = useWorkspaceLayoutStore((state) => state.sidebarOpen);
  const setSidebarOpen = useWorkspaceLayoutStore(
    (state) => state.setSidebarOpen
  );
  const toggleSidebarOpen = useWorkspaceLayoutStore(
    (state) => state.toggleSidebarOpen
  );
  const mobileInspectOpen = useWorkspaceLayoutStore(
    (state) => state.mobileInspectOpen
  );
  const setMobileInspectOpen = useWorkspaceLayoutStore(
    (state) => state.setMobileInspectOpen
  );

  const isCompact = useSyncExternalStore(
    subscribeCompactViewport,
    getCompactViewportSnapshot,
    getCompactViewportServerSnapshot
  );

  const chrome = resolveAppChrome();
  const isFullscreen = useDesktopFullscreen();

  const openSettings = useCallback((tab: SettingsTab = "appearance"): void => {
    setSettingsTab(tab);
    setSettingsOpen(true);
    setMobileNavOpen(false);
  }, []);

  const toggleSidebar = useCallback((): void => {
    if (isCompact) {
      setMobileNavOpen((prev) => !prev);
      return;
    }
    toggleSidebarOpen();
  }, [isCompact, toggleSidebarOpen]);

  useShellShortcuts({
    isCompact,
    openSettings,
    settingsOpen,
    toggleSidebar,
  });

  const workspaceTitle = activeLive?.label ?? t("workspace.title");

  useEffect(() => {
    if (globalThis.document !== undefined) {
      globalThis.document.title =
        activeLive === null ? "Maltor" : `${activeLive.label} — Maltor`;
    }
  }, [activeLive]);

  const handleSelectHost = (hostId: HostId) => {
    pool.setActiveHost(hostId);
  };

  const handleRemoveHost = (hostId: HostId) => {
    pool.removeHost(hostId);
  };

  const sidebarContent = (
    <WorkspaceSidebarSkeleton
      hostLabel={activeLive?.label ?? null}
      hostState={activeLive?.state ?? "offline"}
      onOpenHosts={() => {
        openSettings("hosts");
      }}
      onOpenSettings={() => {
        openSettings("appearance");
      }}
    />
  );

  const hostsSectionSlot = (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-foreground text-sm font-medium">
          {t("app.hostsHeading")} ({snapshot.hostIds.length})
        </span>
        <AddHostDialog />
      </div>
      {snapshot.hostIds.length === 0 ? (
        <p className="text-muted-foreground text-xs">
          {t("app.noActiveHostHint")}
        </p>
      ) : (
        <HostList
          activeHostId={activeHostId}
          hostIds={snapshot.hostIds}
          onRemoveHost={handleRemoveHost}
          onSelectHost={handleSelectHost}
        />
      )}
      {activeHostId === null ? null : (
        <HostTelemetryPanel hostId={activeHostId} />
      )}
    </div>
  );

  const overlays = (
    <SettingsDialog
      hostsSlot={hostsSectionSlot}
      initialTab={settingsTab}
      onOpenChange={setSettingsOpen}
      open={settingsOpen}
    />
  );

  if (isCompact) {
    return (
      <CompactShell
        headerActions={
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  aria-label={t("settings.title")}
                  data-testid="mobile-settings-trigger"
                  onClick={() => {
                    openSettings("appearance");
                  }}
                  size="icon-sm"
                  type="button"
                  variant="ghost"
                >
                  <HugeiconsIcon
                    aria-hidden="true"
                    icon={Settings01Icon}
                    strokeWidth={1.75}
                  />
                </Button>
              }
            />
            <TooltipContent>{t("settings.title")}</TooltipContent>
          </Tooltip>
        }
        headerTitle={
          <h1
            className="text-foreground truncate text-sm font-semibold"
            data-testid="workspace-header-title"
          >
            {workspaceTitle}
          </h1>
        }
        inspect={
          <div
            className="bg-background flex min-h-0 flex-1"
            data-testid="workspace-inspect-pane"
          />
        }
        inspectOpen={mobileInspectOpen}
        inspectTitle={t("workspace.inspectTitle")}
        onInspectOpenChange={setMobileInspectOpen}
        onSidebarOpenChange={setMobileNavOpen}
        overlays={overlays}
        sidebar={sidebarContent}
        sidebarOpen={mobileNavOpen}
        sidebarTitle={t("app.title")}
      >
        <Outlet />
      </CompactShell>
    );
  }

  return (
    <WorkspaceShell
      chrome={chrome}
      headlessStage
      isFullscreen={isFullscreen}
      onSidebarOpenChange={setSidebarOpen}
      overlays={overlays}
      resizeSidebarLabel={t("app.resizeSidebar")}
      sidebar={sidebarContent}
      sidebarHeader={
        <span className="text-sidebar-foreground/90 truncate text-sm leading-none font-semibold tracking-[-0.01em]">
          {t("app.title")}
        </span>
      }
      sidebarLabel={t("app.title")}
      sidebarOpen={sidebarOpen}
      toggleSidebarLabel={
        sidebarOpen ? t("app.collapseSidebar") : t("app.expandSidebar")
      }
      toggleSidebarShortcut={formatAppShortcut("toggleSidebar")}
    >
      <Outlet />
    </WorkspaceShell>
  );
};
