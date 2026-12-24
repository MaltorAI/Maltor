import {
  LanguagesIcon,
  PencilEdit02Icon,
  ServerStack01Icon,
  Settings01Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import type { HostId, ProjectId } from "@maltor/contract";
import { IconButton } from "@maltor/ui/components/icon-button";
import { Badge } from "@maltor/ui/components/ui/badge";
import { Button } from "@maltor/ui/components/ui/button";
import { CompactShell } from "@maltor/ui/layouts/compact-shell";
import type { ShellChrome } from "@maltor/ui/layouts/workspace-shell";
import { WorkspaceShell } from "@maltor/ui/layouts/workspace-shell";
import { themeStore } from "@maltor/ui/theme";
import { Outlet, useNavigate, useRouterState } from "@tanstack/react-router";
import type { ReactNode } from "react";
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import { useTranslation } from "react-i18next";

import type { HostLiveState } from "@/features/hosts";
import {
  AddHostDialog,
  ConnectionStatusBadge,
  HostList,
  useHostLiveState,
  useHostPool,
  useHostPoolSnapshot,
} from "@/features/hosts";
import type { SettingsTab } from "@/features/settings";
import { SettingsDialog } from "@/features/settings";
import type {
  WorkspaceController,
  WorkspaceHostTransport,
} from "@/features/workspace";
import {
  NewThreadDialog,
  useWorkspaceController,
  WorkspaceInspectPane,
  WorkspaceSidebarNav,
} from "@/features/workspace";
import type { SupportedLanguage } from "@/i18n";
import { setAppLanguage } from "@/i18n";
import { formatAppShortcut, useAppShortcut } from "@/lib/shortcuts";
import { WorkspaceRouteContext } from "@/pages/workspace-context";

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

const subscribeCompactViewport = (onStoreChange: () => void): (() => void) => {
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

const getCompactViewportSnapshot = (): boolean => {
  if (
    globalThis.window === undefined ||
    typeof globalThis.window.matchMedia !== "function"
  ) {
    return false;
  }
  return globalThis.window.matchMedia(COMPACT_MEDIA_QUERY).matches;
};

const getCompactViewportServerSnapshot = (): boolean => false;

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

const resolveHeaderTitle = (options: {
  readonly isDiagnosticsRoute: boolean;
  readonly activeHostLabel: string | null;
  readonly activeThreadTitle: string | null;
  readonly diagnosticsLabel: string;
  readonly workspaceLabel: string;
}): string => {
  if (options.isDiagnosticsRoute) {
    return options.activeHostLabel === null
      ? options.diagnosticsLabel
      : `${options.activeHostLabel} · ${options.diagnosticsLabel}`;
  }
  return options.activeThreadTitle ?? options.workspaceLabel;
};

interface UseAppShellShortcutsOptions {
  readonly isCompact: boolean;
  readonly isDiagnosticsRoute: boolean;
  readonly settingsOpen: boolean;
  readonly transport: WorkspaceHostTransport | null;
  readonly controller: WorkspaceController;
  readonly openSettings: (tab?: SettingsTab) => void;
  readonly openNewThread: (projectId: ProjectId | null) => void;
  readonly toggleSidebar: () => void;
}

const useAppShellShortcuts = ({
  isCompact,
  isDiagnosticsRoute,
  settingsOpen,
  transport,
  controller,
  openSettings,
  openNewThread,
  toggleSidebar,
}: UseAppShellShortcutsOptions): void => {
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

  useAppShortcut("openSettings", () => {
    if (!settingsOpen) {
      openSettings("appearance");
    }
  });

  useAppShortcut("toggleSidebar", toggleSidebar);

  useAppShortcut("newThread", () => {
    if (transport?.isConnected === true) {
      openNewThread(controller.projects[0]?.id ?? null);
    }
  });

  useAppShortcut("toggleTerminal", () => {
    if (!isCompact && !isDiagnosticsRoute && transport !== null) {
      controller.toggleTerminal();
    }
  });

  useAppShortcut("toggleInspect", () => {
    if (!isDiagnosticsRoute && transport !== null) {
      if (isCompact) {
        controller.setMobileInspectOpen(!controller.mobileInspectOpen);
        return;
      }
      controller.toggleInspect();
    }
  });

  useAppShortcut("swapPanes", () => {
    if (!isCompact && !isDiagnosticsRoute && transport !== null) {
      controller.toggleSwapped();
    }
  });
};

interface HostHeaderTriggerProps {
  readonly activeLive: HostLiveState | null;
  readonly onOpenHosts: () => void;
}

const HostHeaderTrigger = ({
  activeLive,
  onOpenHosts,
}: HostHeaderTriggerProps) => {
  const { t } = useTranslation();

  return (
    <div className="border-sidebar-border bg-background/60 flex items-center justify-between gap-1.5 rounded-lg border px-2 py-1.5">
      <button
        className="focus-ring flex min-w-0 flex-1 items-center gap-2 rounded text-left outline-none"
        data-testid="sidebar-host-trigger"
        onClick={onOpenHosts}
        type="button"
      >
        <HugeiconsIcon
          aria-hidden="true"
          className="text-muted-foreground size-4 shrink-0"
          icon={ServerStack01Icon}
          strokeWidth={1.75}
        />
        <span className="text-sidebar-foreground min-w-0 flex-1 truncate text-xs font-medium">
          {activeLive === null ? t("app.noActiveHost") : activeLive.label}
        </span>
      </button>
      {activeLive === null ? (
        <Badge variant="outline">0</Badge>
      ) : (
        <ConnectionStatusBadge state={activeLive.state} />
      )}
    </div>
  );
};

interface DiagnosticsHeaderActionsProps {
  readonly onBackToWorkspace: () => void;
  readonly onToggleLanguage: () => void;
}

const DiagnosticsHeaderActions = ({
  onBackToWorkspace,
  onToggleLanguage,
}: DiagnosticsHeaderActionsProps) => {
  const { t, i18n } = useTranslation();

  return (
    <>
      <Button
        onClick={onBackToWorkspace}
        size="sm"
        type="button"
        variant="outline"
      >
        {t("workspace.backToWorkspace")}
      </Button>
      <Button
        data-testid="language-toggle"
        onClick={onToggleLanguage}
        size="sm"
        type="button"
        variant="outline"
      >
        <HugeiconsIcon
          aria-hidden="true"
          data-icon="inline-start"
          icon={LanguagesIcon}
          strokeWidth={1.75}
        />
        {i18n.language === "zh-CN" ? "中文" : "EN"}
      </Button>
    </>
  );
};

interface AppOverlaysProps {
  readonly activeHostId: HostId | null;
  readonly hostIds: readonly HostId[];
  readonly controller: WorkspaceController;
  readonly isDiagnosticsRoute: boolean;
  readonly settingsOpen: boolean;
  readonly settingsTab: SettingsTab;
  readonly newThreadOpen: boolean;
  readonly newThreadProjectId: ProjectId | null;
  readonly newThreadSessionKey: number;
  readonly onSelectHost: (hostId: HostId) => void;
  readonly onRemoveHost: (hostId: HostId) => void;
  readonly onSettingsOpenChange: (open: boolean) => void;
  readonly onNewThreadOpenChange: (open: boolean) => void;
  readonly onNavigate: (to: "/" | "/diagnostics") => void;
  readonly onCloseMobileNav: () => void;
}

const AppOverlays = ({
  activeHostId,
  hostIds,
  controller,
  isDiagnosticsRoute,
  settingsOpen,
  settingsTab,
  newThreadOpen,
  newThreadProjectId,
  newThreadSessionKey,
  onSelectHost,
  onRemoveHost,
  onSettingsOpenChange,
  onNewThreadOpenChange,
  onNavigate,
  onCloseMobileNav,
}: AppOverlaysProps) => {
  const { t } = useTranslation();

  return (
    <>
      <SettingsDialog
        hostsSlot={
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-foreground text-xs font-medium">
                {t("app.hostsHeading")} ({hostIds.length})
              </span>
              <AddHostDialog />
            </div>
            {hostIds.length === 0 ? (
              <p className="text-muted-foreground text-xs">
                {t("app.noActiveHostHint")}
              </p>
            ) : (
              <HostList
                activeHostId={activeHostId}
                hostIds={hostIds}
                onRemoveHost={onRemoveHost}
                onSelectHost={onSelectHost}
              />
            )}
          </div>
        }
        initialTab={settingsTab}
        onOpenChange={onSettingsOpenChange}
        onOpenDiagnostics={() => {
          onNavigate("/diagnostics");
        }}
        open={settingsOpen}
      />
      <NewThreadDialog
        defaultProjectId={newThreadProjectId}
        isSubmitting={controller.isCreatingThread}
        key={newThreadSessionKey}
        onCreateThread={async (input) => {
          const created = await controller.createThread(input);
          if (isDiagnosticsRoute) {
            onNavigate("/");
          }
          onCloseMobileNav();
          return created;
        }}
        onOpenChange={onNewThreadOpenChange}
        open={newThreadOpen}
        projects={controller.projects}
      />
    </>
  );
};

export const AppLayout = () => {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const pathname = useRouterState({
    select: (state) => state.location.pathname,
  });
  const isDiagnosticsRoute = pathname.startsWith("/diagnostics");

  const pool = useHostPool();
  const snapshot = useHostPoolSnapshot();
  const { activeHostId } = snapshot;
  const activeLive = useHostLiveState(activeHostId);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>("appearance");
  const [newThreadOpen, setNewThreadOpen] = useState(false);
  const [newThreadProjectId, setNewThreadProjectId] =
    useState<ProjectId | null>(null);
  const [newThreadSessionKey, setNewThreadSessionKey] = useState(0);

  const isCompact = useSyncExternalStore(
    subscribeCompactViewport,
    getCompactViewportSnapshot,
    getCompactViewportServerSnapshot
  );
  const theme = useSyncExternalStore(
    themeStore.subscribe,
    themeStore.getSnapshot
  );

  const chrome = resolveAppChrome();
  const isFullscreen = useDesktopFullscreen();
  const activeRpc =
    activeHostId === null ? undefined : pool.getRpcClient(activeHostId);

  const transport = useMemo<WorkspaceHostTransport | null>(() => {
    if (
      activeHostId === null ||
      activeLive === null ||
      activeRpc === undefined
    ) {
      return null;
    }
    return {
      hostId: activeHostId,
      hostLabel: activeLive.label,
      hostBaseUrl: activeLive.baseUrl,
      isConnected: activeLive.state === "connected",
      rpc: activeRpc,
      onThreadEvent: (listener) => pool.onThreadEvent(activeHostId, listener),
      onApprovalUpdated: (listener) =>
        pool.onApprovalUpdated(activeHostId, listener),
      onPtyOutput: (listener) => pool.onPtyOutput(activeHostId, listener),
    };
  }, [activeHostId, activeLive, activeRpc, pool]);

  const controller = useWorkspaceController(transport);

  const routeContextValue = useMemo(
    () => ({
      transport,
      controller,
      isCompact,
    }),
    [controller, isCompact, transport]
  );

  const navigateTo = useCallback(
    (to: "/" | "/diagnostics"): void => {
      // oxlint-disable-next-line typescript/no-floating-promises -- Router transition triggered by user action.
      navigate({ to });
    },
    [navigate]
  );

  const openSettings = useCallback((tab: SettingsTab = "appearance"): void => {
    setSettingsTab(tab);
    setSettingsOpen(true);
    setMobileNavOpen(false);
  }, []);

  const openNewThread = useCallback((projectId: ProjectId | null): void => {
    setNewThreadProjectId(projectId);
    setNewThreadSessionKey((prev) => prev + 1);
    setNewThreadOpen(true);
    setMobileNavOpen(false);
  }, []);

  const toggleSidebar = useCallback((): void => {
    if (isCompact) {
      setMobileNavOpen((prev) => !prev);
      return;
    }
    setSidebarOpen((prev) => !prev);
  }, [isCompact]);

  useAppShellShortcuts({
    controller,
    isCompact,
    isDiagnosticsRoute,
    openNewThread,
    openSettings,
    settingsOpen,
    toggleSidebar,
    transport,
  });

  const handleSelectHost = (hostId: HostId) => {
    pool.setActiveHost(hostId);
  };

  const handleRemoveHost = (hostId: HostId) => {
    pool.removeHost(hostId);
  };

  const handleToggleLanguage = () => {
    const nextLanguage: SupportedLanguage =
      i18n.language === "zh-CN" ? "en" : "zh-CN";
    // oxlint-disable-next-line typescript/no-floating-promises -- Synchronous in-memory i18next switch.
    setAppLanguage(nextLanguage);
  };

  const hostHeaderSlot = (
    <HostHeaderTrigger
      activeLive={activeLive}
      onOpenHosts={() => {
        openSettings("hosts");
      }}
    />
  );

  const sidebarContent = (
    <WorkspaceSidebarNav
      activeThreadId={controller.effectiveThreadId}
      hostHeaderSlot={hostHeaderSlot}
      isConnected={transport?.isConnected === true}
      isCreatingProject={controller.isCreatingProject}
      isDiagnosticsRoute={isDiagnosticsRoute}
      onCreateProject={async (input) => await controller.createProject(input)}
      onOpenNewThread={openNewThread}
      onOpenSettings={() => {
        openSettings("appearance");
      }}
      onSelectThread={(threadId) => {
        controller.selectThread(threadId);
        if (isDiagnosticsRoute) {
          navigateTo("/");
        }
        setMobileNavOpen(false);
      }}
      onToggleDiagnostics={() => {
        navigateTo(isDiagnosticsRoute ? "/" : "/diagnostics");
        setMobileNavOpen(false);
      }}
      pendingApprovalsCountByThreadId={
        controller.pendingApprovalsCountByThreadId
      }
      projects={controller.projects}
      threads={controller.threads}
    />
  );

  const workspaceTitle = resolveHeaderTitle({
    isDiagnosticsRoute,
    activeHostLabel: activeLive?.label ?? null,
    activeThreadTitle: controller.activeThread?.title ?? null,
    diagnosticsLabel: t("workspace.diagnosticsNav"),
    workspaceLabel: t("workspace.title"),
  });

  const headerTitle = (
    <div className="inline-flex min-w-0 items-center gap-2">
      <h1
        className="text-foreground truncate text-sm leading-none font-semibold"
        data-testid="workspace-header-title"
      >
        {workspaceTitle}
      </h1>
      {!isDiagnosticsRoute && controller.activeProject !== null ? (
        <Badge className="hidden md:inline-flex" variant="outline">
          {controller.activeProject.name}
        </Badge>
      ) : null}
    </div>
  );

  const overlays = (
    <AppOverlays
      activeHostId={activeHostId}
      controller={controller}
      hostIds={snapshot.hostIds}
      isDiagnosticsRoute={isDiagnosticsRoute}
      newThreadOpen={newThreadOpen}
      newThreadProjectId={newThreadProjectId}
      newThreadSessionKey={newThreadSessionKey}
      onCloseMobileNav={() => {
        setMobileNavOpen(false);
      }}
      onNavigate={navigateTo}
      onNewThreadOpenChange={setNewThreadOpen}
      onRemoveHost={handleRemoveHost}
      onSelectHost={handleSelectHost}
      onSettingsOpenChange={setSettingsOpen}
      settingsOpen={settingsOpen}
      settingsTab={settingsTab}
    />
  );

  const routeOutlet = (
    <WorkspaceRouteContext value={routeContextValue}>
      {isDiagnosticsRoute ? (
        <div className="min-h-0 flex-1 overflow-y-auto">
          <Outlet />
        </div>
      ) : (
        <Outlet />
      )}
    </WorkspaceRouteContext>
  );

  if (isCompact) {
    let mobileInspectNode: ReactNode;
    if (!isDiagnosticsRoute && transport !== null) {
      mobileInspectNode = controller.mobileInspectOpen ? (
        <WorkspaceInspectPane
          appearance={theme.resolvedTheme}
          approvals={controller.projected.allApprovals}
          codeThemeId={theme.codeThemeId}
          diffs={controller.projected.diffs}
          hostLabel={transport.hostLabel}
          onResolveApproval={(decision, id) => {
            controller.resolveApproval(decision, id);
          }}
          project={controller.activeProject}
          submittingApproval={controller.submittingApproval}
          thread={controller.activeThread}
        />
      ) : (
        <div />
      );
    }

    return (
      <CompactShell
        headerActions={
          <>
            <Button
              data-testid="language-toggle"
              onClick={handleToggleLanguage}
              size="sm"
              type="button"
              variant="ghost"
            >
              {i18n.language === "zh-CN" ? "中文" : "EN"}
            </Button>
            <IconButton
              data-testid="mobile-settings-trigger"
              icon={Settings01Icon}
              label={t("settings.title")}
              onClick={() => {
                openSettings("appearance");
              }}
              size="icon-sm"
            />
          </>
        }
        headerTitle={headerTitle}
        inspect={mobileInspectNode}
        inspectOpen={controller.mobileInspectOpen}
        inspectTitle={t("workspace.inspectTitle")}
        onInspectOpenChange={(open) => {
          controller.setMobileInspectOpen(open);
        }}
        onSidebarOpenChange={setMobileNavOpen}
        overlays={overlays}
        sidebar={sidebarContent}
        sidebarOpen={mobileNavOpen}
        sidebarTitle={t("app.title")}
      >
        {routeOutlet}
      </CompactShell>
    );
  }

  return (
    <WorkspaceShell
      chrome={chrome}
      collapsedSidebarActions={
        <IconButton
          data-testid="header-new-thread-trigger"
          disabled={transport?.isConnected !== true}
          icon={PencilEdit02Icon}
          label={t("workspace.newThread")}
          onClick={() => {
            openNewThread(controller.projects[0]?.id ?? null);
          }}
          shortcut={formatAppShortcut("newThread")}
          titlebar
        />
      }
      headerActions={
        isDiagnosticsRoute ? (
          <DiagnosticsHeaderActions
            onBackToWorkspace={() => {
              navigateTo("/");
            }}
            onToggleLanguage={handleToggleLanguage}
          />
        ) : undefined
      }
      headerTitle={isDiagnosticsRoute ? headerTitle : undefined}
      headlessStage={!isDiagnosticsRoute}
      isFullscreen={isFullscreen}
      onSidebarOpenChange={setSidebarOpen}
      overlays={overlays}
      resizeSidebarLabel={t("app.resizeSidebar")}
      sidebar={sidebarContent}
      sidebarHeader={
        <span className="text-sidebar-foreground truncate text-sm leading-none font-semibold">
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
      {routeOutlet}
    </WorkspaceShell>
  );
};
