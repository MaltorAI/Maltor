import {
  CheckmarkCircle02Icon,
  Loading03Icon,
  RotateLeft01Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Badge } from "@maltor/ui/components/ui/badge";
import { Button } from "@maltor/ui/components/ui/button";
import { toast } from "@maltor/ui/components/ui/toast";
import {
  DEFAULT_CODE_LIGATURES,
  DEFAULT_MONO_PRESET_ID,
  DEFAULT_SANS_PRESET_ID,
  OFFICIAL_FONT_PAIRS,
  OFFICIAL_MONO_PRESETS,
  OFFICIAL_SANS_PRESETS,
} from "@maltor/ui/fonts/presets";
import { fontStore } from "@maltor/ui/fonts/store";
import type {
  FontLoadStatus,
  OfficialFontPairId,
  OfficialMonoFontPresetId,
  OfficialSansFontPresetId,
} from "@maltor/ui/fonts/types";
import { cn } from "cn";
import { useId, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";

const PAIR_DISPLAY_LABELS: Record<OfficialFontPairId, string> = {
  inter: "Inter + JetBrains Mono",
  geist: "Geist + Geist Mono",
  "ibm-plex": "IBM Plex Sans + IBM Plex Mono",
  system: "System Sans + System Mono",
};

const PAIR_ROLE_KEYS: Record<
  OfficialFontPairId,
  | "fonts.pairs.interRole"
  | "fonts.pairs.geistRole"
  | "fonts.pairs.ibmPlexRole"
  | "fonts.pairs.systemRole"
> = {
  inter: "fonts.pairs.interRole",
  geist: "fonts.pairs.geistRole",
  "ibm-plex": "fonts.pairs.ibmPlexRole",
  system: "fonts.pairs.systemRole",
};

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

const renderLoadBadge = (
  status: FontLoadStatus,
  loadingLabel: string,
  errorLabel: string
) => {
  if (status === "loading") {
    return (
      <Badge variant="outline">
        <HugeiconsIcon
          aria-hidden="true"
          className="animate-spin motion-reduce:animate-none"
          data-icon="inline-start"
          icon={Loading03Icon}
          strokeWidth={2}
        />
        {loadingLabel}
      </Badge>
    );
  }
  if (status === "error") {
    return <Badge variant="destructive">{errorLabel}</Badge>;
  }
  return null;
};

const handleSelectSans = (presetId: OfficialSansFontPresetId) => {
  fontStore.setSansPreset(presetId);
};

const handleSelectMono = (presetId: OfficialMonoFontPresetId) => {
  fontStore.setMonoPreset(presetId);
};

/** V1 Official 4-Preset Font Studio page consuming `@maltor/ui/fonts/*` with bilingual and CLI previews. */
export const FontsPage = () => {
  const { t } = useTranslation();
  const ligaturesLabelId = useId();
  const snapshot = useSyncExternalStore(
    fontStore.subscribe,
    fontStore.getSnapshot
  );
  const { preferences, activePairId, sansStatus, monoStatus } = snapshot;

  const [percent, setPercent] = useState(68.4);
  const [completedRuns, setCompletedRuns] = useState(142);

  const isDefaultConfig =
    preferences.sansPresetId === DEFAULT_SANS_PRESET_ID &&
    preferences.monoPresetId === DEFAULT_MONO_PRESET_ID &&
    preferences.codeLigatures === DEFAULT_CODE_LIGATURES;

  const handleSelectPair = (pairId: OfficialFontPairId) => {
    fontStore.setFontPair(pairId);
    toast.add({
      title: t("fonts.toastPairApplied"),
      description: PAIR_DISPLAY_LABELS[pairId],
      type: "info",
    });
  };

  const handleToggleLigatures = () => {
    fontStore.setCodeLigatures(!preferences.codeLigatures);
  };

  const handleResetDefaults = () => {
    fontStore.resetFonts();
    toast.add({
      title: t("fonts.toastReset"),
      type: "success",
    });
  };

  const handleTickMetrics = () => {
    setPercent((prev) => Number(((prev + 17) % 100).toFixed(1)));
    setCompletedRuns((prev) => prev + 19);
  };

  const handleResetMetrics = () => {
    setPercent(68.4);
    setCompletedRuns(142);
  };

  return (
    <article className="flex flex-col gap-10">
      <header className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-4">
          <h1 className="text-foreground text-2xl font-semibold tracking-tight md:text-3xl">
            {t("fonts.title")}
          </h1>

          <Button
            data-testid="fonts-reset-button"
            disabled={isDefaultConfig}
            onClick={handleResetDefaults}
            size="sm"
            type="button"
            variant="outline"
          >
            <HugeiconsIcon
              aria-hidden="true"
              data-icon="inline-start"
              icon={RotateLeft01Icon}
              strokeWidth={1.75}
            />
            {t("fonts.restoreDefaults")}
          </Button>
        </div>

        <p className="text-muted-foreground max-w-2xl text-sm leading-relaxed md:text-base">
          {t("fonts.description")}
        </p>
      </header>

      <section
        aria-labelledby="font-pairs-heading"
        className="flex flex-col gap-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-col gap-1">
            <h2
              className="text-foreground text-base font-semibold tracking-tight"
              id="font-pairs-heading"
            >
              {t("fonts.pairsHeading")}
            </h2>
            <p className="text-muted-foreground text-sm">
              {t("fonts.pairsDesc")}
            </p>
          </div>
          {activePairId === null ? (
            <Badge variant="outline">{t("fonts.customMixBadge")}</Badge>
          ) : null}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {OFFICIAL_FONT_PAIRS.map((pair) => {
            const isSelected = activePairId === pair.id;
            return (
              <button
                aria-pressed={isSelected}
                className={cn(
                  "focus-visible:border-ring focus-visible:ring-ring/50 flex flex-col items-start gap-1.5 rounded-xl border p-4 text-start transition-colors outline-none focus-visible:ring-3",
                  isSelected
                    ? "border-hairline-strong bg-muted"
                    : "border-hairline bg-background hover:bg-muted/50"
                )}
                data-testid={`font-pair-${pair.id}`}
                key={pair.id}
                onClick={() => {
                  handleSelectPair(pair.id);
                }}
                type="button"
              >
                <div className="flex w-full items-center justify-between gap-2">
                  <span className="text-foreground text-sm font-medium">
                    {PAIR_DISPLAY_LABELS[pair.id]}
                  </span>
                  {isSelected ? (
                    <HugeiconsIcon
                      aria-hidden="true"
                      className="text-foreground size-4 shrink-0"
                      icon={CheckmarkCircle02Icon}
                      strokeWidth={2}
                    />
                  ) : null}
                </div>
                <span className="text-muted-foreground text-xs leading-relaxed">
                  {t(PAIR_ROLE_KEYS[pair.id])}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      <section
        aria-labelledby="font-advanced-heading"
        className="flex flex-col gap-6"
      >
        <div className="flex flex-col gap-1">
          <h2
            className="text-foreground text-base font-semibold tracking-tight"
            id="font-advanced-heading"
          >
            {t("fonts.advancedHeading")}
          </h2>
          <p className="text-muted-foreground text-sm">
            {t("fonts.advancedDesc")}
          </p>
        </div>

        <div className="flex flex-col gap-5">
          <div className="flex flex-col gap-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-foreground text-sm font-medium">
                {t("fonts.interfaceFontLabel")}
              </span>
              {renderLoadBadge(
                sansStatus,
                t("fonts.statusLoading"),
                t("fonts.statusError")
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              {OFFICIAL_SANS_PRESETS.map((preset) => {
                const isActive = preferences.sansPresetId === preset.id;
                return (
                  <Button
                    aria-pressed={isActive}
                    data-testid={`font-sans-${preset.id}`}
                    key={preset.id}
                    onClick={() => {
                      handleSelectSans(preset.id);
                    }}
                    size="sm"
                    type="button"
                    variant={isActive ? "default" : "outline"}
                  >
                    {preset.name}
                  </Button>
                );
              })}
            </div>
            <p className="text-muted-foreground text-xs">
              {t("fonts.interfaceFontHint")}
            </p>
          </div>

          <div className="flex flex-col gap-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-foreground text-sm font-medium">
                {t("fonts.codeFontLabel")}
              </span>
              {renderLoadBadge(
                monoStatus,
                t("fonts.statusLoading"),
                t("fonts.statusError")
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              {OFFICIAL_MONO_PRESETS.map((preset) => {
                const isActive = preferences.monoPresetId === preset.id;
                return (
                  <Button
                    aria-pressed={isActive}
                    data-testid={`font-mono-${preset.id}`}
                    key={preset.id}
                    onClick={() => {
                      handleSelectMono(preset.id);
                    }}
                    size="sm"
                    type="button"
                    variant={isActive ? "default" : "outline"}
                  >
                    {preset.name}
                  </Button>
                );
              })}
            </div>
            <p className="text-muted-foreground text-xs">
              {t("fonts.codeFontHint")}
            </p>
          </div>
        </div>

        <div className="border-hairline flex flex-wrap items-center justify-between gap-4 rounded-xl border p-4">
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <span
              className="text-foreground text-sm font-medium"
              id={ligaturesLabelId}
            >
              {t("fonts.ligaturesLabel")}
            </span>
            <p className="text-muted-foreground text-xs leading-relaxed">
              {t("fonts.ligaturesHint")}
            </p>
          </div>
          <Button
            aria-checked={preferences.codeLigatures}
            aria-labelledby={ligaturesLabelId}
            data-testid="font-ligatures-toggle"
            onClick={handleToggleLigatures}
            role="switch"
            size="sm"
            type="button"
            variant={preferences.codeLigatures ? "default" : "outline"}
          >
            {preferences.codeLigatures
              ? t("fonts.ligaturesOn")
              : t("fonts.ligaturesOff")}
          </Button>
        </div>
      </section>

      <section
        aria-labelledby="font-previews-heading"
        className="flex flex-col gap-6"
      >
        <div className="flex flex-col gap-1">
          <h2
            className="text-foreground text-base font-semibold tracking-tight"
            id="font-previews-heading"
          >
            {t("fonts.previewsHeading")}
          </h2>
          <p className="text-muted-foreground text-sm">
            {t("fonts.previewsDesc")}
          </p>
        </div>

        <div className="border-hairline flex flex-col gap-5 rounded-xl border p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-muted-foreground text-xs font-medium">
              {t("fonts.uiPreviewLabel")}
            </span>
            <span className="text-muted-foreground font-mono text-xs">
              font-sans
            </span>
          </div>

          <div className="flex flex-col gap-2.5 font-sans">
            <h3 className="text-foreground text-xl font-semibold tracking-tight">
              修复多宿主机断线重连与状态同步
            </h3>
            <p className="text-muted-foreground max-w-prose text-sm leading-relaxed">
              {t("fonts.uiPreviewBody")}
            </p>
          </div>

          <div className="bg-muted/60 flex flex-wrap items-center justify-between gap-4 rounded-lg p-3.5 font-sans">
            <div className="flex flex-wrap items-center gap-5 text-sm tabular-nums">
              <div className="flex flex-col gap-0.5">
                <span className="text-muted-foreground text-xs">
                  {t("fonts.metricContext")}
                </span>
                <span className="text-foreground font-medium">{percent}%</span>
              </div>
              <div className="flex flex-col gap-0.5">
                <span className="text-muted-foreground text-xs">
                  {t("fonts.metricRuns")}
                </span>
                <span className="text-foreground font-medium">
                  {completedRuns}
                </span>
              </div>
              <div className="flex flex-col gap-0.5">
                <span className="text-muted-foreground text-xs">
                  {t("fonts.metricTimestamp")}
                </span>
                <span className="text-foreground font-medium">
                  2026-12-20 21:08:42
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <Button onClick={handleTickMetrics} size="xs" type="button">
                {t("typeSpecimen.simulateTick")}
              </Button>
              <Button
                onClick={handleResetMetrics}
                size="xs"
                type="button"
                variant="outline"
              >
                {t("typeSpecimen.resetCounter")}
              </Button>
            </div>
          </div>

          <div className="text-muted-foreground flex flex-wrap items-center gap-4 font-sans text-xs tabular-nums">
            <span>{t("fonts.tabularCheckLabel")}</span>
            <span
              className="text-foreground inline-block font-medium"
              data-testid="tnum-probe-1"
            >
              111111
            </span>
            <span
              className="text-foreground inline-block font-medium"
              data-testid="tnum-probe-8"
            >
              888888
            </span>
          </div>
        </div>

        <div className="border-hairline flex flex-col gap-5 rounded-xl border p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-muted-foreground text-xs font-medium">
              {t("fonts.codePreviewLabel")}
            </span>
            <span className="text-muted-foreground font-mono text-xs">
              font-mono
            </span>
          </div>

          <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
            <div className="bg-muted/50 flex flex-col gap-1 rounded-lg p-3">
              <span className="text-muted-foreground">
                {t("fonts.codeFilePathLabel")}
              </span>
              <code className="text-foreground font-mono break-all">
                packages/ui/src/fonts/store.ts
              </code>
            </div>
            <div className="bg-muted/50 flex flex-col gap-1 rounded-lg p-3">
              <span className="text-muted-foreground">
                {t("fonts.codeBranchLabel")}
              </span>
              <code className="text-foreground font-mono">
                feat/walking-skeleton
              </code>
            </div>
            <div className="bg-muted/50 flex flex-col gap-1 rounded-lg p-3">
              <span className="text-muted-foreground">
                {t("fonts.codeCommandLabel")}
              </span>
              <code className="text-foreground font-mono">
                pnpm --filter @maltor/ui test
              </code>
            </div>
            <div className="bg-muted/50 flex flex-col gap-1 rounded-lg p-3">
              <span className="text-muted-foreground">
                {t("fonts.codeStatsLabel")}
              </span>
              <code className="text-foreground font-mono tabular-nums">
                117.2k / 200k · $0.42
              </code>
            </div>
          </div>

          <div className="bg-muted/50 flex flex-col gap-1.5 rounded-lg p-3.5">
            <span className="text-muted-foreground text-xs">
              {t("fonts.disambiguationLabel")}
            </span>
            <code
              className="text-foreground font-mono text-sm"
              data-testid="mono-disambiguation-line"
            >
              0 O o · 1 l I | · != === =&gt; -&gt;
            </code>
          </div>

          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-muted-foreground text-xs font-medium">
                {t("fonts.terminalSnippetLabel")}
              </span>
              <Badge variant="outline">{t("fonts.terminalLigaturesOff")}</Badge>
            </div>
            <pre
              className="border-hairline bg-muted/60 text-foreground overflow-x-auto rounded-lg border p-3.5 font-mono text-xs leading-relaxed"
              data-terminal-surface="true"
              data-testid="terminal-snippet"
            >
              {[
                "$ pnpm --filter @maltor/ui test",
                "[✓] 任务已完成 · 等待人工确认",
                "→ 14 passed (0 failed) · != === => ->",
              ].join("\n")}
            </pre>
          </div>

          <div className="flex flex-col gap-2">
            <div className="flex flex-col gap-0.5">
              <span className="text-muted-foreground text-xs font-medium">
                {t("fonts.cliGlyphMatrixLabel")}
              </span>
              <p className="text-muted-foreground text-xs">
                {t("fonts.cliGlyphMatrixHint")}
              </p>
            </div>
            <div
              className="border-hairline bg-muted/40 text-foreground overflow-x-auto rounded-lg border p-3.5 font-mono text-xs leading-relaxed"
              data-terminal-surface="true"
              data-testid="cli-glyph-matrix"
            >
              <div className="whitespace-pre">
                <span>╭───────────────────────────────╮</span>
              </div>
              <div className="whitespace-pre">
                <span>{"│ "}</span>
                <span data-cli-reference="M">M</span>
                <span>{"  ASCII 1-cell reference     │"}</span>
              </div>
              {CLI_GLYPH_ROWS.map((row) => (
                <div className="whitespace-pre" key={row.id}>
                  <span>{"│ "}</span>
                  <span data-cli-glyph={row.glyph}>{row.glyph}</span>
                  <span>{`  ${row.code} ${row.label.padEnd(24, " ")}│`}</span>
                </div>
              ))}
              <div className="whitespace-pre">
                <span>╰───────────────────────────────╯</span>
              </div>
            </div>
          </div>
        </div>
      </section>
    </article>
  );
};
