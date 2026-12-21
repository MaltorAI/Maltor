import {
  CheckmarkBadge01Icon,
  Copy01Icon,
  Delete02Icon,
  MonitorIcon,
  Moon02Icon,
  RotateLeft01Icon,
  SparklesIcon,
  Sun03Icon,
  Upload01Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Badge } from "@maltor/ui/components/ui/badge";
import { Button } from "@maltor/ui/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@maltor/ui/components/ui/dialog";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@maltor/ui/components/ui/field";
import { Separator } from "@maltor/ui/components/ui/separator";
import { toast } from "@maltor/ui/components/ui/toast";
import type { MaltorThemePack, ThemePreference } from "@maltor/ui/theme";
import { themeStore } from "@maltor/ui/theme";
import { cn } from "cn";
import { useId, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";

const SPONSOR_SAMPLE_PACK = JSON.stringify(
  {
    id: "bamboo-ink",
    name: "Bamboo Ink · 竹影",
    tier: "sponsor",
    colorScheme: "light dark",
    radius: "0.75rem",
    tokens: {
      light: {
        background: "oklch(0.99 0.008 118)",
        sidebar: "oklch(0.945 0.016 122)",
        muted: "oklch(0.945 0.016 122)",
        card: "oklch(1 0 0)",
        accent: "oklch(0.905 0.022 122)",
        primary: "oklch(0.36 0.07 142)",
        "primary-foreground": "oklch(0.985 0.006 122)",
      },
      dark: {
        background: "oklch(0.195 0.014 138)",
        sidebar: "oklch(0.16 0.012 138)",
        muted: "oklch(0.16 0.012 138)",
        card: "oklch(0.232 0.016 138)",
        accent: "oklch(0.28 0.022 138)",
        primary: "oklch(0.82 0.075 138)",
        "primary-foreground": "oklch(0.18 0.03 142)",
      },
    },
    decorations: {
      previewTone: "oklch(0.945 0.016 122)",
      emptyStateIllustration: "bamboo-desk-v1",
      composerCompanion: "bamboo-leaf-idle",
    },
  },
  null,
  2
);

const APPEARANCE_OPTIONS: readonly {
  value: ThemePreference;
  labelKey: "appearance.system" | "appearance.light" | "appearance.dark";
}[] = [
  { value: "system", labelKey: "appearance.system" },
  { value: "light", labelKey: "appearance.light" },
  { value: "dark", labelKey: "appearance.dark" },
];

const renderAppearanceIcon = (mode: ThemePreference) => {
  if (mode === "light") {
    return (
      <HugeiconsIcon
        aria-hidden="true"
        data-icon="inline-start"
        icon={Sun03Icon}
        strokeWidth={1.75}
      />
    );
  }
  if (mode === "dark") {
    return (
      <HugeiconsIcon
        aria-hidden="true"
        data-icon="inline-start"
        icon={Moon02Icon}
        strokeWidth={1.75}
      />
    );
  }
  return (
    <HugeiconsIcon
      aria-hidden="true"
      data-icon="inline-start"
      icon={MonitorIcon}
      strokeWidth={1.75}
    />
  );
};

interface ThemePackCardProps {
  pack: MaltorThemePack;
  isActive: boolean;
  isCustom: boolean;
  onSelect: (packId: string) => void;
  onRequestRemove: (pack: MaltorThemePack) => void;
}

const getColorSchemeLabelKey = (
  colorScheme: MaltorThemePack["colorScheme"]
): "packs.colorSchemeLight" | "packs.colorSchemeDark" | null => {
  if (colorScheme === "light") {
    return "packs.colorSchemeLight";
  }
  if (colorScheme === "dark") {
    return "packs.colorSchemeDark";
  }
  return null;
};

const getTierLabelKey = (
  tier: MaltorThemePack["tier"]
): "packs.tierSponsor" | "packs.tierCommunity" | "packs.tierBuiltin" => {
  if (tier === "sponsor") {
    return "packs.tierSponsor";
  }
  if (tier === "community") {
    return "packs.tierCommunity";
  }
  return "packs.tierBuiltin";
};

const ThemePackCard = ({
  pack,
  isActive,
  isCustom,
  onSelect,
  onRequestRemove,
}: ThemePackCardProps) => {
  const { t } = useTranslation();
  const colorSchemeLabelKey = getColorSchemeLabelKey(pack.colorScheme);
  const tierLabel = t(getTierLabelKey(pack.tier));

  return (
    <div
      className={cn(
        "border-hairline bg-background flex flex-col justify-between gap-3 rounded-xl border p-4 transition-colors",
        isActive ? "border-hairline-strong bg-muted" : "hover:bg-muted/50"
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 flex-1 flex-col items-start gap-1">
          <span className="text-foreground flex max-w-full min-w-0 items-center gap-1.5 text-sm font-medium">
            <span className="min-w-0 truncate">{pack.name}</span>
            {isActive ? (
              <HugeiconsIcon
                aria-hidden="true"
                className="text-primary size-3.5 shrink-0"
                icon={CheckmarkBadge01Icon}
                strokeWidth={2}
              />
            ) : null}
          </span>
          <span className="text-muted-foreground max-w-full min-w-0 truncate font-mono text-xs">
            {pack.id}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <Button
            aria-pressed={isActive}
            onClick={() => {
              onSelect(pack.id);
            }}
            size="xs"
            type="button"
            variant={isActive ? "default" : "outline"}
          >
            {isActive ? t("packs.active") : t("packs.apply")}
          </Button>
          {isCustom ? (
            <Button
              aria-label={`${t("packs.removePack")}: ${pack.name}`}
              onClick={() => {
                onRequestRemove(pack);
              }}
              size="icon-xs"
              type="button"
              variant="ghost"
            >
              <HugeiconsIcon
                aria-hidden="true"
                icon={Delete02Icon}
                strokeWidth={1.75}
              />
            </Button>
          ) : null}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <Badge variant={pack.tier === "sponsor" ? "default" : "secondary"}>
          {tierLabel}
        </Badge>
        {colorSchemeLabelKey === null ? null : (
          <Badge variant="outline">{t(colorSchemeLabelKey)}</Badge>
        )}
        {pack.decorations?.emptyStateIllustration !== undefined ||
        pack.decorations?.composerCompanion !== undefined ? (
          <span className="text-muted-foreground flex items-center gap-1 text-xs">
            <HugeiconsIcon
              aria-hidden="true"
              className="size-3 shrink-0"
              icon={SparklesIcon}
              strokeWidth={1.75}
            />
            {t("packs.decorationsReserved")}
          </span>
        ) : null}
      </div>
    </div>
  );
};

const ThemePackJsonDialog = () => {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [jsonInput, setJsonInput] = useState("");
  const [validationError, setValidationError] = useState<string | null>(null);
  const textareaId = useId();
  const jsonHintId = useId();
  const jsonErrorId = useId();

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);
    if (nextOpen) {
      setJsonInput(themeStore.exportPackJson());
      setValidationError(null);
    }
  };

  const handleCopyJson = async () => {
    try {
      await globalThis.navigator.clipboard.writeText(
        themeStore.exportPackJson()
      );
      toast.add({
        title: t("packs.toastCopied"),
        type: "success",
      });
    } catch {
      toast.add({
        title: t("packs.toastCopyError"),
        type: "error",
      });
    }
  };

  const handleLoadSample = () => {
    setJsonInput(SPONSOR_SAMPLE_PACK);
    setValidationError(null);
  };

  const handleImport = () => {
    const result = themeStore.importCustomPack(jsonInput);
    if (!result.ok) {
      setValidationError(result.error);
      return;
    }
    themeStore.setActivePack(result.pack.id);
    setValidationError(null);
    setOpen(false);
    if (result.warnings.length > 0) {
      const [firstWarning, ...remainingWarnings] = result.warnings;
      if (firstWarning === undefined) {
        return;
      }
      let worst = firstWarning;
      for (const warning of remainingWarnings) {
        if (warning.ratio < worst.ratio) {
          worst = warning;
        }
      }
      toast.add({
        title: t("packs.toastContrast", {
          name: result.pack.name,
          count: result.warnings.length,
        }),
        description: t("packs.contrastPair", {
          appearance: t(
            worst.appearance === "light"
              ? "appearance.light"
              : "appearance.dark"
          ),
          foreground: worst.foregroundToken,
          background: worst.backgroundToken,
          ratio: (Math.floor(worst.ratio * 100) / 100).toFixed(2),
          minimum: worst.minimum,
        }),
        type: "warning",
      });
      return;
    }
    toast.add({
      title: t("packs.toastImported"),
      description: result.pack.name,
      type: "success",
    });
  };

  return (
    <Dialog onOpenChange={handleOpenChange} open={open}>
      <DialogTrigger
        render={<Button size="sm" type="button" variant="outline" />}
      >
        <HugeiconsIcon
          aria-hidden="true"
          data-icon="inline-start"
          icon={Upload01Icon}
          strokeWidth={1.75}
        />
        {t("packs.importExportButton")}
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("packDialog.title")}</DialogTitle>
          <DialogDescription>{t("packDialog.description")}</DialogDescription>
        </DialogHeader>

        <FieldGroup>
          <Field data-invalid={validationError !== null || undefined}>
            <FieldLabel htmlFor={textareaId}>
              {t("packDialog.jsonLabel")}
            </FieldLabel>
            <textarea
              aria-describedby={
                validationError === null
                  ? jsonHintId
                  : `${jsonHintId} ${jsonErrorId}`
              }
              aria-invalid={validationError !== null || undefined}
              className="border-input bg-background text-foreground placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-ring/50 aria-invalid:border-destructive aria-invalid:ring-destructive/20 min-h-56 w-full resize-y rounded-lg border p-3 font-mono text-base outline-none focus-visible:ring-3 aria-invalid:ring-3 md:text-sm"
              id={textareaId}
              onChange={(event) => {
                setJsonInput(event.target.value);
                setValidationError(null);
              }}
              spellCheck={false}
              value={jsonInput}
            />
            <FieldDescription id={jsonHintId}>
              {t("packDialog.jsonHint")}
            </FieldDescription>
            {validationError === null ? null : (
              <FieldError id={jsonErrorId}>{validationError}</FieldError>
            )}
          </Field>
        </FieldGroup>

        <div className="flex flex-wrap gap-2">
          <Button
            onClick={handleLoadSample}
            size="sm"
            type="button"
            variant="secondary"
          >
            <HugeiconsIcon
              aria-hidden="true"
              data-icon="inline-start"
              icon={SparklesIcon}
              strokeWidth={1.75}
            />
            {t("packDialog.loadSample")}
          </Button>
          <Button
            onClick={() => {
              void handleCopyJson();
            }}
            size="sm"
            type="button"
            variant="outline"
          >
            <HugeiconsIcon
              aria-hidden="true"
              data-icon="inline-start"
              icon={Copy01Icon}
              strokeWidth={1.75}
            />
            {t("packDialog.copyJson")}
          </Button>
        </div>

        <DialogFooter>
          <DialogClose
            render={<Button size="sm" type="button" variant="ghost" />}
          >
            {t("packDialog.cancel")}
          </DialogClose>
          <Button onClick={handleImport} size="sm" type="button">
            {t("packDialog.importApply")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export const ThemePackInspector = () => {
  const { t } = useTranslation();
  const snapshot = useSyncExternalStore(
    themeStore.subscribe,
    themeStore.getSnapshot
  );
  const [pendingDeletePack, setPendingDeletePack] =
    useState<MaltorThemePack | null>(null);

  const handleSelectPack = (packId: string) => {
    themeStore.setActivePack(packId);
    toast.add({
      title: t("packs.toastApplied"),
      description: packId,
      type: "info",
    });
  };

  const handleRemovePack = (packId: string) => {
    if (themeStore.removeCustomPack(packId)) {
      toast.add({
        title: t("packs.toastRemoved"),
        description: packId,
        type: "info",
      });
    }
  };

  const handleConfirmDelete = () => {
    if (pendingDeletePack === null) {
      return;
    }
    handleRemovePack(pendingDeletePack.id);
    setPendingDeletePack(null);
  };

  const handleResetPack = () => {
    themeStore.resetToDefault();
    toast.add({
      title: t("packs.toastReset"),
      type: "success",
    });
  };

  return (
    <div className="flex flex-col gap-8" id="theme-packs">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="text-muted-foreground text-xs font-medium">
            {t("appearance.label")}
          </span>
          <div className="bg-muted flex items-center gap-1 rounded-xl p-1">
            {APPEARANCE_OPTIONS.map((option) => (
              <Button
                aria-pressed={snapshot.theme === option.value}
                key={option.value}
                onClick={() => {
                  themeStore.setTheme(option.value);
                }}
                size="sm"
                type="button"
                variant={snapshot.theme === option.value ? "default" : "ghost"}
              >
                {renderAppearanceIcon(option.value)}
                {t(option.labelKey)}
              </Button>
            ))}
          </div>
          <Badge variant="outline">
            {t("appearance.resolvedLabel")}:{" "}
            {t(`appearance.${snapshot.resolvedTheme}`)}
          </Badge>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <ThemePackJsonDialog />
          <Button
            disabled={snapshot.activePackId === "default"}
            onClick={handleResetPack}
            size="sm"
            type="button"
            variant="outline"
          >
            <HugeiconsIcon
              aria-hidden="true"
              data-icon="inline-start"
              icon={RotateLeft01Icon}
              strokeWidth={1.75}
            />
            {t("packs.resetButton")}
          </Button>
        </div>
      </div>

      <Separator />

      <div className="flex flex-col gap-3">
        <span className="text-muted-foreground text-xs font-medium">
          {t("packs.label")}
        </span>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {snapshot.builtinPacks.map((pack) => (
            <ThemePackCard
              isActive={snapshot.activePackId === pack.id}
              isCustom={false}
              key={pack.id}
              onRequestRemove={setPendingDeletePack}
              onSelect={handleSelectPack}
              pack={pack}
            />
          ))}
          {snapshot.customPacks.map((pack) => (
            <ThemePackCard
              isActive={snapshot.activePackId === pack.id}
              isCustom
              key={pack.id}
              onRequestRemove={setPendingDeletePack}
              onSelect={handleSelectPack}
              pack={pack}
            />
          ))}
        </div>
      </div>

      <Dialog
        onOpenChange={(nextOpen) => {
          if (!nextOpen) {
            setPendingDeletePack(null);
          }
        }}
        open={pendingDeletePack !== null}
      >
        <DialogContent>
          <DialogHeader className="min-w-0">
            <DialogTitle>{t("deletePackDialog.title")}</DialogTitle>
            <DialogDescription>
              <span className="break-all">
                {t("deletePackDialog.description", {
                  name: pendingDeletePack?.name ?? "",
                })}
              </span>
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose
              render={<Button size="sm" type="button" variant="outline" />}
            >
              {t("deletePackDialog.cancel")}
            </DialogClose>
            <Button
              onClick={handleConfirmDelete}
              size="sm"
              type="button"
              variant="destructive"
            >
              {t("deletePackDialog.confirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};
