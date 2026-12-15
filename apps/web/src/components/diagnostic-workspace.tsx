import type { HostId, SystemInfoOutput } from "@maltor/contract";
import { IdempotencyKeySchema } from "@maltor/contract";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  Activity,
  Languages,
  Monitor,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  Send,
  SlidersHorizontal,
  Sun,
} from "lucide-react";
import type { SyntheticEvent } from "react";
import {
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { AddHostDialog } from "@/components/add-host-dialog";
import { ConnectionStatusBadge } from "@/components/connection-status-badge";
import { DiagnosticTerminal } from "@/components/diagnostic-terminal";
import { HostList } from "@/components/host-list";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  useHostLiveState,
  useHostPool,
  useHostPoolSnapshot,
} from "@/connection/host-pool-context";
import { hostQueryKeys } from "@/connection/query-keys";
import type { HostLiveState } from "@/connection/types";
import type { ThemePreference } from "@/host/appearance";
import { appearanceStore } from "@/host/appearance";
import { focusScopeManager } from "@/host/focus-scope";
import type { SupportedLanguage } from "@/i18n";
import { setAppLanguage } from "@/i18n";

const NEXT_THEME: Record<ThemePreference, ThemePreference> = {
  system: "light",
  light: "dark",
  dark: "system",
};

const createIdempotencyKey = () =>
  IdempotencyKeySchema.parse(
    globalThis.crypto !== undefined &&
      typeof globalThis.crypto.randomUUID === "function"
      ? globalThis.crypto.randomUUID()
      : `echo-${Date.now()}-${Math.random().toString(16).slice(2)}`
  );

