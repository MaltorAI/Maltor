import {
  Alert02Icon,
  CheckmarkCircle02Icon,
  InformationCircleIcon,
  MultiplicationSignCircleIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { cn } from "cn";
import { useTranslation } from "react-i18next";

import type { CatalogEntry } from "../../catalog/schema";
import { DocPage } from "../../doc/page";
import { DocSection, LiveCanvas, SpecTable } from "../../doc/section";

interface StatusesEntryProps {
  readonly entry: CatalogEntry;
}

export const StatusesEntry = ({ entry }: StatusesEntryProps) => {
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
      tokens: "--status-info / -subtle / -border / -foreground",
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
      tokens: "--status-success / -subtle / -border / -foreground",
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
      tokens: "--status-warning / -subtle / -border / -foreground",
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
      tokens: "--status-danger / -subtle / -border / -foreground",
      icon: MultiplicationSignCircleIcon,
    },
  ] as const;

  return (
    <DocPage entry={entry}>
      <DocSection
        description={t("statusesDoc.familiesDesc")}
        title={t("statusesDoc.familiesTitle")}
      >
        <div className="flex flex-col gap-5">
          <LiveCanvas>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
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
          </LiveCanvas>

          <SpecTable
            headers={[
              t("doc.tableHeaders.example"),
              t("doc.tableHeaders.token"),
              t("doc.tableHeaders.usage"),
            ]}
            rows={families.map((family) => ({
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
                    className="size-3.5 shrink-0"
                    icon={family.icon}
                    strokeWidth={1.75}
                  />
                  {family.label}
                </span>,
                <code className="font-mono" key="tok">
                  {family.tokens}
                </code>,
                family.desc,
              ],
            }))}
          />
        </div>
      </DocSection>
    </DocPage>
  );
};
