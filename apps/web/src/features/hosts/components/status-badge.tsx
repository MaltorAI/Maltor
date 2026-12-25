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
  readonly state: HostConnectionState;
  readonly testId?: string;
}

export const ConnectionStatusBadge = ({
  state,
  testId = "connection-status-badge",
}: ConnectionStatusBadgeProps) => {
  const { t } = useTranslation();
  return (
    <Badge
      data-state={state}
      data-testid={testId}
      variant={STATE_BADGE_VARIANT[state]}
    >
      {t(`connection.states.${state}`)}
    </Badge>
  );
};
