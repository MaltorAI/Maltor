import { Badge } from "@maltor/ui/components/ui/badge";
import { Button } from "@maltor/ui/components/ui/button";
import { fontStore } from "@maltor/ui/fonts/store";
import { useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";

import type { CatalogEntry } from "../../catalog/schema";
import { DocPage } from "../../doc/page";
import { DocSection, LiveCanvas, SpecTable } from "../../doc/section";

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
  const fontSnapshot = useSyncExternalStore(
    fontStore.subscribe,
    fontStore.getSnapshot
  );
  const [percent, setPercent] = useState(68.4);
  const [elapsedSec, setElapsedSec] = useState(14);
  const [tokens, setTokens] = useState(12_480);

  const { proseFontSize, codeFontSize, codeLigatures } =
    fontSnapshot.preferences;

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
        <SpecTable
          headers={[
            t("doc.tableHeaders.example"),
            t("doc.tableHeaders.token"),
            t("doc.tableHeaders.usage"),
          ]}
          rows={[
            {
              key: "h1",
              cells: [
                <span
                  className="text-foreground text-2xl leading-tight font-semibold tracking-tight"
                  key="ex"
                >
                  {t("typeSpecimen.h1Sample")}
                </span>,
                <div className="flex flex-col gap-0.5 font-mono" key="tok">
                  <code>text-2xl font-semibold tracking-tight</code>
                  <span className="text-muted-foreground">
                    24px · 600 · lh 1.25
                  </span>
                </div>,
                t("typographyDoc.scaleUsage.h1"),
              ],
            },
            {
              key: "h2",
              cells: [
                <span
                  className="text-foreground text-lg leading-snug font-semibold"
                  key="ex"
                >
                  {t("typeSpecimen.h2Sample")}
                </span>,
                <div className="flex flex-col gap-0.5 font-mono" key="tok">
                  <code>text-lg font-semibold leading-snug</code>
                  <span className="text-muted-foreground">
                    18px · 600 · lh 1.375
                  </span>
                </div>,
                t("typographyDoc.scaleUsage.h2"),
              ],
            },
            {
              key: "h3",
              cells: [
                <span
                  className="text-foreground text-base leading-snug font-medium"
                  key="ex"
                >
                  {t("typeSpecimen.h3Sample")}
                </span>,
                <div className="flex flex-col gap-0.5 font-mono" key="tok">
                  <code>text-base font-medium</code>
                  <span className="text-muted-foreground">
                    16px · 500 · lh 1.375
                  </span>
                </div>,
                t("typographyDoc.scaleUsage.h3"),
              ],
            },
            {
              key: "body-sm",
              cells: [
                <span
                  className="text-foreground text-sm leading-normal"
                  key="ex"
                >
                  {t("typeSpecimen.bodySample")}
                </span>,
                <div className="flex flex-col gap-0.5 font-mono" key="tok">
                  <code>text-sm leading-normal</code>
                  <span className="text-muted-foreground">
                    14px · 400 · lh 1.5
                  </span>
                </div>,
                t("typographyDoc.scaleUsage.body"),
              ],
            },
            {
              key: "prose",
              cells: [
                <span className="maltor-prose block" key="ex">
                  {t("typeSpecimen.proseSample")}
                </span>,
                <div className="flex flex-col gap-0.5 font-mono" key="tok">
                  <code>.maltor-prose (--app-prose-size)</code>
                  <span className="text-muted-foreground tabular-nums">
                    {proseFontSize}px · 400 · lh 1.65 · 65ch
                  </span>
                </div>,
                t("typographyDoc.scaleUsage.prose"),
              ],
            },
            {
              key: "label-xs",
              cells: [
                <span
                  className="text-muted-foreground text-xs font-medium"
                  key="ex"
                >
                  {t("typeSpecimen.labelSample")}
                </span>,
                <div className="flex flex-col gap-0.5 font-mono" key="tok">
                  <code>text-xs font-medium</code>
                  <span className="text-muted-foreground">
                    12px · 500 · lh 1.33
                  </span>
                </div>,
                t("typographyDoc.scaleUsage.label"),
              ],
            },
            {
              key: "code",
              cells: [
                <code
                  className="bg-muted text-foreground border-hairline rounded-md border px-2 py-0.5 font-mono [font-size:var(--app-code-size)]"
                  key="ex"
                >
                  pnpm check · 142ms
                </code>,
                <div className="flex flex-col gap-0.5 font-mono" key="tok">
                  <code>font-mono (--app-code-size)</code>
                  <span className="text-muted-foreground tabular-nums">
                    {codeFontSize}px · 400 · tabular-nums
                  </span>
                </div>,
                t("typographyDoc.scaleUsage.code"),
              ],
            },
          ]}
        />
      </DocSection>

      <DocSection
        description={t("typographyDoc.proseDesc")}
        title={t("typographyDoc.proseTitle")}
      >
        <LiveCanvas flush>
          <div className="border-hairline bg-muted/40 flex flex-wrap items-center justify-between gap-2 border-b px-5 py-2.5 text-xs">
            <span className="text-muted-foreground font-mono">
              .maltor-prose · GFM
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge variant="outline">Prose {proseFontSize}px</Badge>
              <Badge variant="outline">Code {codeFontSize}px</Badge>
            </div>
          </div>

          <div className="p-6">
            <article className="maltor-prose min-w-0">
              <h2 className="prose-h1">{t("typeSpecimen.proseTitle")}</h2>
              <p>
                <strong>{t("typeSpecimen.result")}</strong>{" "}
                <em>{t("typeSpecimen.emphasis")}</em> ·{" "}
                <del>{t("typeSpecimen.strikethrough")}</del> ·{" "}
                <code>pnpm check</code> ·{" "}
                <a href="#prose-gfm-table">{t("typeSpecimen.details")}</a>
              </p>

              <h3 className="prose-h2">{t("typeSpecimen.summary")}</h3>
              <ul>
                <li>
                  {t("typeSpecimen.bulletOne")}
                  <ul>
                    <li>{t("typeSpecimen.bulletNested")}</li>
                  </ul>
                </li>
                <li>{t("typeSpecimen.bulletTwo")}</li>
              </ul>

              <h4 className="prose-h3">{t("typeSpecimen.orderedHeading")}</h4>
              <ol>
                <li>{t("typeSpecimen.stepOne")}</li>
                <li>{t("typeSpecimen.stepTwo")}</li>
              </ol>

              <h5 className="prose-h4">{t("typeSpecimen.checklistHeading")}</h5>
              <ul className="contains-task-list">
                <li className="task-list-item">
                  <input
                    aria-label={t("typeSpecimen.taskDone")}
                    checked
                    readOnly
                    type="checkbox"
                  />
                  <span>{t("typeSpecimen.taskDone")}</span>
                </li>
                <li className="task-list-item">
                  <input
                    aria-label={t("typeSpecimen.taskTodo")}
                    checked={false}
                    readOnly
                    type="checkbox"
                  />
                  <span>{t("typeSpecimen.taskTodo")}</span>
                </li>
              </ul>

              <blockquote>
                <p>{t("typeSpecimen.quotePrimary")}</p>
                <blockquote>
                  <p>{t("typeSpecimen.quoteNested")}</p>
                </blockquote>
              </blockquote>

              <hr />

              <h6 className="prose-h5" id="prose-gfm-table">
                {t("typeSpecimen.tableHeading")}
              </h6>
              <table>
                <thead>
                  <tr>
                    <th scope="col">{t("typeSpecimen.tableColSurface")}</th>
                    <th scope="col">{t("typeSpecimen.tableColToken")}</th>
                    <th scope="col">{t("typeSpecimen.tableColLatency")}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>Web Shell</td>
                    <td>
                      <code>--app-prose-size</code>
                    </td>
                    <td>14 ms</td>
                  </tr>
                  <tr>
                    <td>Terminal PTY</td>
                    <td>
                      <code>--app-code-size</code>
                    </td>
                    <td>6 ms</td>
                  </tr>
                </tbody>
              </table>

              <h6 className="prose-h6">{t("typeSpecimen.output")}</h6>
              <pre>
                <code>
                  <span className="text-code-keyword">export const</span>{" "}
                  <span className="text-code-function">gate</span>{" "}
                  <span className="text-code-operator">=</span>{" "}
                  <span className="text-code-string">&quot;PASS&quot;</span>;
                  {"\n"}
                  <span className="bold text-status-success-foreground">
                    PASS
                  </span>{" "}
                  packages/ui/src/theme/contrast.test.ts (110 tests)
                </code>
              </pre>
            </article>
          </div>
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
                <span className="text-foreground text-sm font-medium">
                  {t("typeSpecimen.monoLabel")}
                </span>
                <p className="text-muted-foreground text-xs">
                  {t("typographyDoc.tabularHint")}
                </p>
                <div className="text-foreground mt-1 flex flex-wrap items-center gap-4 font-mono text-sm font-medium tabular-nums">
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
          </LiveCanvas>

          <LiveCanvas>
            <div className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-foreground text-sm font-medium">
                  {t("typographyDoc.ligaturesCardTitle")}
                </span>
                <Badge variant={codeLigatures ? "default" : "outline"}>
                  {codeLigatures
                    ? t("typographyDoc.ligaturesActive")
                    : t("typographyDoc.ligaturesInactive")}
                </Badge>
              </div>
              <p className="text-muted-foreground text-xs leading-relaxed">
                {t("typographyDoc.ligaturesCardHint")}
              </p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="bg-muted border-hairline flex flex-col gap-1 rounded-xl border p-3.5">
                  <span className="text-muted-foreground text-xs">
                    {t("typographyDoc.disambiguationLabel")}
                  </span>
                  <span className="text-foreground font-mono text-base tracking-wide">
                    0O 1Il | S5 Z2 B8
                  </span>
                </div>
                <div className="bg-muted border-hairline flex flex-col gap-1 rounded-xl border p-3.5">
                  <span className="text-muted-foreground text-xs">
                    {t("typographyDoc.codeLigaturesSampleLabel")}
                  </span>
                  <span className="text-foreground font-mono text-base tracking-wide">
                    =&gt; === !== -&gt; &lt;= &gt;= ::
                  </span>
                </div>
              </div>
            </div>
          </LiveCanvas>

          <LiveCanvas>
            <div className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-foreground text-sm font-medium">
                  {t("typographyDoc.cliCardTitle")}
                </span>
                <Badge variant="secondary">data-terminal-surface=true</Badge>
              </div>
              <p className="text-muted-foreground text-xs leading-relaxed">
                {t("typographyDoc.cliGlyphHeading")}
              </p>
              <div
                className="bg-muted text-foreground rounded-xl p-3 font-mono text-xs"
                data-terminal-surface="true"
              >
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {CLI_GLYPH_ROWS.map((row) => (
                    <div
                      className="bg-card border-hairline flex items-center justify-between gap-3 rounded-lg border px-2.5 py-1.5"
                      key={row.id}
                    >
                      <span className="shrink-0 font-medium">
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
