import {
  Loading03Icon,
  RotateLeft01Icon,
  TextFontIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Badge } from "@maltor/ui/components/ui/badge";
import { Button } from "@maltor/ui/components/ui/button";
import { Label } from "@maltor/ui/components/ui/label";
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@maltor/ui/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@maltor/ui/components/ui/select";
import { Separator } from "@maltor/ui/components/ui/separator";
import { Switch } from "@maltor/ui/components/ui/switch";
import { toast } from "@maltor/ui/components/ui/toast";
import {
  CODE_FONT_SIZE_OPTIONS,
  DEFAULT_CODE_FONT_SIZE,
  DEFAULT_CODE_LIGATURES,
  DEFAULT_MONO_PRESET_ID,
  DEFAULT_PROSE_FONT_SIZE,
  DEFAULT_SANS_PRESET_ID,
  OFFICIAL_MONO_PRESETS,
  OFFICIAL_SANS_PRESETS,
  PROSE_FONT_SIZE_OPTIONS,
} from "@maltor/ui/fonts/presets";
import { fontStore } from "@maltor/ui/fonts/store";
import type { FontLoadStatus } from "@maltor/ui/fonts/types";
import { useId, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";

const renderStatusBadge = (
  status: FontLoadStatus,
  loadingLabel: string,
  errorLabel: string
) => {
  if (status === "loading") {
    return (
      <Badge variant="outline">
        <HugeiconsIcon
          aria-hidden="true"
          className="animate-spin motion-reduce:animate-none"
          data-icon="inline-start"
          icon={Loading03Icon}
          strokeWidth={2}
        />
        {loadingLabel}
      </Badge>
    );
  }
  if (status === "error") {
    return <Badge variant="destructive">{errorLabel}</Badge>;
  }
  return null;
};

/** Global font settings popover with independent Sans/Mono presets, Prose/Code font sizes, and ligatures toggle. */
export const FontPopover = () => {
  const { t } = useTranslation();
  const ligaturesId = useId();
  const snapshot = useSyncExternalStore(
    fontStore.subscribe,
    fontStore.getSnapshot
  );
  const { preferences, sansStatus, monoStatus } = snapshot;

  const isDefault =
    preferences.sansPresetId === DEFAULT_SANS_PRESET_ID &&
    preferences.monoPresetId === DEFAULT_MONO_PRESET_ID &&
    preferences.codeLigatures === DEFAULT_CODE_LIGATURES &&
    preferences.proseFontSize === DEFAULT_PROSE_FONT_SIZE &&
    preferences.codeFontSize === DEFAULT_CODE_FONT_SIZE;

  const activeSansName =
    OFFICIAL_SANS_PRESETS.find(
      (preset) => preset.id === preferences.sansPresetId
    )?.name ?? preferences.sansPresetId;
  const activeMonoName =
    OFFICIAL_MONO_PRESETS.find(
      (preset) => preset.id === preferences.monoPresetId
    )?.name ?? preferences.monoPresetId;

  const handleReset = () => {
    fontStore.resetFonts();
    toast.add({
      title: t("fonts.toastReset"),
      type: "success",
    });
  };

  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button
            aria-label={t("fonts.triggerLabel")}
            data-testid="font-settings-trigger"
            size="sm"
            type="button"
            variant="outline"
          />
        }
      >
        <HugeiconsIcon
          aria-hidden="true"
          data-icon="inline-start"
          icon={TextFontIcon}
          strokeWidth={1.75}
        />
        <span className="hidden sm:inline">{activeSansName}</span>
      </PopoverTrigger>

      <PopoverContent align="end" className="w-84">
        <div className="flex flex-col gap-3.5">
          <PopoverHeader>
            <PopoverTitle>{t("fonts.title")}</PopoverTitle>
            <PopoverDescription>{t("fonts.description")}</PopoverDescription>
          </PopoverHeader>

          <div className="flex flex-col gap-3">
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <Label>{t("fonts.sansLabel")}</Label>
                {renderStatusBadge(
                  sansStatus,
                  t("fonts.statusLoading"),
                  t("fonts.statusError")
                )}
              </div>
              <Select
                onValueChange={(nextValue) => {
                  if (typeof nextValue === "string") {
                    fontStore.setSansPreset(nextValue);
                  }
                }}
                value={preferences.sansPresetId}
              >
                <SelectTrigger
                  aria-label={t("fonts.sansLabel")}
                  className="w-full"
                  data-testid="font-sans-select"
                >
                  <SelectValue>{activeSansName}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {OFFICIAL_SANS_PRESETS.map((preset) => (
                      <SelectItem
                        data-testid={`font-sans-${preset.id}`}
                        key={preset.id}
                        value={preset.id}
                      >
                        {preset.name}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
              <p className="text-muted-foreground text-xs">
                {t("fonts.sansHint")}
              </p>
            </div>

            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <Label>{t("fonts.monoLabel")}</Label>
                {renderStatusBadge(
                  monoStatus,
                  t("fonts.statusLoading"),
                  t("fonts.statusError")
                )}
              </div>
              <Select
                onValueChange={(nextValue) => {
                  if (typeof nextValue === "string") {
                    fontStore.setMonoPreset(nextValue);
                  }
                }}
                value={preferences.monoPresetId}
              >
                <SelectTrigger
                  aria-label={t("fonts.monoLabel")}
                  className="w-full"
                  data-testid="font-mono-select"
                >
                  <SelectValue>{activeMonoName}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {OFFICIAL_MONO_PRESETS.map((preset) => (
                      <SelectItem
                        data-testid={`font-mono-${preset.id}`}
                        key={preset.id}
                        value={preset.id}
                      >
                        {preset.name}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
              <p className="text-muted-foreground text-xs">
                {t("fonts.monoHint")}
              </p>
            </div>

            <Separator />

            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col gap-1.5">
                <Label>{t("fonts.proseSizeLabel")}</Label>
                <Select
                  onValueChange={(nextValue) => {
                    if (typeof nextValue === "string") {
                      fontStore.setProseFontSize(Number(nextValue));
                    }
                  }}
                  value={String(preferences.proseFontSize)}
                >
                  <SelectTrigger
                    aria-label={t("fonts.proseSizeLabel")}
                    className="w-full"
                    data-testid="font-prose-size-select"
                    size="sm"
                  >
                    <SelectValue>{`${preferences.proseFontSize}px`}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      {PROSE_FONT_SIZE_OPTIONS.map((size) => (
                        <SelectItem
                          data-testid={`font-prose-size-${size}`}
                          key={size}
                          value={String(size)}
                        >
                          {`${size}px`}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </div>

              <div className="flex flex-col gap-1.5">
                <Label>{t("fonts.codeSizeLabel")}</Label>
                <Select
                  onValueChange={(nextValue) => {
                    if (typeof nextValue === "string") {
                      fontStore.setCodeFontSize(Number(nextValue));
                    }
                  }}
                  value={String(preferences.codeFontSize)}
                >
                  <SelectTrigger
                    aria-label={t("fonts.codeSizeLabel")}
                    className="w-full"
                    data-testid="font-code-size-select"
                    size="sm"
                  >
                    <SelectValue>{`${preferences.codeFontSize}px`}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      {CODE_FONT_SIZE_OPTIONS.map((size) => (
                        <SelectItem
                          data-testid={`font-code-size-${size}`}
                          key={size}
                          value={String(size)}
                        >
                          {`${size}px`}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <Separator />

            <div className="flex items-center justify-between gap-3">
              <div className="flex min-w-0 flex-col gap-0.5">
                <Label htmlFor={ligaturesId}>{t("fonts.ligaturesLabel")}</Label>
                <span className="text-muted-foreground text-xs">
                  {t("fonts.ligaturesHint")}
                </span>
              </div>
              <Switch
                checked={preferences.codeLigatures}
                data-testid="font-ligatures-toggle"
                id={ligaturesId}
                onCheckedChange={(checked) => {
                  fontStore.setCodeLigatures(checked);
                }}
              />
            </div>

            <Separator />

            <div className="flex justify-end">
              <Button
                data-testid="fonts-reset-button"
                disabled={isDefault}
                onClick={handleReset}
                size="xs"
                type="button"
                variant="ghost"
              >
                <HugeiconsIcon
                  aria-hidden="true"
                  data-icon="inline-start"
                  icon={RotateLeft01Icon}
                  strokeWidth={1.75}
                />
                {t("fonts.restoreDefaults")}
              </Button>
            </div>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
};
