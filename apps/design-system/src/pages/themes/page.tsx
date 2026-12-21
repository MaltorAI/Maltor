import { useTranslation } from "react-i18next";

import { ThemePackInspector } from "../../theme-packs/inspector";

/** Dedicated Theme Studio page for Appearance mode and validated OKLCH ThemePack management. */
export const ThemesPage = () => {
  const { t } = useTranslation();

  return (
    <article className="flex flex-col gap-8">
      <header className="min-w-0">
        <h1 className="text-foreground text-2xl font-semibold tracking-tight md:text-3xl">
          {t("sections.themeDeck")}
        </h1>
        <p className="text-muted-foreground mt-2 max-w-2xl text-sm leading-relaxed md:text-base">
          {t("sections.themeDeckDesc")}
        </p>
      </header>

      <ThemePackInspector />
    </article>
  );
};
