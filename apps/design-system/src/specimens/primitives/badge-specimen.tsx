import { CheckmarkCircle02Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Badge } from "@maltor/ui/components/ui/badge";
import { useTranslation } from "react-i18next";

export const BadgeSpecimen = () => {
  const { t } = useTranslation();

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-6">
      <div className="flex flex-col gap-2">
        <span className="text-muted-foreground text-xs font-medium">
          {t("primitivesMatrix.badgesLabel")}
        </span>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="default">default</Badge>
          <Badge variant="secondary">secondary</Badge>
          <Badge variant="outline">outline</Badge>
          <Badge variant="destructive">destructive</Badge>
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <span className="text-muted-foreground text-xs font-medium">
          {t("badgeSpecimen.metadataLabel")}
        </span>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="secondary">
            <HugeiconsIcon
              aria-hidden="true"
              data-icon="inline-start"
              icon={CheckmarkCircle02Icon}
              strokeWidth={2}
            />
            {t("badgeSpecimen.verified")}
          </Badge>
          <Badge variant="outline">
            <span className="font-mono tabular-nums">127.0.0.1:14310</span>
          </Badge>
          <Badge variant="outline">{t("badgeSpecimen.worktree")}</Badge>
        </div>
      </div>
    </div>
  );
};
