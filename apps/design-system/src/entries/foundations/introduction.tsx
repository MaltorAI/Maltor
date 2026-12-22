import { ArrowRight02Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { SegmentedControl } from "@maltor/ui/components/segmented-control";
import { Badge } from "@maltor/ui/components/ui/badge";
import { Button } from "@maltor/ui/components/ui/button";
import { Switch } from "@maltor/ui/components/ui/switch";
import {
  resolveShikiThemeName,
  resolveTerminalTheme,
  themeStore,
} from "@maltor/ui/theme";
import { useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";

import type { CatalogEntry } from "../../catalog/schema";
import { DocPage } from "../../doc/page";
import { navigateTo } from "../../routing/navigation";

const handleCardNavigate = (
  event: React.MouseEvent<HTMLAnchorElement>,
  path: string
) => {
  if (
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey ||
    event.button !== 0
  ) {
    return;
  }
  event.preventDefault();
  navigateTo(path);
};

interface IntroductionEntryProps {
  readonly entry: CatalogEntry;
}

/** Geist-style `/introduction` Bento overview home page. */
export const IntroductionEntry = ({ entry }: IntroductionEntryProps) => {
  const { t } = useTranslation();
  const [miniChecked, setMiniChecked] = useState(true);
  const [miniTiming, setMiniTiming] = useState("fast");
  const themeSnapshot = useSyncExternalStore(
    themeStore.subscribe,
    themeStore.getSnapshot
  );
  const activeShikiTheme = resolveShikiThemeName(
    themeSnapshot.codeThemeId,
    themeSnapshot.resolvedTheme
  );
  const terminalPreview = resolveTerminalTheme({
    appearance: themeSnapshot.resolvedTheme,
    codeThemeId: themeSnapshot.codeThemeId,
  });

  return (
    <DocPage entry={entry} hideHero>
      <header className="border-hairline flex flex-col gap-3 border-b px-6 py-10 md:px-10 md:py-14">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline">@maltor/ui</Badge>
          <Badge variant="secondary">OKLCH</Badge>
          <Badge variant="secondary">shadcn base-nova</Badge>
        </div>
        <h1 className="text-foreground text-3xl leading-tight font-semibold tracking-tight md:text-4xl">
          {t("catalog.items.introduction.title")}
        </h1>
        <p className="text-muted-foreground max-w-2xl text-base leading-relaxed">
          {t("catalog.items.introduction.description")}
        </p>
      </header>

      <section className="border-hairline grid grid-cols-1 border-b md:grid-cols-2">
        <a
          className="border-hairline hover:bg-muted/40 focus-visible:ring-ring group flex flex-col justify-between gap-6 border-b p-6 transition-colors outline-none focus-visible:ring-2 md:border-r md:p-8"
          href="/foundations/colors"
          onClick={(event) => {
            handleCardNavigate(event, "/foundations/colors");
          }}
        >
          <div className="bg-muted border-hairline flex flex-col gap-2 rounded-xl border p-3">
            <div className="grid grid-cols-5 gap-1.5">
              <span className="bg-background border-hairline h-7 rounded-md border" />
              <span className="bg-card border-hairline h-7 rounded-md border" />
              <span className="bg-accent border-hairline h-7 rounded-md border" />
              <span className="bg-primary h-7 rounded-md" />
              <span className="bg-status-info h-7 rounded-md" />
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              <span className="bg-status-info-subtle border-status-info-border h-5 rounded-sm border" />
              <span className="bg-status-success-subtle border-status-success-border h-5 rounded-sm border" />
              <span className="bg-status-warning-subtle border-status-warning-border h-5 rounded-sm border" />
              <span className="bg-status-danger-subtle border-status-danger-border h-5 rounded-sm border" />
            </div>
          </div>
          <div className="flex items-end justify-between gap-3">
            <div className="flex flex-col gap-1">
              <h2 className="text-foreground text-base font-semibold">
                {t("intro.cards.colorsTitle")}
              </h2>
              <p className="text-muted-foreground text-xs leading-relaxed">
                {t("intro.cards.colorsDesc")}
              </p>
            </div>
            <HugeiconsIcon
              aria-hidden="true"
              className="text-muted-foreground group-hover:text-foreground size-4 shrink-0 transition-transform group-hover:translate-x-0.5"
              icon={ArrowRight02Icon}
              strokeWidth={1.75}
            />
          </div>
        </a>

        <a
          className="border-hairline hover:bg-muted/40 focus-visible:ring-ring group flex flex-col justify-between gap-6 border-b p-6 transition-colors outline-none focus-visible:ring-2 md:p-8"
          href="/foundations/code-terminal"
          onClick={(event) => {
            handleCardNavigate(event, "/foundations/code-terminal");
          }}
        >
          <div className="bg-card border-hairline flex flex-col gap-1.5 rounded-xl border p-3 font-mono text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-foreground truncate">
                resolveTerminalTheme()
              </span>
              <Badge variant="outline">{activeShikiTheme}</Badge>
            </div>
            <p className="bg-status-success-subtle text-status-success-foreground rounded-xs px-1.5 py-0.5">
              + @pierre/diffs · Shiki unified theme
            </p>
            <div className="flex items-center gap-1 pt-1">
              {(
                ["red", "green", "yellow", "blue", "magenta", "cyan"] as const
              ).map((ansiKey) => (
                <span
                  className="size-2.5 rounded-full"
                  key={ansiKey}
                  style={{ backgroundColor: terminalPreview[ansiKey] }}
                />
              ))}
            </div>
          </div>
          <div className="flex items-end justify-between gap-3">
            <div className="flex flex-col gap-1">
              <h2 className="text-foreground text-base font-semibold">
                {t("intro.cards.codeTerminalTitle")}
              </h2>
              <p className="text-muted-foreground text-xs leading-relaxed">
                {t("intro.cards.codeTerminalDesc")}
              </p>
            </div>
            <HugeiconsIcon
              aria-hidden="true"
              className="text-muted-foreground group-hover:text-foreground size-4 shrink-0 transition-transform group-hover:translate-x-0.5"
              icon={ArrowRight02Icon}
              strokeWidth={1.75}
            />
          </div>
        </a>

        <a
          className="border-hairline hover:bg-muted/40 focus-visible:ring-ring group flex flex-col justify-between gap-6 border-b p-6 transition-colors outline-none focus-visible:ring-2 md:border-r md:p-8"
          href="/foundations/typography"
          onClick={(event) => {
            handleCardNavigate(event, "/foundations/typography");
          }}
        >
          <div className="bg-card border-hairline flex flex-col gap-1.5 rounded-xl border p-4">
            <span className="text-foreground text-xl font-semibold tracking-tight">
              Aa · 字阶与 GFM
            </span>
            <span className="text-muted-foreground font-mono text-xs tabular-nums">
              0123456789 · Inter / Geist / IBM Plex
            </span>
          </div>
          <div className="flex items-end justify-between gap-3">
            <div className="flex flex-col gap-1">
              <h2 className="text-foreground text-base font-semibold">
                {t("intro.cards.typographyTitle")}
              </h2>
              <p className="text-muted-foreground text-xs leading-relaxed">
                {t("intro.cards.typographyDesc")}
              </p>
            </div>
            <HugeiconsIcon
              aria-hidden="true"
              className="text-muted-foreground group-hover:text-foreground size-4 shrink-0 transition-transform group-hover:translate-x-0.5"
              icon={ArrowRight02Icon}
              strokeWidth={1.75}
            />
          </div>
        </a>

        <div className="border-hairline flex flex-col justify-between gap-6 border-b p-6 md:p-8">
          <div className="bg-card border-hairline flex flex-wrap items-center justify-between gap-2.5 rounded-xl border p-4">
            <SegmentedControl
              ariaLabel="Motion speed sample"
              layoutId="intro-motion-pill"
              onValueChange={setMiniTiming}
              options={[
                { value: "instant", label: "100ms" },
                { value: "fast", label: "150ms" },
                { value: "base", label: "250ms" },
              ]}
              size="sm"
              value={miniTiming}
            />
            <Badge variant="outline">bounce: 0</Badge>
          </div>
          <a
            className="focus-visible:ring-ring group flex items-end justify-between gap-3 rounded-md outline-none focus-visible:ring-2"
            href="/foundations/motion"
            onClick={(event) => {
              handleCardNavigate(event, "/foundations/motion");
            }}
          >
            <div className="flex flex-col gap-1">
              <h2 className="text-foreground text-base font-semibold">
                {t("intro.cards.motionTitle")}
              </h2>
              <p className="text-muted-foreground text-xs leading-relaxed">
                {t("intro.cards.motionDesc")}
              </p>
            </div>
            <HugeiconsIcon
              aria-hidden="true"
              className="text-muted-foreground group-hover:text-foreground size-4 shrink-0 transition-transform group-hover:translate-x-0.5"
              icon={ArrowRight02Icon}
              strokeWidth={1.75}
            />
          </a>
        </div>

        <div className="border-hairline flex flex-col justify-between gap-6 border-b p-6 md:border-r md:p-8">
          <div className="bg-card border-hairline flex flex-wrap items-center gap-2.5 rounded-xl border p-4">
            <Button
              onClick={() => {
                navigateTo("/components/button");
              }}
              size="sm"
              type="button"
            >
              Primary
            </Button>
            <Button
              onClick={() => {
                navigateTo("/components/button");
              }}
              size="sm"
              type="button"
              variant="secondary"
            >
              Secondary
            </Button>
            <Badge variant="secondary">19 + 2</Badge>
            <Switch
              aria-label="Live switch preview"
              checked={miniChecked}
              onCheckedChange={setMiniChecked}
            />
          </div>
          <a
            className="focus-visible:ring-ring group flex items-end justify-between gap-3 rounded-md outline-none focus-visible:ring-2"
            href="/components/button"
            onClick={(event) => {
              handleCardNavigate(event, "/components/button");
            }}
          >
            <div className="flex flex-col gap-1">
              <h2 className="text-foreground text-base font-semibold">
                {t("intro.cards.componentsTitle")}
              </h2>
              <p className="text-muted-foreground text-xs leading-relaxed">
                {t("intro.cards.componentsDesc")}
              </p>
            </div>
            <HugeiconsIcon
              aria-hidden="true"
              className="text-muted-foreground group-hover:text-foreground size-4 shrink-0 transition-transform group-hover:translate-x-0.5"
              icon={ArrowRight02Icon}
              strokeWidth={1.75}
            />
          </a>
        </div>

        <a
          className="border-hairline hover:bg-muted/40 focus-visible:ring-ring group flex flex-col justify-between gap-6 border-b p-6 transition-colors outline-none focus-visible:ring-2 md:p-8"
          href="/blocks/composer"
          onClick={(event) => {
            handleCardNavigate(event, "/blocks/composer");
          }}
        >
          <div className="bg-muted rounded-2xl p-1.5">
            <div className="bg-card border-hairline flex items-center justify-between rounded-xl border px-3 py-2.5 text-xs">
              <span className="text-muted-foreground truncate">
                {t("composerScenarios.placeholder")}
              </span>
              <Badge variant="outline">390px ↔ 1280px</Badge>
            </div>
          </div>
          <div className="flex items-end justify-between gap-3">
            <div className="flex flex-col gap-1">
              <h2 className="text-foreground text-base font-semibold">
                {t("intro.cards.blocksTitle")}
              </h2>
              <p className="text-muted-foreground text-xs leading-relaxed">
                {t("intro.cards.blocksDesc")}
              </p>
            </div>
            <HugeiconsIcon
              aria-hidden="true"
              className="text-muted-foreground group-hover:text-foreground size-4 shrink-0 transition-transform group-hover:translate-x-0.5"
              icon={ArrowRight02Icon}
              strokeWidth={1.75}
            />
          </div>
        </a>

        <a
          className="hover:bg-muted/40 focus-visible:ring-ring group flex flex-col justify-between gap-6 p-6 transition-colors outline-none focus-visible:ring-2 md:col-span-2 md:p-8"
          href="/layouts/app-shell"
          onClick={(event) => {
            handleCardNavigate(event, "/layouts/app-shell");
          }}
        >
          <div className="bg-muted border-hairline grid h-20 grid-cols-[72px_minmax(0,1fr)] gap-1.5 rounded-xl border p-1.5">
            <div className="bg-sidebar border-hairline rounded-lg border" />
            <div className="bg-card border-hairline rounded-lg border" />
          </div>
          <div className="flex items-end justify-between gap-3">
            <div className="flex flex-col gap-1">
              <h2 className="text-foreground text-base font-semibold">
                {t("intro.cards.layoutsTitle")}
              </h2>
              <p className="text-muted-foreground text-xs leading-relaxed">
                {t("intro.cards.layoutsDesc")}
              </p>
            </div>
            <HugeiconsIcon
              aria-hidden="true"
              className="text-muted-foreground group-hover:text-foreground size-4 shrink-0 transition-transform group-hover:translate-x-0.5"
              icon={ArrowRight02Icon}
              strokeWidth={1.75}
            />
          </div>
        </a>
      </section>
    </DocPage>
  );
};
