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
import { CompactShell } from "@maltor/ui/layouts/compact-shell";
import type { ShellChrome } from "@maltor/ui/layouts/workspace-shell";
import { WorkspaceShell } from "@maltor/ui/layouts/workspace-shell";
import { Outlet, useNavigate } from "@tanstack/react-router";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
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
  formatAppWindowTitle,
  parseNotificationRoute,
  parseOpenTargetAction,
  shouldEnableWebShortcut,
} from "@/lib/desktop-shell-routing";
import { isMacPlatform, isWindowsPlatform } from "@/lib/platform";
import { formatAppShortcut, useAppShortcut } from "@/lib/shortcuts";

const COMPACT_MEDIA_QUERY = "(max-width: 767px)";
const DESKTOP_OPEN_TARGET_TOAST_ID = "maltor-desktop-open-target";
const DESKTOP_OPEN_TARGET_TOAST_TIMEOUT_MS = 3000;
const MAX_DOCUMENT_FILENAME_LENGTH = 4096;

const resolveAppChrome = (): ShellChrome => {
  const desktopBridge = globalThis.window?.__MALTOR_DESKTOP__;
  if (desktopBridge === undefined) {
    return "web";
  }
  if (isMacPlatform(desktopBridge.platform)) {
    return "mac-desktop";
  }
  if (isWindowsPlatform(desktopBridge.platform)) {
    return "windows-desktop";
  }
  return "linux-desktop";
};

const isWebShortcutEnabled = (): boolean =>
  shouldEnableWebShortcut(globalThis.window?.__MALTOR_DESKTOP__?.platform);

const focusWorkspaceSurface = (): void => {
  if (globalThis.document === undefined) {
    return;
  }
  const target = globalThis.document.querySelector<HTMLElement>(
    '[data-testid="workspace-page"] textarea, [data-testid="workspace-page"] input, [data-testid="workspace-page"]'
  );
  target?.focus();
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
  readonly onNewThread: () => void;
}

const useShellShortcuts = ({
  isCompact,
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
  const mobileInspectOpen = useWorkspaceLayoutStore(
    (state) => state.mobileInspectOpen
  );
  const setMobileInspectOpen = useWorkspaceLayoutStore(
    (state) => state.setMobileInspectOpen
  );

  const handleToggleInspect = useCallback((): void => {
    if (isCompact) {
      setMobileInspectOpen(!mobileInspectOpen);
      return;
    }
    toggleInspect();
  }, [isCompact, mobileInspectOpen, setMobileInspectOpen, toggleInspect]);

  const handleToggleTerminal = useCallback((): void => {
    if (!isCompact) {
      toggleTerminal();
    }
  }, [isCompact, toggleTerminal]);

  const handleSwapPanes = useCallback((): void => {
    if (!isCompact) {
      toggleSwapped();
    }
  }, [isCompact, toggleSwapped]);

  useEffect(() => {
    const bridge = globalThis.window?.__MALTOR_DESKTOP__;
    if (bridge === undefined) {
      return () => {
        // Web shell has no native application menu shell commands.
      };
    }
    return bridge.onShellCommand((command) => {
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
          handleToggleInspect();
          break;
        }
        case "toggle-terminal": {
          handleToggleTerminal();
          break;
        }
        case "swap-panes": {
          handleSwapPanes();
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
    });
  }, [
    handleSwapPanes,
    handleToggleInspect,
    handleToggleTerminal,
    onNewThread,
    openSettings,
    toggleSidebar,
  ]);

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

  useAppShortcut("toggleTerminal", handleToggleTerminal, {
    enabled: isWebShortcutEnabled,
  });

  useAppShortcut("toggleInspect", handleToggleInspect, {
    enabled: isWebShortcutEnabled,
  });

  useAppShortcut("swapPanes", handleSwapPanes, {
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

  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>("appearance");
  const [representedFilename, setRepresentedFilename] = useState("");
  const lastDocumentStateKeyRef = useRef<string | null>(null);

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

  const focusWorkspaceRoute = useCallback((): void => {
    setSettingsOpen(false);
    setMobileNavOpen(false);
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
    isCompact,
    onNewThread: focusWorkspaceRoute,
    openSettings,
    settingsOpen,
    toggleSidebar,
  });

  useEffect(() => {
    const bridge = globalThis.window?.__MALTOR_DESKTOP__;
    if (bridge === undefined) {
      return () => {
        // Web shell has no native notification click or OS open-target channel.
      };
    }
    const unsubscribeNotification = bridge.onNotificationClick((payload) => {
      if (payload.route !== undefined) {
        handleInternalRoute(payload.route);
      }
    });
    const unsubscribeOpenTarget = bridge.onOpenTarget(handleOpenTarget);
    // Establish live renderer -> main quit-guard seam (DI-03); Wave 3 active runs toggle true.
    bridge.reportBeforeQuitStatus({ hasBlockingWork: false });
    return () => {
      unsubscribeNotification();
      unsubscribeOpenTarget();
      bridge.reportBeforeQuitStatus({ hasBlockingWork: false });
    };
  }, [handleInternalRoute, handleOpenTarget]);

  const activeHostLabel = activeLive?.label ?? null;
  const documentEdited = false;
  const workspaceTitle = activeHostLabel ?? t("workspace.title");

  useEffect(() => {
    const nextTitle = formatAppWindowTitle(
      activeHostLabel,
      representedFilename,
      documentEdited
    );
    if (
      globalThis.document !== undefined &&
      globalThis.document.title !== nextTitle
    ) {
      globalThis.document.title = nextTitle;
    }

    const bridge = globalThis.window?.__MALTOR_DESKTOP__;
    if (bridge === undefined) {
      return;
    }
    // On macOS, representedFilename drives the native proxy icon (must be a real path or empty);
    // on Win/Linux, formatNonMacDocumentTitle derives the OS window title from representedFilename.
    const nextFilename = (
      isMacPlatform(bridge.platform)
        ? representedFilename
        : representedFilename || (activeHostLabel ?? "")
    ).slice(0, MAX_DOCUMENT_FILENAME_LENGTH);
    const nextKey = `${nextFilename}:${String(documentEdited)}`;
    if (lastDocumentStateKeyRef.current === nextKey) {
      return;
    }
    lastDocumentStateKeyRef.current = nextKey;
    const syncDocumentState = async (): Promise<void> => {
      try {
        await bridge.setDocumentState({
          representedFilename: nextFilename,
          documentEdited,
        });
      } catch {
        if (lastDocumentStateKeyRef.current === nextKey) {
          lastDocumentStateKeyRef.current = null;
        }
      }
    };
    void syncDocumentState();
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
