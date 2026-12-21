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
      <article className="maltor-prose flex min-w-0 flex-col gap-2">
        <h2 className="prose-h1">{t("typeSpecimen.proseTitle")}</h2>
        <h3 className="prose-h2">{t("typeSpecimen.summary")}</h3>
        <p>
          <strong>{t("typeSpecimen.result")}</strong>{" "}
          <a className="underline underline-offset-2" href="#verification">
            {t("typeSpecimen.details")}
          </a>
        </p>
        <h4 className="prose-h3" id="verification">
          {t("typeSpecimen.details")}
        </h4>
        <h5 className="prose-h4">{t("typeSpecimen.command")}</h5>
        <p>
          <code>pnpm check</code> · <em>{t("typeSpecimen.emphasis")}</em>
        </p>
        <h6 className="prose-h5">{t("typeSpecimen.output")}</h6>
        <pre className="bg-muted overflow-x-auto rounded-lg p-3 text-sm">
          <code>
            <span className="bold">PASS</span> theme/contrast.test.ts
          </code>
        </pre>
        <h6 className="prose-h6">{t("typeSpecimen.note")}</h6>
        <table className="text-left text-sm tabular-nums">
          <tbody>
            <tr>
              <th scope="row">{t("typeSpecimen.duration")}</th>
              <td>142 ms</td>
            </tr>
          </tbody>
        </table>
      </article>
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
