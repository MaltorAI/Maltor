import { ArrowLeft02Icon, ArrowRight02Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Badge } from "@maltor/ui/components/ui/badge";
import { Button } from "@maltor/ui/components/ui/button";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { getAdjacentCatalogEntries } from "../catalog/registry";
import type { CatalogEntry } from "../catalog/schema";
import { navigateTo } from "../routing/navigation";

const handleLinkClick = (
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

interface DocPageProps {
  readonly entry: CatalogEntry;
  readonly children: ReactNode;
  readonly hideHero?: boolean;
}

/** Geist-style documentation page frame: Hero (title, formal category, read-only export path) -> sections -> Prev/Next footer. */
export const DocPage = ({
  entry,
  children,
  hideHero = false,
}: DocPageProps) => {
  const { t } = useTranslation();
  const { previous, next } = getAdjacentCatalogEntries(entry.slug);

  const title = t(`catalog.items.${entry.i18nKey}.title`);
  const description = t(`catalog.items.${entry.i18nKey}.description`);

  return (
    <article className="flex min-h-full flex-col">
      {hideHero ? null : (
        <header className="border-hairline flex flex-col gap-3 border-b px-6 py-8 md:px-10 md:py-10">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-foreground text-2xl leading-tight font-semibold tracking-tight md:text-3xl">
              {title}
            </h1>
            {entry.category === undefined ? null : (
              <Badge variant="outline">
                {t(`catalog.categories.${entry.category}`)}
              </Badge>
            )}
          </div>
          <p className="text-muted-foreground max-w-2xl text-sm leading-relaxed md:text-base">
            {description}
          </p>
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <span className="text-muted-foreground text-xs">
              {t("doc.exportPathLabel")}
            </span>
            <code className="bg-muted text-foreground border-hairline rounded-md border px-2 py-0.5 font-mono text-xs">
              {entry.exportPath}
            </code>
          </div>
        </header>
      )}

      <div className="flex flex-1 flex-col">{children}</div>

      <nav
        aria-label={t("doc.paginationLabel")}
        className="flex items-center justify-between gap-4 px-6 py-8 md:px-10"
      >
        <div className="min-w-0">
          {previous === null ? null : (
            <Button
              nativeButton={false}
              render={
                <a
                  aria-label={`${t("doc.previousLabel")}: ${t(`catalog.items.${previous.i18nKey}.nav`)}`}
                  href={previous.path}
                  onClick={(event) => {
                    handleLinkClick(event, previous.path);
                  }}
                />
              }
              size="sm"
              variant="ghost"
            >
              <HugeiconsIcon
                aria-hidden="true"
                data-icon="inline-start"
                icon={ArrowLeft02Icon}
                strokeWidth={1.75}
              />
              <span className="flex flex-col items-start text-left">
                <span className="text-muted-foreground text-xs font-normal">
                  {t("doc.previousLabel")}
                </span>
                <span className="text-foreground text-sm font-medium">
                  {t(`catalog.items.${previous.i18nKey}.nav`)}
                </span>
              </span>
            </Button>
          )}
        </div>

        <div className="min-w-0">
          {next === null ? null : (
            <Button
              nativeButton={false}
              render={
                <a
                  aria-label={`${t("doc.nextLabel")}: ${t(`catalog.items.${next.i18nKey}.nav`)}`}
                  href={next.path}
                  onClick={(event) => {
                    handleLinkClick(event, next.path);
                  }}
                />
              }
              size="sm"
              variant="ghost"
            >
              <span className="flex flex-col items-end text-right">
                <span className="text-muted-foreground text-xs font-normal">
                  {t("doc.nextLabel")}
                </span>
                <span className="text-foreground text-sm font-medium">
                  {t(`catalog.items.${next.i18nKey}.nav`)}
                </span>
              </span>
              <HugeiconsIcon
                aria-hidden="true"
                data-icon="inline-end"
                icon={ArrowRight02Icon}
                strokeWidth={1.75}
              />
            </Button>
          )}
        </div>
      </nav>
    </article>
  );
};
