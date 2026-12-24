import {
  LanguagesIcon,
  MonitorIcon,
  Moon02Icon,
  Sun03Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import type { HostId } from "@maltor/contract";
import { Button } from "@maltor/ui/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@maltor/ui/components/ui/dialog";
import { CompactShell } from "@maltor/ui/layouts/compact-shell";
import type { ShellChrome } from "@maltor/ui/layouts/workspace-shell";
import { WorkspaceShell } from "@maltor/ui/layouts/workspace-shell";
import type { ThemePreference } from "@maltor/ui/theme";
import { themeStore } from "@maltor/ui/theme";
import { Outlet } from "@tanstack/react-router";
import { useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";

import {
  AddHostDialog,
  HostList,
  useHostLiveState,
  useHostPool,
  useHostPoolSnapshot,
} from "@/features/hosts";
import { useFocusScope } from "@/hooks/use-focus-scope";
import type { SupportedLanguage } from "@/i18n";
import { setAppLanguage } from "@/i18n";

const COMPACT_MEDIA_QUERY = "(max-width: 767px)";

const NEXT_THEME: Record<ThemePreference, ThemePreference> = {
  system: "light",
  light: "dark",
  dark: "system",
};

const resolveAppChrome = (): ShellChrome => {
  if (
    globalThis.window === undefined ||
    globalThis.window.__MALTOR_DESKTOP__ === undefined
  ) {
    return "web";
  }
  return /mac/iu.test(globalThis.navigator.userAgent)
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

interface MobileHostSwitcherDialogProps {
  hostIds: readonly HostId[];
  activeHostId: HostId | null;
  onSelectHost: (hostId: HostId) => void;
  onRemoveHost: (hostId: HostId) => void;
}

const MobileHostSwitcherDialog = ({
  hostIds,
  activeHostId,
  onSelectHost,
  onRemoveHost,
}: MobileHostSwitcherDialogProps) => {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);

  useFocusScope("dialog-drawer", open);

  const handleSelect = (hostId: HostId) => {
    onSelectHost(hostId);
    setOpen(false);
  };

  return (
    <Dialog onOpenChange={setOpen} open={open}>
      <DialogTrigger
        render={
          <Button
            data-testid="mobile-host-switcher-trigger"
            size="sm"
            type="button"
            variant="outline"
          />
        }
      >
        {t("app.switchHost")} ({hostIds.length})
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("hostSwitcherDialog.title")}</DialogTitle>
          <DialogDescription>
            {t("hostSwitcherDialog.description")}
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-3">
          <HostList
            activeHostId={activeHostId}
            hostIds={hostIds}
            onRemoveHost={onRemoveHost}
            onSelectHost={handleSelect}
          />
        </div>
        <DialogFooter>
          <AddHostDialog
            onHostAdded={() => {
              setOpen(false);
            }}
          />
          <DialogClose
            render={<Button size="sm" type="button" variant="ghost" />}
          >
            {t("hostSwitcherDialog.close")}
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export const AppLayout = () => {
  const { t, i18n } = useTranslation();
  const pool = useHostPool();
  const snapshot = useHostPoolSnapshot();
  const activeLive = useHostLiveState(snapshot.activeHostId);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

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

  const handleSelectHost = (hostId: HostId) => {
    pool.setActiveHost(hostId);
    setMobileNavOpen(false);
  };

  const handleRemoveHost = (hostId: HostId) => {
    pool.removeHost(hostId);
  };

  const handleCycleTheme = () => {
    themeStore.setTheme(NEXT_THEME[theme.theme]);
  };

  const handleToggleLanguage = () => {
    const nextLanguage: SupportedLanguage =
      i18n.language === "zh-CN" ? "en" : "zh-CN";
    // oxlint-disable-next-line typescript/no-floating-promises -- Synchronous in-memory i18next switch.
    setAppLanguage(nextLanguage);
  };

  const renderThemeIcon = () => {
    if (theme.theme === "dark") {
      return (
        <HugeiconsIcon
          aria-hidden="true"
          data-icon="inline-start"
          icon={Moon02Icon}
          strokeWidth={2}
        />
      );
    }
    if (theme.theme === "light") {
      return (
        <HugeiconsIcon
          aria-hidden="true"
          data-icon="inline-start"
          icon={Sun03Icon}
          strokeWidth={2}
        />
      );
    }
    return (
      <HugeiconsIcon
        aria-hidden="true"
        data-icon="inline-start"
        icon={MonitorIcon}
        strokeWidth={2}
      />
    );
  };

  const headerTitle = (
    <div className="flex min-w-0 items-baseline gap-2">
      <h1 className="text-foreground truncate text-sm font-semibold">
        {activeLive === null ? t("app.noActiveHost") : activeLive.label}
      </h1>
      {activeLive === null ? null : (
        <span className="text-muted-foreground hidden truncate text-xs sm:inline">
          {activeLive.baseUrl}
        </span>
      )}
    </div>
  );

  const headerActions = (
    <>
      <Button
        onClick={handleCycleTheme}
        size="sm"
        type="button"
        variant="outline"
      >
        {renderThemeIcon()}
        <span className="hidden sm:inline">{t(`theme.${theme.theme}`)}</span>
      </Button>
      <Button
        data-testid="language-toggle"
        onClick={handleToggleLanguage}
        size="sm"
        type="button"
        variant="outline"
      >
        <HugeiconsIcon
          aria-hidden="true"
          data-icon="inline-start"
          icon={LanguagesIcon}
          strokeWidth={2}
        />
        {i18n.language === "zh-CN" ? "中文" : "EN"}
      </Button>
    </>
  );

  const hostSidebarContent = (
    <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-3">
      <span className="text-muted-foreground px-1 text-xs font-medium">
        {t("app.hostsHeading")} ({snapshot.hostIds.length})
      </span>
      <HostList
        activeHostId={snapshot.activeHostId}
        hostIds={snapshot.hostIds}
        onRemoveHost={handleRemoveHost}
        onSelectHost={handleSelectHost}
      />
    </div>
  );

  if (isCompact) {
    return (
      <CompactShell
        headerActions={headerActions}
        headerLeading={
          <MobileHostSwitcherDialog
            activeHostId={snapshot.activeHostId}
            hostIds={snapshot.hostIds}
            onRemoveHost={handleRemoveHost}
            onSelectHost={handleSelectHost}
          />
        }
        headerTitle={headerTitle}
        onSidebarOpenChange={setMobileNavOpen}
        sidebar={
          <div className="flex min-h-0 flex-1 flex-col">
            <div className="border-sidebar-border flex items-center justify-between gap-2 border-b px-3 py-2">
              <div className="flex min-w-0 flex-col leading-tight">
                <span className="text-sidebar-foreground truncate text-sm font-semibold">
                  {t("app.title")}
                </span>
                <span className="text-muted-foreground truncate text-xs">
                  {t("app.subtitle")}
                </span>
              </div>
              <AddHostDialog />
            </div>
            {hostSidebarContent}
          </div>
        }
        sidebarOpen={mobileNavOpen}
        sidebarTitle={t("app.hostsHeading")}
      >
        <div className="min-h-0 flex-1 overflow-y-auto">
          <Outlet />
        </div>
      </CompactShell>
    );
  }

  return (
    <WorkspaceShell
      chrome={chrome}
      headerActions={headerActions}
      headerTitle={headerTitle}
      onSidebarOpenChange={setSidebarOpen}
      sidebar={hostSidebarContent}
      sidebarHeader={
        <div className="flex min-w-0 flex-1 items-center justify-between gap-2">
          <span className="text-sidebar-foreground truncate text-sm font-semibold">
            {t("app.title")}
          </span>
          <AddHostDialog />
        </div>
      }
      sidebarLabel={t("app.hostsHeading")}
      sidebarOpen={sidebarOpen}
      toggleSidebarLabel={
        sidebarOpen ? t("app.collapseSidebar") : t("app.expandSidebar")
      }
    >
      <div className="min-h-0 flex-1 overflow-y-auto">
        <Outlet />
      </div>
    </WorkspaceShell>
  );
};
