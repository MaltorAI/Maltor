import {
  Alert02Icon,
  CheckmarkCircle02Icon,
  InformationCircleIcon,
  MultiplicationSignCircleIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { cn } from "cn";

import { TokenTable } from "../shared/token-table";

const STATUS_FAMILIES = [
  {
    key: "info",
    title: "Info",
    label: "Syncing",
    description:
      "Active progress, background sync, and informational read-only notices.",
    cardClass:
      "border-status-info-border bg-status-info-subtle text-status-info-foreground",
    iconClass: "text-status-info",
    dotClass: "bg-status-info",
    pillClass: "border-status-info-border bg-card text-status-info-foreground",
    tokens: "--status-info / -subtle / -border / -foreground",
    icon: InformationCircleIcon,
  },
  {
    key: "success",
    title: "Success",
    label: "Healthy",
    description: "Completed runs, passing checks, and reachable hosts.",
    cardClass:
      "border-status-success-border bg-status-success-subtle text-status-success-foreground",
    iconClass: "text-status-success",
    dotClass: "bg-status-success",
    pillClass:
      "border-status-success-border bg-card text-status-success-foreground",
    tokens: "--status-success / -subtle / -border / -foreground",
    icon: CheckmarkCircle02Icon,
  },
  {
    key: "warning",
    title: "Warning",
    label: "Approval Needed",
    description:
      "Blocking approval prompts, elevated permissions, or degraded links.",
    cardClass:
      "border-status-warning-border bg-status-warning-subtle text-status-warning-foreground",
    iconClass: "text-status-warning",
    dotClass: "bg-status-warning",
    pillClass:
      "border-status-warning-border bg-card text-status-warning-foreground",
    tokens: "--status-warning / -subtle / -border / -foreground",
    icon: Alert02Icon,
  },
  {
    key: "danger",
    title: "Danger",
    label: "Failed",
    description:
      "Run failures, unreachable daemons, and irreversible destructive alerts.",
    cardClass:
      "border-status-danger-border bg-status-danger-subtle text-status-danger-foreground",
    iconClass: "text-status-danger",
    dotClass: "bg-status-danger",
    pillClass:
      "border-status-danger-border bg-card text-status-danger-foreground",
    tokens: "--status-danger / -subtle / -border / -foreground",
    icon: MultiplicationSignCircleIcon,
  },
] as const;

export default {
  "Status Cards": () => (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      {STATUS_FAMILIES.map((family) => (
        <div
          className={cn(
            "flex flex-col gap-2 rounded-xl border p-3.5",
            family.cardClass
          )}
          key={family.key}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-sm font-medium">
              <HugeiconsIcon
                aria-hidden="true"
                className={cn("size-4 shrink-0", family.iconClass)}
                icon={family.icon}
                strokeWidth={1.75}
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
      ))}
    </div>
  ),

  "Status Tokens": () => (
    <TokenTable
      headers={["Example", "Token Family", "Usage"]}
      rows={STATUS_FAMILIES.map((family) => ({
        key: family.key,
        cells: [
          <span
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium",
              family.cardClass
            )}
            key="pill"
          >
            <HugeiconsIcon
              aria-hidden="true"
              className={cn("size-3.5 shrink-0", family.iconClass)}
              icon={family.icon}
              strokeWidth={1.75}
            />
            {family.label}
          </span>,
          <code className="text-foreground font-mono" key="tok">
            {family.tokens}
          </code>,
          family.description,
        ],
      }))}
    />
  ),
};
