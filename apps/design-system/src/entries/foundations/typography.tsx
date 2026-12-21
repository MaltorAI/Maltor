import { Badge } from "@maltor/ui/components/ui/badge";
import { Button } from "@maltor/ui/components/ui/button";
import { Separator } from "@maltor/ui/components/ui/separator";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import type { CatalogEntry } from "../../catalog/schema";
import { DocPage } from "../../doc/page";
import { DocSection, LiveCanvas } from "../../doc/section";

const CLI_GLYPH_ROWS = [
  { id: "box-h", glyph: "─", label: "U+2500 BOX HORIZONTAL", code: "├─" },
  { id: "box-v", glyph: "│", label: "U+2502 BOX VERTICAL", code: "│ " },
  { id: "box-tl", glyph: "╭", label: "U+256D ARC TOP-LEFT", code: "╭─" },
  { id: "box-bl", glyph: "╰", label: "U+2570 ARC BOTTOM-LEFT", code: "╰─" },
  { id: "arrow", glyph: "→", label: "U+2192 RIGHT ARROW", code: "→ " },
  { id: "check", glyph: "✓", label: "U+2713 CHECK MARK", code: "✓ " },
  { id: "warn", glyph: "⚠", label: "U+26A0 WARNING SIGN", code: "⚠ " },
  { id: "dot", glyph: "●", label: "U+25CF STATUS DOT", code: "● " },
  { id: "braille", glyph: "⠋", label: "U+280B BRAILLE SPINNER", code: "⠋ " },
] as const;

interface TypographyEntryProps {
  readonly entry: CatalogEntry;
}

export const TypographyEntry = ({ entry }: TypographyEntryProps) => {
  const { t } = useTranslation();
  const [percent, setPercent] = useState(68.4);
  const [elapsedSec, setElapsedSec] = useState(14);
  const [tokens, setTokens] = useState(12_480);

  const handleTick = () => {
    setPercent((prev) => Number(((prev + 17) % 100).toFixed(1)));
    setElapsedSec((prev) => prev + 23);
    setTokens((prev) => prev + 4830);
  };

  const handleReset = () => {
    setPercent(68.4);
    setElapsedSec(14);
    setTokens(12_480);
  };

  return (
    <DocPage entry={entry}>
      <DocSection
        description={t("typographyDoc.scaleDesc")}
        title={t("typographyDoc.scaleTitle")}
      >
        <LiveCanvas>
          <div className="flex flex-col gap-3">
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
        </LiveCanvas>
      </DocSection>

      <DocSection
        description={t("typographyDoc.proseDesc")}
        title={t("typographyDoc.proseTitle")}
      >
        <LiveCanvas>
          <article className="maltor-prose flex min-w-0 flex-col gap-2">
            <h2 className="prose-h1">{t("typeSpecimen.proseTitle")}</h2>
            <h3 className="prose-h2">{t("typeSpecimen.summary")}</h3>
            <p>
              <strong>{t("typeSpecimen.result")}</strong>{" "}
              <a className="underline underline-offset-2" href="#prose-details">
                {t("typeSpecimen.details")}
              </a>
            </p>
            <h4 className="prose-h3" id="prose-details">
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
        </LiveCanvas>
      </DocSection>

      <DocSection
        description={t("typographyDoc.monoDesc")}
        title={t("typographyDoc.monoTitle")}
      >
        <div className="flex flex-col gap-4">
          <LiveCanvas>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-col gap-1">
                <span className="text-muted-foreground text-xs font-medium">
                  {t("typeSpecimen.monoLabel")}
                </span>
                <div className="text-foreground flex flex-wrap items-center gap-4 font-mono text-sm font-medium tabular-nums">
                  <span>{percent.toFixed(1)}%</span>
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

            <Separator className="my-4" />

            <div className="flex flex-col gap-2 font-mono text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="outline">Disambiguation</Badge>
                <span className="text-foreground">
                  0O 1Il | =&gt; === !== -&gt; &lt;= &gt;=
                </span>
              </div>
              <div
                className="bg-muted text-foreground rounded-lg p-3"
                data-terminal-surface="true"
              >
                <p className="text-muted-foreground mb-2 text-xs">
                  {t("typographyDoc.cliGlyphHeading")}
                </p>
                <div className="grid grid-cols-1 gap-1 sm:grid-cols-3">
                  {CLI_GLYPH_ROWS.map((row) => (
                    <div
                      className="flex items-center justify-between gap-2"
                      key={row.id}
                    >
                      <span>
                        {row.code} {row.glyph}
                      </span>
                      <span className="text-muted-foreground truncate">
                        {row.label}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </LiveCanvas>
        </div>
      </DocSection>
    </DocPage>
  );
};
