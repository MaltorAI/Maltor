import { RefreshCwIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import type { HostId, SystemInfoOutput } from "@maltor/contract";
import { IdempotencyKeySchema } from "@maltor/contract";
import { Badge } from "@maltor/ui/components/ui/badge";
import { Button } from "@maltor/ui/components/ui/button";
import { Input } from "@maltor/ui/components/ui/input";
import { toast } from "@maltor/ui/components/ui/toast";
import { useMutation, useQuery } from "@tanstack/react-query";
import type { SyntheticEvent } from "react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { useHostLiveState, useHostPool } from "../pool-context";
import { hostQueryKeys } from "../query-keys";
import { ConnectionStatusBadge } from "./status-badge";

const CAPABILITY_KEYS = [
  "acpV1",
  "mcpStreamableHttp",
  "pty",
  "webStatic",
] as const;

const createIdempotencyKey = () =>
  IdempotencyKeySchema.parse(
    globalThis.crypto !== undefined &&
      typeof globalThis.crypto.randomUUID === "function"
      ? globalThis.crypto.randomUUID()
      : `echo-${Date.now()}-${Math.random().toString(16).slice(2)}`
  );

interface CapabilityBadgesProps {
  readonly capabilities: SystemInfoOutput["capabilities"] | null;
  readonly unavailableLabel: string;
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
            variant={enabled ? "secondary" : "outline"}
          >
            {key}
          </Badge>
        );
      })}
    </>
  );
};

interface HostEchoRowProps {
  readonly hostId: HostId;
  readonly isConnected: boolean;
}

const HostEchoRow = ({ hostId, isConnected }: HostEchoRowProps) => {
  const { t } = useTranslation();
  const pool = useHostPool();
  const live = useHostLiveState(hostId);
  const [echoMessage, setEchoMessage] = useState("hello maltord");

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
    <div className="flex flex-col gap-2 pt-2.5">
      <form className="flex items-center gap-2" onSubmit={handleEchoSubmit}>
        <Input
          aria-label={t("echo.label")}
          autoCapitalize="off"
          autoComplete="off"
          autoCorrect="off"
          className="flex-1"
          data-testid="echo-input"
          disabled={isDisabled}
          onChange={(event) => {
            setEchoMessage(event.target.value);
          }}
          placeholder={t("echo.messagePlaceholder")}
          spellCheck={false}
          value={echoMessage}
        />
        <Button
          data-testid="echo-submit"
          disabled={isDisabled || echoMessage.trim().length === 0}
          size="sm"
          type="submit"
          variant="outline"
        >
          {echoMutation.isPending
            ? t("echo.sendingButton")
            : t("echo.sendButton")}
        </Button>
      </form>
      <div aria-live="polite">
        {live?.lastEcho === null || live?.lastEcho === undefined ? null : (
          <div
            className="bg-muted/60 flex flex-col gap-0.5 rounded-md px-2.5 py-2 text-xs"
            data-testid="echo-result"
          >
            <p
              className="text-foreground truncate font-mono"
              data-selectable="true"
              data-testid="echo-result-message"
            >
              {live.lastEcho.message}
            </p>
            <span
              className="text-muted-foreground truncate font-mono"
              data-selectable="true"
              data-testid="echo-result-daemon-instance-id"
            >
              {t("system.daemonInstanceId")}: {live.lastEcho.daemonInstanceId}
            </span>
          </div>
        )}
      </div>
    </div>
  );
};

export interface HostTelemetryPanelProps {
  readonly hostId: HostId;
}

/** Compact live connection telemetry and `system.echo` probe for the focused host inside Settings. */
export const HostTelemetryPanel = ({ hostId }: HostTelemetryPanelProps) => {
  const { t } = useTranslation();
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
  const unavailable = t("system.unavailable");

  return (
    <section
      className="bg-muted/30 divide-border/60 flex flex-col divide-y rounded-lg p-3"
      data-connection-state={live.state}
      data-testid="connection-status-banner"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5">
        <div aria-live="polite" className="flex min-w-0 flex-1 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <ConnectionStatusBadge
              state={live.state}
              testId="host-banner-status-badge"
            />
            <span className="text-foreground text-xs font-medium">
              {t(`connection.banners.${live.state}`)}
            </span>
          </div>
          {live.lastResyncReason === null ? null : (
            <span
              className="text-muted-foreground text-xs"
              data-selectable="true"
              data-testid="resync-reason"
            >
              {t("connection.resyncReasonLabel")}: {live.lastResyncReason}
            </span>
          )}
          {live.lastError === null ? null : (
            <p className="text-destructive text-xs" data-selectable="true">
              [{live.lastError.code}] {live.lastError.message}
            </p>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <Button
            disabled={!isConnected || infoQuery.isFetching}
            onClick={() => {
              // oxlint-disable-next-line typescript/no-floating-promises -- User-triggered TanStack Query refetch.
              infoQuery.refetch();
            }}
            size="xs"
            type="button"
            variant="ghost"
          >
            {t("system.refreshInfo")}
          </Button>
          <Button
            onClick={() => {
              pool.reconnectHost(hostId);
            }}
            size="xs"
            type="button"
            variant="outline"
          >
            <HugeiconsIcon
              aria-hidden="true"
              data-icon="inline-start"
              icon={RefreshCwIcon}
              strokeWidth={1.75}
            />
            {t("app.reconnect")}
          </Button>
        </div>
      </div>

      <dl className="grid grid-cols-1 gap-2 py-2.5 text-xs sm:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-0.5 sm:col-span-2">
          <dt className="text-muted-foreground">
            {t("system.daemonInstanceId")}
          </dt>
          <dd
            className="text-foreground truncate font-mono"
            data-selectable="true"
            data-testid="daemon-instance-id"
          >
            {live.daemonInstanceId ?? unavailable}
          </dd>
        </div>
        <div className="flex flex-col gap-0.5">
          <dt className="text-muted-foreground">{t("system.version")}</dt>
          <dd className="text-foreground font-mono" data-selectable="true">
            {systemInfo?.version ?? unavailable}
          </dd>
        </div>
        <div className="flex flex-col gap-0.5">
          <dt className="text-muted-foreground">{t("system.platform")}</dt>
          <dd className="text-foreground font-mono" data-selectable="true">
            {systemInfo === null
              ? unavailable
              : `${systemInfo.platform}/${systemInfo.arch}`}
          </dd>
        </div>
        <div className="flex flex-col gap-1 sm:col-span-2">
          <dt className="text-muted-foreground">{t("system.capabilities")}</dt>
          <dd className="flex flex-wrap gap-1">
            <CapabilityBadges
              capabilities={systemInfo?.capabilities ?? null}
              unavailableLabel={unavailable}
            />
          </dd>
        </div>
      </dl>

      <HostEchoRow hostId={hostId} isConnected={isConnected} />
    </section>
  );
};
