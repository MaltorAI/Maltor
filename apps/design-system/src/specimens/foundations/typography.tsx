import { Button } from "@maltor/ui/components/ui/button";
import { Separator } from "@maltor/ui/components/ui/separator";
import { useState } from "react";
import { useTranslation } from "react-i18next";

export const TypographySpecimen = () => {
  const { t } = useTranslation();
  const [percent, setPercent] = useState(28);
  const [elapsedSec, setElapsedSec] = useState(14);
  const [tokens, setTokens] = useState(12_480);

  const handleTick = () => {
    setPercent((prev) => (prev + 17) % 100);
    setElapsedSec((prev) => prev + 23);
    setTokens((prev) => prev + 4830);
  };

  const handleReset = () => {
    setPercent(28);
    setElapsedSec(14);
    setTokens(12_480);
  };

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-5">
      <div className="flex flex-col gap-2">
        <p className="text-foreground text-2xl leading-tight font-semibold tracking-tight">
          {t("typeSpecimen.h1Sample")}
        </p>
        <p className="text-foreground text-lg leading-snug font-semibold">
          {t("typeSpecimen.h2Sample")}
        </p>
        <p className="text-foreground text-base leading-snug font-medium">
          {t("typeSpecimen.h3Sample")}
        </p>
        <p className="text-foreground text-sm leading-normal">
          {t("typeSpecimen.bodySample")}
        </p>
        <p className="text-muted-foreground max-w-prose text-base leading-relaxed">
          {t("typeSpecimen.proseSample")}
        </p>
        <p className="text-muted-foreground text-xs font-medium">
          {t("typeSpecimen.labelSample")}
        </p>
      </div>

      <Separator />

      <div className="bg-muted flex flex-wrap items-center justify-between gap-3 rounded-xl p-3.5">
        <div className="flex flex-col gap-1">
          <span className="text-muted-foreground text-xs font-medium">
            {t("typeSpecimen.monoLabel")}
          </span>
          <div className="text-foreground flex flex-wrap items-center gap-4 font-mono text-sm font-medium tabular-nums">
            <span>{percent}%</span>
            <span>
              {t("typeSpecimen.elapsedLabel")} {elapsedSec}s
            </span>
            <span>
              {t("typeSpecimen.tokensLabel")} {tokens.toLocaleString()}
            </span>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button onClick={handleTick} size="sm" type="button">
            {t("typeSpecimen.simulateTick")}
          </Button>
          <Button
            onClick={handleReset}
            size="sm"
            type="button"
            variant="outline"
          >
            {t("typeSpecimen.resetCounter")}
          </Button>
        </div>
      </div>
    </div>
  );
};
