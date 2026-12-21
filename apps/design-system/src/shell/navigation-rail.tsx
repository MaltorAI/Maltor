import { cn } from "cn";
import { useTranslation } from "react-i18next";

import {
  getEntriesForLayer,
  getVisibleCatalogLayers,
} from "../catalog/registry";
import type { CatalogSlug } from "../catalog/schema";
import { navigateTo } from "../routing/navigation";

interface NavigationRailProps {
  readonly activeSlug: CatalogSlug;
  readonly onNavigate?: () => void;
}

const handleLinkClick = (
  event: React.MouseEvent<HTMLAnchorElement>,
  path: string,
  onNavigate?: () => void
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
  onNavigate?.();
};

/** Formal Geist-style left navigation rail (empty reserved layers such as Scenarios stay hidden). */
export const NavigationRail = ({
  activeSlug,
  onNavigate,
}: NavigationRailProps) => {
  const { t } = useTranslation();
  const visibleLayers = getVisibleCatalogLayers();

  return (
    <nav
      aria-label={t("shell.catalogNav")}
      className="flex flex-col gap-6 px-4 py-6"
    >
      {visibleLayers.map((layer) => {
        const entries = getEntriesForLayer(layer.id);
        return (
          <div className="flex flex-col gap-1" key={layer.id}>
            <p className="text-foreground px-2.5 pb-1 text-xs font-semibold tracking-wide">
              {t(layer.labelKey)}
            </p>
            <ul className="flex flex-col gap-0.5">
              {entries.map((entry) => {
                const isActive = activeSlug === entry.slug;
                return (
                  <li key={entry.slug}>
                    <a
                      aria-current={isActive ? "page" : undefined}
                      className={cn(
                        "focus-visible:ring-ring flex items-center justify-between rounded-md px-2.5 py-1.5 text-sm transition-colors outline-none focus-visible:ring-2",
                        isActive
                          ? "bg-accent text-accent-foreground font-medium"
                          : "text-muted-foreground hover:bg-muted/70 hover:text-foreground"
                      )}
                      href={entry.path}
                      onClick={(event) => {
                        handleLinkClick(event, entry.path, onNavigate);
                      }}
                    >
                      <span className="truncate">
                        {t(`catalog.items.${entry.i18nKey}.nav`)}
                      </span>
                    </a>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </nav>
  );
};
