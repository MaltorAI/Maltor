import { cn } from "cn";
import { useTranslation } from "react-i18next";

import { CATALOG_ITEMS, CATALOG_LAYERS } from "../catalog/registry";
import type { WorkbenchRoute } from "../routing/navigation";
import { navigateTo } from "../routing/navigation";

interface NavigationRailProps {
  route: WorkbenchRoute;
  includeStudioLinks?: boolean;
  onNavigate?: () => void;
}

/** Borderless layered catalog navigation used in the desktop left rail and mobile drawer. */
export const NavigationRail = ({
  route,
  includeStudioLinks = false,
  onNavigate,
}: NavigationRailProps) => {
  const { t } = useTranslation();

  const handleNavClick = (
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
    onNavigate?.();
  };

  return (
    <nav aria-label={t("shell.navHeading")} className="flex flex-col gap-6">
      {includeStudioLinks ? (
        <div className="flex flex-col gap-1">
          <span className="text-muted-foreground px-2.5 pb-1 text-xs font-medium">
            {t("shell.studioGroup")}
          </span>
          <a
            aria-current={route.kind === "themes" ? "page" : undefined}
            className={cn(
              "focus-visible:ring-ring rounded-lg px-2.5 py-1.5 text-sm transition-colors outline-none focus-visible:ring-2",
              route.kind === "themes"
                ? "bg-muted text-foreground font-medium"
                : "text-muted-foreground hover:text-foreground"
            )}
            href="/themes"
            onClick={(event) => {
              handleNavClick(event, "/themes");
            }}
          >
            {t("shell.studioLinks.themes")}
          </a>
          <a
            aria-current={route.kind === "fonts" ? "page" : undefined}
            className={cn(
              "focus-visible:ring-ring rounded-lg px-2.5 py-1.5 text-sm transition-colors outline-none focus-visible:ring-2",
              route.kind === "fonts"
                ? "bg-muted text-foreground font-medium"
                : "text-muted-foreground hover:text-foreground"
            )}
            href="/fonts"
            onClick={(event) => {
              handleNavClick(event, "/fonts");
            }}
          >
            {t("shell.studioLinks.fonts")}
          </a>
        </div>
      ) : null}

      {CATALOG_LAYERS.map((layer) => {
        const layerItems = CATALOG_ITEMS.filter(
          (item) => item.layer === layer.id
        );
        return (
          <div className="flex flex-col gap-0.5" key={layer.id}>
            <span className="text-muted-foreground px-2.5 pb-1 text-xs font-medium">
              {t(layer.labelKey)}
            </span>
            {layerItems.map((item) => {
              const isActive =
                route.kind === "catalog" && route.slug === item.slug;
              return (
                <a
                  aria-current={isActive ? "page" : undefined}
                  className={cn(
                    "focus-visible:ring-ring rounded-lg px-2.5 py-1.5 text-sm transition-colors outline-none focus-visible:ring-2",
                    isActive
                      ? "bg-muted text-foreground font-medium"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                  href={item.path}
                  key={item.slug}
                  onClick={(event) => {
                    handleNavClick(event, item.path);
                  }}
                >
                  {t(item.navLabelKey)}
                </a>
              );
            })}
          </div>
        );
      })}
    </nav>
  );
};
