import {
  Alert02Icon,
  CheckmarkCircle02Icon,
  InformationCircleIcon,
  MultiplicationSignCircleIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { cn } from "cn";
import { useTranslation } from "react-i18next";

export const StatusesSpecimen = () => {
  const { t } = useTranslation();

  const families = [
    {
      key: "info",
      title: t("statusCards.infoTitle"),
      label: t("statusCards.infoLabel"),
      desc: t("statusCards.infoDesc"),
      cardClass:
        "border-status-info-border bg-status-info-subtle text-status-info-foreground",
      solidClass: "bg-status-info text-primary-foreground",
      icon: InformationCircleIcon,
    },
    {
      key: "success",
      title: t("statusCards.successTitle"),
      label: t("statusCards.successLabel"),
      desc: t("statusCards.successDesc"),
      cardClass:
        "border-status-success-border bg-status-success-subtle text-status-success-foreground",
      solidClass: "bg-status-success text-primary-foreground",
      icon: CheckmarkCircle02Icon,
    },
    {
      key: "warning",
      title: t("statusCards.warningTitle"),
      label: t("statusCards.warningLabel"),
      desc: t("statusCards.warningDesc"),
      cardClass:
        "border-status-warning-border bg-status-warning-subtle text-status-warning-foreground",
      solidClass: "bg-status-warning text-primary-foreground",
      icon: Alert02Icon,
    },
    {
      key: "danger",
      title: t("statusCards.dangerTitle"),
      label: t("statusCards.dangerLabel"),
      desc: t("statusCards.dangerDesc"),
      cardClass:
        "border-status-danger-border bg-status-danger-subtle text-status-danger-foreground",
      solidClass: "bg-status-danger text-primary-foreground",
      icon: MultiplicationSignCircleIcon,
    },
  ] as const;

  return (
    <div className="mx-auto grid w-full max-w-3xl grid-cols-1 gap-3 sm:grid-cols-2">
      {families.map((family) => (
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
                className="size-4 shrink-0"
                icon={family.icon}
                strokeWidth={1.75}
              />
              {family.title}
            </span>
            <span
              className={cn(
                "rounded-full px-2 py-0.5 text-xs font-medium",
                family.solidClass
              )}
            >
              {family.label}
            </span>
          </div>
          <p className="text-xs leading-relaxed">{family.desc}</p>
        </div>
      ))}
    </div>
  );
};
