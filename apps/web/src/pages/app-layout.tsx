import { Settings01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import type { DesktopOpenTarget, HostId } from "@maltor/contract";
import { Button } from "@maltor/ui/components/ui/button";
import { toast } from "@maltor/ui/components/ui/toast";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@maltor/ui/components/ui/tooltip";
import type { ShellLayoutMode } from "@maltor/ui/layouts/workspace-shell";
import { WorkspaceShell } from "@maltor/ui/layouts/workspace-shell";
import { Outlet, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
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
import {
  parseNotificationRoute,
  parseOpenTargetAction,
} from "@/lib/desktop-shell-routing";
import {
  getHostShellCapabilities,
  subscribeDesktopShellBindings,
  syncHostDocumentTitle,
  useHostFullscreen,
} from "@/lib/platform";
import { formatAppShortcut, useAppShortcut } from "@/lib/shortcuts";

const DESKTOP_OPEN_TARGET_TOAST_ID = "maltor-desktop-open-target";
const DESKTOP_OPEN_TARGET_TOAST_TIMEOUT_MS = 3000;

const isWebShortcutEnabled = (): boolean =>
  !getHostShellCapabilities().menuOwnsWorkspaceShortcuts;

const focusWorkspaceSurface = (): void => {
  if (globalThis.document === undefined) {
    return;
  }
  const target = globalThis.document.querySelector<HTMLElement>(
    '[data-testid="workspace-page"] textarea, [data-testid="workspace-page"] input, [data-testid="workspace-page"]'
  );
  target?.focus();
};

interface UseShellShortcutsOptions {
  readonly settingsOpen: boolean;
  readonly openSettings: (tab?: SettingsTab) => void;
  readonly toggleSidebar: () => void;
  readonly onNewThread: () => void;
}

const useShellShortcuts = ({
  settingsOpen,
  openSettings,
  toggleSidebar,
  onNewThread,
}: UseShellShortcutsOptions): void => {
  const toggleInspect = useWorkspaceLayoutStore((state) => state.toggleInspect);
  const toggleTerminal = useWorkspaceLayoutStore(
    (state) => state.toggleTerminal
  );
  const toggleSwapped = useWorkspaceLayoutStore((state) => state.toggleSwapped);

  useEffect(
    () =>
      subscribeDesktopShellBindings({
        onShellCommand: (command) => {
          switch (command) {
            case "open-settings": {
              openSettings("appearance");
              break;
            }
            case "toggle-sidebar": {
              toggleSidebar();
              break;
            }
            case "toggle-inspect": {
              toggleInspect();
              break;
            }
            case "toggle-terminal": {
              toggleTerminal();
              break;
            }
            case "swap-panes": {
              toggleSwapped();
              break;
            }
            case "new-thread": {
              onNewThread();
              break;
            }
            default: {
              command satisfies never;
              break;
            }
          }
        },
      }),
    [
      onNewThread,
      openSettings,
      toggleInspect,
      toggleSidebar,
      toggleSwapped,
      toggleTerminal,
    ]
  );

  // On macOS Desktop, native menu bar accelerators are the single owner of workspace Cmd+* shortcuts (NM-05).
  useAppShortcut(
    "openSettings",
    () => {
      if (!settingsOpen) {
        openSettings("appearance");
      }
    },
    { enabled: isWebShortcutEnabled }
  );

  useAppShortcut("toggleSidebar", toggleSidebar, {
    enabled: isWebShortcutEnabled,
  });

  useAppShortcut("toggleTerminal", toggleTerminal, {
    enabled: isWebShortcutEnabled,
  });

  useAppShortcut("toggleInspect", toggleInspect, {
    enabled: isWebShortcutEnabled,
  });

  useAppShortcut("swapPanes", toggleSwapped, {
    enabled: isWebShortcutEnabled,
  });
};

export const AppLayout = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const pool = useHostPool();
  const snapshot = useHostPoolSnapshot();
  const { activeHostId } = snapshot;
  const activeLive = useHostLiveState(activeHostId);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>("appearance");
  const [representedFilename, setRepresentedFilename] = useState("");

  const sidebarOpen = useWorkspaceLayoutStore((state) => state.sidebarOpen);
  const setSidebarOpen = useWorkspaceLayoutStore(
    (state) => state.setSidebarOpen
  );
  const toggleSidebarOpen = useWorkspaceLayoutStore(
    (state) => state.toggleSidebarOpen
  );

  const host = getHostShellCapabilities();
  const isFullscreen = useHostFullscreen();

  const openSettings = useCallback(
    (tab: SettingsTab = "appearance"): void => {
      setSettingsTab(tab);
      setSettingsOpen(true);
      if (
        globalThis.window !== undefined &&
        typeof globalThis.window.matchMedia === "function" &&
        globalThis.window.matchMedia("(max-width: 1023px)").matches
      ) {
        setSidebarOpen(false);
      }
    },
    [setSidebarOpen]
  );

  const handleLayoutModeChange = useCallback(
    (mode: ShellLayoutMode): void => {
      if (mode !== "docked") {
        setSidebarOpen(false);
      }
    },
    [setSidebarOpen]
  );

  const focusWorkspaceRoute = useCallback((): void => {
    setSettingsOpen(false);
    void navigate({ to: "/" });
    focusWorkspaceSurface();
  }, [navigate]);

  const handleInternalRoute = useCallback(
    (rawRoute: string): void => {
      const action = parseNotificationRoute(rawRoute);
      if (action === null) {
        return;
      }
      if (action.kind === "settings") {
        openSettings(action.tab);
        return;
      }
      focusWorkspaceRoute();
    },
    [focusWorkspaceRoute, openSettings]
  );

  const handleOpenTarget = useCallback(
    (target: DesktopOpenTarget): void => {
      const action = parseOpenTargetAction(target);
      if (action === null) {
        return;
      }
      if (action.kind === "open-path") {
        setRepresentedFilename(action.filePath);
        focusWorkspaceRoute();
        toast.add({
          id: DESKTOP_OPEN_TARGET_TOAST_ID,
          title: action.basename,
          timeout: DESKTOP_OPEN_TARGET_TOAST_TIMEOUT_MS,
        });
        return;
      }
      if (action.kind === "settings") {
        openSettings(action.tab);
        return;
      }
      focusWorkspaceRoute();
      if (action.toastTitle !== undefined) {
        toast.add({
          id: DESKTOP_OPEN_TARGET_TOAST_ID,
          title: action.toastTitle,
          timeout: DESKTOP_OPEN_TARGET_TOAST_TIMEOUT_MS,
        });
      }
    },
    [focusWorkspaceRoute, openSettings]
  );

  useShellShortcuts({
    onNewThread: focusWorkspaceRoute,
    openSettings,
    settingsOpen,
    toggleSidebar: toggleSidebarOpen,
  });

  useEffect(
    () =>
      subscribeDesktopShellBindings({
        hasBlockingWork: false,
        onNotificationClick: (payload) => {
          if (payload.route !== undefined) {
            handleInternalRoute(payload.route);
          }
        },
        onOpenTarget: handleOpenTarget,
      }),
    [handleInternalRoute, handleOpenTarget]
  );

  const activeHostLabel = activeLive?.label ?? null;
  const documentEdited = false;

  useEffect(() => {
    syncHostDocumentTitle({
      documentEdited,
      hostLabel: activeHostLabel,
      representedFilename,
    });
  }, [activeHostLabel, documentEdited, representedFilename]);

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

  const compactSettingsButton = (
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
  );

  return (
    <WorkspaceShell
      allowCompact={host.allowCompact}
      compactHeaderActions={compactSettingsButton}
      draggableTitlebar={host.draggableTitlebar}
      headlessStage
      isFullscreen={isFullscreen}
      onLayoutModeChange={handleLayoutModeChange}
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
      titlebarInset={host.titlebarInset}
      toggleSidebarLabel={
        sidebarOpen ? t("app.collapseSidebar") : t("app.expandSidebar")
      }
      toggleSidebarShortcut={formatAppShortcut("toggleSidebar")}
    >
      <Outlet />
    </WorkspaceShell>
  );
};
