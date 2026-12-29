import {
  IconAlertTriangle,
  IconCircleCheck,
  IconCircleX,
  IconInfoCircle,
} from "@tabler/icons-react";
import { cn } from "cn";

import { TokenTable } from "../shared/token-table";

const STATUS_FAMILIES = [
  {
    key: "info",
    title: "Info",
    label: "Syncing",
    description:
      "Active progress, background sync, and informational read-only notices.",
    cardClass: "border-info/25 bg-info/10 text-info-foreground",
    iconClass: "text-info",
    dotClass: "bg-info",
    pillClass: "border-info/25 bg-card text-info-foreground",
    tokens: "--info / --info-foreground (+ /10 fill, /25 border)",
    icon: IconInfoCircle,
  },
  {
    key: "success",
    title: "Success",
    label: "Healthy",
    description: "Completed runs, passing checks, and reachable hosts.",
    cardClass: "border-success/25 bg-success/10 text-success-foreground",
    iconClass: "text-success",
    dotClass: "bg-success",
    pillClass: "border-success/25 bg-card text-success-foreground",
    tokens: "--success / --success-foreground (+ /10 fill, /25 border)",
    icon: IconCircleCheck,
  },
  {
    key: "warning",
    title: "Warning",
    label: "Approval Needed",
    description:
      "Blocking approval prompts, elevated permissions, or degraded links.",
    cardClass: "border-warning/25 bg-warning/10 text-warning-foreground",
    iconClass: "text-warning",
    dotClass: "bg-warning",
    pillClass: "border-warning/25 bg-card text-warning-foreground",
    tokens: "--warning / --warning-foreground (+ /10 fill, /25 border)",
    icon: IconAlertTriangle,
  },
  {
    key: "destructive",
    title: "Destructive",
    label: "Failed",
    description:
      "Run failures, unreachable daemons, and irreversible destructive alerts.",
    cardClass:
      "border-destructive/25 bg-destructive/10 text-destructive-foreground",
    iconClass: "text-destructive",
    dotClass: "bg-destructive",
    pillClass: "border-destructive/25 bg-card text-destructive-foreground",
    tokens: "--destructive / --destructive-foreground (+ /10 fill, /25 border)",
    icon: IconCircleX,
  },
] as const;

export default {
  "Status Cards": () => (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      {STATUS_FAMILIES.map((family) => {
        const Icon = family.icon;
        return (
          <div
            className={cn(
              "flex flex-col gap-2 rounded-xl border p-3.5",
              family.cardClass
            )}
            key={family.key}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-sm font-medium">
                <Icon
                  aria-hidden="true"
                  className={cn("size-4 shrink-0", family.iconClass)}
                  stroke={1.75}
                />
                {family.title}
              </span>
              <span
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-medium",
                  family.pillClass
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn("size-1.5 rounded-full", family.dotClass)}
                />
                {family.label}
              </span>
            </div>
            <p className="text-xs leading-relaxed">{family.description}</p>
          </div>
        );
      })}
    </div>
  ),

  "Status Tokens": () => (
    <TokenTable
      headers={["Example", "Token Family", "Usage"]}
      rows={STATUS_FAMILIES.map((family) => {
        const Icon = family.icon;
        return {
          key: family.key,
          cells: [
            <span
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium",
                family.cardClass
              )}
              key="pill"
            >
              <Icon
                aria-hidden="true"
                className={cn("size-3.5 shrink-0", family.iconClass)}
                stroke={1.75}
              />
              {family.label}
            </span>,
            <code className="text-foreground font-mono" key="tok">
              {family.tokens}
            </code>,
            family.description,
          ],
        };
      })}
    />
  ),
};
