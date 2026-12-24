import {
  Pulse01Icon,
  RefreshCwIcon,
  SendIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import type { HostId, SystemInfoOutput } from "@maltor/contract";
import { IdempotencyKeySchema } from "@maltor/contract";
import { Badge } from "@maltor/ui/components/ui/badge";
import { Button } from "@maltor/ui/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@maltor/ui/components/ui/card";
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@maltor/ui/components/ui/field";
import { Input } from "@maltor/ui/components/ui/input";
import { toast } from "@maltor/ui/components/ui/toast";
import { useMutation, useQuery } from "@tanstack/react-query";
import type { SyntheticEvent } from "react";
import { lazy, Suspense, useId, useState } from "react";
import { useTranslation } from "react-i18next";

import type { HostLiveState } from "@/features/hosts";
import {
  AddHostDialog,
  ConnectionStatusBadge,
  HostList,
  hostQueryKeys,
  useHostLiveState,
  useHostPool,
  useHostPoolSnapshot,
} from "@/features/hosts";

const DiagnosticTerminal = lazy(async () => {
  const module = await import("./terminal");
  return {
    default: module.DiagnosticTerminal,
  };
});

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
      className="border-border bg-card flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-4"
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
          <p className="text-destructive text-xs">
            [{live.lastError.code}] {live.lastError.message}
          </p>
        )}
      </div>
      <Button onClick={onReconnect} size="sm" type="button" variant="outline">
        <HugeiconsIcon
          aria-hidden="true"
          data-icon="inline-start"
          icon={RefreshCwIcon}
          strokeWidth={2}
        />
        {t("app.reconnect")}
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
            variant={enabled ? "default" : "secondary"}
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
        <div className="flex min-w-0 items-center gap-2">
          <HugeiconsIcon
            aria-hidden="true"
            className="text-muted-foreground size-4 shrink-0"
            icon={Pulse01Icon}
            strokeWidth={2}
          />
          <CardTitle>{t("system.cardTitle")}</CardTitle>
        </div>
        <CardDescription>{t("system.cardDescription")}</CardDescription>
        <CardAction>
          <Button
            disabled={!isConnected || isFetching}
            onClick={onRefresh}
            size="sm"
            type="button"
            variant="outline"
          >
            <HugeiconsIcon
              aria-hidden="true"
              data-icon="inline-start"
              icon={RefreshCwIcon}
              strokeWidth={2}
            />
            {t("system.refreshInfo")}
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent>
        <dl className="grid grid-cols-1 gap-2.5 text-xs sm:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-0.5 sm:col-span-2">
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
      toast.add({
        title: t("echo.toastSuccess"),
        type: "success",
      });
    },
    onError: (error) => {
      const detail = error instanceof Error ? error.message : String(error);
      toast.add({
        title: t("echo.toastError"),
        description: detail,
        type: "error",
      });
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

  const isDisabled = !isConnected || echoMutation.isPending;

  return (
    <Card>
      <CardHeader>
        <div className="flex min-w-0 items-center gap-2">
          <HugeiconsIcon
            aria-hidden="true"
            className="text-muted-foreground size-4 shrink-0"
            icon={SendIcon}
            strokeWidth={2}
          />
          <CardTitle>{t("echo.cardTitle")}</CardTitle>
        </div>
        <CardDescription>{t("echo.cardDescription")}</CardDescription>
      </CardHeader>
      <CardContent>
        <form className="flex flex-col gap-3" onSubmit={handleEchoSubmit}>
          <FieldGroup>
            <Field data-disabled={isDisabled || undefined}>
              <FieldLabel htmlFor={echoInputId}>
                {t("echo.messageLabel")}
              </FieldLabel>
              <div className="flex items-center gap-2">
                <Input
                  data-testid="echo-input"
                  disabled={isDisabled}
                  id={echoInputId}
                  onChange={(event) => {
                    setEchoMessage(event.target.value);
                  }}
                  placeholder={t("echo.messagePlaceholder")}
                  value={echoMessage}
                />
                <Button
                  data-testid="echo-submit"
                  disabled={isDisabled || echoMessage.trim().length === 0}
                  type="submit"
                  variant="default"
                >
                  {echoMutation.isPending
                    ? t("echo.sendingButton")
                    : t("echo.sendButton")}
                </Button>
              </div>
              {isConnected ? null : (
                <FieldDescription>{t("echo.disabledHint")}</FieldDescription>
              )}
            </Field>
          </FieldGroup>
          {live.lastEcho === null ? null : (
            <div
              className="border-border bg-muted flex flex-col gap-1.5 rounded-xl border p-3 text-xs"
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
              <div className="text-muted-foreground flex min-w-0 flex-col gap-0.5">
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
      return await rpc.system.info();
    },
    enabled: live !== null && live.state === "connected",
    retry: false,
  });

  if (live === null) {
    return null;
  }

  const isConnected = live.state === "connected";
  const systemInfo = infoQuery.data ?? null;

  const handleReconnect = () => {
    pool.reconnectHost(hostId);
  };

  const handleRefreshInfo = () => {
    // oxlint-disable-next-line typescript/no-floating-promises -- User-triggered TanStack Query refetch.
    infoQuery.refetch();
  };

  return (
    <div className="flex flex-col gap-4">
      <ConnectionStatusBanner live={live} onReconnect={handleReconnect} />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <SystemInfoCard
          isConnected={isConnected}
          isFetching={infoQuery.isFetching}
          live={live}
          onRefresh={handleRefreshInfo}
          systemInfo={systemInfo}
        />
        <EchoProbeCard hostId={hostId} isConnected={isConnected} live={live} />
      </div>
      <Suspense
        fallback={
          <div
            aria-busy="true"
            className="border-border bg-card h-64 w-full animate-pulse rounded-lg border"
          />
        }
      >
        <DiagnosticTerminal hostId={hostId} />
      </Suspense>
    </div>
  );
};

export const DiagnosticsPage = () => {
  const { t } = useTranslation();
  const pool = useHostPool();
  const snapshot = useHostPoolSnapshot();

  return (
    <div
      className="mx-auto flex w-full max-w-5xl flex-col gap-4 p-4"
      data-testid="diagnostics-page"
    >
      <Card>
        <CardHeader>
          <CardTitle>
            {t("app.hostsHeading")} ({snapshot.hostIds.length})
          </CardTitle>
          <CardDescription>
            {t("hostSwitcherDialog.description")}
          </CardDescription>
          <CardAction>
            <AddHostDialog />
          </CardAction>
        </CardHeader>
        <CardContent>
          {snapshot.hostIds.length === 0 ? (
            <p className="text-muted-foreground text-xs">
              {t("app.noActiveHostHint")}
            </p>
          ) : (
            <HostList
              activeHostId={snapshot.activeHostId}
              hostIds={snapshot.hostIds}
              onRemoveHost={(hostId) => {
                pool.removeHost(hostId);
              }}
              onSelectHost={(hostId) => {
                pool.setActiveHost(hostId);
              }}
            />
          )}
        </CardContent>
      </Card>

      {snapshot.activeHostId === null ? (
        <div className="border-border bg-card flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed p-10 text-center">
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
    </div>
  );
};
