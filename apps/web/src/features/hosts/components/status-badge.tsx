import type { HostConnectionState } from "@maltor/contract";
import { Badge } from "@maltor/ui/components/ui/badge";
import { useTranslation } from "react-i18next";

type NativeBadgeVariant = "default" | "secondary" | "outline" | "destructive";

const STATE_BADGE_VARIANT: Record<HostConnectionState, NativeBadgeVariant> = {
  connected: "default",
  connecting: "secondary",
  reconnecting: "secondary",
  degraded: "outline",
  "replay-too-old": "outline",
  offline: "destructive",
  "auth-expired": "destructive",
  "host-unavailable": "destructive",
};

export interface ConnectionStatusBadgeProps {
  state: HostConnectionState;
}

export const ConnectionStatusBadge = ({
  state,
}: ConnectionStatusBadgeProps) => {
  const { t } = useTranslation();
  return (
    <Badge
      data-state={state}
      data-testid="connection-status-badge"
      variant={STATE_BADGE_VARIANT[state]}
    >
      {t(`connection.states.${state}`)}
    </Badge>
  );
};
