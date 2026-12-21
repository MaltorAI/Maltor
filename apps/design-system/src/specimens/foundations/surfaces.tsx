import { useTranslation } from "react-i18next";

export const SurfacesSpecimen = () => {
  const { t } = useTranslation();

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-4">
      <div className="bg-muted rounded-2xl border border-transparent p-1.5">
        <div className="px-3 py-2">
          <p className="text-foreground text-sm font-medium">
            {t("surfaceCards.recessedTitle")}
          </p>
          <p className="text-muted-foreground font-mono text-xs">
            {t("surfaceCards.recessedToken")}
          </p>
        </div>
        <div className="bg-card border-hairline flex flex-col gap-3 rounded-xl border p-4 shadow-2xs">
          <div>
            <p className="text-foreground text-sm font-medium">
              {t("surfaceCards.canvasTitle")}
            </p>
            <p className="text-muted-foreground font-mono text-xs">
              {t("surfaceCards.canvasToken")}
            </p>
          </div>
          <div className="bg-accent text-accent-foreground border-hairline-strong rounded-lg border px-3 py-2.5">
            <p className="text-sm font-medium">
              {t("surfaceCards.interactiveTitle")}
            </p>
            <p className="text-accent-foreground font-mono text-xs">
              {t("surfaceCards.interactiveToken")}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
