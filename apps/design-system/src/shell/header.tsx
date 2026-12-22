import { Menu01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Button } from "@maltor/ui/components/ui/button";
import { ScrollArea } from "@maltor/ui/components/ui/scroll-area";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@maltor/ui/components/ui/sheet";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import type { CatalogSlug } from "../catalog/schema";
import type { SupportedLanguage } from "../i18n";
import { setDesignLanguage } from "../i18n";
import { DEFAULT_ROUTE_PATH, navigateTo } from "../routing/navigation";
import { AppearanceToggle } from "../workbench/appearance-toggle";
import { FontPopover } from "../workbench/font-popover";
import { ThemePopover } from "../workbench/theme-popover";
import { NavigationRail } from "./navigation-rail";

interface WorkbenchHeaderProps {
  readonly activeSlug: CatalogSlug;
  readonly onOpenCustomizer: () => void;
}

const handleBrandClick = (event: React.MouseEvent<HTMLAnchorElement>) => {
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
  navigateTo(DEFAULT_ROUTE_PATH);
};

/**
 * Sticky 64px Geist-framed header containing brand mark, mobile navigation Sheet,
 * and permanent global settings (Appearance, Font, Theme, Language). No Search Cmd+K.
 */
export const WorkbenchHeader = ({
  activeSlug,
  onOpenCustomizer,
}: WorkbenchHeaderProps) => {
  const { t, i18n: activeI18n } = useTranslation();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const handleToggleLanguage = () => {
    const nextLanguage: SupportedLanguage =
      activeI18n.language === "zh-CN" ? "en" : "zh-CN";
    // oxlint-disable-next-line typescript/no-floating-promises -- Synchronous in-memory i18next switch.
    setDesignLanguage(nextLanguage);
  };

  return (
    <header className="border-hairline bg-background/95 sticky top-0 z-30 h-16 border-b backdrop-blur-sm">
      <div className="border-hairline mx-auto flex h-16 max-w-305 items-center justify-between gap-2 border-x px-3 sm:gap-3 sm:px-4 md:px-6">
        <div className="flex min-w-0 items-center gap-1.5 sm:gap-2.5">
          <div className="lg:hidden">
            <Sheet onOpenChange={setMobileNavOpen} open={mobileNavOpen}>
              <SheetTrigger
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
              </SheetTrigger>
              <SheetContent className="flex flex-col gap-0" side="left">
                <div className="border-hairline border-b">
                  <SheetHeader>
                    <SheetTitle>{t("shell.brand")}</SheetTitle>
                    <SheetDescription>{t("shell.tagline")}</SheetDescription>
                  </SheetHeader>
                </div>
                <ScrollArea className="min-h-0 flex-1">
                  <NavigationRail
                    activeSlug={activeSlug}
                    onNavigate={() => {
                      setMobileNavOpen(false);
                    }}
                  />
                </ScrollArea>
              </SheetContent>
            </Sheet>
          </div>

          <a
            className="text-foreground focus-visible:ring-ring inline-flex min-w-0 items-center gap-2 rounded-md text-sm font-semibold tracking-tight outline-none focus-visible:ring-2 sm:gap-2.5 sm:text-base"
            href={DEFAULT_ROUTE_PATH}
            onClick={handleBrandClick}
          >
            <span
              aria-hidden="true"
              className="inline-flex shrink-0 items-center gap-0.5"
            >
              <span className="bg-foreground block h-4 w-1 rounded-xs sm:h-4.5" />
              <span className="bg-foreground/70 block h-4 w-1 rounded-xs sm:h-4.5" />
            </span>
            <span className="whitespace-nowrap sm:hidden">Maltor</span>
            <span className="hidden truncate sm:inline">
              {t("shell.brand")}
            </span>
          </a>
        </div>

        <div className="flex shrink-0 items-center gap-1 sm:gap-2">
          <AppearanceToggle />
          <FontPopover />
          <ThemePopover onOpenCustomizer={onOpenCustomizer} />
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
