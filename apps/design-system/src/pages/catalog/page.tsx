import { ArrowLeft02Icon, ArrowRight02Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import type { ComposerScenarioState } from "@maltor/ui/blocks/composer/tray-well";
import { Button } from "@maltor/ui/components/ui/button";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import type { CatalogItem } from "../../catalog/registry";
import { getAdjacentCatalogItems } from "../../catalog/registry";
import { PreviewStage } from "../../preview/stage";
import { navigateTo } from "../../routing/navigation";
import { COMPOSER_SCENARIOS } from "../../specimens/blocks/composer-specimen";

const COMPOSER_SCENARIO_KEYS: Record<
  ComposerScenarioState,
  | "composerScenarios.states.ready"
  | "composerScenarios.states.streaming"
  | "composerScenarios.states.approval"
  | "composerScenarios.states.longPrompt"
  | "composerScenarios.states.error"
> = {
  ready: "composerScenarios.states.ready",
  streaming: "composerScenarios.states.streaming",
  approval: "composerScenarios.states.approval",
  longPrompt: "composerScenarios.states.longPrompt",
  error: "composerScenarios.states.error",
};

const handleLinkNavigation = (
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

interface CatalogPageProps {
  item: CatalogItem;
}

/** Borderless documentation page for a single catalog item with Prev/Next header navigation and iframe preview stage. */
export const CatalogPage = ({ item }: CatalogPageProps) => {
  const { t } = useTranslation();
  const [composerState, setComposerState] =
    useState<ComposerScenarioState>("ready");
  const { previous, next } = getAdjacentCatalogItems(item.slug);

  const composerControls =
    item.slug === "blocks/composer" ? (
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-muted-foreground mr-1 text-xs font-medium">
            {t("preview.scenarioLabel")}
          </span>
          {COMPOSER_SCENARIOS.map((scenario) => (
            <Button
              aria-pressed={composerState === scenario}
              key={scenario}
              onClick={() => {
                setComposerState(scenario);
              }}
              size="xs"
              type="button"
              variant={composerState === scenario ? "default" : "outline"}
            >
              {t(COMPOSER_SCENARIO_KEYS[scenario])}
            </Button>
          ))}
        </div>
      </div>
    ) : undefined;

  return (
    <article className="flex flex-col gap-8">
      <header className="flex items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <h1 className="text-foreground text-2xl font-semibold tracking-tight md:text-3xl">
            {t(item.titleKey)}
          </h1>
          <p className="text-muted-foreground mt-2 max-w-2xl text-sm leading-relaxed md:text-base">
            {t(item.descriptionKey)}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-1 pt-0.5">
          {previous === null ? (
            <span
              aria-hidden="true"
              className="text-muted-foreground/40 inline-flex size-8 items-center justify-center rounded-lg"
            >
              <HugeiconsIcon
                className="size-4"
                icon={ArrowLeft02Icon}
                strokeWidth={1.75}
              />
            </span>
          ) : (
            <a
              aria-label={t("catalog.previousItem", {
                name: t(previous.navLabelKey),
              })}
              className="text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:border-ring focus-visible:ring-ring/50 inline-flex size-8 items-center justify-center rounded-lg border border-transparent transition-colors outline-none focus-visible:ring-3"
              href={previous.path}
              onClick={(event) => {
                handleLinkNavigation(event, previous.path);
              }}
              title={t(previous.navLabelKey)}
            >
              <HugeiconsIcon
                aria-hidden="true"
                className="size-4"
                icon={ArrowLeft02Icon}
                strokeWidth={1.75}
              />
            </a>
          )}

          {next === null ? (
            <span
              aria-hidden="true"
              className="text-muted-foreground/40 inline-flex size-8 items-center justify-center rounded-lg"
            >
              <HugeiconsIcon
                className="size-4"
                icon={ArrowRight02Icon}
                strokeWidth={1.75}
              />
            </span>
          ) : (
            <a
              aria-label={t("catalog.nextItem", {
                name: t(next.navLabelKey),
              })}
              className="text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:border-ring focus-visible:ring-ring/50 inline-flex size-8 items-center justify-center rounded-lg border border-transparent transition-colors outline-none focus-visible:ring-3"
              href={next.path}
              onClick={(event) => {
                handleLinkNavigation(event, next.path);
              }}
              title={t(next.navLabelKey)}
            >
              <HugeiconsIcon
                aria-hidden="true"
                className="size-4"
                icon={ArrowRight02Icon}
                strokeWidth={1.75}
              />
            </a>
          )}
        </div>
      </header>

      <PreviewStage
        controls={composerControls}
        item={item}
        scenarioState={
          item.slug === "blocks/composer" ? composerState : undefined
        }
      />
    </article>
  );
};
