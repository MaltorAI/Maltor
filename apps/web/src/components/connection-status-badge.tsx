import type { HostConnectionState } from "@maltor/contract";
import { useTranslation } from "react-i18next";

import type { BadgeVariant } from "@/components/ui/badge";
import { Badge } from "@/components/ui/badge";

const STATE_BADGE_VARIANT: Record<HostConnectionState, BadgeVariant> = {
  connected: "connected",
  connecting: "connecting",
  reconnecting: "connecting",
  degraded: "degraded",
  "replay-too-old": "degraded",
  offline: "error",
  "auth-expired": "error",
  "host-unavailable": "error",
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
