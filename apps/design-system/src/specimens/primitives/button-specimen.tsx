import { Loading03Icon, RefreshIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Badge } from "@maltor/ui/components/ui/badge";
import { Button } from "@maltor/ui/components/ui/button";
import { cn } from "cn";
import { useState } from "react";
import { useTranslation } from "react-i18next";

const INTERACTION_STATE_KEYS = [
  "primitivesMatrix.states.default",
  "primitivesMatrix.states.hover",
  "primitivesMatrix.states.active",
  "primitivesMatrix.states.focusVisible",
  "primitivesMatrix.states.selected",
  "primitivesMatrix.states.loading",
  "primitivesMatrix.states.disabled",
  "primitivesMatrix.states.error",
] as const;

export const ButtonSpecimen = () => {
  const { t } = useTranslation();
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState(true);

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-6">
      <div className="flex flex-col gap-2">
        <span className="text-muted-foreground text-xs font-medium">
          {t("primitivesMatrix.buttonsLabel")}
        </span>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="default">
            default
          </Button>
          <Button type="button" variant="secondary">
            secondary
          </Button>
          <Button type="button" variant="outline">
            outline
          </Button>
          <Button type="button" variant="ghost">
            ghost
          </Button>
          <Button type="button" variant="destructive">
            destructive
          </Button>
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <span className="text-muted-foreground text-xs font-medium">
          {t("primitivesMatrix.sizesLabel")}
        </span>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="xs" type="button" variant="outline">
            xs
          </Button>
          <Button size="sm" type="button" variant="outline">
            sm
          </Button>
          <Button size="default" type="button" variant="outline">
            default
          </Button>
          <Button size="lg" type="button" variant="outline">
            lg
          </Button>
          <Button
            aria-pressed={selected}
            onClick={() => {
              setSelected((prev) => !prev);
            }}
            size="default"
            type="button"
            variant={selected ? "default" : "outline"}
          >
            {t("primitivesMatrix.selectedButton")}
          </Button>
          <Button
            disabled={loading}
            onClick={() => {
              setLoading(true);
            }}
            size="default"
            type="button"
          >
            <HugeiconsIcon
              aria-hidden="true"
              className={cn(
                "size-4 shrink-0",
                loading && "animate-spin motion-reduce:animate-none"
              )}
              data-icon="inline-start"
              icon={loading ? Loading03Icon : RefreshIcon}
              strokeWidth={2}
            />
            {t("primitivesMatrix.loadingButton")}
          </Button>
          <Button
            onClick={() => {
              setLoading((prev) => !prev);
            }}
            size="sm"
            type="button"
            variant="ghost"
          >
            {t("primitivesMatrix.toggleLoading")}
          </Button>
          <Button disabled type="button" variant="secondary">
            {t("primitivesMatrix.disabledButton")}
          </Button>
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <span className="text-muted-foreground text-xs font-medium">
          {t("primitivesMatrix.statesSummaryLabel")}
        </span>
        <div className="flex flex-wrap items-center gap-1.5">
          {INTERACTION_STATE_KEYS.map((key) => (
            <Badge key={key} variant="outline">
              {t(key)}
            </Badge>
          ))}
        </div>
      </div>
    </div>
  );
};
