import {
  Menu01Icon,
  MonitorIcon,
  Moon02Icon,
  Sun03Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Button } from "@maltor/ui/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@maltor/ui/components/ui/dialog";
import type { ThemePreference } from "@maltor/ui/theme";
import { themeStore } from "@maltor/ui/theme";
import { cn } from "cn";
import { useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";

import type { SupportedLanguage } from "../i18n";
import { setDesignLanguage } from "../i18n";
import type { WorkbenchRoute } from "../routing/navigation";
import { DEFAULT_CATALOG_PATH, navigateTo } from "../routing/navigation";
import { NavigationRail } from "./navigation-rail";

const NEXT_THEME: Record<ThemePreference, ThemePreference> = {
  system: "light",
  light: "dark",
  dark: "system",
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

const getAppearanceIcon = (mode: ThemePreference) => {
  if (mode === "dark") {
    return Moon02Icon;
  }
  if (mode === "light") {
    return Sun03Icon;
  }
  return MonitorIcon;
};

interface WorkbenchHeaderProps {
  route: WorkbenchRoute;
}

/** Borderless sticky top header with quiet brand mark, 2 studio links, mobile drawer, appearance cycle, and language toggle. */
export const WorkbenchHeader = ({ route }: WorkbenchHeaderProps) => {
  const { t, i18n: activeI18n } = useTranslation();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const theme = useSyncExternalStore(
    themeStore.subscribe,
    themeStore.getSnapshot
  );

  const handleCycleTheme = () => {
    themeStore.setTheme(NEXT_THEME[theme.theme]);
  };

  const handleToggleLanguage = () => {
    const nextLanguage: SupportedLanguage =
      activeI18n.language === "zh-CN" ? "en" : "zh-CN";
    // oxlint-disable-next-line typescript/no-floating-promises -- Synchronous in-memory i18next switch.
    setDesignLanguage(nextLanguage);
  };

  const appearanceIcon = getAppearanceIcon(theme.theme);

  return (
    <header className="bg-background/95 sticky top-0 z-30 h-14 backdrop-blur-sm">
      <div className="mx-auto flex h-14 max-w-360 items-center justify-between gap-4 px-4 md:px-8">
        <div className="flex min-w-0 items-center gap-2 lg:gap-6">
          <div className="lg:hidden">
            <Dialog onOpenChange={setMobileNavOpen} open={mobileNavOpen}>
              <DialogTrigger
                render={
                  <Button
                    aria-label={t("shell.openMenu")}
                    size="icon-sm"
                    type="button"
                    variant="ghost"
                  />
                }
              >
                <HugeiconsIcon
                  aria-hidden="true"
                  className="size-4"
                  icon={Menu01Icon}
                  strokeWidth={2}
                />
              </DialogTrigger>
              <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-xs">
                <DialogHeader>
                  <DialogTitle>{t("shell.brand")}</DialogTitle>
                </DialogHeader>
                <NavigationRail
                  includeStudioLinks
                  onNavigate={() => {
                    setMobileNavOpen(false);
                  }}
                  route={route}
                />
              </DialogContent>
            </Dialog>
          </div>

          <a
            className="text-foreground focus-visible:ring-ring inline-flex items-center gap-2 rounded-md text-sm font-semibold tracking-tight outline-none focus-visible:ring-2"
            href={DEFAULT_CATALOG_PATH}
            onClick={(event) => {
              handleLinkNavigation(event, DEFAULT_CATALOG_PATH);
            }}
          >
            <span
              aria-hidden="true"
              className="inline-flex items-center gap-0.5"
            >
              <span className="bg-foreground block h-3.5 w-1 rounded-xs" />
              <span className="bg-foreground/75 block h-3.5 w-1 rounded-xs" />
            </span>
            <span>{t("shell.brand")}</span>
          </a>

          <nav
            aria-label={t("shell.studioGroup")}
            className="hidden items-center gap-1 lg:flex"
          >
            <a
              aria-current={route.kind === "themes" ? "page" : undefined}
              className={cn(
                "focus-visible:ring-ring rounded-lg px-2.5 py-1.5 text-sm transition-colors outline-none focus-visible:ring-2",
                route.kind === "themes"
                  ? "text-foreground font-medium"
                  : "text-muted-foreground hover:text-foreground"
              )}
              href="/themes"
              onClick={(event) => {
                handleLinkNavigation(event, "/themes");
              }}
            >
              {t("shell.studioLinks.themes")}
            </a>
            <a
              aria-current={route.kind === "fonts" ? "page" : undefined}
              className={cn(
                "focus-visible:ring-ring rounded-lg px-2.5 py-1.5 text-sm transition-colors outline-none focus-visible:ring-2",
                route.kind === "fonts"
                  ? "text-foreground font-medium"
                  : "text-muted-foreground hover:text-foreground"
              )}
              href="/fonts"
              onClick={(event) => {
                handleLinkNavigation(event, "/fonts");
              }}
            >
              {t("shell.studioLinks.fonts")}
            </a>
          </nav>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <Button
            aria-label={`${t("appearance.label")}: ${t(`appearance.${theme.theme}`)}`}
            data-testid="appearance-toggle"
            onClick={handleCycleTheme}
            size="icon-sm"
            title={`${t("appearance.label")}: ${t(`appearance.${theme.theme}`)}`}
            type="button"
            variant="ghost"
          >
            <HugeiconsIcon
              aria-hidden="true"
              className="size-4"
              icon={appearanceIcon}
              strokeWidth={1.75}
            />
          </Button>
          <Button
            data-testid="language-toggle"
            onClick={handleToggleLanguage}
            size="sm"
            type="button"
            variant="ghost"
          >
            {activeI18n.language === "zh-CN" ? "中文" : "EN"}
          </Button>
        </div>
      </div>
    </header>
  );
};
