import {
  ArrowLeftRightIcon,
  ComputerTerminal01Icon,
  LanguagesIcon,
  PanelRightIcon,
  ServerStack01Icon,
  Settings01Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import type { HostId } from "@maltor/contract";
import { ChatDetailLevelControl } from "@maltor/ui/blocks/chat/assistant-turn";
import { Badge } from "@maltor/ui/components/ui/badge";
import { Button } from "@maltor/ui/components/ui/button";
import { CompactShell } from "@maltor/ui/layouts/compact-shell";
import type { ShellChrome } from "@maltor/ui/layouts/workspace-shell";
import { WorkspaceShell } from "@maltor/ui/layouts/workspace-shell";
import { themeStore } from "@maltor/ui/theme";
import { Outlet, useNavigate, useRouterState } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";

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
  useWorkspaceController,
  WorkspaceInspectPane,
  WorkspaceSidebarNav,
} from "@/features/workspace";
import type { SupportedLanguage } from "@/i18n";
import { setAppLanguage } from "@/i18n";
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

interface DesktopHeaderActionsProps {
  readonly isDiagnosticsRoute: boolean;
  readonly controller: WorkspaceController;
  readonly onBackToWorkspace: () => void;
  readonly onToggleLanguage: () => void;
}

const DesktopHeaderActions = ({
  isDiagnosticsRoute,
  controller,
  onBackToWorkspace,
  onToggleLanguage,
}: DesktopHeaderActionsProps) => {
  const { t, i18n } = useTranslation();

  if (isDiagnosticsRoute) {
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
  }

  return (
    <>
      <ChatDetailLevelControl
        labels={{
          ariaLabel: t("workspace.detailAriaLabel"),
          balanced: t("workspace.detailBalanced"),
          compact: t("workspace.detailCompact"),
          verbose: t("workspace.detailVerbose"),
        }}
        layoutId="desktop-workspace-detail-level"
        onValueChange={(nextLevel) => {
          controller.setDetailLevel(nextLevel);
        }}
        size="sm"
        testId="workspace-detail-level"
        value={controller.detailLevel}
      />
      <Button
        aria-label={t("workspace.swapPanes")}
        aria-pressed={controller.swapped}
        data-testid="workspace-swap-panes"
        onClick={() => {
          controller.toggleSwapped();
        }}
        size="icon-sm"
        type="button"
        variant={controller.swapped ? "secondary" : "ghost"}
      >
        <HugeiconsIcon
          aria-hidden="true"
          icon={ArrowLeftRightIcon}
          strokeWidth={1.75}
        />
      </Button>
      <Button
        aria-label={t("workspace.toggleInspect")}
        aria-pressed={controller.inspectOpen}
        data-testid="workspace-toggle-inspect"
        onClick={() => {
          controller.toggleInspect();
        }}
        size="icon-sm"
        type="button"
        variant={controller.inspectOpen ? "secondary" : "ghost"}
      >
        <HugeiconsIcon
          aria-hidden="true"
          icon={PanelRightIcon}
          strokeWidth={1.75}
        />
      </Button>
      <Button
        aria-label={t("workspace.toggleTerminal")}
        aria-pressed={controller.terminalOpen}
        data-testid="workspace-toggle-terminal"
        onClick={() => {
          controller.toggleTerminal();
        }}
        size="icon-sm"
        type="button"
        variant={controller.terminalOpen ? "secondary" : "ghost"}
      >
        <HugeiconsIcon
          aria-hidden="true"
          icon={ComputerTerminal01Icon}
          strokeWidth={1.75}
        />
      </Button>
    </>
  );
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

  const navigateTo = (to: "/" | "/diagnostics"): void => {
    // oxlint-disable-next-line typescript/no-floating-promises -- Router transition triggered by user click.
    navigate({ to });
  };

  const openSettings = (tab: SettingsTab = "appearance"): void => {
    setSettingsTab(tab);
    setSettingsOpen(true);
    setMobileNavOpen(false);
  };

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
    <div className="border-sidebar-border bg-background/60 flex items-center justify-between gap-1.5 rounded-lg border px-2 py-1.5">
      <button
        className="focus-ring flex min-w-0 flex-1 items-center gap-1.5 rounded text-left outline-none"
        data-testid="sidebar-host-trigger"
        onClick={() => {
          openSettings("hosts");
        }}
        type="button"
      >
        <HugeiconsIcon
          aria-hidden="true"
          className="text-muted-foreground size-3.5 shrink-0"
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

  const sidebarContent = (
    <WorkspaceSidebarNav
      activeThreadId={controller.effectiveThreadId}
      hostHeaderSlot={hostHeaderSlot}
      isConnected={transport?.isConnected === true}
      isCreatingProject={controller.isCreatingProject}
      isCreatingThread={controller.isCreatingThread}
      isDiagnosticsRoute={isDiagnosticsRoute}
      onCreateProject={async (input) => await controller.createProject(input)}
      onCreateThread={async (input) => {
        const created = await controller.createThread(input);
        if (isDiagnosticsRoute) {
          navigateTo("/");
        }
        setMobileNavOpen(false);
        return created;
      }}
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
    <div className="flex min-w-0 items-center gap-2">
      <h1
        className="text-foreground truncate text-sm font-semibold"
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

  const settingsOverlay = (
    <SettingsDialog
      hostsSlot={
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-foreground text-xs font-medium">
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
        </div>
      }
      initialTab={settingsTab}
      onOpenChange={setSettingsOpen}
      onOpenDiagnostics={() => {
        navigateTo("/diagnostics");
      }}
      open={settingsOpen}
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
        overlays={settingsOverlay}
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
      headerActions={
        <DesktopHeaderActions
          controller={controller}
          isDiagnosticsRoute={isDiagnosticsRoute}
          onBackToWorkspace={() => {
            navigateTo("/");
          }}
          onToggleLanguage={handleToggleLanguage}
        />
      }
      headerTitle={headerTitle}
      isFullscreen={isFullscreen}
      onSidebarOpenChange={setSidebarOpen}
      overlays={settingsOverlay}
      sidebar={sidebarContent}
      sidebarHeader={
        <div className="flex min-w-0 flex-1 items-center justify-between gap-2">
          <span className="text-sidebar-foreground truncate text-sm font-semibold">
            {t("app.title")}
          </span>
        </div>
      }
      sidebarLabel={t("app.title")}
      sidebarOpen={sidebarOpen}
      toggleSidebarLabel={
        sidebarOpen ? t("app.collapseSidebar") : t("app.expandSidebar")
      }
    >
      {routeOutlet}
    </WorkspaceShell>
  );
};