const formatUptime = (uptimeMs: number): string => {
  const totalSeconds = Math.floor(uptimeMs / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}m ${seconds}s`;
};

interface ConnectionStatusBannerProps {
  live: HostLiveState;
  onReconnect: () => void;
}

const ConnectionStatusBanner = ({
  live,
  onReconnect,
}: ConnectionStatusBannerProps) => {
  const { t } = useTranslation();
  const lastSeqSummary =
    Object.entries(live.lastSeqByChannel)
      .map(([channel, seq]) => `${channel}=${seq}`)
      .join(", ") || "—";

  return (
    <section
      aria-live="polite"
      className="border-border bg-card flex flex-wrap items-center justify-between gap-3 rounded-lg border p-4"
      data-connection-state={live.state}
      data-testid="connection-status-banner"
    >
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <ConnectionStatusBadge state={live.state} />
          <span className="text-foreground text-sm font-medium">
            {t(`connection.banners.${live.state}`)}
          </span>
        </div>
        <div className="text-muted-foreground flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
          <span>
            {t("connection.channelsLabel")}:{" "}
            {live.subscribedChannels.length > 0
              ? live.subscribedChannels.join(", ")
              : "—"}
          </span>
          <span className="tabular-nums">
            {t("connection.lastSeqLabel")}: {lastSeqSummary}
          </span>
          {live.lastResyncReason === null ? null : (
            <span data-testid="resync-reason">
              {t("connection.resyncReasonLabel")}: {live.lastResyncReason}
            </span>
          )}
        </div>
        {live.lastError === null ? null : (
          <p className="text-status-error text-xs">
            [{live.lastError.code}] {live.lastError.message}
          </p>
        )}
      </div>
      <Button onClick={onReconnect} size="sm" type="button" variant="outline">
        <RefreshCw className="size-3.5" />
        <span>{t("app.reconnect")}</span>
      </Button>
    </section>
  );
};

const CAPABILITY_KEYS = [
  "acpV1",
  "mcpStreamableHttp",
  "pty",
  "webStatic",
] as const;

interface CapabilityBadgesProps {
  capabilities: SystemInfoOutput["capabilities"] | null;
  unavailableLabel: string;
}

const CapabilityBadges = ({
  capabilities,
  unavailableLabel,
}: CapabilityBadgesProps) => {
  if (capabilities === null) {
    return <Badge variant="outline">{unavailableLabel}</Badge>;
  }

  return (
    <>
      {CAPABILITY_KEYS.map((key) => {
        const enabled = capabilities[key];
        return (
          <Badge
            data-enabled={enabled ? "true" : "false"}
            data-testid={`capability-${key}`}
            key={key}
            variant={enabled ? "connected" : "secondary"}
          >
            {key}
          </Badge>
        );
      })}
    </>
  );
};

interface SystemInfoCardProps {
  live: HostLiveState;
  systemInfo: SystemInfoOutput | null;
  isConnected: boolean;
  isFetching: boolean;
  onRefresh: () => void;
}

const SystemInfoCard = ({
  live,
  systemInfo,
  isConnected,
  isFetching,
  onRefresh,
}: SystemInfoCardProps) => {
  const { t } = useTranslation();
  const unavailable = t("system.unavailable");

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 flex-col gap-1">
            <div className="flex items-center gap-2">
              <Activity className="text-muted-foreground size-4 shrink-0" />
              <CardTitle>{t("system.cardTitle")}</CardTitle>
            </div>
            <CardDescription>{t("system.cardDescription")}</CardDescription>
          </div>
          <Button
            disabled={!isConnected || isFetching}
            onClick={onRefresh}
            size="sm"
            type="button"
            variant="outline"
          >
            <RefreshCw className="size-3.5" />
            <span>{t("system.refreshInfo")}</span>
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        <dl className="grid grid-cols-1 gap-2.5 text-xs sm:grid-cols-2">
          <div className="flex flex-col gap-0.5 sm:col-span-2">
            <dt className="text-muted-foreground">
              {t("system.daemonInstanceId")}
            </dt>
            <dd
              className="text-foreground truncate font-mono"
              data-testid="daemon-instance-id"
            >
              {live.daemonInstanceId ?? unavailable}
            </dd>
          </div>
          <div className="flex flex-col gap-0.5">
            <dt className="text-muted-foreground">{t("system.version")}</dt>
            <dd className="text-foreground font-mono">
              {systemInfo?.version ?? unavailable}
            </dd>
          </div>
          <div className="flex flex-col gap-0.5">
            <dt className="text-muted-foreground">{t("system.protocol")}</dt>
            <dd className="text-foreground font-mono">
              {systemInfo?.protocolVersion ?? unavailable}
            </dd>
          </div>
          <div className="flex flex-col gap-0.5">
            <dt className="text-muted-foreground">{t("system.platform")}</dt>
            <dd className="text-foreground font-mono">
              {systemInfo === null
                ? unavailable
                : `${systemInfo.platform}/${systemInfo.arch}`}
            </dd>
          </div>
          <div className="flex flex-col gap-0.5">
            <dt className="text-muted-foreground">{t("system.nodeVersion")}</dt>
            <dd className="text-foreground font-mono">
              {systemInfo?.nodeVersion ?? unavailable}
            </dd>
          </div>
          <div className="flex flex-col gap-0.5">
            <dt className="text-muted-foreground">{t("system.heartbeats")}</dt>
            <dd
              className="text-foreground font-mono tabular-nums"
              data-testid="heartbeat-count"
            >
              {live.heartbeatCount}
            </dd>
          </div>
          <div className="flex flex-col gap-0.5">
            <dt className="text-muted-foreground">
              {t("system.activeRuns")} / {t("system.pendingApprovals")}
            </dt>
            <dd className="text-foreground font-mono tabular-nums">
              {live.lastHeartbeat === null
                ? "—"
                : `${live.lastHeartbeat.activeRuns} / ${live.lastHeartbeat.pendingApprovals}`}
            </dd>
          </div>
          <div className="flex flex-col gap-0.5 sm:col-span-2">
            <dt className="text-muted-foreground">{t("system.uptime")}</dt>
            <dd className="text-foreground font-mono tabular-nums">
              {live.lastHeartbeat === null
                ? "—"
                : formatUptime(live.lastHeartbeat.uptimeMs)}
            </dd>
          </div>
          <div className="flex flex-col gap-1.5 sm:col-span-2">
            <dt className="text-muted-foreground">
              {t("system.capabilities")}
            </dt>
            <dd className="flex flex-wrap gap-1.5">
              <CapabilityBadges
                capabilities={systemInfo?.capabilities ?? null}
                unavailableLabel={unavailable}
              />
            </dd>
          </div>
        </dl>
      </CardContent>
    </Card>
  );
};

interface EchoProbeCardProps {
  hostId: HostId;
  live: HostLiveState;
  isConnected: boolean;
}

const EchoProbeCard = ({ hostId, live, isConnected }: EchoProbeCardProps) => {
  const { t } = useTranslation();
  const pool = useHostPool();
  const [echoMessage, setEchoMessage] = useState("hello maltord");
  const echoInputId = useId();

  const echoMutation = useMutation({
    mutationFn: async (message: string) => {
      const rpc = pool.getRpcClient(hostId);
      if (rpc === undefined) {
        throw new Error(`Missing RPC client for host ${hostId}`);
      }
      const output = await rpc.system.echo({
        idempotencyKey: createIdempotencyKey(),
        message,
      });
      pool.getHostStore(hostId)?.setState({ lastEcho: output });
      return output;
    },
    onSuccess: () => {
      toast.success(t("echo.toastSuccess"));
    },
    onError: (error) => {
      const detail = error instanceof Error ? error.message : String(error);
      toast.error(`${t("echo.toastError")}: ${detail}`);
    },
  });

  const handleEchoSubmit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = echoMessage.trim();
    if (!isConnected || trimmed.length === 0) {
      return;
    }
    echoMutation.mutate(trimmed);
  };

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2">
          <Send className="text-muted-foreground size-4 shrink-0" />
          <CardTitle>{t("echo.cardTitle")}</CardTitle>
        </div>
        <CardDescription>{t("echo.cardDescription")}</CardDescription>
      </CardHeader>
      <CardContent>
        <form className="flex flex-col gap-3" onSubmit={handleEchoSubmit}>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={echoInputId}>{t("echo.messageLabel")}</Label>
            <div className="flex items-center gap-2">
              <Input
                data-testid="echo-input"
                disabled={!isConnected || echoMutation.isPending}
                id={echoInputId}
                onChange={(event) => {
                  setEchoMessage(event.target.value);
                }}
                placeholder={t("echo.messagePlaceholder")}
                value={echoMessage}
              />
              <Button
                data-testid="echo-submit"
                disabled={
                  !isConnected ||
                  echoMutation.isPending ||
                  echoMessage.trim().length === 0
                }
                type="submit"
                variant="default"
              >
                {echoMutation.isPending
                  ? t("echo.sendingButton")
                  : t("echo.sendButton")}
              </Button>
            </div>
          </div>
          {isConnected ? null : (
            <p className="text-muted-foreground text-xs">
              {t("echo.disabledHint")}
            </p>
          )}
          {live.lastEcho === null ? null : (
            <div
              className="border-border bg-muted flex flex-col gap-1.5 rounded-md border p-3 text-xs"
              data-testid="echo-result"
            >
              <span className="text-foreground font-medium">
                {t("echo.lastResultLabel")}
              </span>
              <p
                className="text-foreground font-mono"
                data-testid="echo-result-message"
              >
                {live.lastEcho.message}
              </p>
              <div className="text-muted-foreground flex flex-col gap-0.5">
                <span
                  className="truncate font-mono"
                  data-testid="echo-result-daemon-instance-id"
                >
                  {t("system.daemonInstanceId")}:{" "}
                  {live.lastEcho.daemonInstanceId}
                </span>
                <span className="truncate font-mono">
                  {t("echo.idempotencyKeyLabel")}:{" "}
                  {live.lastEcho.idempotencyKey}
                </span>
                <span className="font-mono">
                  {t("echo.echoedAtLabel")}: {live.lastEcho.echoedAt}
                </span>
              </div>
            </div>
          )}
        </form>
      </CardContent>
    </Card>
  );
};

interface ActiveHostDiagnosticPanelProps {
  hostId: HostId;
}

const ActiveHostDiagnosticPanel = ({
  hostId,
}: ActiveHostDiagnosticPanelProps) => {
  const pool = useHostPool();
  const live = useHostLiveState(hostId);

  const infoQuery = useQuery({
    queryKey: hostQueryKeys.info(hostId),
    queryFn: async () => {
      const rpc = pool.getRpcClient(hostId);
      if (rpc === undefined) {
        throw new Error(`Missing RPC client for host ${hostId}`);
      }
      const info = await rpc.system.info();
      pool.getHostStore(hostId)?.setState({ systemInfo: info });
      return info;
    },
    enabled: live !== null && live.state === "connected",
    retry: false,
  });

  if (live === null) {
    return null;
  }

  const isConnected = live.state === "connected";
  const systemInfo = infoQuery.data ?? live.systemInfo;

  const handleReconnect = () => {
    pool.reconnectHost(hostId);
  };

  const handleRefreshInfo = () => {
    // oxlint-disable-next-line typescript/no-floating-promises -- User-triggered TanStack Query refetch.
    infoQuery.refetch();
  };

  return (
    <div className="shell-density-gap flex flex-col">
      <ConnectionStatusBanner live={live} onReconnect={handleReconnect} />
      <div className="shell-density-gap grid grid-cols-1 gap-4 lg:grid-cols-2">
        <SystemInfoCard
          isConnected={isConnected}
          isFetching={infoQuery.isFetching}
          live={live}
          onRefresh={handleRefreshInfo}
          systemInfo={systemInfo}
        />
        <EchoProbeCard hostId={hostId} isConnected={isConnected} live={live} />
      </div>
      <DiagnosticTerminal hostId={hostId} />
    </div>
  );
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
  const scopeTokenRef = useRef<number | null>(null);

  useEffect(() => {
    if (open && scopeTokenRef.current === null) {
      scopeTokenRef.current = focusScopeManager.pushScope("dialog-drawer");
    } else if (!open && scopeTokenRef.current !== null) {
      focusScopeManager.popScope(scopeTokenRef.current);
      scopeTokenRef.current = null;
    }
    return () => {
      if (scopeTokenRef.current !== null) {
        focusScopeManager.popScope(scopeTokenRef.current);
        scopeTokenRef.current = null;
      }
    };
  }, [open]);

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
          >
            {t("app.switchHost")} ({hostIds.length})
          </Button>
        }
      />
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
            render={
              <Button size="sm" type="button" variant="ghost">
                {t("hostSwitcherDialog.close")}
              </Button>
            }
          />
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export const DiagnosticWorkspace = () => {
  const { t, i18n } = useTranslation();
  const pool = useHostPool();
  const snapshot = useHostPoolSnapshot();
  const activeLive = useHostLiveState(snapshot.activeHostId);
  const [sidebarOpen, setSidebarOpen] = useState(true);

  const appearance = useSyncExternalStore(
    appearanceStore.subscribe,
    appearanceStore.getSnapshot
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
    appearanceStore.setTheme(NEXT_THEME[appearance.theme]);
  };

  const handleToggleDensity = () => {
    appearanceStore.setDensity(
      appearance.density === "comfortable" ? "compact" : "comfortable"
    );
  };

  const handleToggleLanguage = () => {
    const nextLanguage: SupportedLanguage =
      i18n.language === "zh-CN" ? "en" : "zh-CN";
    // oxlint-disable-next-line typescript/no-floating-promises -- Synchronous in-memory i18next switch.
    setAppLanguage(nextLanguage);
  };

  const renderThemeIcon = () => {
    if (appearance.theme === "dark") {
      return <Moon className="size-3.5" />;
    }
    if (appearance.theme === "light") {
      return <Sun className="size-3.5" />;
    }
    return <Monitor className="size-3.5" />;
  };

  return (
    <div className="shell-viewport bg-background text-foreground flex">
      {sidebarOpen ? (
        <aside className="border-border bg-card hidden w-72 shrink-0 flex-col border-r md:flex">
          <div className="border-border flex items-center justify-between gap-2 border-b p-4">
            <div className="flex min-w-0 flex-col">
              <span className="text-foreground truncate text-sm font-semibold">
                {t("app.title")}
              </span>
              <span className="text-muted-foreground truncate text-xs">
                {t("app.subtitle")}
              </span>
            </div>
            <AddHostDialog />
          </div>
          <div className="flex flex-1 flex-col gap-3 overflow-y-auto p-3">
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
        </aside>
      ) : null}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="border-border bg-card flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
          <div className="flex min-w-0 items-center gap-2">
            <Button
              aria-label={
                sidebarOpen ? t("app.collapseSidebar") : t("app.expandSidebar")
              }
              className="hidden md:inline-flex"
              onClick={handleToggleSidebar}
              size="icon"
              type="button"
              variant="ghost"
            >
              {sidebarOpen ? (
                <PanelLeftClose className="size-4" />
              ) : (
                <PanelLeftOpen className="size-4" />
              )}
            </Button>
            <MobileHostSwitcherDialog
              activeHostId={snapshot.activeHostId}
              hostIds={snapshot.hostIds}
              onRemoveHost={handleRemoveHost}
              onSelectHost={handleSelectHost}
            />
            <div className="flex min-w-0 flex-col">
              <h1 className="text-foreground truncate text-sm font-semibold">
                {activeLive === null ? t("app.noActiveHost") : activeLive.label}
              </h1>
              {activeLive === null ? null : (
                <span className="text-muted-foreground truncate text-xs">
                  {activeLive.baseUrl}
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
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
              <span>{t(`theme.${appearance.theme}`)}</span>
            </Button>
            <Button
              onClick={handleToggleDensity}
              size="sm"
              type="button"
              variant="outline"
            >
              <SlidersHorizontal className="size-3.5" />
              <span>{t(`density.${appearance.density}`)}</span>
            </Button>
            <Button
              data-testid="language-toggle"
              onClick={handleToggleLanguage}
              size="sm"
              type="button"
              variant="outline"
            >
              <Languages className="size-3.5" />
              <span>{i18n.language === "zh-CN" ? "中文" : "EN"}</span>
            </Button>
          </div>
        </header>

        <main className="shell-safe-pad flex-1 overflow-y-auto">
          {snapshot.activeHostId === null ? (
            <div className="border-border bg-card flex flex-col items-center justify-center gap-3 rounded-lg border border-dashed p-10 text-center">
              <p className="text-foreground text-sm font-medium">
                {t("app.noActiveHost")}
              </p>
              <p className="text-muted-foreground text-xs">
                {t("app.noActiveHostHint")}
              </p>
              <AddHostDialog />
            </div>
          ) : (
            <ActiveHostDiagnosticPanel hostId={snapshot.activeHostId} />
          )}
        </main>
      </div>
    </div>
  );
};
