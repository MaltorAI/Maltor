import {
  ArrowLeft02Icon,
  ArrowRight02Icon,
  SparklesIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Badge } from "@maltor/ui/components/ui/badge";
import { Button } from "@maltor/ui/components/ui/button";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { getAdjacentCatalogEntries } from "../catalog/registry";
import type { CatalogEntry, CatalogOrigin } from "../catalog/schema";
import { navigateTo } from "../routing/navigation";

const ORIGIN_LABEL_KEYS: Record<
  CatalogOrigin,
  | "doc.origins.shadcnNova"
  | "doc.origins.maltorComposite"
  | "doc.origins.maltorBlock"
  | "doc.origins.maltorLayout"
> = {
  "shadcn-nova": "doc.origins.shadcnNova",
  "maltor-composite": "doc.origins.maltorComposite",
  "maltor-block": "doc.origins.maltorBlock",
  "maltor-layout": "doc.origins.maltorLayout",
};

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

/**
 * Geist-style documentation page frame:
 * Hero (title, formal category, upstream origin, read-only export path, consumed tokens,
 * and explicit Maltor Extensions when present) -> sections -> Prev/Next footer.
 */
export const DocPage = ({
  entry,
  children,
  hideHero = false,
}: DocPageProps) => {
  const { t } = useTranslation();
  const { previous, next } = getAdjacentCatalogEntries(entry.slug);

  const title = t(`catalog.items.${entry.i18nKey}.title`);
  const description = t(`catalog.items.${entry.i18nKey}.description`);
  const hasExtensions =
    entry.maltorExtensions !== undefined && entry.maltorExtensions.length > 0;

  return (
    <article className="flex min-h-full flex-col">
      {hideHero ? null : (
        <header className="border-hairline flex flex-col gap-3.5 border-b px-6 py-8 md:px-10 md:py-10">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-foreground text-2xl leading-tight font-semibold tracking-tight md:text-3xl">
              {title}
            </h1>
            {entry.category === undefined ? null : (
              <Badge variant="outline">
                {t(`catalog.categories.${entry.category}`)}
              </Badge>
            )}
            {entry.origin === undefined ? null : (
              <Badge variant="secondary">
                {t(ORIGIN_LABEL_KEYS[entry.origin])}
              </Badge>
            )}
          </div>
          <p className="text-muted-foreground max-w-2xl text-sm leading-relaxed md:text-base">
            {description}
          </p>

          <div className="flex flex-col gap-2 pt-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-muted-foreground text-xs">
                {t("doc.exportPathLabel")}
              </span>
              <code className="bg-muted text-foreground border-hairline rounded-md border px-2 py-0.5 font-mono text-xs break-all">
                {entry.exportPath}
              </code>
            </div>

            {entry.tokens !== undefined && entry.tokens.length > 0 ? (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-muted-foreground mr-0.5 text-xs">
                  {t("doc.tokensLabel")}
                </span>
                {entry.tokens.map((token) => (
                  <code
                    className="bg-muted/70 text-muted-foreground border-hairline rounded-md border px-1.5 py-0.5 font-mono text-xs"
                    key={token}
                  >
                    {token}
                  </code>
                ))}
              </div>
            ) : null}
          </div>

          {hasExtensions ? (
            <div className="border-status-info-border bg-status-info-subtle text-status-info-foreground mt-1 flex flex-col gap-1.5 rounded-xl border p-3.5 text-xs">
              <div className="flex items-center gap-1.5 font-medium">
                <HugeiconsIcon
                  aria-hidden="true"
                  className="size-3.5 shrink-0"
                  icon={SparklesIcon}
                  strokeWidth={2}
                />
                <span>{t("doc.maltorExtensionsHeading")}</span>
              </div>
              <ul className="flex flex-col gap-1">
                {entry.maltorExtensions?.map((ext) => (
                  <li className="leading-relaxed" key={ext.id}>
                    <code className="bg-background/70 text-foreground mr-1.5 rounded-sm px-1.5 py-0.5 font-mono text-xs">
                      {ext.id}
                    </code>
                    <span>{t(ext.summaryKey)}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </header>
      )}

      <div className="flex flex-1 flex-col">{children}</div>

      <nav
        aria-label={t("doc.paginationLabel")}
        className="flex flex-wrap items-center justify-between gap-3 px-6 py-8 md:px-10"
      >
        <div className="max-w-full min-w-0">
          {previous === null ? null : (
            <Button
              className="max-w-full"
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
              <span className="flex min-w-0 flex-col items-start text-left">
                <span className="text-muted-foreground text-xs font-normal">
                  {t("doc.previousLabel")}
                </span>
                <span className="text-foreground max-w-full truncate text-sm font-medium">
                  {t(`catalog.items.${previous.i18nKey}.nav`)}
                </span>
              </span>
            </Button>
          )}
        </div>

        <div className="ml-auto max-w-full min-w-0">
          {next === null ? null : (
            <Button
              className="max-w-full"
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
              <span className="flex min-w-0 flex-col items-end text-right">
                <span className="text-muted-foreground text-xs font-normal">
                  {t("doc.nextLabel")}
                </span>
                <span className="text-foreground max-w-full truncate text-sm font-medium">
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
