import {
  LanguagesIcon,
  MonitorIcon,
  Moon02Icon,
  Sun03Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import type { HostId } from "@maltor/contract";
import { Badge } from "@maltor/ui/components/ui/badge";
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
import { AppShell } from "@maltor/ui/layouts/app-shell";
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
import { focusScopeManager } from "@/lib/focus-scope";

const NEXT_THEME: Record<ThemePreference, ThemePreference> = {
  system: "light",
  light: "dark",
  dark: "system",
};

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
            className="md:hidden"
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

  const theme = useSyncExternalStore(
    themeStore.subscribe,
    themeStore.getSnapshot
  );
  const activeScope = useSyncExternalStore(
    focusScopeManager.subscribe,
    focusScopeManager.getActiveScope
  );

  const handleSelectHost = (hostId: HostId) => {
    pool.setActiveHost(hostId);
  };

  const handleRemoveHost = (hostId: HostId) => {
    pool.removeHost(hostId);
  };

  const handleToggleSidebar = () => {
    setSidebarOpen((previous) => !previous);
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

  return (
    <AppShell
      headerActions={
        <>
          <Badge variant="outline">
            {t("app.focusScope")}: {t(`focusScope.${activeScope}`)}
          </Badge>
          <Button
            onClick={handleCycleTheme}
            size="sm"
            type="button"
            variant="outline"
          >
            {renderThemeIcon()}
            {t(`theme.${theme.theme}`)}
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
      }
      headerTitle={
        <>
          <h1 className="text-foreground truncate text-sm font-semibold">
            {activeLive === null ? t("app.noActiveHost") : activeLive.label}
          </h1>
          {activeLive === null ? null : (
            <span className="text-muted-foreground truncate text-xs">
              {activeLive.baseUrl}
            </span>
          )}
        </>
      }
      mobileLeadingAction={
        <MobileHostSwitcherDialog
          activeHostId={snapshot.activeHostId}
          hostIds={snapshot.hostIds}
          onRemoveHost={handleRemoveHost}
          onSelectHost={handleSelectHost}
        />
      }
      onToggleSidebar={handleToggleSidebar}
      sidebarContent={
        <>
          <span className="text-muted-foreground px-1 text-xs font-medium">
            {t("app.hostsHeading")} ({snapshot.hostIds.length})
          </span>
          <HostList
            activeHostId={snapshot.activeHostId}
            hostIds={snapshot.hostIds}
            onRemoveHost={handleRemoveHost}
            onSelectHost={handleSelectHost}
          />
        </>
      }
      sidebarHeader={
        <>
          <div className="flex min-w-0 flex-col leading-tight">
            <span className="text-sidebar-foreground truncate text-sm font-semibold">
              {t("app.title")}
            </span>
            <span className="text-muted-foreground truncate text-xs">
              {t("app.subtitle")}
            </span>
          </div>
          <div className="shell-titlebar-no-drag shrink-0">
            <AddHostDialog />
          </div>
        </>
      }
      sidebarOpen={sidebarOpen}
      toggleSidebarLabel={
        sidebarOpen ? t("app.collapseSidebar") : t("app.expandSidebar")
      }
    >
      <Outlet />
    </AppShell>
  );
};
